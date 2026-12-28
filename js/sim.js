// Udawany adapter ELM327 z autem. Mówi tym samym tekstem co prawdziwy, więc testuje cały kod.
import { hex, sleep } from './elm.js';

const VIN = { can: 'WVWZZZ1KZ8W000000', kwp: 'W0L000000X0000000' };
const toHex = m => m.map(hex).join('');
const pad = (m, n, fill) => [...m, ...Array(Math.max(0, n - m.length)).fill(fill)];
const byte = v => [Math.trunc(Math.max(0, Math.min(255, v)))];
const word = v => { const x = Math.trunc(Math.max(0, Math.min(65535, v))); return [x >> 8, x & 255]; };

export class SimLink {
  constructor(kind = 'can') {
    this.kind = kind;
    this.buf = this.out = '';
    this.engine = true;
    this.t0 = performance.now();
    this.stored = kind === 'can' ? [0x0171, 0x0301] : [0x0401, 0x0670, 0x0299, 0x1234];
    this.pending = kind === 'can' ? [0x0420] : [];
    this.cleared = false;
    this.sh = '7DF';
    this.raw = false;
    // sterowniki poza zwykłym OBD: adres -> odpowiedź, sposób rozmowy, błędy [bajt, bajt, rodzaj, status]
    this.units = kind !== 'can' ? {} : {
      '7E0': { resp: '7E8', dtcs: [[0x01, 0x71, 0, 0x09], [0x03, 0x01, 0, 0x08]], id: '1K0907115' },
      713: { resp: '77D', dtcs: [[0x40, 0x35, 0x13, 0x09], [0xC1, 0x55, 0, 0x08], [0x40, 0x40, 0, 0x50]], id: '1K0907379' },
      715: { resp: '77F', dtcs: [], id: '1K0909605' },
      714: { resp: '77E', refuse: true, id: '1K0920873' },
    };
  }

  // Zapytanie do wybranego sterownika
  ask(u, r) {
    const no = c => [0x7F, r[0], c];
    if (r[0] === 0x3E) return [0x7E, 0];
    if (r[0] === 0x22 && r[1] === 0xF1 && r[2] === 0x87 && u.id) return [0x62, 0xF1, 0x87, ...[...u.id].map(c => c.charCodeAt(0))];
    if (r[0] === 0x22) return no(0x31);
    if (r[0] === 0x19 && !u.kwp && !u.gm && !u.refuse) return [0x59, 2, 0xFF, ...u.dtcs.flat()];
    if (r[0] === 0x18 && u.kwp) return [0x58, u.dtcs.length, ...u.dtcs.flatMap(d => [d[0], d[1], 0x60])];
    if (r[0] === 0x14 && !u.refuse) {
      if (this.engine) return no(0x22);
      u.dtcs = [];
      return [0x54, ...r.slice(1)];
    }
    return no(0x11);
  }

  unitAnswer(r) {
    const line = (id, b) => id + toHex(pad(b, 8, 0));
    if (!this.raw) {
      const u = this.units[this.sh];
      if (!u || u.ext) return 'NO DATA';
      const m = this.ask(u, r), wait = u.slow ? [line(u.resp, [3, 0x7F, r[0], 0x78])] : [];
      return [...wait, ...this.frames(m, u.resp)].join('\r');
    }
    const gm = this.units[this.sh];
    if (gm?.gm && r[1] === 0xA9) return [...gm.dtcs, [0, 0, 0, 0]].map(d => line('5' + gm.resp.slice(1), [0x81, ...d])).join('\r');
    const u = Object.values(this.units).find(x => x.ext === r[0]);
    if (!u || this.sh !== '6F1') return 'NO DATA';
    if (r[1] === 0x30) return u.rest.splice(0).join('\r') || 'NO DATA';
    const m = this.ask(u, r.slice(2, 2 + r[1]));
    if (m.length < 7) return line(u.resp, [0xF1, m.length, ...m]);
    u.rest = [];
    for (let p = 5, i = 1; p < m.length; p += 6, i++) u.rest.push(line(u.resp, [0xF1, 0x20 | i & 15, ...m.slice(p, p + 6)]));
    return line(u.resp, [0xF1, 0x10, m.length, ...m.slice(0, 5)]);
  }

  async write(text) {
    this.buf += text;
    for (let i; (i = this.buf.indexOf('\r')) >= 0;) {
      const cmd = this.buf.slice(0, i).trim().toUpperCase();
      this.buf = this.buf.slice(i + 1);
      this.out += this.answer(cmd) + '\r\r>';
    }
  }

  async read() {
    await sleep(10);
    const out = this.out;
    this.out = '';
    return out;
  }

  async close() {}

