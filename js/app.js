// Interfejs.
import { pickBle } from './ble.js';
import { FAMILIES, helpFor, loadKnowledge } from './knowledge.js';
import { Session } from './session.js';
import { store } from './store.js';
import { Units } from './units.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const num = (v, d) => v == null ? '–' : v.toLocaleString('pl-PL', { maximumFractionDigits: d ?? (Math.abs(v) < 20 ? 1 : 0) });
const plural = (n, one, few, many) => `${n} ${n === 1 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? few : many}`;
const bugs = n => plural(n, 'błąd', 'błędy', 'błędów');
const TABS = ['codes', 'car', 'live', 'trips', 'more'];

const ses = new Session(store);
let S = {}, tab = 'codes', busy = false, err = '', wasOn = false, checksKey = '', toClear = null;

function msg(t) { $('msg').hidden = !t; if ($('msg').textContent !== t) $('msg').textContent = t; }
async function act(btn, label, fn) {
  if (busy) return;
  busy = true;
  err = '';
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  try { await fn(); } catch (e) { err = e.message; }
  btn.disabled = false;
  btn.textContent = old;
  busy = false;
  tick();
}

function setTab(t) {
  tab = t;
  err = '';
  for (const n of TABS) $(n).hidden = n !== t;
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
  places();
}
function places() {
  $('saved').hidden = S.connected ? tab !== 'trips' : false;
  $('hist').hidden = S.connected ? tab !== 'codes' && tab !== 'car' : false;
}
document.querySelectorAll('nav button').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });

// --- łączenie
const picked = () => document.querySelector('[name=kind]:checked').value;
const HINTS = {
  serial: ['serial' in navigator, 'Po kliknięciu „Połącz” przeglądarka pokaże listę urządzeń. Wybierz wtyczkę.',
    'Ta przeglądarka nie obsługuje wtyczek USB. Otwórz stronę w Chrome lub Edge na komputerze.'],
  ble: ['bluetooth' in navigator, 'Wybierz wtyczkę z listy, np. „OBDII”, „vLinker” albo „IOS-Vlink”. Włącz Bluetooth i, na Androidzie, lokalizację.',
    'Ta przeglądarka nie obsługuje Bluetooth. Otwórz stronę w Chrome lub Edge na komputerze albo w Chrome na Androidzie. iPhone tego nie potrafi.'],
  sim: [true, 'Udawane auto, żeby wypróbować apkę. Działa w każdej przeglądarce.'],
};
function kind() {
  const [ok, yes, no] = HINTS[picked()];
  $('simcar').hidden = picked() !== 'sim';
  $('hint').textContent = ok ? yes : no;
  $('go').disabled = !ok;
}
document.querySelectorAll('[name=kind]').forEach(k => { k.onchange = kind; });
$('go').onclick = () => act($('go'), 'Łączę…', async () => {
  const k = picked();
  if (k === 'sim') return ses.connect({ car: $('simcar').value });
  let dev;
  try { dev = await (k === 'ble' ? pickBle() : navigator.serial.requestPort()); } catch (e) {
    throw e.name === 'NotFoundError' ? Error('Nie wybrano wtyczki.') : e;
  }
  await ses.connect(k === 'ble' ? { ble: dev } : { port: dev });
});
$('off').onclick = () => act($('off'), 'Rozłączam…', () => ses.disconnect());
$('engine').onclick = () => { if (ses.sim) ses.sim.engine = !ses.sim.engine; tick(); };

