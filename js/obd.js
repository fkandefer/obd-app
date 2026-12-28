// Znaczenie danych OBD2: błędy, parametry, VIN, testy emisji.
import { NoData, Negative, hex, isCan } from './elm.js';
import { explain } from './knowledge.js';

const pct = d => d[0] * 100 / 255, trim = d => d[0] * 100 / 128 - 100, temp = d => d[0] - 40, word = d => d[0] * 256 + d[1];
// pid: [nazwa, jednostka, liczba bajtów, przelicznik]
export const PIDS = {
  0x04: ['Obciążenie silnika', '%', 1, pct],
  0x05: ['Temperatura płynu', '°C', 1, temp],
  0x06: ['Korekta paliwa krótka, bank 1', '%', 1, trim],
  0x07: ['Korekta paliwa długa, bank 1', '%', 1, trim],
  0x08: ['Korekta paliwa krótka, bank 2', '%', 1, trim],
  0x09: ['Korekta paliwa długa, bank 2', '%', 1, trim],
  0x0A: ['Ciśnienie paliwa', 'kPa', 1, d => d[0] * 3],
  0x0B: ['Ciśnienie w kolektorze', 'kPa', 1, d => d[0]],
  0x0C: ['Obroty', 'obr/min', 2, d => word(d) / 4],
  0x0D: ['Prędkość', 'km/h', 1, d => d[0]],
  0x0E: ['Wyprzedzenie zapłonu', '°', 1, d => d[0] / 2 - 64],
  0x0F: ['Temperatura powietrza w dolocie', '°C', 1, temp],
  0x10: ['Przepływ powietrza', 'g/s', 2, d => word(d) / 100],
  0x11: ['Przepustnica', '%', 1, pct],
  0x14: ['Sonda lambda B1S1', 'V', 2, d => d[0] / 200],
  0x15: ['Sonda lambda B1S2', 'V', 2, d => d[0] / 200],
  0x1F: ['Czas od uruchomienia', 's', 2, word],
  0x21: ['Dystans z zapaloną kontrolką', 'km', 2, word],
  0x23: ['Ciśnienie na listwie', 'bar', 2, d => word(d) / 10],
  0x2C: ['EGR zadany', '%', 1, pct],
  0x2F: ['Poziom paliwa', '%', 1, pct],
  0x31: ['Dystans od kasowania błędów', 'km', 2, word],
  0x33: ['Ciśnienie atmosferyczne', 'kPa', 1, d => d[0]],
  0x3C: ['Temperatura katalizatora', '°C', 2, d => word(d) / 10 - 40],
  0x42: ['Napięcie sterownika', 'V', 2, d => word(d) / 1000],
  0x46: ['Temperatura na zewnątrz', '°C', 1, temp],
  0x49: ['Pedał gazu', '%', 1, pct],
  0x5C: ['Temperatura oleju', '°C', 1, temp],
  0x5E: ['Zużycie paliwa', 'l/h', 2, d => word(d) / 20],
};
export const SLOW = new Set([0x05, 0x0F, 0x21, 0x2F, 0x31, 0x33, 0x3C, 0x42, 0x46, 0x5C]);
const ENGINE = ['7E8', '18DAF110', '10', '11'], GEARBOX = ['7E9', '18DAF118', '18'];
const ecuName = e => ENGINE.includes(e) ? 'Silnik' : GEARBOX.includes(e) ? 'Skrzynia biegów' : 'Sterownik ' + e;
const main = ans => ans[ENGINE.find(e => ans[e]) ?? Object.keys(ans).sort()[0]];

// null, gdy auto nie odpowiada na zapytanie albo go nie obsługuje; inne błędy lecą dalej
async function ask(elm, cmd) {
  try { return await elm.query(cmd); } catch (e) {
    if (e instanceof NoData || e instanceof Negative) return null;
    throw e;
  }
}

export const codeText = (a, b) => 'PCBU'[a >> 6] + (a >> 4 & 3) + (a & 15).toString(16).toUpperCase() + hex(b);

export function decodeDtcs(m, can) {
  const body = can ? m.slice(2, 2 + (m[1] || 0) * 2) : m.slice(1), out = [];
  for (let i = 0; i + 1 < body.length; i += 2) if (body[i] || body[i + 1]) out.push(codeText(body[i], body[i + 1]));
  return out;
}

// null NIE znaczy "brak błędów", tylko "brak odpowiedzi"
export async function readCodes(elm, mode, family) {
  const ans = await ask(elm, mode);
  if (!ans) return null;
  const found = new Map();
  for (const [ecu, msgs] of Object.entries(ans)) for (const m of msgs) for (const code of decodeDtcs(m, isCan(elm.proto)))
    found.set(ecu + code, { code, ecu: ecuName(ecu), ...explain(code, family) });
  return [...found.values()];
}

