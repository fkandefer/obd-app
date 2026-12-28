// Rozmowa z pojedynczymi sterownikami (UDS, KWP2000 na CAN, starszy GM). Tylko odczyt i kasowanie błędów.
// Kolejność komend i zabezpieczenia opracowane na podstawie Caruspex (MIT).
import { LinkLost, Negative, NoData, ObdError, hex, parseMessages, sleep } from './elm.js';
import { codeText } from './obd.js';
import { explain, failureType } from './knowledge.js';

const REFUSALS = {
  0x11: 'nie zna tej usługi', 0x12: 'nie zna tej funkcji', 0x13: 'zły format zapytania', 0x22: 'warunki niespełnione (zapłon, silnik, prędkość?)',
  0x31: 'nie ma takiej danej', 0x33: 'dostęp zablokowany', 0x7E: 'niedostępne w tej sesji', 0x7F: 'niedostępne w tej sesji',
};
export const refusal = code => `Sterownik odmówił: ${REFUSALS[code] ?? 'kod'} (0x${hex(code)}).`;
const BUSY = 10000;
const LOST = 'Odpowiedź sterownika dotarła niecała. Spróbuj ponownie.';
const pad8 = b => [...b, 0, 0, 0, 0, 0, 0, 0].slice(0, 8).map(hex).join('');
const toBytes = s => s.match(/../g).map(x => parseInt(x, 16));

export class Units {
  constructor(elm) { this.elm = elm; this.unit = null; }

  async ok(cmd) {
    try { return (await this.elm.command(cmd, 2000)).some(l => l.includes('OK')); } catch (e) {
      if (e instanceof LinkLost) throw e;
      return false;
    }
  }

  async select(u) {
    const { ok } = this, at = c => ok.call(this, c);
    this.unit = u;
    let good;
    if (u.mode === 'ext') good = await at('ATSH' + u.req) && await at('ATCRA' + u.resp) && await at('ATCAF0');
    else if (u.mode === '29') good = await at('ATCP' + u.req.slice(0, 2)) && await at('ATSH' + u.req.slice(2)) && await at('ATCRA' + u.resp);
    else good = await at('ATSH' + u.req) && await at('ATCRA' + u.resp);
    if (!good) throw new ObdError('Wtyczka nie potrafi zaadresować sterownika (ATSH/ATCRA). Tak bywa w tanich klonach.');
    // Bez tego wtyczka zgaduje adres "+8" i gubi długie odpowiedzi wielu marek.
    if (u.mode !== 'ext' && await at('ATFCSH' + u.req) && await at('ATFCSD300000')) await at('ATFCSM1');
  }

  // Powrót do zwykłych zapytań OBD. Zawsze po rozmowie ze sterownikiem.
  async restore(wide) {
    this.unit = null;
    await this.ok('ATCAF1');
    await this.ok('ATFCSM0');
    if (wide) { await this.ok('ATCP18'); await this.ok('ATSHDB33F1'); } else await this.ok('ATSH7DF');
    if (!await this.ok('ATCRA')) await this.ok('ATAR');
  }

  async payloads(bytes, timeout) {
    if (this.unit.mode === 'ext') return this.extended(bytes, timeout);
    const got = parseMessages(await this.elm.raw(bytes.map(hex).join(''), timeout), this.elm.proto);
    return got[this.unit.resp] ?? [];
  }

