import test from 'node:test';
import assert from 'node:assert/strict';
import { CODES, describe } from '../js/dtc.js';
import { Elm, SerialLink, openSerial, parseMessages, sleep } from '../js/elm.js';
import { codeText, decodeDtcs, readCodes } from '../js/obd.js';
import { Session } from '../js/session.js';
import { SimLink } from '../js/sim.js';

function memory() {
  const d = { codes: [], trips: [], rows: [] };
  return { d, put: async (n, x) => { d[n] = d[n].filter(y => y.id !== x.id).concat(x); }, addRows: async (trip, text) => { d.rows.push(text); } };
}

// Port jak w Web Serial, z symulatorem po drugiej stronie; odpowiada tylko przy właściwej prędkości.
function fakePort(rightBaud) {
  const sim = new SimLink();
  return {
    sim, opened: [],
    async open({ baudRate }) {
      assert.equal(this.readable ?? null, null);
      this.opened.push(baudRate);
      this.readable = new ReadableStream({ start: c => { this.ctl = c; } });
      this.writable = new WritableStream({ write: async b => {
        if (baudRate !== rightBaud) return;
        await sleep(1);   // bez tego pętla odczytu nie oddaje sterowania timerom
        await sim.write(new TextDecoder().decode(b));
        const out = new TextEncoder().encode(sim.out);
        sim.out = '';
        for (let i = 0; i < out.length; i += 7) this.ctl.enqueue(out.slice(i, i + 7));
      } });
    },
    async close() { assert(!this.readable?.locked && !this.writable.locked); this.readable = null; },
    unplug() { const c = this.ctl; this.readable = null; c.error(new Error('device lost')); },
  };
}

test('dwa sterowniki z przeplecionymi ramkami', () => {
  const got = parseMessages(['7E8100A430401030201', '7E9024300', '7E82102030420AAAAAA'], '6');
  assert.deepEqual(decodeDtcs(got['7E8'][0], true), ['P0103', 'P0201', 'P0203', 'P0420']);
  assert.deepEqual(decodeDtcs(got['7E9'][0], true), []);
});
test('zgubiona ramka to błąd, a nie krótsza lista', () => assert.throws(() => parseMessages(['7E8100A430401030201'], '6')));
test('CAN 29 bit', () => assert.deepEqual(parseMessages(['18DAF11004410C1AF8AAAAAA'], '7')['18DAF110'], [[0x41, 0x0C, 0x1A, 0xF8]]));
test('litery kodów i opisy', () => {
  assert.deepEqual([0x01, 0x41, 0x81, 0xC1, 0x34].map(a => codeText(a, 0x23)), ['P0123', 'C0123', 'B0123', 'U0123', 'P3423']);
  assert.equal(describe('P0135'), 'Sonda lambda B1S1: usterka grzałki');
  assert.match(describe('P1234'), /producenta/);
  assert(Object.keys(CODES).every(c => /^[PCBU][0-3][0-9A-F]{3}$/.test(c)));
});

for (const [car, vin, brand, codes] of [
  ['can', 'WVWZZZ1KZ8W000000', 'Volkswagen', ['P0171', 'P0301']],
  ['kwp', 'W0L000000X0000000', 'Opel', ['P0401', 'P0670', 'P0299', 'P1234']],
]) test('cały przebieg: ' + car, async () => {
  const mem = memory(), s = new Session(mem);
  await s.connect({ car });
  assert.deepEqual([s.info.vin, s.info.brand], [vin, brand]);
  const got = await s.codes();
  assert.deepEqual(got.stored.map(c => c.code), codes);
  assert.equal(got.permanent, null);
  assert.equal(got.freeze.code, codes[0]);
  assert(got.status.mil);
  await assert.rejects(s.clear(), /Silnik pracuje/);
  assert.equal(mem.d.codes.length, 0);
  await s.tripStart();
  await sleep(1200);
  const st = s.state();
  assert(st.values[0x0C] > 500 && st.trip.km > 0);
  assert.equal(st.lph === null, car === 'kwp');
  s.sim.engine = false;
  const after = await s.clear();
  assert.deepEqual(after.stored, []);
  assert.equal(after.status.mil, false);
  assert.equal(mem.d.codes[0].codes.stored.length, codes.length);
  await s.disconnect();
  assert.equal(mem.d.trips.length, 1);
  const rows = mem.d.rows.join('').trim().split('\r\n');
  assert(rows.length > 2 && rows.every(r => r.split(';').length === rows[0].split(';').length));
  assert.equal(s.state().connected, false);
});

test('bez zapisanej kopii nie ma kasowania', async () => {
  const s = new Session({ ...memory(), put: async () => { throw new Error('brak miejsca'); } });
  await s.connect({ car: 'can' });
  s.sim.engine = false;
  await assert.rejects(s.clear(), /niczego nie kasuję/);
  assert.equal(s.sim.stored.length, 2);
  await s.disconnect();
});
test('brak zapłonu', async () => {
  const link = new SimLink(), real = link.answer.bind(link);
  link.answer = c => c === '0100' ? 'SEARCHING...\rUNABLE TO CONNECT' : real(c);
  await assert.rejects(new Elm(link).start(), /zapłon/);
});
test('brak odpowiedzi to nie "brak błędów"', async () => {
  const link = new SimLink(), real = link.obd.bind(link);
  link.obd = r => r[0] === 3 ? [] : real(r);
  const e = new Elm(link);
  await e.start();
  assert.equal(await readCodes(e, '03'), null);
});
test('port USB: dobór prędkości, odczyt, wyrwanie wtyczki', async () => {
  const port = fakePort(115200), s = new Session(memory());
  await s.connect({ port });
  assert.deepEqual(port.opened, [38400, 115200]);
  assert.deepEqual((await s.codes()).stored.map(c => c.code), ['P0171', 'P0301']);
  await s.tripStart();
  await sleep(100);
  port.unplug();
  await sleep(300);
  assert.equal(s.state().connected, false);
  assert.match(s.state().error, /Utracono/);
  assert.equal(s.trip, null);
});
test('port USB: rozłączenie zwalnia port', async () => {
  const port = fakePort(38400), elm = await openSerial(port);
  assert(elm.link instanceof SerialLink);
  await elm.close();
  assert.equal(port.readable, null);
});
