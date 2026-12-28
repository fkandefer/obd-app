// Stan połączenia, odczyt w tle, kasowanie z kopią, zapis przejazdów.
import * as obd from './obd.js';
import { brandOf } from './brands.js';
import { Elm, LinkLost, Negative, NoData, ObdError, PROTOCOLS, openSerial, sleep } from './elm.js';
import { SimLink } from './sim.js';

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

  async connect({ port, car }) {
    await this.disconnect();
    const sim = port ? null : new SimLink(car);
    const elm = port ? await openSerial(port) : new Elm(sim);
    try {
      await elm.start();
      const sup = await obd.supported(elm), vin = await obd.readVin(elm), status = await obd.readStatus(elm);
      this.sup = sup;
      this.info = {
        adapter: elm.name, protocol: PROTOCOLS[elm.proto], vin, brand: brandOf(vin), diesel: status ? status.diesel : null, sim: !!sim,
        pids: Object.entries(obd.PIDS).filter(([p]) => sup.has(+p)).map(([p, v]) => ({ id: +p, name: v[0], unit: v[1] })),
      };
    } catch (e) {
      await elm.close();
      throw e;
    }
    Object.assign(this, { elm, sim, error: null, values: {}, volts: null });
    this.wanted = [0x0C, 0x0D, 0x05, 0x04, 0x0B, 0x0F].filter(p => this.sup.has(p));
    this.polling = this.poll(elm);
  }

  async disconnect() {
    const elm = this.elm;
    this.elm = null;               // zatrzymuje poll()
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
      l100: lph !== null && speed > 5 ? lph / speed * 100 : null, trip: this.trip,
    };
  }

  // --- błędy
  codes() { return this.locked(() => this.readAll(this.need())); }

  async readAll(elm) {
    return {
      stored: await obd.readCodes(elm, '03'), pending: await obd.readCodes(elm, '07'), permanent: await obd.readCodes(elm, '0A'),
      status: await obd.readStatus(elm), freeze: await obd.readFreeze(elm),
    };
  }

  clear() {
    return this.locked(async () => {
      const elm = this.need();
      if (await obd.value(elm, 0x0C)) throw new ObdError('Silnik pracuje. Zgaś go, zostaw włączony zapłon i spróbuj ponownie.');
      const before = await this.readAll(elm);
      if (!before.stored) throw new ObdError('Nie udało się odczytać błędów, więc niczego nie kasuję.');
      try {
        await this.store.put('codes', { id: newId(), time: localTime(), sim: !!this.sim, brand: this.info?.brand ?? null, vin: this.info?.vin ?? null, codes: before });
      } catch (e) {
        throw new ObdError('Nie mogę zapisać kopii błędów, więc niczego nie kasuję. (' + (e?.message ?? e) + ')');
      }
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
