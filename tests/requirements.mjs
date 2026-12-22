// Checks the team lead's 6 requirements in a real Chrome window (separate, empty profile).
// Run: set HEADED=1 (optional, to watch), then: node tests/requirements.mjs
import { start, sleep } from './cdp.mjs';
import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const FILE = process.argv[2] || fileURLToPath(new URL('../index.html', import.meta.url));
const b = await start(FILE);
const results = {};
const check = (req, cond, name, detail) => {
  (results[req] ??= []).push({ ok: !!cond, name, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'}  R${req}  ${name}${cond ? '' : '  -> ' + JSON.stringify(detail)}`);
};
const H = `window.$$=id=>document.getElementById(id);
window.setv=(id,v)=>{const e=$$(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))};
window.clk=s=>{(document.getElementById(s)||document.querySelector(s)).click()};
window.rows=()=>[...document.querySelectorAll('#table tbody tr')].map(r=>[...r.cells].slice(0,9).map(c=>c.textContent));
window.day=n=>{const d=new Date();d.setDate(d.getDate()+n);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
window.saved=()=>JSON.parse(localStorage.getItem('workshop-desk-v1'));`;
const ready = async () => { await b.js(H + 'return 1'); };

await b.size(1366, 900);
await b.goto(); await sleep(1700); await ready(); // wait for the splash screen

// ---------- R5: every submitted entry becomes a new row ----------
const people = [['Ali Khan', 'LEA 101', 'Toyota Corolla', 7000], ['Sara Ahmed', 'RIB 202', 'Honda City', 9500], ['Usman Ali', 'ICT 303', 'Suzuki Alto', 4000], ['Hina Noor', 'LEB 404', 'Kia Picanto', 12000]];
for (const [i, [name, reg, car, cost]] of people.entries()) {
  const r = await b.js(`const before=rows().length;
    setv('draft-customer','${name}');setv('draft-phone','0300 12345${i}0');setv('draft-reg','${reg}');setv('draft-vehicle','${car}');
    setv('draft-service','Oil change');setv('draft-mechanic',$$('draft-mechanic').options[1].value);setv('draft-due',day(${i + 1}));setv('draft-cost','${cost}');
    clk('save');const all=rows(),last=all.at(-1);return {before,after:all.length,last}`);
  check(5, r.after === r.before + 1 && r.last[0] === `JC-${i + 1}` && r.last[1] === name && r.last[3] === reg && r.last[8] === `Rs ${cost.toLocaleString('en-US')}`,
    `entry ${i + 1} (${name}) is added as new row JC-${i + 1}`, r);
}

// ---------- R6: refresh keeps rows and half-typed text; next is number 5 ----------
await b.js(`setv('draft-customer','Half typed name');setv('draft-phone','0321');setv('draft-reg','abc');return 1`);
await b.reload(); await ready();
let r = await b.js(`return {rows:rows().map(x=>x[0]).join(),names:rows().map(x=>x[1]).join('|'),name:$$('draft-customer').value,phone:$$('draft-phone').value,reg:$$('draft-reg').value,next:$$('next').textContent}`);
check(6, r.rows === 'JC-1,JC-2,JC-3,JC-4' && r.names === 'Ali Khan|Sara Ahmed|Usman Ali|Hina Noor', 'after refresh all 4 rows are still there', r);
check(6, r.name === 'Half typed name' && r.phone === '0321' && r.reg === 'ABC', 'after refresh the half-typed 5th entry is still in the form', r);
check(6, r.next === 'Next entry: JC-5', 'after refresh the next entry is number 5', r.next);
r = await b.js(`setv('draft-vehicle','Honda Civic');setv('draft-service','Full service');setv('draft-mechanic',$$('draft-mechanic').options[1].value);setv('draft-due',day(5));setv('draft-cost','15000');setv('draft-phone','0321 7654321');clk('save');return rows().at(-1)`);
check(6, r[0] === 'JC-5' && r[1] === 'Half typed name', 'finishing the 5th entry makes it JC-5', r);
await b.reload(); await ready();
r = await b.js(`return {rows:rows().map(x=>x[0]).join(),next:$$('next').textContent}`);
check(6, r.rows === 'JC-1,JC-2,JC-3,JC-4,JC-5' && r.next === 'Next entry: JC-6', 'a second refresh keeps all 5 rows, next is JC-6', r);

// ---------- R1: one static page that scrolls, no backend ----------
const dir = dirname(FILE), html = readFileSync(FILE, 'utf8');
const htmlFiles = readdirSync(dir).filter(f => /\.html?$/i.test(f));
check(1, htmlFiles.length === 1 && htmlFiles[0] === 'index.html', 'the project has one page: index.html', htmlFiles);
const serverCalls = html.match(/\b(fetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|<form[^>]*action=)/g);
check(1, !serverCalls, 'the code never talks to a server (no fetch, XHR, WebSocket or form action)', serverCalls);
r = await b.js(`return {proto:location.protocol,hosts:[...new Set(performance.getEntriesByType('resource').map(e=>new URL(e.name).host))]}`);
check(1, r.proto === 'file:' && r.hosts.every(h => /^fonts\.(googleapis|gstatic)\.com$/.test(h)), 'it runs straight from the file; the only outside requests are Google Fonts', r);
r = await b.js(`scrollTo(0,0);const h=document.documentElement.scrollHeight,v=innerHeight;scrollTo(0,600);await new Promise(r=>setTimeout(r,100));const y=scrollY;scrollTo(0,0);return {h,v,y}`);
check(1, r.h > r.v && r.y > 0, 'the page scrolls', r);

// ---------- R2: 5 tabs, all working ----------
const TABS = ['jobs', 'estimate', 'service', 'inspect', 'settings'];
r = await b.js(`return [...document.querySelectorAll('[role=tab]')].map(t=>t.textContent.trim())`);
check(2, r.length === 5, 'there are 5 tabs', r);
for (const t of TABS) {
  r = await b.js(`clk('t-${t}');return {shown:[...document.querySelectorAll('[role=tabpanel]')].filter(p=>!p.hidden).map(p=>p.id),sel:document.querySelector('[aria-selected=true]').id}`);
  check(2, r.shown.join() === `p-${t}` && r.sel === `t-${t}`, `tab "${t}" opens its own panel only`, r);
}

// ---------- R3: every tab has 7 to 8 working fields ----------
const count = await b.js(`const c=g=>$$('f-'+g).querySelectorAll('input,select').length;return {jobs:c('draft'),estimate:c('est'),service:c('svc'),inspect:new Set([...document.querySelectorAll('#checks input')].map(i=>i.name)).size,settings:c('set')}`);
for (const t of TABS) check(3, count[t] >= 7 && count[t] <= 8, `tab "${t}" has ${count[t]} fields`, count);
const fieldTest = async (tab, list, effect) => {
  let working = 0; const broken = [];
  for (const [id, value] of list) {
    const res = await b.js(`clk('t-${tab}');const before=${effect};setv('${id}',${JSON.stringify(value)});return {before,after:${effect}}`);
    if (res.before !== res.after) working++; else broken.push(id);
  }
  check(3, working === list.length, `tab "${tab}": all ${list.length} fields work (each change is saved or updates a result)`, broken);
};
await fieldTest('jobs', [['draft-customer', 'Test'], ['draft-phone', '0300 9999999'], ['draft-reg', 'xyz 9'], ['draft-vehicle', 'Kia'], ['draft-service', 'AC repair'], ['draft-mechanic', 'Bilal'], ['draft-due', '2030-01-01'], ['draft-cost', '123']],
  `JSON.stringify(saved().draft)`);
const jobId = await b.js(`return document.querySelector('[data-st]').dataset.st`);
await b.js(`clk('t-estimate');setv('sel-job','${jobId}');return 1`); // the job is picked in the Working on bar, which is not a field
await fieldTest('estimate', [['est-hours', '4'], ['est-rate', '1800'], ['est-parts', '5000'], ['est-fluids', '2500'], ['est-outside', '700'], ['est-discount', '12'], ['est-advance', '3000']],
  `$$('e-total').textContent+$$('bill').textContent+$$('e-save').textContent`);
await fieldTest('service', [['svc-last', await b.js(`return day(-30)`)], ['svc-lastKm', '43000'], ['svc-nowKm', '45000'], ['svc-daily', '50'], ['svc-oil', 'Full synthetic'], ['svc-use', 'Heavy'], ['svc-months', '3'], ['svc-remind', '10']],
  `$$('svc').textContent`);
{
  let working = 0; const broken = [];
  for (const k of ['oil', 'brakes', 'tyres', 'battery', 'coolant', 'lights', 'susp', 'ac']) {
    const res = await b.js(`clk('t-inspect');const before=$$('i-list').textContent+$$('i-score').textContent;clk('chk-${k}-Soon');return {before,after:$$('i-list').textContent+$$('i-score').textContent,saved:(s=>(s.linked?.[s.sel]||s).chk)(saved())['${k}']}`);
    if (res.before !== res.after && res.saved === 'Soon') working++; else broken.push(k);
  }
  check(3, working === 8, 'tab "inspect": all 8 check points work (score updates and is saved)', broken);
}
await b.js(`clk('t-jobs');setv('draft-due',rows()[0]?saved().jobs[0].due:day(1));return 1`);
const setFx = {
  'set-name': [`$$('title').textContent`, 'City Motors'],
  'set-phone': [`saved().set.phone`, '051 1234567'],
  'set-currency': [`$$('e-total').textContent`, 'PKR'],
  'set-prefix': [`$$('next').textContent`, 'WS-'],
  'set-rate': [`$$('est-rate').value`, '2200'],
  'set-tax': [`$$('bill').textContent`, '5'],
  'set-capacity': [`$$('draft-due-h').textContent`, '9'],
  'set-mechanics': [`[...$$('draft-mechanic').options].map(o=>o.value).join()`, 'Ali, Bilal, Zain']
};
{
  let working = 0; const broken = [];
  for (const [id, [fx, value]] of Object.entries(setFx)) {
    const res = await b.js(`clk('t-settings');const before=${fx};setv('${id}',${JSON.stringify(value)});return {before,after:${fx}}`);
    if (res.before !== res.after) working++; else broken.push(id);
  }
  check(3, working === 8, 'tab "settings": all 8 fields work (each one changes the page)', broken);
}

// ---------- R4: the table is directly under the form, on the same tab ----------
for (const [w, h, m] of [[1366, 900, false], [360, 780, true]]) {
  await b.size(w, h, m);
  r = await b.js(`clk('t-jobs');await new Promise(r=>setTimeout(r,150));const form=$$('jobform'),rec=document.querySelector('.records'),tbl=document.querySelector('#table table');
    const f=form.getBoundingClientRect(),t=rec.getBoundingClientRect();
    return {samePanel:form.closest('[role=tabpanel]').id==='p-jobs'&&tbl.closest('[role=tabpanel]').id==='p-jobs',bothVisible:!!form.offsetParent&&!!tbl.offsetParent,
      next:form.closest('.split').nextElementSibling===rec,below:Math.round(t.top-f.bottom)}`);
  check(4, r.samePanel && r.bothVisible && r.next && r.below >= 0 && r.below <= 40, `${w}px: the table sits right under the form on the Job entry tab`, r);
}

check(1, b.errors.length === 0, 'no JavaScript errors during the test', b.errors);
console.log('\nRESULT');
for (const k of ['1', '2', '3', '4', '5', '6']) {
  const list = results[k] || [];
  console.log(`R${k}: ${list.every(x => x.ok) ? 'PASS' : 'FAIL'} (${list.filter(x => x.ok).length}/${list.length} checks)`);
}
b.close(); process.exit(0);
