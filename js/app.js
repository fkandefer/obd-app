// Interfejs.
import { Session } from './session.js';
import { store } from './store.js';
const $=id=>document.getElementById(id);const ses=new Session(store);let S={},tab='codes',busy=false,shown='',err='',wasOn=false;
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const num=(v,d)=>v==null?'–':v.toLocaleString('pl-PL',{maximumFractionDigits:d??(Math.abs(v)<20?1:0)});
function msg(t){$('msg').hidden=!t;if($('msg').textContent!==t)$('msg').textContent=t}
async function act(btn,label,fn){if(busy)return;busy=true;err='';msg('');const old=btn.textContent;btn.disabled=true;btn.textContent=label;
try{await fn()}catch(e){err=e.message}btn.disabled=false;btn.textContent=old;busy=false;await tick()}
function setTab(t){tab=t;for(const n of ['codes','live','trips'])$(n).hidden=n!==t;document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-selected',b.dataset.tab===t));places()}
function places(){$('saved').hidden=S.connected?tab!=='trips':false;$('hist').hidden=S.connected?tab!=='codes':false}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));
const picked=()=>document.querySelector('[name=kind]:checked').value;
const usb='serial' in navigator;
function kind(){const k=picked();$('simcar').hidden=k!=='sim';$('nousb').hidden=k==='sim'||usb;$('usbhint').hidden=k==='sim'||!usb;$('go').disabled=k!=='sim'&&!usb}
document.querySelectorAll('[name=kind]').forEach(k=>k.onchange=kind);$('go').onclick=()=>act($('go'),'Łączę…',async()=>{
if(picked()==='sim')return ses.connect({car:$('simcar').value});
let port;try{port=await navigator.serial.requestPort()}catch(e){if(e.name==='NotFoundError')throw Error('Nie wybrano wtyczki.');throw e}
await ses.connect({port})});
$('off').onclick=()=>act($('off'),'Rozłączam…',()=>ses.disconnect());
$('engine').onclick=()=>{if(ses.sim)ses.sim.engine=!ses.sim.engine;tick()};
function list(title,codes,none,empty){const c=el('div','card');c.append(el('h2','',title+(codes?.length?` (${codes.length})`:'')));
if(!codes)c.append(el('p','dim',none));else if(!codes.length)c.append(el('p','',empty));
else for(const x of codes){const r=el('div','code'),d=el('div');d.append(el('div','',x.text),el('div','dim small',x.ecu));r.append(el('b','',x.code),d);c.append(r)}return c}
function showCodes(r){const out=[];const s=r.status;
const n=r.stored?.length,v=el('div','card verdict '+(n==null?'warn':n?'bad':'ok'));
v.append(el('strong','',n==null?'Nie udało się odczytać błędów':n?`${n} ${n===1?'błąd':n%10>1&&n%10<5&&(n%100<12||n%100>14)?'błędy':'błędów'} w pamięci`:'Brak zapisanych błędów'));
if(s)v.append(el('span','dim',s.mil?'Kontrolka silnika powinna się świecić.':'Kontrolka silnika jest zgaszona.'));out.push(v);
out.push(list('Zapisane błędy',r.stored,'Sterownik nie odpowiedział. To nie znaczy, że błędów nie ma.','Brak błędów.'));
out.push(list('Oczekujące (jeszcze niepotwierdzone)',r.pending,'Auto nie podaje tej listy.','Brak.'));
if(r.permanent)out.push(list('Trwałe (znikają dopiero po naprawie i jeździe)',r.permanent,'','Brak.'));
if(r.freeze){const c=el('div','card');c.append(el('h2','','Warunki, gdy pojawił się '+r.freeze.code));const u=el('ul');r.freeze.values.forEach(v=>u.append(el('li','',`${v.name}: ${num(v.value)} ${v.unit}`)));c.append(u);out.push(c)}
if(s?.tests.length){const c=el('div','card');c.append(el('h2','','Testy emisji'));const u=el('ul');s.tests.forEach(t=>u.append(el('li','',`${t.name}: ${t.ready?'gotowy':'niezakończony'}`)));c.append(u);out.push(c)}
$('result').replaceChildren(...out);$('clear').disabled=!r.stored}
$('read').onclick=()=>act($('read'),'Czytam…',async()=>{$('note').textContent='';showCodes(await ses.codes())});
$('clear').onclick=()=>$('ask').showModal();$('no').onclick=()=>$('ask').close();
$('yes').onclick=()=>{$('ask').close();act($('clear'),'Kasuję…',async()=>{let r;try{r=await ses.clear()}finally{files()}showCodes(r);
const left=r.stored?.length;$('note').textContent=(r.stored==null?'Sterownik potwierdził kasowanie, ale nie udało się sprawdzić wyniku.':left?'Część błędów wróciła od razu.':'Skasowano.')+' Kopia jest na dole strony.'})};
$('fuel').onchange=()=>{ses.fuel=$('fuel').value;tick()};
// podczas nagrywania ekran nie gaśnie
let wake=null;async function awake(){try{if(S.trip&&!wake&&!document.hidden){wake=await navigator.wakeLock.request('screen');wake.onrelease=()=>wake=null}else if(!S.trip&&wake)await wake.release()}catch{wake=null}}
document.addEventListener('visibilitychange',awake);
$('rec').onclick=async()=>{err='';try{await(ses.trip?ses.tripStop():ses.tripStart())}catch(e){err=e.message}tick();awake();files()};
function save(name,parts,type){const a=el('a');a.href=URL.createObjectURL(new Blob(parts,{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)}
function item(text,download,store_,id){const d=el('div','item small'),r=el('div','row'),g=el('button','','Pobierz'),x=el('button','','Usuń');
g.onclick=()=>download().catch(e=>{err=e.message;tick()});
x.onclick=async()=>{if(!x.dataset.sure){x.dataset.sure=1;x.textContent='Na pewno usunąć?';x.className='bad';setTimeout(()=>{delete x.dataset.sure;x.textContent='Usuń';x.className=''},4000);return}
try{await store.remove(store_,id)}catch(e){err=e.message}files()};r.append(g,x);d.append(el('span','',text),r);return d}
async function files(){try{const t=(await store.list('trips')).filter(f=>f.id!==ses.trip?.id),h=await store.list('codes');
$('files').replaceChildren(...(t.length?t.map(f=>item(`${f.time}${f.sim?' (symulator)':''} · ${Math.floor(f.seconds/60)} min ${Math.floor(f.seconds%60)} s · ${num(f.km,2)} km`,async()=>save(`przejazd_${f.id}.csv`,['\ufeff',...await store.rows(f.id)],'text/csv'),'trips',f.id)):[el('p','dim','Jeszcze nic nie nagrano.')]));
$('history').replaceChildren(...(h.length?h.map(x=>item(`${x.time}${x.sim?' (symulator)':''} ${x.brand||''}: `+(x.codes.stored.map(c=>c.code).join(', ')||'brak błędów'),async()=>save(`bledy_${x.id}.json`,[JSON.stringify(x,null,2)],'application/json'),'codes',x.id)):[el('p','dim','Jeszcze nic nie kasowano.')]));
}catch(e){err='Przeglądarka nie pozwala zapisywać danych (tryb prywatny?). Bez tego nie skasujesz błędów ani nie nagrasz przejazdu.'}}
function draw(){const i=S.info,on=S.connected;$('connect').hidden=on;$('app').hidden=!on;$('off').hidden=!on;places();
if(on!==wasOn){wasOn=on;$('result').replaceChildren();$('note').textContent='';$('clear').disabled=true;shown='';files();if(on)setTab(tab)}
$('car').textContent=on?[i.sim?'SYMULATOR':'',i.brand||'Marka nierozpoznana',i.vin?'VIN '+i.vin:'',i.protocol,S.volts?num(S.volts,1)+' V':''].filter(Boolean).join(' · '):'Brak połączenia';
msg(err||S.error||'');$('engine').hidden=!on||S.engine==null;$('engine').textContent=S.engine?'Zgaś silnik (symulator)':'Uruchom silnik (symulator)';if(!on)return;
const key=JSON.stringify(i.pids)+S.wanted;if(shown!==key){shown=key;$('checks').replaceChildren(...i.pids.map(p=>{const l=el('label'),c=el('input');c.type='checkbox';c.checked=S.wanted.includes(p.id);
c.onchange=()=>{ses.wanted=c.checked?[...ses.wanted,p.id]:ses.wanted.filter(x=>x!==p.id);tick()};l.append(c,el('span','',p.name));return l}))}
const G=[[13,'Prędkość','km/h',220],[12,'Obroty','obr/min',S.info.diesel?5500:7500]].filter(g=>S.wanted.includes(g[0]));gauges(G);
const T=i.pids.filter(p=>S.wanted.includes(p.id)&&p.id!==12&&p.id!==13).map(p=>[p.name,num(S.values[p.id]),p.unit]);
if(S.lph!=null)T.push(['Spalanie chwilowe'+(S.estimated?' (szacunek)':''),S.l100!=null?num(S.l100,1):num(S.lph,1),S.l100!=null?'l/100 km':'l/h']);
$('tiles').replaceChildren(...T.map(([n,v,u])=>{const t=el('div','tile');t.append(el('span','dim small',n),el('strong','',v),el('span','dim small',u));return t}));
$('fuel').value=S.fuel;$('fuelnote').textContent=S.lph==null?'Spalania nie da się policzyć z danych tego auta.':S.estimated?'Spalanie liczone z przepływu powietrza, więc orientacyjne.':'Spalanie podaje sterownik.';
const t=S.trip;$('rec').textContent=t?'Zakończ nagrywanie':'Nagrywaj przejazd';$('recinfo').textContent=t?`${Math.floor(t.seconds/60)} min ${Math.floor(t.seconds%60)} s · ${num(t.km,2)} km`+(t.litres!=null?` · ${num(t.litres,2)} l`:'')+(t.litres!=null&&t.km>0.5?` · średnio ${num(t.litres/t.km*100,1)} l/100 km`:''):''}
const NS='http://www.w3.org/2000/svg',ARC='M 30 130 A 80 80 0 1 1 150 130';
function gauges(G){const box=$('gauges'),k=G+'';if(box.dataset.k!==k){box.dataset.k=k;box.replaceChildren(...G.map(([id,name,unit])=>{const c=el('div','tile gauge'),v=document.createElementNS(NS,'svg');
v.setAttribute('viewBox','0 -12 180 152');v.setAttribute('aria-hidden','true');for(const cl of ['track','fill']){const p=document.createElementNS(NS,'path');p.setAttribute('d',ARC);p.setAttribute('class',cl);p.setAttribute('pathLength','100');v.append(p)}
const t=el('div','read');t.append(el('strong'),el('span','dim small',unit));c.append(v,t,el('div','dim',name));return c}))}
G.forEach(([id,,,max],n)=>{const c=box.children[n],x=S.values[id];c.querySelector('.fill').style.strokeDasharray=`${Math.min(100,(x||0)/max*100)} 200`;c.querySelector('strong').textContent=num(x,0)})}
function tick(){S=ses.state();draw()}
setTab('codes');kind();files();tick();setInterval(tick,500);
navigator.storage?.persist?.().catch(()=>{});navigator.serviceWorker?.register('sw.js').catch(()=>{});
