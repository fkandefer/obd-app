// Stan połączenia, odczyt w tle, kasowanie z kopią, zapis przejazdów.
import * as obd from './obd.js';
import { brandOf } from './brands.js';
import { Elm, LinkLost, Negative, NoData, ObdError, PROTOCOLS, openSerial, sleep } from './elm.js';
import { SimLink } from './sim.js';
import { BleLink } from './ble.js';
import { FAMILIES, familyOf, unitList } from './knowledge.js';
import { Units, checkRequest, refusal } from './units.js';

const BUSES = { hs: 'Główna sieć (piny 6 i 14)', ms: 'Druga sieć (piny 3 i 11, 125 kb/s, Ford)', sw: 'Jednoprzewodowa (pin 1, Opel i GM)' };
// Które układy OBDLink mają dodatkowe sieci (za dokumentacją STN w Caruspex)
const MS = /^STN(115[012]|1170|2120|225[56]|223[012])$/, SW = /^STN(115[012]|1170|2120|225[56])$/;

const two = (v, n = 2) => String(v).padStart(n, '0');
export function localTime(d = new Date()) {
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}
const newId = () => localTime().replace(' ', '_').replaceAll(':', '-') + '-' + two(Date.now() % 1000, 3);

export class Session {
  constructor(store) {
    this.store = store;
    this.elm = this.sim = this.info = this.trip = this.error = this.volts = null;
    this.values = {};
    this.wanted = [];
    this.fuel = 'auto';
    this.family = null;
    this.units = null;          // wynik skanu całego auta
    this.last = null;           // ostatni odczyt silnika
    this.scan = null;           // { done, total, name } w trakcie skanu
    this.track = {};            // historia do wykresów: pid -> [[czas, wartość]]
    this.queue = Promise.resolve();
  }