  // BMW: pierwszy bajt ramki to adres, więc ramki składamy sami.
  async extended(bytes, timeout) {
    const target = parseInt(this.unit.resp.slice(1), 16), out = [];
    const frames = async (data, ms) => (await this.elm.raw(pad8(data), ms))
      .filter(l => /^[0-9A-F]+$/.test(l) && l.startsWith(this.unit.resp) && l.length % 2).map(l => toBytes(l.slice(3))).filter(b => b[0] === 0xF1);
    let long = null;
    const take = list => {
      for (const b of list) {
        const kind = b[1] >> 4;
        if (kind === 0) out.push(b.slice(2, 2 + b[1]));
        else if (kind === 1) long = { size: (b[1] & 15) << 8 | b[2], data: b.slice(3), next: 1 };
        else if (kind === 2 && long) {
          if ((b[1] & 15) !== (long.next & 15)) throw new ObdError(LOST);
          long.data.push(...b.slice(2));
          long.next++;
        }
      }
    };
    take(await frames([target, bytes.length, ...bytes], timeout));
    if (long) {
      if (long.data.length < long.size) take(await frames([target, 0x30, 0, 0], timeout));
      if (long.data.length < long.size) throw new ObdError(LOST);
      out.push(long.data.slice(0, long.size));
    }
    return out;
  }

  // Odpowiedź bez bajtu usługi. Czeka, gdy sterownik mówi "pracuję nad tym".
  async request(bytes, timeout = 2000) {
    const end = performance.now() + BUSY;
    for (;;) {
      const msgs = (await this.payloads(bytes, timeout)).filter(m => m.length);
      const good = msgs.find(m => m[0] === bytes[0] + 0x40);
      if (good) return good.slice(1);
      const no = msgs.findLast(m => m[0] === 0x7F && m[1] === bytes[0]);
      if (!no) throw new NoData('Sterownik nie odpowiedział.');
      if (no[2] !== 0x78 && no[2] !== 0x21) throw new Negative(no[2]);
      if (performance.now() > end) throw new ObdError('Sterownik jest ciągle zajęty.');
      await sleep(50);
    }
  }

  // Odpowiedź, odmowa (Negative) albo null, gdy cisza
  async attempt(bytes, timeout) {
    try { return await this.request(bytes, timeout); } catch (e) {
      if (e instanceof Negative) return e;
      if (e instanceof NoData) return null;
      throw e;
    }
  }

  async present() {
    return await this.attempt([0x3E, 0x00], 1000) !== null || await this.attempt([0x22, 0xF1, 0x87], 1000) !== null;
  }

  async text(...id) {
    const r = await this.attempt([0x22, ...id], 1500);
    if (!r || r instanceof Negative || r[0] !== id[0] || r[1] !== id[1]) return '';
    return r.slice(2).filter(c => c >= 32 && c < 127).map(c => String.fromCharCode(c)).join('').trim();
  }

  // { via, codes }; rzuca wyjątek, gdy listy nie da się odczytać (to nie znaczy: brak błędów)
  async readCodes(family) {
    const uds = await this.attempt([0x19, 0x02, 0x0D]);
    if (uds && !(uds instanceof Negative) && uds[0] === 2) {
      const codes = [];
      for (let i = 2; i + 3 < uds.length; i += 4) {
        const [a, b, type, status] = uds.slice(i, i + 4);
        // Część sterowników ignoruje filtr i zwraca też kody, których nigdy nie było.
        if ((a || b || type) && status & 0x0D) codes.push(this.entry(a, b, type, status & 1 ? 'aktywny' : status & 8 ? 'zapisany' : 'oczekujący', family));
      }
      return { via: 'uds', codes };
    }
    for (const kind of [0x00, 0x02]) {
      const kwp = await this.attempt([0x18, kind, 0xFF, 0x00]);
      if (!kwp || kwp instanceof Negative) continue;
      const codes = [];
      for (let i = 1; i + 2 < kwp.length; i += 3) if (kwp[i] || kwp[i + 1]) codes.push(this.entry(kwp[i], kwp[i + 1], 0, 'zapisany', family));
      if (codes.length < kwp[0]) throw new ObdError(LOST);
      return { via: 'kwp', codes };
    }
    // Starsza Toyota: liczba błędów i same kody
    const old = family === 'TOYOTA' ? await this.attempt([0x13]) : null;
    if (old && !(old instanceof Negative) && old.length === 1 + 2 * old[0]) {
      const codes = [];
      for (let i = 1; i < old.length; i += 2) codes.push(this.entry(old[i], old[i + 1], 0, 'zapisany', family));
      return { via: 'toyota', codes };
    }
    if (this.unit.mode === '11' && ['OPEL', 'SAAB', 'GM'].includes(family)) {
      const gm = await this.gmList(family);
      if (gm) return { via: 'gm', codes: gm };
    }
    throw new ObdError(uds instanceof Negative ? refusal(uds.code) : 'Sterownik nie podał listy błędów.');
  }