// --- błędy
const SEV = ['Informacja', 'Drobne', 'Do sprawdzenia', 'Poważne', 'Nie jedź dalej'];
function codeRow(x) {
  const r = el('div', 'code'), d = el('div'), info = el('div', 'dim small'), help = helpFor(x.code, S.family);
  d.append(el('div', '', x.text));
  if (x.sev != null) info.append(el('span', 'tag s' + x.sev, SEV[x.sev]));
  info.append([x.ecu, x.state, x.detail].filter(Boolean).join(' · '));
  d.append(info);
  if (help) {
    const h = el('details', 'small');
    h.append(el('summary', '', 'Co to znaczy i co sprawdzić'), el('p', '', help.advice));
    for (const [title, items] of [['Możliwe przyczyny', help.causes], ['Co sprawdzić', help.checks]]) {
      if (!items.length) continue;
      const ul = el('ul');
      items.forEach(i => ul.append(el('li', '', i)));
      h.append(el('b', '', title), ul);
    }
    d.append(h);
  }
  r.append(el('b', '', x.code), d);
  return r;
}
function list(title, codes, none, empty) {
  const c = el('div', 'card');
  c.append(el('h2', '', title + (codes?.length ? ` (${codes.length})` : '')));
  if (!codes) c.append(el('p', 'dim', none));
  else if (!codes.length) c.append(el('p', '', empty));
  else c.append(...codes.map(codeRow));
  return c;
}
const DRIVE = ['Można jechać.', 'Można jechać. Sprawdź przy okazji.', 'Można jechać, ale nie odkładaj sprawdzenia.',
  'Jedź ostrożnie i tylko, jeśli musisz. Sprawdź w najbliższych dniach.', 'Nie jedź dalej. Zatrzymaj się bezpiecznie i wezwij pomoc.'];
function verdict(codes, title, extra) {
  const n = codes?.length, worst = codes ? Math.max(-1, ...codes.map(c => c.sev ?? -1)) : -1;
  const v = el('div', 'card verdict ' + (n == null ? 'warn' : !n ? 'ok' : worst > 2 ? 'bad' : 'warn'));
  v.append(el('strong', '', title));
  if (n) v.append(el('div', '', worst < 0 ? 'Nie znam wagi tych błędów, sprawdź opis dla swojej marki.' : DRIVE[worst]));
  if (extra) v.append(el('div', 'dim', extra));
  if (n) v.append(el('div', 'dim small', 'To ogólna podpowiedź na podstawie kodów. Gdy kontrolka miga albo auto dziwnie jedzie, zatrzymaj się.'));
  return v;
}
function bullets(title, rows) {
  const c = el('div', 'card'), u = el('ul');
  rows.forEach(r => u.append(el('li', '', r)));
  c.append(el('h2', '', title), u);
  return c;
}
function showCodes(r) {
  const n = r.stored?.length, s = r.status, out = [];
  out.push(verdict(r.stored, n == null ? 'Nie udało się odczytać błędów' : n ? bugs(n) + ' w pamięci' : 'Brak zapisanych błędów',
    s && (s.mil ? 'Kontrolka silnika powinna się świecić.' : 'Kontrolka silnika jest zgaszona.')));
  out.push(list('Zapisane błędy', r.stored, 'Sterownik nie odpowiedział. To nie znaczy, że błędów nie ma.', 'Brak błędów.'));
  out.push(list('Oczekujące (jeszcze niepotwierdzone)', r.pending, 'Auto nie podaje tej listy.', 'Brak.'));
  if (r.permanent) out.push(list('Trwałe (znikają dopiero po naprawie i jeździe)', r.permanent, '', 'Brak.'));
  if (r.freeze) out.push(bullets('Warunki, gdy pojawił się ' + r.freeze.code, r.freeze.values.map(v => `${v.name}: ${num(v.value)} ${v.unit}`)));
  if (r.misfires) out.push(bullets('Wypadanie zapłonów w tym cyklu jazdy', r.misfires.map(m => `Cylinder ${m.cylinder}: ${m.count}`)));
  if (s?.tests.length) out.push(bullets('Testy emisji', s.tests.map(t => `${t.name}: ${t.ready ? 'gotowy' : 'niezakończony'}`)));
  $('result').replaceChildren(...out);
  $('clear').disabled = !r.stored;
}
$('read').onclick = () => act($('read'), 'Czytam…', async () => { $('note').textContent = ''; showCodes(await ses.codes()); });