  // Jedna rozmowa z adapterem naraz.
  locked(fn) {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => {});
    return run;
  }

  need() {
    if (!this.elm) throw new ObdError('Brak połączenia z autem.');
    return this.elm;
  }

  async connect({ port, ble, car, link }) {
    await this.disconnect();
    const sim = port || ble || link ? null : new SimLink(car);
    let elm;
    if (port) elm = await openSerial(port);
    else if (ble) {
      const link = new BleLink(ble);
      await link.open();
      elm = new Elm(link);
    } else elm = new Elm(link ?? sim);
    try {
      await elm.start();
      const sup = await obd.supported(elm), vin = await obd.readVin(elm), status = await obd.readStatus(elm);
      this.sup = sup;
      this.info = {
        adapter: elm.name, protocol: PROTOCOLS[elm.proto], vin, brand: brandOf(vin), diesel: status ? status.diesel : null, sim: !!sim,
        can: '6789'.includes(elm.proto), wide: '79'.includes(elm.proto),
        buses: ['hs', ...(MS.test(elm.stn) ? ['ms'] : []), ...(SW.test(elm.stn) ? ['sw'] : [])].map(id => ({ id, name: BUSES[id] })),
        pids: Object.entries(obd.PIDS).filter(([p]) => sup.has(+p)).map(([p, v]) => ({ id: +p, name: v[0], unit: v[1] })),
      };
    } catch (e) {
      await elm.close();
      throw e;
    }
    Object.assign(this, { elm, sim, error: null, values: {}, volts: null, units: null, last: null, track: {}, family: familyOf(this.info.brand) });
    this.wanted = [0x0C, 0x0D, 0x05, 0x04, 0x0B, 0x0F].filter(p => this.sup.has(p));
    this.polling = this.poll(elm);
  }

  async disconnect() {
    const elm = this.elm;
    this.elm = null;               // zatrzymuje poll() i skan
    await this.polling;
    this.polling = null;
    await this.tripStop();
    await this.queue;
    await elm?.close();
    Object.assign(this, { sim: null, info: null, values: {}, error: null });
  }

  fuelKind() {
    if (this.fuel !== 'auto') return this.fuel;
    const d = this.info?.diesel;
    return d == null ? null : d ? 'diesel' : 'benzyna';
  }

  async poll(elm) {
    let last = null;
    for (let cycle = 0; this.elm === elm;) {
      try {
        const extra = [0x0D, this.sup.has(0x5E) ? 0x5E : 0x10].filter(p => this.sup.has(p));
        const pids = [...new Set([...this.wanted, ...extra])], fresh = {};
        for (const pid of pids) {
          if (this.elm !== elm) return;
          fresh[pid] = obd.SLOW.has(pid) && cycle % 10 && pid in this.values
            ? this.values[pid] : await this.locked(() => obd.value(elm, pid));
        }
        if (cycle % 10 === 0) this.volts = await this.locked(() => elm.voltage());
        if (this.elm !== elm) return;
        this.values = fresh;
        for (const p of this.wanted) if (fresh[p] != null) {
          const t = this.track[p] ??= [];
          t.push([performance.now(), fresh[p]]);
          while (t.length > 2 && t[0][0] < performance.now() - 120000) t.shift();
        }
        this.error = pids.length && pids.every(p => fresh[p] == null) ? 'Auto nie odpowiada. Sprawdź zapłon.' : null;
        const now = performance.now();
        await this.tripRow(fresh, last === null ? 0 : (now - last) / 1000);
        last = now;
        cycle++;
        // Prawdziwy adapter sam narzuca tempo; bez timera nagrywanie działa też w karcie w tle.
        if (this.sim || !pids.length) await sleep(100);
      } catch (e) {
        if (e instanceof LinkLost) {
          if (this.elm === elm) Object.assign(this, { elm: null, sim: null, info: null, values: {} });
          this.error = e.message;
          await this.tripStop();
          await elm.close();
          return;
        }
        this.error = e.message;
        last = null;
        await sleep(1000);
      }
    }
  }

  state() {
    const { lph, estimated } = obd.fuelRate(this.values, this.fuelKind()), speed = this.values[0x0D];
    return {
      connected: !!this.elm, info: this.info, error: this.error, volts: this.volts, values: this.values, wanted: this.wanted,
      fuel: this.fuel, engine: this.sim ? this.sim.engine : null, lph, estimated,
      l100: lph !== null && speed > 5 ? lph / speed * 100 : null, trip: this.trip, scan: this.scan, units: this.units, family: this.family,
    };
  }

  // --- błędy
  codes() { return this.locked(() => this.readAll(this.need())); }

  async readAll(elm) {
    const f = this.family;
    return this.last = {
      stored: await obd.readCodes(elm, '03', f), pending: await obd.readCodes(elm, '07', f), permanent: await obd.readCodes(elm, '0A', f),
      status: await obd.readStatus(elm), freeze: await obd.readFreeze(elm), misfires: await obd.readMisfires(elm),
    };
  }

  async engineOff(elm) {
    if (await obd.value(elm, 0x0C)) throw new ObdError('Silnik pracuje. Zgaś go, zostaw włączony zapłon i spróbuj ponownie.');
  }

  async backup(unit, codes) {
    try {
      await this.store.put('codes', { id: newId(), time: localTime(), sim: !!this.sim, brand: this.info?.brand ?? null, vin: this.info?.vin ?? null, unit, codes });
    } catch (e) {
      throw new ObdError('Nie mogę zapisać kopii błędów, więc niczego nie kasuję. (' + (e?.message ?? e) + ')');
    }
  }

  clear() {
    return this.locked(async () => {
      const elm = this.need();
      await this.engineOff(elm);
      const before = await this.readAll(elm);
      if (!before.stored) throw new ObdError('Nie udało się odczytać błędów, więc niczego nie kasuję.');
      await this.backup(null, before);
      try {
        await elm.query('04', 10000);
      } catch (e) {
        if (e instanceof Negative) throw new ObdError(e.code === 0x22
          ? 'Sterownik odmówił: warunki niespełnione. Zapłon włączony, silnik zgaszony?' : 'Sterownik odmówił skasowania. ' + e.message);
        if (e instanceof NoData) throw new ObdError('Sterownik nie potwierdził kasowania. Odczytaj błędy ponownie i sprawdź.');
        throw e;
      }
      if (!this.sim) await sleep(1000);
      try {
        return await this.readAll(elm);
      } catch (e) {
        throw new ObdError('Sterownik potwierdził kasowanie, ale nie udało się sprawdzić wyniku. Odczytaj błędy ponownie. (' + e.message + ')');
      }
    });
  }

  // --- całe auto
  // Wykonuje fn na wybranej sieci, a potem zawsze przywraca zwykłe OBD.
  withUnits(bus, fn) {
    return this.locked(async () => {
      const elm = this.need(), wide = this.info.wide, units = new Units(elm);
      if (!this.info.can) throw new ObdError('To auto nie używa sieci CAN, więc przez tę wtyczkę dostępny jest tylko silnik.');
      const preset = { ms: wide ? 54 : 53, sw: wide ? 64 : 63 }[bus];
      try {
        if (preset && !await units.ok('STP' + preset)) throw new ObdError('Wtyczka nie przełączyła się na tę sieć.');
        return await fn(units, elm);
      } finally {
        if (preset) await units.ok('STP' + { 6: 33, 7: 34, 8: 35, 9: 36 }[elm.proto]);
        await units.restore(wide);
      }
    });
  }

  async scanCar({ bus = 'hs', full = false } = {}) {
    const family = this.family, found = [];
    this.need();
    if (this.scan) return;
    this.scan = { done: 0, total: 0, name: '' };
    try {
      await this.withUnits(bus, async (units, elm) => {
        const list = unitList(family, this.info.wide, full);
        this.scan.total = list.length;
        let bad = 0;
        for (const u of list) {
          if (this.elm !== elm || this.scan.cancel) break;
          this.scan.name = u.name;
          await units.select(u);
          let here = false;
          try { here = await units.present(); bad = 0; } catch (e) {
            if (e instanceof LinkLost || ++bad >= 3) throw e;   // pojedyncza zgubiona ramka nie kończy skanu
          }
          if (here) {
            const item = { ...u, bus, codes: null, note: '', part: await units.text(0xF1, 0x87), system: await units.text(0xF1, 0x97) };
            try { Object.assign(item, await units.readCodes(family)); } catch (e) {
              if (e instanceof LinkLost) throw e;
              item.note = e.message;
            }
            found.push(item);
          }
          this.scan.done++;
        }
      });
      this.units = found;
      return { units: found, partial: !!this.scan.cancel };
    } finally {
      this.scan = null;
    }
  }

  clearUnit(item) {
    return this.withUnits(item.bus, async (units, elm) => {
      if (item.bus === 'hs') await this.engineOff(elm);
      else if (this.values[0x0C]) throw new ObdError('Silnik pracuje. Zgaś go, zostaw włączony zapłon i spróbuj ponownie.');
      await units.select(item);
      const before = await units.readCodes(this.family);
      if (!Units.canClear(before.via)) throw new ObdError('W tym sterowniku apka umie tylko odczytać błędy.');
      await this.backup(item.name, { stored: before.codes });
      try { await units.clear(before.via); } catch (e) {
        throw e instanceof Negative ? new ObdError(refusal(e.code)) : e;
      }
      if (!this.sim) await sleep(1000);
      Object.assign(item, await units.readCodes(this.family));
      return item;
    });
  }

  // Konsola tylko do odczytu; adres pusty = zwykłe zapytanie OBD
  ask(address, text) {
    const bytes = checkRequest(text), req = address.trim().toUpperCase();
    if (!req) return this.locked(async () => this.need().raw(bytes.map(b => b.toString(16).toUpperCase().padStart(2, '0')).join('')));
    if (!/^[0-7][0-9A-F]{2}$/.test(req) || req === '7DF' || /^7E[89A-F]$/.test(req)) throw new ObdError('Adres sterownika to trzy znaki, np. 7E0.');
    const known = unitList(this.family, false, false).find(u => u.req === req && u.mode === '11'), n = parseInt(req, 16);
    const resp = known?.resp ?? (n + (n >= 0x241 && n <= 0x25F ? 0x400 : 8)).toString(16).toUpperCase().padStart(3, '0');
    return this.withUnits('hs', async units => {
      await units.select({ req, resp, mode: '11' });
      try {
        const r = await units.request(bytes);
        return [[bytes[0] + 0x40, ...r].map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' '), r.map(c => c >= 32 && c < 127 ? String.fromCharCode(c) : '.').join('')];
      } catch (e) {
        throw e instanceof Negative ? new ObdError(refusal(e.code)) : e;
      }
    });
  }

  // Co potrafi wtyczka: wiele klonów podaje wysoką wersję, a nie zna komend.
  testAdapter() {
    return this.locked(async () => {
      const elm = this.need(), u = new Units(elm), can = this.info.can;
      const out = [{ name: 'Błędy silnika i podgląd na żywo', ok: true }];
      if (can) {
        const wide = this.info.wide;
        try {
          out.push({ name: 'Wybór sterownika (całe auto)', ok: await u.ok(wide ? 'ATSHDA10F1' : 'ATSH7E0') && await u.ok(wide ? 'ATCRA18DAF110' : 'ATCRA7E8') });
          out.push({ name: 'Długie odpowiedzi innych marek', ok: await u.ok(wide ? 'ATFCSH18DA10F1' : 'ATFCSH7E0') && await u.ok('ATFCSD300000') && await u.ok('ATFCSM1') });
          out.push({ name: 'Surowe ramki (BMW, starszy Opel)', ok: await u.ok('ATCAF0') });
        } finally { await u.restore(wide); }
      }
      out.push({ name: 'Dodatkowe sieci CAN (piny 3/11 lub 1)', ok: this.info.buses.length > 1 });
      const t0 = performance.now();
      for (let i = 0; i < 5; i++) await obd.value(elm, 0x0C);
      return { checks: out, rate: 5000 / (performance.now() - t0), adapter: [elm.name, elm.stn].filter(Boolean).join(', ') };
    });
  }

  // Raport tekstowy dla mechanika
  report() {
    const i = this.info, l = this.last, line = c => `  ${c.code}  ${c.text}${c.detail ? ' (' + c.detail + ')' : ''}${c.state ? ' [' + c.state + ']' : ''}`;
    const list = (name, codes) => [name + ':', ...(codes ? codes.length ? codes.map(line) : ['  brak błędów'] : ['  brak odpowiedzi'])];
    const out = ['Raport diagnostyczny, ' + localTime() + (i?.sim ? ' (SYMULATOR)' : ''), `Auto: ${i?.brand ?? FAMILIES[this.family] ?? 'nierozpoznane'}, VIN: ${i?.vin ?? 'brak'}`, 'Protokół: ' + (i?.protocol ?? '-'), ''];
    if (l) {
      out.push(...list('Silnik, zapisane', l.stored), ...list('Silnik, oczekujące', l.pending));
      if (l.freeze) out.push(`Warunki przy ${l.freeze.code}: ` + l.freeze.values.map(v => `${v.name} ${v.value} ${v.unit}`).join(', '));
      if (l.status) out.push('Kontrolka silnika: ' + (l.status.mil ? 'świeci' : 'zgaszona'), 'Testy emisji niezakończone: ' + (l.status.tests.filter(t => !t.ready).map(t => t.name).join(', ') || 'brak'));
    } else out.push('Błędy silnika: nie odczytano');
    if (this.units) for (const u of this.units) out.push('', ...(u.codes ? list(`${u.name} (${u.req})`, u.codes) : [`${u.name} (${u.req}): ${u.note}`]));
    else out.push('', 'Pozostałe sterowniki: nie skanowano');
    return out.join('\n') + '\n';
  }

  // --- przejazdy
  async tripStart() {
    this.need();
    if (this.trip) return;
    const pids = this.info.pids.map(p => p.id).filter(p => this.wanted.includes(p) || p === 0x0D), id = newId();
    const head = ['czas', ...pids.map(p => `${obd.PIDS[p][0]} [${obd.PIDS[p][1]}]`), 'l/h', 'km', 'litry'].join(';') + '\r\n';
    const trip = { id, time: localTime(), sim: !!this.sim, pids, km: 0, litres: null, seconds: 0, text: head, saved: performance.now() };
    await this.saveTrip(trip);
    this.trip = trip;
  }

  async saveTrip(t) {
    const text = t.text;
    t.text = '';
    t.saved = performance.now();
    try {
      if (text) await this.store.addRows(t.id, text);
      await this.store.put('trips', { id: t.id, time: t.time, sim: t.sim, km: t.km, litres: t.litres, seconds: t.seconds });
    } catch (e) {
      throw new ObdError('Nie mogę zapisać przejazdu w przeglądarce. (' + (e?.message ?? e) + ')');
    }
  }

  async tripRow(vals, dt) {
    const t = this.trip;
    if (!t) return;
    const { lph } = obd.fuelRate(vals, this.fuelKind()), step = Math.min(dt, 5);
    t.seconds += step;
    t.km += (vals[0x0D] ?? 0) * step / 3600;
    if (lph !== null) t.litres = (t.litres ?? 0) + lph * step / 3600;
    const num = (v, n = 2) => v == null ? '' : String(+v.toFixed(n)).replace('.', ',');
    t.text += [localTime(), ...t.pids.map(p => num(vals[p])), num(lph), num(t.km, 3), num(t.litres, 4)].join(';') + '\r\n';
    if (performance.now() - t.saved > 5000) await this.saveTrip(t);
  }

  async tripStop() {
    const t = this.trip;
    this.trip = null;
    if (t) try { await this.saveTrip(t); } catch (e) { this.error = e.message; }
  }
}
