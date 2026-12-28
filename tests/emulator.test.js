// Test z niezależnym emulatorem https://github.com/Ircama/ELM327-emulator (osobne narzędzie, nie jest częścią apki).
// Uruchomienie: python -m elm -n 35111 -s car   oraz   EMU=35111 npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { readFile } from 'node:fs/promises';
import { BufferedLink, Elm } from '../js/elm.js';
import { loadKnowledge } from '../js/knowledge.js';
import { Session } from '../js/session.js';

class TcpLink extends BufferedLink {
  async open(port) {
    this.s = net.connect(port, '127.0.0.1');
    this.s.on('data', d => this.push(d));
    this.s.on('close', () => this.fail(new Error('koniec')));
    await new Promise((ok, bad) => { this.s.once('connect', ok); this.s.once('error', bad); });
  }
  async write(t) { this.s.write(t); }
  async close() { this.s.destroy(); }
}

test('emulator ELM327', { skip: !process.env.EMU, timeout: 180000 }, async t => {
  await loadKnowledge(async n => JSON.parse(await readFile(new URL(`../data/${n}.json`, import.meta.url))));
  const saved = [], s = new Session({ put: async (n, x) => { saved.push(x); }, addRows: async () => {} });
  const link = new TcpLink();
  await link.open(Number(process.env.EMU));
  t.after(() => s.disconnect());
  await s.connect({ link });
  t.diagnostic(JSON.stringify({ ...s.info, pids: s.info.pids.length }));
  assert(s.info.pids.length > 5);
  const codes = await s.codes();
  t.diagnostic('błędy silnika: ' + JSON.stringify(codes.stored) + ' status: ' + JSON.stringify(codes.status) + ' wypadanie: ' + JSON.stringify(codes.misfires));
  s.family = 'TOYOTA';
  const { units } = await s.scanCar();
  for (const u of units) t.diagnostic(`${u.req} ${u.name}: ${u.codes ? u.via + ' ' + JSON.stringify(u.codes.map(c => c.code)) : u.note}`);
  // car to nagranie z Toyoty: lista ma dać się odczytać. W default auto nie odpowiada na 03 i ma to być null, a nie pusta lista.
  if (codes.stored) assert(units.some(u => u.codes), 'żaden sterownik nie podał listy');
  else assert.equal(codes.stored, null);
  assert.deepEqual((await s.codes()).stored, codes.stored);   // po skanie zwykłe OBD działa tak samo
  const v = await s.testAdapter();
  t.diagnostic(JSON.stringify(v));
});
