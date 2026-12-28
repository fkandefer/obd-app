// Opisy, waga i porady do kodów oraz listy sterowników marek. Dane w data/ pochodzą z Caruspex (MIT).
import { CODES, describe } from './dtc.js';

let dtc = { codes: {}, details: [], types: {} }, brandCodes = {}, units = {};

export async function loadKnowledge(read = async name => (await fetch(`data/${name}.json`)).json()) {
  [dtc, brandCodes, units] = await Promise.all([read('dtc'), read('brand-dtc'), read('units')]);
}

export const FAMILIES = {
  VAG: 'VW, Audi, Seat, Skoda', BMW: 'BMW, Mini', MERCEDES: 'Mercedes, Smart', FORD: 'Ford', OPEL: 'Opel', PSA: 'Peugeot, Citroën, DS',
  RENAULT: 'Renault, Dacia', FIAT: 'Fiat, Alfa Romeo, Lancia', TOYOTA: 'Toyota, Lexus', HONDA: 'Honda', NISSAN: 'Nissan', MAZDA: 'Mazda',
  HYUNDAI: 'Hyundai, Kia', VOLVO: 'Volvo', SUBARU: 'Subaru', MITSUBISHI: 'Mitsubishi', SUZUKI: 'Suzuki', PORSCHE: 'Porsche',
  JLR: 'Jaguar, Land Rover', GM: 'Chevrolet, GM', SAAB: 'Saab', CHRYSLER: 'Chrysler, Jeep, Dodge', MG: 'MG', TESLA: 'Tesla',
};
export function familyOf(brand) {
  if (!brand) return null;
  if (brand === 'Volkswagen') return 'VAG';
  const first = brand.split(/[ /-]/)[0];
  return Object.keys(FAMILIES).find(f => FAMILIES[f].split(', ').some(n => n.split(/[ -]/)[0] === first)) ?? null;
}

const row = (code, family) => dtc.codes[code] ?? brandCodes[family]?.[code];
// Waga: 0 informacja ... 4 nie jechać; null = nie wiemy
export function explain(code, family) {
  const r = row(code, family);
  return { text: CODES[code] ?? r?.[0] ?? describe(code), sev: r ? r[1] : null };
}
export function helpFor(code, family) {
  const d = dtc.details[row(code, family)?.[2] ?? -1];
  return d ? { advice: d[0], causes: d[1], checks: d[2] } : null;
}
export const failureType = t => t ? dtc.types[t.toString(16).toUpperCase().padStart(2, '0')] ?? '' : '';

const unit = (kind, req, resp, mode, name) => ({ kind, req, resp, mode, name });
const h3 = v => v.toString(16).toUpperCase().padStart(3, '0');

// Co odpytać. wide: auto na adresach 29-bitowych; full: także przegląd wszystkich typowych adresów.
export function unitList(family, wide, full) {
  const out = [], seen = new Set();
  const add = u => { const k = u.req + u.resp; if (!seen.has(k)) { seen.add(k); out.push(u); } };
  const fits = m => wide ? m === '29' : m !== '29';
  (units[family] ?? []).filter(r => fits(r[3])).forEach(r => add(unit(...r)));
  if (wide) {
    if (full || !out.length) for (const rows of Object.values(units)) for (const r of rows)
      if (r[3] === '29' && r[2].startsWith('18DAF1')) add(unit('other', r[1], r[2], '29', 'Sterownik ' + r[2].slice(-2)));
    return out;
  }
  const obd = i => add(unit(i ? 'other' : 'engine', h3(0x7E0 + i), h3(0x7E8 + i), '11', i ? 'Sterownik 0x' + h3(0x7E0 + i) : 'Sterowanie silnikiem'));
  if (full || !out.length) for (let i = 0; i < 8; i++) obd(i);
  // Starsze Ople i Saaby: zakres diagnostyczny GM. Na aucie niesprawdzone.
  if (family === 'OPEL' || family === 'SAAB') for (let id = 0x241; id <= 0x25F; id++) add(unit('other', h3(id), h3(id + 0x400), '11', 'Sterownik GM 0x' + h3(id)));
  // 7DF to adres zbiorczy, a na 7E8-7EF sterowniki odpowiadają, więc tam nie wolno nadawać.
  if (full) for (let id = 0x700; id <= 0x7F7; id++) if (id !== 0x7DF && (id < 0x7E0 || id > 0x7EF)) add(unit('other', h3(id), h3(id + 8), '11', 'Sterownik 0x' + h3(id)));
  return out;
}