  entry(a, b, type, state, family) {
    // BMW ma własną numerację, a nie kody P/C/B/U.
    if (this.unit.mode === 'ext') return { code: hex(a) + hex(b) + hex(type), text: 'Kod BMW: szukaj opisu dla swojego modelu', sev: null, state };
    const code = codeText(a, b), detail = failureType(type);
    return { code, ...explain(code, family), state, ...(detail && { detail }) };
  }

  // Starszy GM: każdy błąd to osobna ramka na innym adresie, pusty kod kończy listę.
  async gmList(family) {
    const id = parseInt(this.unit.resp, 16), list = 0x500 | id & 0xFF, open = 0x7FF & ~(id ^ list), h = v => v.toString(16).toUpperCase().padStart(3, '0');
    try {
      if (!(await this.ok('ATCAF0') && await this.ok('ATCF' + h(list & open)) && await this.ok('ATCM' + h(open)))) return null;
      await this.ok('ATAT0');
      await this.ok('ATST7D');
      let lines;
      try { lines = await this.elm.raw(pad8([3, 0xA9, 0x81, 0x12]), 10000); } catch (e) {
        if (e instanceof NoData) return null;
        throw e;
      }
      const codes = [];
      for (const l of lines) {
        if (!l.startsWith(h(list)) || l.length < 11) continue;
        const [tag, a, b, type] = toBytes(l.slice(3, 11));
        if (tag !== 0x81) continue;
        if (!a && !b) return codes;
        codes.push(this.entry(a, b, type, 'zapisany', family));
      }
      if (codes.length) throw new ObdError(LOST);
      return null;
    } finally {
      await this.ok('ATAT1');
      await this.ok('ATST32');
      await this.ok('ATCAF1');
      if (!await this.ok('ATCRA')) await this.ok('ATAR');
      await this.ok('ATCRA' + this.unit.resp);
    }
  }

  static canClear(via) { return via === 'uds' || via === 'kwp'; }

  async clear(via) {
    if (!Units.canClear(via)) throw new ObdError('W tym sterowniku apka umie tylko odczytać błędy.');
    await this.request(via === 'uds' ? [0x14, 0xFF, 0xFF, 0xFF] : [0x14, 0xFF, 0x00], 6000);
  }
}

// Konsola przepuszcza wyłącznie usługi, które czytają.
const READING = new Set([0x01, 0x02, 0x03, 0x05, 0x06, 0x07, 0x09, 0x0A, 0x13, 0x18, 0x19, 0x1A, 0x21, 0x22, 0x3E]);
export function checkRequest(text) {
  const s = text.replace(/\s/g, '').toUpperCase();
  if (!/^([0-9A-F]{2}){1,7}$/.test(s)) throw new ObdError('Wpisz od 1 do 7 bajtów szesnastkowo, np. 22 F1 90.');
  const b = toBytes(s);
  if (!READING.has(b[0])) throw new ObdError('Konsola wysyła tylko zapytania odczytujące. Usługa 0x' + hex(b[0]) + ' jest zablokowana.');
  // Według Caruspex odczyt tych danych zawiesił sterownik w jednym z aut.
  for (let i = 1; b[0] === 0x22 && i + 1 < b.length; i += 2) if (b[i] === 0xEE && (b[i + 1] === 0x13 || b[i + 1] === 0x14)) throw new ObdError('To zapytanie jest zablokowane, bo potrafi zawiesić sterownik.');
  return b;
}