async function readPid(elm, pid) {
  const ans = await ask(elm, '01' + hex(pid));
  if (!ans) return null;
  const fit = {};
  for (const [e, ms] of Object.entries(ans)) { const ok = ms.filter(m => m[1] === pid); if (ok.length) fit[e] = ok; }
  return Object.keys(fit).length ? main(fit)[0].slice(2) : null;
}

const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;
export async function value(elm, pid) {
  const d = await readPid(elm, pid), [, , n, fn] = PIDS[pid];
  return d && d.length >= n ? round(fn(d), 2) : null;
}

export async function supported(elm) {
  const found = new Set();
  for (let base = 0; base < 0xE0; base += 0x20) {
    const ans = await ask(elm, '01' + hex(base));
    if (!ans) break;
    for (const ms of Object.values(ans)) for (const m of ms) {
      if (m.length >= 6 && m[1] === base)
        for (let i = 0; i < 32; i++) if (m[2 + (i >> 3)] >> (7 - i % 8) & 1) found.add(base + i + 1);
    }
    if (!found.has(base + 0x20)) break;
  }
  return found;
}

export async function readVin(elm) {
  const ans = await ask(elm, '0902');
  if (!ans) return null;
  const vin = main(ans).filter(m => m.length > 3 && m[1] === 2).sort((a, b) => a[2] - b[2])
    .flatMap(m => m.slice(3)).map(c => String.fromCharCode(c)).join('').replace(/[^A-Za-z0-9]/g, '');
  return vin.length >= 17 ? vin.slice(-17) : null;
}

const COMMON = ['Wypadanie zapłonów', 'Układ paliwowy', 'Podzespoły'];
const SPARK = ['Katalizator', 'Grzanie katalizatora', 'Odparowanie paliwa (EVAP)', 'Powietrze wtórne', null,
  'Sonda lambda', 'Grzałka sondy lambda', 'EGR / zmienne fazy'];
const DIESEL = ['Katalizator NMHC', 'NOx / SCR', null, 'Doładowanie', null, 'Czujnik spalin', 'Filtr DPF', 'EGR / zmienne fazy'];

export async function readStatus(elm) {
  const d = await readPid(elm, 0x01);
  if (!d || d.length < 4) return null;
  const diesel = !!(d[1] & 8), tests = [];
  COMMON.forEach((name, i) => { if (d[1] >> i & 1) tests.push({ name, ready: !(d[1] >> (i + 4) & 1) }); });
  (diesel ? DIESEL : SPARK).forEach((name, i) => { if (name && d[2] >> i & 1) tests.push({ name, ready: !(d[3] >> i & 1) }); });
  return { mil: !!(d[0] & 0x80), count: d[0] & 0x7F, diesel, tests };
}

// Warunki z chwili wystąpienia błędu
export async function readFreeze(elm) {
  const ans = await ask(elm, '020200');
  if (!ans) return null;
  const m = main(ans)[0];
  if (m.length < 5 || !(m[3] || m[4])) return null;
  const values = [];
  for (const pid of [0x0C, 0x0D, 0x04, 0x05, 0x0F, 0x0B, 0x06, 0x07]) {
    const got = await ask(elm, '02' + hex(pid) + '00');
    if (!got) continue;
    const v = main(got)[0], [name, unit, n, fn] = PIDS[pid];
    if (v.length >= 3 + n && v[1] === pid) values.push({ name, unit, value: round(fn(v.slice(3)), 1) });
  }
  return { code: codeText(m[3], m[4]), values };
}

// l/h ze sterownika albo szacunek z przepływu powietrza. W dieslu z przepływu się nie da.
export function fuelRate(vals, fuel) {
  if (vals[0x5E] != null) return { lph: vals[0x5E], estimated: false };
  if (fuel === 'benzyna' && vals[0x10] != null) return { lph: vals[0x10] * 3600 / (14.7 * 745), estimated: true };
  return { lph: null, estimated: false };
}

// Liczniki wypadania zapłonów na cylinder (tryb 06, tylko CAN): [{ cylinder, count }]
export async function readMisfires(elm) {
  if (!isCan(elm.proto)) return null;
  const out = [];
  for (let c = 1; c <= 8; c++) {
    const ans = await ask(elm, '06' + hex(0xA1 + c));
    if (!ans) { if (c === 1) return null; break; }
    // rekordy po 9 bajtów: monitor, test, skala, wartość, minimum, maksimum; test 0C = bieżący cykl jazdy
    const m = main(ans).flatMap(x => x.slice(1));
    for (let i = 0; i + 8 < m.length; i += 9) if (m[i] === 0xA1 + c && m[i + 1] === 0x0C && m[i + 2] === 0x24) out.push({ cylinder: c, count: m[i + 3] << 8 | m[i + 4] });
  }
  return out.length ? out : null;
}