  answer(c) {
    if (c.startsWith('ST')) return this.stn ? c === 'STI' ? this.stn : 'OK' : '?';
    if (c.startsWith('AT')) {
      if (c.startsWith('ATSH')) this.sh = c.slice(4);
      if (c.startsWith('ATCAF')) this.raw = c.endsWith('0');
      return { ATZ: 'ELM327 v1.5', ATI: 'ELM327 v1.5', ATRV: this.engine ? '14.1V' : '12.4V',
        ATDPN: this.kind === 'can' ? 'A6' : 'A5' }[c] ?? 'OK';
    }
    if (!/^([0-9A-F]{2})+$/.test(c)) return '?';
    const r = c.match(/../g).map(x => parseInt(x, 16));
    if (this.sh !== '7DF') return this.unitAnswer(r);
    const msgs = this.obd(r);
    return msgs.length ? msgs.flatMap(m => this.frames(m)).join('\r') : 'NO DATA';
  }

  frames(m, id = '7E8') {
    if (this.kind === 'kwp') {
      const b = [0x80 | m.length, 0xF1, 0x11, ...m];
      return [toHex([...b, b.reduce((a, x) => a + x, 0) & 255])];
    }
    if (m.length < 8) return [id + toHex(pad([m.length, ...m], 8, 0xAA))];
    const out = [id + toHex([0x10 | m.length >> 8, m.length & 255, ...m.slice(0, 6)])];
    for (let p = 6, i = 1; p < m.length; p += 7, i++) out.push(id + toHex(pad([0x20 | i & 15, ...m.slice(p, p + 7)], 8, 0xAA)));
    return out;
  }

  dtcs(mode, codes) {
    const raw = codes.flatMap(word);
    if (this.kind === 'can') return [[mode, codes.length, ...raw]];
    const out = [];
    for (let i = 0; i < Math.max(raw.length, 1); i += 6) out.push([mode, ...pad(raw.slice(i, i + 6), 6, 0)]);
    return out;
  }

  obd(r) {
    const [mode, pid] = r;
    if (mode === 1) { const d = this.pids()[pid]; return d ? [[0x41, pid, ...d]] : []; }
    if (mode === 2) {
      if (!this.stored.length) return [];
      const d = { 2: word(this.stored[0]), 0x0C: [0x1F, 0x40], 0x0D: [0x5A], 4: [0x90], 5: [0x7B] }[pid];
      return d ? [[0x42, pid, 0, ...d]] : [];
    }
    if (mode === 3) return this.dtcs(0x43, this.stored);
    if (mode === 7) return this.dtcs(0x47, this.pending);
    if (mode === 4) {
      if (this.engine) return [[0x7F, 4, 0x22]];
      this.stored = [];
      this.pending = [];
      this.cleared = true;
      return [[0x44]];
    }
    if (mode === 9 && pid === 2) {
      const v = [...VIN[this.kind]].map(c => c.charCodeAt(0));
      if (this.kind === 'can') return [[0x49, 2, 1, ...v]];
      const long = [0, 0, 0, ...v];
      return [0, 1, 2, 3, 4].map(i => [0x49, 2, i + 1, ...long.slice(i * 4, i * 4 + 4)]);
    }
    return [[0x7F, mode, 0x11]];
  }

  pids() {
    const t = (performance.now() - this.t0) / 1000, on = this.engine, diesel = this.kind === 'kwp', { sin } = Math;
    const speed = on ? Math.max(0, 55 + 45 * sin(t / 12) + 8 * sin(t / 3)) : 0;
    const rpm = on ? 850 + speed * 22 + 60 * sin(t * 2) : 0, load = on ? 20 + 25 * (1 + sin(t / 5)) : 0;
    const p = {
      0x01: [(this.stored.length ? 0x80 : 0) | this.stored.length, ...(diesel ? [0x0F, 0xEB] : [0x07, 0xE5]), this.cleared ? 0xEB : 0],
      0x04: byte(load * 2.55), 0x05: byte(40 + Math.min(90, 60 + t / 3)), 0x0B: byte(30 + load * (diesel ? 1.8 : 1)),
      0x0C: word(rpm * 4), 0x0D: byte(speed), 0x0F: byte(64), 0x10: word(rpm * load / 45), 0x11: byte(load * 2),
    };
    if (!diesel) Object.assign(p, {
      0x06: byte(128 + 6 * sin(t)), 0x07: byte(146), 0x0E: byte(148), 0x14: [...byte(90 + 80 * sin(t * 3)), 0xFF],
      0x2F: byte(140), 0x42: word(on ? 14100 : 12400), 0x46: byte(47),
    });
    for (const base of [0x40, 0x20, 0]) {
      const bits = [0, 0, 0, 0];
      for (const k of Object.keys(p)) { const i = k - base - 1; if (i >= 0 && i < 32) bits[i >> 3] |= 0x80 >> i % 8; }
      if (!base || bits.some(Boolean)) p[base] = bits;
    }
    return p;
  }
}