function askClear(what, unit) { toClear = unit; $('askwhat').textContent = what; $('ask').showModal(); }
$('clear').onclick = () => askClear('Skasować błędy silnika?', null);
$('no').onclick = () => $('ask').close();
$('yes').onclick = () => {
  const unit = toClear;
  $('ask').close();
  if (unit) return act($('scan'), 'Kasuję…', async () => {
    try { await ses.clearUnit(unit); } finally { files(); showUnits(); }
    $('progress').textContent = unit.codes?.length ? 'Część błędów wróciła od razu.' : 'Skasowano. Kopia jest na dole strony.';
  });
  act($('clear'), 'Kasuję…', async () => {
    let r;
    try { r = await ses.clear(); } finally { files(); }
    showCodes(r);
    $('note').textContent = (r.stored == null ? 'Sterownik potwierdził kasowanie, ale nie udało się sprawdzić wyniku.'
      : r.stored.length ? 'Część błędów wróciła od razu.' : 'Skasowano.') + ' Kopia jest na dole strony.';
  });
};

// --- całe auto
$('family').append(new Option('nie wiem / inna', ''), ...Object.entries(FAMILIES).map(([k, v]) => new Option(v, k)));
$('family').onchange = () => { ses.family = $('family').value || null; };
$('scan').onclick = () => act($('scan'), 'Skanuję…', async () => {
  $('unitlist').replaceChildren();
  $('progress').textContent = '';
  const r = await ses.scanCar({ bus: $('bus').value || 'hs', full: $('full').checked });
  showUnits(r.partial);
});
$('stop').onclick = () => { if (ses.scan) ses.scan.cancel = true; };
function showUnits(partial) {
  const units = ses.units ?? [], all = units.flatMap(u => u.codes ?? []), silent = units.filter(u => !u.codes).length, bad = units.filter(u => u.codes?.length).length;
  const out = [];
  if (!units.length) out.push(verdict(null, 'Żaden sterownik nie odpowiedział', 'Włącz zapłon, wybierz markę lub zaznacz „Dokładnie”. Starsze auta często nie pozwalają na to przez zwykłą wtyczkę.'));
  else out.push(verdict(all, all.length ? `${bugs(all.length)} w ${bad} z ${units.length} sterowników` : 'Brak błędów w odczytanych sterownikach',
    [`Znaleziono: ${units.length}.`, silent ? `Bez listy błędów: ${silent}.` : '', partial ? 'Skan przerwany, lista jest niepełna.' : ''].join(' ')));
  for (const u of [...units].sort((a, b) => (b.codes?.length ?? 0.5) - (a.codes?.length ?? 0.5))) {
    const c = el('div', 'card'), h = el('div', 'unithead');
    h.append(el('h2', '', u.name + (u.codes?.length ? ` (${u.codes.length})` : '')));
    if (u.codes?.length && Units.canClear(u.via)) {
      const b = el('button', 'bad', 'Skasuj');
      b.onclick = () => askClear(`Skasować błędy: ${u.name}?`, u);
      h.append(b);
    }
    c.append(h, el('div', 'dim small', [`adres ${u.mode === 'ext' ? u.resp : u.req}`, u.system, u.part && 'część ' + u.part].filter(Boolean).join(' · ')));
    if (!u.codes) c.append(el('p', 'dim', u.note + ' To nie znaczy, że błędów nie ma.'));
    else if (!u.codes.length) c.append(el('p', '', 'Brak błędów.'));
    else c.append(...u.codes.map(codeRow));
    out.push(c);
  }
  $('unitlist').replaceChildren(...out);
}

