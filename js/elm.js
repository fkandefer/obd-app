// Połączenie z adapterem ELM327 i składanie odpowiedzi sterowników.
export class ObdError extends Error {}      // komunikat gotowy dla użytkownika
export class LinkLost extends ObdError {}   // połączenie z adapterem przepadło
export class NoData extends ObdError {}     // auto nie odpowiedziało
export class Negative extends ObdError {
  constructor(code) { super('Sterownik odmówił (kod 0x' + hex(code) + ').'); this.code = code; }
}
export const hex = v => v.toString(16).toUpperCase().padStart(2, '0');
export const sleep = ms => new Promise(r => setTimeout(r, ms));
const bytes = s => s.match(/../g).map(x => parseInt(x, 16));

// Bufor wspólny dla USB i Bluetooth. read(ms) zwraca tekst albo '' po upływie czasu.
export class BufferedLink {
  buf = ''; wake = null; err = null;

  push(bytes) { this.buf += String.fromCharCode(...bytes); this.wake?.(); }
  fail(err) { this.err = err; this.wake?.(); }

  async read(ms) {
    if (!this.buf && !this.err) {
      await new Promise(done => {
        const t = setTimeout(done, ms);
        this.wake = () => { clearTimeout(t); done(); };
      });
      this.wake = null;
    }
    if (!this.buf && this.err) throw this.err;
    const out = this.buf;
    this.buf = '';
    return out;
  }
}

// Port szeregowy (Web Serial): kabel USB albo sparowany zwykły Bluetooth.
export class SerialLink extends BufferedLink {
  constructor(port) { super(); this.port = port; this.closing = false; }

  async open(baudRate) {
    try {
      await this.port.open({ baudRate, bufferSize: 4096 });
    } catch (e) {
      throw new ObdError('Nie mogę otworzyć wtyczki. Sprawdź, czy nie używa jej inna karta lub program. '
        + 'Na Linuxie nadaj dostęp: sudo usermod -aG dialout $USER (Arch: uucp) i zaloguj się ponownie. (' + e.message + ')');
    }
    this.writer = this.port.writable.getWriter();
    this.pump = this.run();
  }

  async run() {
    // Po błędzie transmisji (np. zła prędkość) port daje nowy strumień; po odłączeniu readable === null.
    while (this.port.readable && !this.closing) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          this.push(value);
        }
      } catch (e) {
        this.last = e;
      } finally {
        this.reader.releaseLock();
      }
    }
    if (!this.closing) this.fail(this.last || new Error('odłączono'));
  }

  async write(text) {
    if (this.err) throw this.err;
    await this.writer.write(new TextEncoder().encode(text));
  }

  async close() {
    this.closing = true;
    try { await this.reader?.cancel(); } catch { /* już odłączone */ }
    try { await this.pump; } catch { /* j.w. */ }
    try { this.writer?.releaseLock(); } catch { /* j.w. */ }
    try { await this.port.close(); } catch { /* j.w. */ }
  }
}

export const PROTOCOLS = {
  1: 'J1850 PWM', 2: 'J1850 VPW', 3: 'ISO 9141-2', 4: 'KWP2000 (5 baud)', 5: 'KWP2000 (fast)',
  6: 'CAN 11 bit, 500 kb/s', 7: 'CAN 29 bit, 500 kb/s', 8: 'CAN 11 bit, 250 kb/s', 9: 'CAN 29 bit, 250 kb/s',
};
export const isCan = proto => '6789'.includes(proto);
const NO_CAR = 'Brak łączności z autem. Włącz zapłon i sprawdź, czy wtyczka siedzi do końca.';
const AGAIN = 'Odebrano niepełne lub uszkodzone dane. Spróbuj ponownie.';
const FAILS = [
  [/UNABLETOCONNECT|BUSINIT:(\.\.\.)?ERROR/, NO_CAR],
  [/CANERROR|BUSERROR/, 'Błąd magistrali auta. Sprawdź zapłon i wtyczkę.'],
  [/FBERROR/, 'Błąd adaptera. Odłącz go i podłącz ponownie.'],
  [/BUFFERFULL|DATAERROR|RXERROR|STOPPED/, AGAIN],
];

// Linie z adaptera (nagłówki włączone) -> { sterownik: [bajty, ...] }
export function parseMessages(lines, proto) {
  const out = {}, pending = {};
  const add = (ecu, m) => (out[ecu] ??= []).push(m);
  for (const line of lines) {
    if (!/^[0-9A-F]+$/.test(line)) continue;
    if (!isCan(proto)) {
      if (line.length % 2 || line.length < 10) continue;
      const b = bytes(line);
      add(hex(b[2]), b.slice(3, -1));
      continue;
    }
    const n = '68'.includes(proto) ? 3 : 8, ecu = line.slice(0, n), body = line.slice(n);
    if (body.length < 4 || body.length % 2) continue;
    const b = bytes(body), kind = b[0] >> 4, low = b[0] & 15;
    if (kind === 0) {
      if (b.length - 1 < low) throw new ObdError(AGAIN);
      add(ecu, b.slice(1, 1 + low));
    } else if (kind === 1) {
      if (pending[ecu]) throw new ObdError(AGAIN);
      pending[ecu] = { size: low << 8 | b[1], data: b.slice(2), next: 1 };
    } else if (kind === 2) {
      const p = pending[ecu];
      if (!p || low !== (p.next & 15)) throw new ObdError(AGAIN);
      p.data.push(...b.slice(1));
      p.next++;
      if (p.data.length >= p.size) { add(ecu, p.data.slice(0, p.size)); delete pending[ecu]; }
    }
  }
  if (Object.keys(pending).length) throw new ObdError(AGAIN);
  return out;
}