// --- na żywo
const NS = 'http://www.w3.org/2000/svg', ARC = 'M 30 130 A 80 80 0 1 1 150 130';
const svg = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
function gauges(items) {
  const box = $('gauges'), key = String(items);
  if (box.dataset.k !== key) {
    box.dataset.k = key;
    box.replaceChildren(...items.map(([, name, unit]) => {
      const c = el('div', 'tile gauge'), v = svg('svg', { viewBox: '0 -12 180 152', 'aria-hidden': 'true' }), t = el('div', 'read');
      for (const cls of ['track', 'fill']) v.append(svg('path', { d: ARC, class: cls, pathLength: 100 }));
      t.append(el('strong'), el('span', 'dim small', unit));
      c.append(v, t, el('div', 'dim', name));
      return c;
    }));
  }
  items.forEach(([id, , , max], n) => {
    const c = box.children[n], x = S.values[id];
    c.querySelector('.fill').style.strokeDasharray = `${Math.min(100, (x || 0) / max * 100)} 200`;
    c.querySelector('strong').textContent = num(x, 0);
  });
}
// Kafelek z wykresem ostatnich 2 minut; po najechaniu pokazuje wartość z danej chwili.
const hover = {};
function tile(id, name, unit) {
  const t = el('div', 'tile'), v = svg('svg', { class: 'spark', viewBox: '0 0 100 44', preserveAspectRatio: 'none', role: 'img' });
  v.append(svg('path', {}), svg('line', { y1: 0, y2: 44, visibility: 'hidden' }));
  v.onpointermove = e => { const r = v.getBoundingClientRect(); hover[id] = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); draw(); };
  v.onpointerleave = () => { delete hover[id]; draw(); };
  t.append(el('span', 'dim small', name), el('strong'), el('span', 'dim small', unit), v, el('span', 'dim small range'));
  return t;
}
function fillTile(t, id, name) {
  const pts = ses.track[id] ?? [], now = performance.now(), ys = pts.map(p => p[1]), lo = Math.min(...ys), hi = Math.max(...ys);
  const x = p => 100 - (now - p[0]) / 1200, y = p => hi === lo ? 22 : 40 - (p[1] - lo) / (hi - lo) * 36;
  const v = t.querySelector('svg'), line = v.lastChild, h = hover[id];
  v.firstChild.setAttribute('d', pts.length > 1 ? 'M' + pts.map(p => `${x(p).toFixed(1)} ${y(p).toFixed(1)}`).join('L') : '');
  v.setAttribute('aria-label', pts.length ? `${name}, ostatnie 2 minuty: od ${num(lo)} do ${num(hi)}` : name);
  const at = h != null && pts.length ? pts.reduce((a, b) => Math.abs(x(b) - h * 100) < Math.abs(x(a) - h * 100) ? b : a) : null;
  line.setAttribute('visibility', at ? 'visible' : 'hidden');
  if (at) { line.setAttribute('x1', x(at)); line.setAttribute('x2', x(at)); }
  t.querySelector('strong').textContent = num(at ? at[1] : S.values[id]);
  t.querySelector('.range').textContent = at ? `${Math.round((now - at[0]) / 1000)} s temu` : pts.length > 1 ? `od ${num(lo)} do ${num(hi)}` : ' ';
}
function live() {
  const i = S.info, key = JSON.stringify(i.pids) + S.wanted;
  if (checksKey !== key) {
    checksKey = key;
    $('checks').replaceChildren(...i.pids.map(p => {
      const l = el('label'), c = el('input');
      c.type = 'checkbox';
      c.checked = S.wanted.includes(p.id);
      c.onchange = () => { ses.wanted = c.checked ? [...ses.wanted, p.id] : ses.wanted.filter(x => x !== p.id); tick(); };
      l.append(c, el('span', '', p.name));
      return l;
    }));
    $('tiles').replaceChildren(...i.pids.filter(p => S.wanted.includes(p.id) && p.id !== 12 && p.id !== 13).map(p => {
      const t = tile(p.id, p.name, p.unit);
      t.dataset.id = p.id;
      return t;
    }));
    const f = el('div', 'tile');
    f.id = 'lph';
    f.append(el('span', 'dim small'), el('strong'), el('span', 'dim small'));
    $('tiles').append(f);
  }
  gauges([[13, 'Prędkość', 'km/h', 220], [12, 'Obroty', 'obr/min', i.diesel ? 5500 : 7500]].filter(g => S.wanted.includes(g[0])));
  for (const t of $('tiles').children) if (t.dataset.id) fillTile(t, +t.dataset.id, t.firstChild.textContent);
  const f = $('lph'), per100 = S.l100 != null;
  f.hidden = S.lph == null;
  f.children[0].textContent = 'Spalanie chwilowe' + (S.estimated ? ' (szacunek)' : '');
  f.children[1].textContent = num(per100 ? S.l100 : S.lph, 1);
  f.children[2].textContent = per100 ? 'l/100 km' : 'l/h';
  $('fuel').value = S.fuel;
  $('fuelnote').textContent = S.lph == null ? 'Spalania nie da się policzyć z danych tego auta.'
    : S.estimated ? 'Spalanie liczone z przepływu powietrza, więc orientacyjne.' : 'Spalanie podaje sterownik.';
}
$('fuel').onchange = () => { ses.fuel = $('fuel').value; tick(); };

// --- przejazdy; podczas nagrywania ekran nie gaśnie
let wake = null;
async function awake() {
  try {
    if (ses.trip && !wake && !document.hidden) {
      wake = await navigator.wakeLock.request('screen');
      wake.onrelease = () => { wake = null; };
    } else if (!ses.trip && wake) await wake.release();
  } catch { wake = null; }
}
document.addEventListener('visibilitychange', awake);
$('rec').onclick = async () => {
  err = '';
  try { await (ses.trip ? ses.tripStop() : ses.tripStart()); } catch (e) { err = e.message; }
  tick();
  awake();
  files();
};

// --- zapisane pliki
function save(name, parts, type) {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob(parts, { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function item(text, download, kindOf, id) {
  const d = el('div', 'item small'), r = el('div', 'row'), g = el('button', '', 'Pobierz'), x = el('button', '', 'Usuń');
  g.onclick = () => download().catch(e => { err = e.message; tick(); });
  x.onclick = async () => {
    if (!x.dataset.sure) {
      x.dataset.sure = 1;
      x.textContent = 'Na pewno usunąć?';
      x.className = 'bad';
      setTimeout(() => { delete x.dataset.sure; x.textContent = 'Usuń'; x.className = ''; }, 4000);
      return;
    }
    try { await store.remove(kindOf, id); } catch (e) { err = e.message; }
    files();
  };
  r.append(g, x);
  d.append(el('span', '', text), r);
  return d;
}
async function files() {
  try {
    const trips = (await store.list('trips')).filter(f => f.id !== ses.trip?.id), codes = await store.list('codes'), sim = x => x.sim ? ' (symulator)' : '';
    $('files').replaceChildren(...(trips.length ? trips.map(f => item(
      `${f.time}${sim(f)} · ${Math.floor(f.seconds / 60)} min ${Math.floor(f.seconds % 60)} s · ${num(f.km, 2)} km`,
      async () => save(`przejazd_${f.id}.csv`, ['\ufeff', ...await store.rows(f.id)], 'text/csv'), 'trips', f.id)) : [el('p', 'dim', 'Jeszcze nic nie nagrano.')]));
    $('history').replaceChildren(...(codes.length ? codes.map(x => item(
      `${x.time}${sim(x)} ${x.brand || ''}, ${x.unit || 'silnik'}: ${x.codes.stored.map(c => c.code).join(', ') || 'brak błędów'}`,
      async () => save(`bledy_${x.id}.json`, [JSON.stringify(x, null, 2)], 'application/json'), 'codes', x.id)) : [el('p', 'dim', 'Jeszcze nic nie kasowano.')]));
  } catch { err = 'Przeglądarka nie pozwala zapisywać danych (tryb prywatny?). Bez tego nie skasujesz błędów ani nie nagrasz przejazdu.'; }
}

// --- więcej
$('report').onclick = () => save('raport_obd2.txt', ['\ufeff', ses.report().replaceAll('\n', '\r\n')], 'text/plain');
$('copy').onclick = () => act($('copy'), 'Kopiuję…', () => navigator.clipboard.writeText(ses.report()));
$('test').onclick = () => act($('test'), 'Sprawdzam…', async () => {
  const r = await ses.testAdapter();
  $('testlist').replaceChildren(...r.checks.map(c => el('li', '', `${c.name}: ${c.ok ? 'tak' : 'nie'}`)),
    el('li', '', `Szybkość: ${num(r.rate, 0)} odczytów na sekundę`), el('li', '', 'Przedstawia się jako: ' + r.adapter));
});
$('send').onclick = () => act($('send'), 'Wysyłam…', async () => {
  $('answer').textContent = '';
  $('answer').textContent = (await ses.ask($('addr').value, $('cmd').value)).join('\n');
});

// --- odświeżanie
function connected() {
  for (const id of ['result', 'unitlist', 'testlist']) $(id).replaceChildren();
  for (const id of ['note', 'progress', 'answer']) $(id).textContent = '';
  $('clear').disabled = true;
  checksKey = '';
  files();
  if (!S.connected) return;
  $('family').value = S.family ?? '';
  $('bus').replaceChildren(...S.info.buses.map(b => new Option(b.name, b.id)));
  $('busbox').hidden = S.info.buses.length < 2;
}
function draw() {
  const i = S.info, on = S.connected, t = S.trip;
  $('connect').hidden = on;
  $('app').hidden = !on;
  $('off').hidden = !on;
  places();
  if (on !== wasOn) { wasOn = on; connected(); }
  $('car-info').textContent = on ? [i.sim ? 'SYMULATOR' : '', i.brand || 'Marka nierozpoznana', i.vin ? 'VIN ' + i.vin : '', i.protocol,
    S.volts ? num(S.volts, 1) + ' V' : ''].filter(Boolean).join(' · ') : 'Brak połączenia';
  msg(err || S.error || '');
  $('engine').hidden = !on || S.engine == null;
  $('engine').textContent = S.engine ? 'Zgaś silnik (symulator)' : 'Uruchom silnik (symulator)';
  if (!on) return;
  const sc = S.scan;
  $('stop').hidden = $('bar').hidden = !sc;
  if (sc) {
    $('bar').value = sc.total ? sc.done / sc.total : 0;
    $('progress').textContent = sc.cancel ? 'Kończę…' : `${sc.done} z ${sc.total}: ${sc.name}`;
  } else if (/^\d+ z |^Kończę/.test($('progress').textContent)) $('progress').textContent = '';
  if (tab === 'live') live();
  $('rec').textContent = t ? 'Zakończ nagrywanie' : 'Nagrywaj przejazd';
  $('recinfo').textContent = t ? `${Math.floor(t.seconds / 60)} min ${Math.floor(t.seconds % 60)} s · ${num(t.km, 2)} km`
    + (t.litres != null ? ` · ${num(t.litres, 2)} l` : '') + (t.litres != null && t.km > 0.5 ? ` · średnio ${num(t.litres / t.km * 100, 1)} l/100 km` : '') : '';
}
function tick() { S = ses.state(); draw(); }

setTab('codes');
kind();
files();
tick();
setInterval(tick, 500);
loadKnowledge().catch(() => { err = 'Nie wczytała się baza opisów. Odśwież stronę, gdy będziesz mieć internet.'; });
navigator.storage?.persist?.().catch(() => {});
navigator.serviceWorker?.register('sw.js').catch(() => {});