// Nie wolno wysyłać dwóch komend naraz; pilnuje tego kolejka w session.js.
export class Elm {
  constructor(link) { this.link = link; this.proto = null; this.name = ''; }

  async command(cmd, timeout = 5000) {
    let buf = '';
    try {
      await this.link.write(cmd + '\r');
      const end = performance.now() + timeout;
      while (!buf.includes('>')) {
        const left = end - performance.now();
        if (left <= 0) {
          await this.resync();
          throw new NoData('Adapter nie odpowiedział na czas.');
        }
        buf += await this.link.read(left);
      }
    } catch (e) {
      if (e instanceof ObdError) throw e;
      throw new LinkLost('Utracono połączenie z wtyczką. Podłącz ją i połącz się ponownie.');
    }
    return buf.split('>')[0].replaceAll('\0', '').toUpperCase().split(/[\r\n]+/)
      .map(l => l.replace(/\s/g, '').replace(/^SEARCHING\.*/, '').replace(/^BUSINIT:\.*OK/, ''))
      .filter(l => l && l !== cmd);
  }

  async resync() {
    // Spacja przerywa trwającą komendę, a bezczynny ELM ją ignoruje.
    await this.link.write(' ');
    const end = performance.now() + 400;
    for (let left; (left = end - performance.now()) > 0;) await this.link.read(left);
  }

  async identify() {
    try { return (await this.command('ATI', 1500)).join(''); } catch (e) {
      if (e instanceof NoData) return '';
      throw e;
    }
  }

  async start() {
    await this.command('ATZ');
    for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH1', 'ATCAF1', 'ATSP0']) await this.command(c);
    this.name = (await this.command('ATI')).join(' ');
    const sti = (await this.command('STI')).join('').match(/STN\d+/);
    this.stn = sti ? sti[0] : null;
    await this.findCar();
    const got = (await this.command('ATDPN')).join('');
    this.proto = got.slice(-1);
    if (!PROTOCOLS[this.proto]) throw new ObdError('Nieobsługiwany protokół auta (' + got + ').');
  }

  // Część klonów i starszych aut nie radzi sobie z automatycznym wyborem protokołu.
  async findCar() {
    let first;
    for (const p of ['0', '6', '8', '7', '9', '5', '4', '3', '1', '2']) {
      if (p !== '0') await this.command('ATSP' + p);
      try {
        await this.raw('0100', 20000);
        return;
      } catch (e) {
        if (e instanceof LinkLost) throw e;
        first ??= e;
      }
    }
    throw first;
  }

  async raw(cmd, timeout = 8000) {
    const lines = await this.command(cmd, timeout), all = lines.join('');
    for (const [re, text] of FAILS) if (re.test(all)) throw new ObdError(text);
    if (all.includes('NODATA')) throw new NoData('Auto nie odpowiedziało na zapytanie.');
    if (lines.includes('?')) throw new ObdError('Adapter nie rozumie komendy ' + cmd + ' (słaby klon?).');
    return lines;
  }

  // Zapytanie OBD -> { sterownik: [bajty razem z bajtem trybu] }
  async query(cmd, timeout) {
    const mode = parseInt(cmd.slice(0, 2), 16), good = {};
    let refused = null;
    for (const [ecu, msgs] of Object.entries(parseMessages(await this.raw(cmd, timeout), this.proto))) {
      for (const m of msgs) {
        if (m.length >= 3 && m[0] === 0x7F && m[1] === mode) {
          if (m[2] !== 0x78) refused = m[2];   // 0x78 = "czekaj, odpowiem później"
        } else if (m[0] === mode + 0x40) (good[ecu] ??= []).push(m);
      }
    }
    if (Object.keys(good).length) return good;
    if (refused !== null) throw new Negative(refused);
    throw new NoData('Auto nie odpowiedziało na zapytanie.');
  }

  async voltage() {
    const m = (await this.command('ATRV')).join('').match(/\d+\.\d+/);
    return m ? Number(m[0]) : null;
  }

  close() { return this.link.close(); }
}

// Próbuje typowych prędkości, aż odezwie się adapter.
export async function openSerial(port) {
  for (const baud of [38400, 115200, 9600, 500000]) {
    const link = new SerialLink(port), elm = new Elm(link);
    await link.open(baud);
    try {
      // pierwsza próba może trafić na śmieci w buforze adaptera
      if ((await elm.identify()).includes('ELM') || (await elm.identify()).includes('ELM')) return elm;
    } catch (e) {
      await elm.close();
      throw e;
    }
    await elm.close();
  }
  throw new ObdError('To urządzenie nie odpowiada jak adapter ELM327. Wybrano właściwą wtyczkę?');
}
