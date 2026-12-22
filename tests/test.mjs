import { start, sleep } from './cdp.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
// Page to test: ../index.html next to this folder. Screenshots go to the temp folder, outside the project.
const FILE = process.argv[2] || fileURLToPath(new URL('../index.html', import.meta.url));
const OUT = process.argv[3] || join(tmpdir(), 'workshop-test-output');
mkdirSync(OUT, { recursive: true });
const b = await start(FILE);
let pass = 0, fail = 0, r0;
const ok = (cond, name, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond || !extra ? '' : '  -> ' + JSON.stringify(extra))); };

// In-page helpers, added after each load
const H = `
window.$$=id=>document.getElementById(id);
window.setv=(id,v)=>{const e=$$(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))};
window.clk=sel=>{const e=typeof sel==='string'?(document.getElementById(sel)||document.querySelector(sel)):sel;e.click()};
window.rows=()=>[...document.querySelectorAll('#table tbody tr')].map(r=>[...r.cells].slice(0,10).map(c=>c.querySelector('select')?c.querySelector('select').value:c.textContent));
window.today=(n=0)=>{const d=new Date();d.setDate(d.getDate()+n);return d.toISOString().slice(0,10)};
`;
const helpers = () => b.js(H + 'return 1');
const addJob = (name, n) => b.js(`setv('draft-customer','${name}');setv('draft-phone','0300 1234567');setv('draft-reg','lea ${n}');setv('draft-vehicle','Honda Civic');setv('draft-service','Oil change');setv('draft-mechanic','Ali');setv('draft-due',(()=>{const d=new Date();d.setDate(d.getDate()+${n});return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')})());setv('draft-cost','${n}000');clk('save');return rows().length`);

await b.size(1366, 900);
await b.goto(); await helpers();
r0 = await b.js(`const s=$$('splash');return {key:sessionStorage.getItem('workshop-splash'),anim:!!s.getAnimations().length||s.hidden}`);
await sleep(1800);
r0.gone = await b.js(`const s=$$('splash');return s.hidden&&!s.contains(document.elementFromPoint(innerWidth/2,innerHeight/2))`);
ok(r0.key === '1' && r0.anim && r0.gone, 'SPLASH: runs on the first visit, then gets out of the way', r0);

// --- Structure
const counts = await b.js(`return {tabs:document.querySelectorAll('[role=tab]').length, f:['draft','est','svc','set'].map(g=>$$('f-'+g).querySelectorAll('input,select').length), chk:document.querySelectorAll('#checks fieldset').length}`);
ok(counts.tabs === 5, '5 tabs', counts); ok(counts.f.join() === '8,7,8,8' && counts.chk === 8, '8 fields in every tab, 7 in Cost estimate (Saved job moved to the Working on bar)', counts);

// --- Validation
const v = await b.js(`clk('save');return {bad:document.querySelectorAll('#f-draft .f.bad').length, focus:document.activeElement.id, rows:rows().length}`);
ok(v.bad === 8 && v.focus === 'draft-customer' && v.rows === 0, 'empty form is blocked, all 8 fields flagged', v);
const v2 = await b.js(`setv('draft-phone','12');setv('draft-due',today(-3));setv('draft-cost','-5');clk('save');return ['phone','due','cost'].map(k=>$$('draft-'+k+'-h').textContent)`);
ok(v2[0].includes('7 digits') && v2[1].includes('today') && v2[2].includes('0 or more'), 'bad phone, past date and negative cost are caught', v2);
await b.js(`clk('cancel');return 1`);

// --- Add 4, type 5th, refresh (the team lead's rule)
for (let i = 1; i <= 4; i++) await addJob('Customer ' + i, i);
let r = await b.js(`return rows()`);
ok(r.length === 4 && r.map(x => x[0]).join() === 'JC-1,JC-2,JC-3,JC-4', '4 jobs numbered JC-1..JC-4', r.map(x => x[0]));
ok(r[0][3] === 'LEA 1', 'plate is turned to capitals', r[0][3]);
await b.js(`setv('draft-customer','Half typed');setv('draft-phone','0311');return 1`);
await b.reload(); await helpers();
r = await b.js(`return {rows:rows().map(x=>x[0]), name:$$('draft-customer').value, phone:$$('draft-phone').value, next:$$('next').textContent}`);
ok(r.rows.length === 4 && r.name === 'Half typed' && r.phone === '0311' && r.next === 'Next entry: JC-5', 'after refresh: 4 rows kept, half-typed form kept, next is JC-5', r);
await addJob('Customer 5', 5);
r = await b.js(`return rows().map(x=>x[0])`);
ok(r.at(-1) === 'JC-5', 'the 5th entry is JC-5', r);

// --- Delete one, numbers are not reused, undo
await b.js(`clk(document.querySelector('[aria-label="Delete JC-5"]'));return 1`);
r = await b.js(`return {n:rows().length, next:$$('next').textContent, toast:$$('toast').textContent}`);
ok(r.n === 4 && r.next === 'Next entry: JC-6', 'delete JC-5: next is still JC-6', r);
await b.js(`clk(document.querySelector('#toast button'));return 1`);
ok((await b.js(`return rows().length`)) === 5, 'undo brings JC-5 back');

// --- Edit
await b.js(`setv('draft-customer','Typed before edit');clk(document.querySelector('[aria-label="Edit JC-2"]'));return 1`);
r = await b.js(`return {head:$$('formhead').textContent, name:$$('draft-customer').value, btn:$$('save').textContent}`);
ok(r.head === 'Edit JC-2' && r.name === 'Customer 2' && r.btn === 'Save changes', 'edit loads the row into the form', r);
await b.reload(); await helpers();
ok((await b.js(`return $$('formhead').textContent`)) === 'Edit JC-2', 'edit mode survives refresh');
await b.js(`setv('draft-customer','Changed name');clk('save');return 1`);
r = await b.js(`return {row:rows()[1][1], draft:$$('draft-customer').value, n:rows().length}`);
ok(r.row === 'Changed name' && r.draft === 'Typed before edit' && r.n === 5, 'save edit updates row and gives back what was typed before', r);
await b.js(`clk('cancel');return 1`);

// --- Status, search, filter
await b.js(`setv('st-'+document.querySelector('[data-st]').dataset.st,'Ready');return 1`);
await b.reload(); await helpers();
r = await b.js(`return {st:rows()[0][9], ready:[...document.querySelectorAll('#nums dd')].map(d=>d.textContent)}`);
ok(r.st === 'Ready' && r.ready[1] === '1', 'status change saved and header counts update', r);
r = await b.js(`setv('q','changed');const a=rows().length;setv('q','');setv('flt','Ready');const c=rows().length;setv('flt','Delivered');const d=$$('table').textContent;setv('flt','');return [a,c,d]`);
ok(r[0] === 1 && r[1] === 1 && r[2].includes('No job matches'), 'search and status filter work', r);

// --- Cost estimate
r = await b.js(`clk('t-estimate');const id=document.querySelector('[data-st]').dataset.st;setv('sel-job',id);setv('est-hours','2');setv('est-rate','1000');setv('est-parts','3000');setv('est-fluids','1000');setv('est-outside','0');setv('est-discount','10');setv('est-advance','2000');return {t:$$('e-total').textContent, btn:$$('e-save').textContent, bill:$$('bill').textContent}`);
ok(r.t === 'Rs 5,400' && r.btn === 'Save total to JC-1' && r.bill.includes('Balance to collect') && r.bill.includes('3,400'), 'bill: (2x1000+3000+1000) -10% = 5,400, balance 3,400', r);
await b.js(`clk('e-save');return 1`);
ok((await b.js(`return rows()[0][8]`)) === 'Rs 5,400', 'saved total goes into the job row');
r = await b.js(`setv('est-advance','9000');return $$('bill').textContent`);
ok(r.includes('Return to customer'), 'advance bigger than bill shows money to return', r);

// --- Service due
r = await b.js(`clk('t-service');setv('svc-last',today(-30));setv('svc-lastKm','10000');setv('svc-nowKm','12000');setv('svc-daily','100');setv('svc-oil','Mineral');setv('svc-use','Normal');setv('svc-months','6');setv('svc-remind','7');return $$('svc').innerText`);
ok(r.includes('3,000 km left') && r.includes('Distance limit') && r.includes('30'), 'service: 3000 km left at 100 km/day = 30 days, distance first', r);
r = await b.js(`setv('svc-use','Heavy');return $$('svc').innerText`);
ok(r.includes('1,750 km left'), 'heavy use cuts the limit by 25%', r);
r = await b.js(`setv('svc-nowKm','16000');return $$('svc').innerText`);
ok(r.includes('Overdue'), 'over the limit shows Overdue', r);
r = await b.js(`setv('svc-nowKm','5000');return $$('svc').innerText`);
ok(r.includes('Check inputs'), 'meter lower than last reading is caught', r);
r = await b.js(`setv('svc-nowKm','10100');setv('svc-daily','0');return $$('svc').innerText`);
ok(r.includes('Time limit'), 'no daily km uses the time limit', r);

// --- Inspection
r = await b.js(`clk('t-inspect');clk('chk-oil-Good');clk('chk-brakes-Now');clk('chk-tyres-Soon');return {s:$$('i-score').textContent, l:$$('i-list').innerText}`);
ok(r.s === '50%' && r.l.includes('3 of 8') && r.l.includes('Brakes') && r.l.includes('Tyres'), 'inspection score (100+0+50)/3 = 50%', r);
await b.reload(); await helpers();
r = await b.js(`return {tab:document.querySelector('[aria-selected=true]').id, s:$$('i-score').textContent, c:$$('chk-brakes-Now').checked}`);
ok(r.tab === 't-inspect' && r.s === '50%' && r.c, 'inspection and open tab survive refresh', r);
r = await b.js(`clk('i-reset');const a=$$('i-score').textContent;clk(document.querySelector('#toast button'));return [a,$$('i-score').textContent]`);
ok(r[0] === 'Not started' && r[1] === '50%', 'new check clears, undo brings it back', r);

// --- Settings
r = await b.js(`clk('t-settings');setv('set-name','Raza Motors');setv('set-prefix','RM-');setv('set-currency','PKR');setv('set-rate','2000');setv('set-tax','10');setv('set-mechanics','Kamran, Zain');setv('set-capacity','1');
 return {title:$$('title').textContent, row:rows()[0][0], cost:rows()[0][8], rate:$$('est-rate').value, mech:[...$$('draft-mechanic').options].map(o=>o.value), next:$$('next').textContent}`);
ok(r.title === 'Raza Motors' && r.row === 'RM-1' && r.cost.startsWith('PKR') && r.rate === '2000' && r.mech.includes('Zain') && r.next === 'Next entry: RM-6', 'settings flow into the other tabs', r);
r = await b.js(`clk('t-jobs');setv('draft-due',rows()[1]?(()=>{const d=new Date();d.setDate(d.getDate()+2);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')})():'');return $$('draft-due-h').textContent`);
ok(r.includes('full'), 'capacity warning when a day is full', r);
await b.reload(); await helpers();
ok((await b.js(`return $$('set-prefix').value+$$('title').textContent`)) === 'RM-Raza Motors', 'settings survive refresh');
await b.js(`clk('t-settings');setv('set-prefix','JC-');setv('set-currency','Rs');setv('set-tax','0');setv('set-capacity','6');setv('set-mechanics','Ali, Bilal');clk('t-jobs');clk('cancel');return 1`);

// --- Tabs: keyboard and hash
r = await b.js(`$$('t-jobs').focus();$$('tabs').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));const a=location.hash;$$('tabs').dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));return [a,location.hash,document.activeElement.id,$$('p-settings').hidden]`);
ok(r[0] === '#inspect' && r[1] === '#settings' && r[2] === 't-settings' && r[3] === false, 'arrow keys and End move between tabs', r);
await b.goto('about:blank'); await b.goto(b.url + '#service'); await helpers();
ok(!(await b.js(`return $$('p-service').hidden`)), 'link with #service opens that tab');
await b.js(`clk('t-jobs');return 1`);

// --- Undo after more typing (stale undo check)
r = await b.js(`clk(document.querySelector('[aria-label="Delete JC-5"]'));setv('draft-customer','New typing');const vis=!$$('toast').hidden&&!$$('toast').lastChild.hidden;if(vis)clk(document.querySelector('#toast button'));return {vis,name:$$('draft-customer').value}`);
ok(r.name === 'New typing', 'undo of a delete does not wipe what was typed after it', r);

r = await b.js(`clk('t-estimate');setv('est-hours','7');clk('t-jobs');clk(document.querySelector('[aria-label="Delete JC-5"]'));clk('t-estimate');setv('est-hours','9');clk('t-jobs');clk(document.querySelector('#toast button'));return {hours:$$('est-hours').value,n:rows().length}`);
ok(r.hours === '9' && r.n === 5, 'undo of a delete does not reset the cost estimate', r);
r = await b.js(`setv('draft-customer','Mine');clk(document.querySelector('[aria-label="Edit JC-3"]'));clk(document.querySelector('[aria-label="Delete JC-3"]'));const a=[$$('formhead').textContent,$$('draft-customer').value];clk(document.querySelector('#toast button'));return [...a,$$('formhead').textContent,$$('draft-customer').value]`);
ok(r.join('|') === 'Add a job|Mine|Edit JC-3|Customer 3', 'deleting the row being edited, then undo, goes back into edit mode', r);
await b.js(`clk('cancel');return 1`);
r = await b.js(`let got='';navigator.clipboard.writeText=t=>{got=t;return Promise.resolve()};clk('csv');await new Promise(r=>setTimeout(r,50));return got.split('\\n')`);
ok(r.length === 6 && r[0].startsWith('"Job","Customer"') && r[1].startsWith('"JC-1"'), 'Copy as CSV gives a header and one line per row', r.slice(0, 2));

// --- NEW: Undo puts the old cost back in the edit form (unless a new cost was typed)
r = await b.js(`const e=document.querySelector('[aria-label="Edit JC-2"]'),id=e.dataset.id;clk(e);const old=$$('draft-cost').value;setv('sel-job',id);clk('e-save');const mid=$$('draft-cost').value;clk(document.querySelector('#toast button'));return {old,mid,now:$$('draft-cost').value,row:rows()[1][8]}`);
ok(r.mid !== r.old && r.now === r.old && r.row === 'Rs ' + Number(r.old).toLocaleString('en-US'), 'NEW: undo of "save total" while editing puts the old cost back in the form', r);
r = await b.js(`clk('e-save');setv('draft-cost','777');clk(document.querySelector('#toast button'));return {now:$$('draft-cost').value,row:rows()[1][8]}`);
ok(r.now === '777' && r.row === 'Rs 2,000', 'NEW: ...but a cost typed after the change is kept', r);
await b.js(`clk('cancel');setv('sel-job','');return 1`);
r = await b.js(`setv('draft-customer','Mine');clk(document.querySelector('[aria-label="Edit JC-4"]'));clk(document.querySelector('[aria-label="Delete JC-4"]'));setv('draft-customer','Mine more');clk(document.querySelector('#toast button'));const a=[$$('formhead').textContent,$$('draft-customer').value];clk('cancel');return [...a,$$('draft-customer').value]`);
ok(r.join('|') === 'Edit JC-4|Customer 4|Mine more', 'NEW: undo back into edit mode keeps what was typed in the add form', r);
await b.js(`clk('cancel');return 1`);

// --- NEW: Delete all asks first in a box inside the page
r = await b.js(`let used=false;window.confirm=()=>{used=true;return true};const n=rows().length;clk('wipe');const a={n,open:$$('ask').open,text:$$('ask-p').textContent,ok:$$('ask-ok').textContent,no:$$('ask-no').textContent,focus:document.activeElement.id};clk('ask-no');await new Promise(r=>setTimeout(r,80));a.after=rows().length;a.closed=!$$('ask').open;a.used=used;return a`);
ok(r.open && r.text.includes(`all ${r.n} jobs`) && r.ok === 'Delete all' && r.no === 'Cancel' && r.focus === 'ask-no' && r.closed && r.after === r.n && !r.used, 'NEW: Delete all opens an in-page box with the count; Cancel deletes nothing', r);
await b.js(`clk('wipe');return 1`); await b.key('Escape', 'Escape', 27);
r = await b.js(`return {open:$$('ask').open,n:rows().length}`);
ok(!r.open && r.n === 5, 'NEW: Esc closes the box and deletes nothing', r);

// --- Delete all, numbering restarts
r = await b.js(`clk('wipe');clk('ask-ok');const a={n:rows().length,next:$$('next').textContent,empty:$$('table').textContent.includes('No jobs yet'),open:$$('ask').open};clk(document.querySelector('#toast button'));a.back=rows().length;a.nextBack=$$('next').textContent;return a`);
ok(r.n === 0 && r.next === 'Next entry: JC-1' && r.empty && !r.open && r.back === 5 && r.nextBack === 'Next entry: JC-6', 'delete all restarts at JC-1, undo brings rows back', r);
r = await b.js(`clk('wipe');clk('ask-ok');clk('[data-a=sample]');return rows().map(x=>x[0])`);
ok(r.join() === 'JC-1,JC-2,JC-3,JC-4', 'sample jobs fill rows 1-4', r);
await b.reload(); await helpers();
ok((await b.js(`return $$('next').textContent`)) === 'Next entry: JC-5', 'after samples + refresh, next is JC-5');

// --- NEW: Sorting
r = await b.js(`const ed=(n,d)=>{clk(document.querySelector('[aria-label="Edit JC-'+n+'"]'));setv('draft-due',d);clk('save')};ed(1,'2031-01-05');ed(2,'2030-12-30');ed(3,'2030-02-01');ed(4,'2031-01-20');
 const saved=()=>JSON.parse(localStorage.getItem('workshop-desk-v1')).jobs.map(j=>j.no).join(),before=saved();
 clk('[data-sort=due]');const up=rows().map(x=>x[0]).join(),th1=document.querySelector('th[aria-sort]');const a1=[th1.getAttribute('aria-sort'),th1.textContent];
 clk('[data-sort=due]');const down=rows().map(x=>x[0]).join(),th2=document.querySelector('th[aria-sort]');const a2=[th2.getAttribute('aria-sort'),th2.textContent];
 clk('[data-sort=cost]');const cost=rows().map(x=>x[8]).join('|'),focus=document.activeElement.dataset.sort,others=[...document.querySelectorAll('th[aria-sort]')].length;
 return {up,down,a1,a2,cost,focus,others,before,after:saved(),next:$$('next').textContent}`);
ok(r.up === 'JC-3,JC-2,JC-1,JC-4', 'NEW: Ready by sorts as real dates (1 Feb 2030, 30 Dec 2030, 5 Jan 2031, 20 Jan 2031)', r.up);
ok(r.down === 'JC-4,JC-1,JC-2,JC-3', 'NEW: second click reverses the sort', r.down);
ok(r.a1.join() === 'ascending,Ready by▲' && r.a2.join() === 'descending,Ready by▼' && r.others === 1, 'NEW: arrow and aria-sort show on the sorted column only', [r.a1, r.a2]);
ok(r.cost === 'Rs 7,500|Rs 11,000|Rs 14,500|Rs 26,000' && r.focus === 'cost', 'NEW: Cost sorts as numbers, focus stays on the heading', r.cost);
ok(r.before === '1,2,3,4' && r.after === '1,2,3,4' && r.next === 'Next entry: JC-5', 'NEW: sorting does not change saved order or job numbers', r);
r = await b.js(`setv('flt','Waiting');const a=rows().map(x=>x[8]).join('|');setv('flt','');let got='';navigator.clipboard.writeText=t=>{got=t;return Promise.resolve()};clk('csv');await new Promise(r=>setTimeout(r,50));return {a,csv:got.split('\\n').slice(1).map(l=>l.split(',')[0]).join()}`);
ok(r.a === 'Rs 14,500|Rs 26,000' && r.csv === '"JC-1","JC-3","JC-2","JC-4"', 'NEW: sort works with the filter, and CSV copies in the shown order', r);
await b.reload(); await helpers();
r = await b.js(`return {rows:rows().map(x=>x[0]).join(),sorted:!!document.querySelector('th[aria-sort]'),next:$$('next').textContent}`);
ok(r.rows === 'JC-1,JC-2,JC-3,JC-4' && !r.sorted && r.next === 'Next entry: JC-5', 'NEW: after refresh the table is in saved order again, next still JC-5', r);

// --- XSS check
r = await b.js(`setv('q','');clk('cancel');setv('draft-customer','<img src=x onerror=window.hit=1>');setv('draft-phone','0300 1234567');setv('draft-reg','x');setv('draft-vehicle','<b>y</b>');setv('draft-service','Oil change');setv('draft-mechanic','Ali');setv('draft-due',(()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')})());setv('draft-cost','1');clk('save');clk('t-estimate');clk('t-jobs');await new Promise(r=>setTimeout(r,200));return {hit:!!window.hit, img:!!document.querySelector('#table img, #sel-job img, #workbar img')}`);
ok(!r.hit && !r.img, 'typed HTML is shown as text, not run', r);

// --- Old data without seq (robustness)
r = await b.js(`const o=JSON.parse(localStorage.getItem('workshop-desk-v1'));delete o.seq;localStorage.setItem('workshop-desk-v1',JSON.stringify(o));return 1`);
await b.reload(); await helpers();
r = await b.js(`return $$('next').textContent`);
ok(r === 'Next entry: JC-6', 'saved data missing the counter still continues numbering', r);

// --- NEW: Backup and restore
{
  const fs = await import('node:fs'), path = await import('node:path');
  const dl = path.resolve(OUT, 'dl'); fs.rmSync(dl, { recursive: true, force: true }); fs.mkdirSync(dl, { recursive: true });
  await b.downloadsTo(dl);
  const stored = () => b.js(`return localStorage.getItem('workshop-desk-v1')`);
  r = await b.js(`clk('t-settings');clk('b-down');return {msg:$$('b-msg').textContent,date:(d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'))(new Date())}`);
  const name = `workshop-backup-${r.date}.json`, file = path.join(dl, name);
  for (let i = 0; i < 40 && !fs.existsSync(file); i++) await sleep(100);
  const bk = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  ok(bk && bk.app === 'workshop-job-desk' && bk.data.jobs.length === 5 && bk.savedOn === r.date && r.msg.includes(name) && r.msg.includes('5 jobs'), 'NEW: Download backup saves a .json file with the date in its name', { files: fs.readdirSync(dl), msg: r.msg });

  const before = await stored();
  const bad = {
    'not-json.json': 'hello, this is not json',
    'other-app.json': JSON.stringify({ name: 'something else', jobs: [] }),
    'damaged.json': JSON.stringify({ ...bk, data: { ...bk.data, jobs: bk.data.jobs.map((j, i) => i === 1 ? { ...j, cost: 'abc' } : j) } }),
    'same-number.json': JSON.stringify({ ...bk, data: { ...bk.data, jobs: [...bk.data.jobs, { ...bk.data.jobs[0], id: 'zz' }] } }),
    'photo.png': '\x89PNG\r\n\x1a\n\0\0\0'
  };
  for (const [n, text] of Object.entries(bad)) {
    const p = path.join(dl, n); fs.writeFileSync(p, text, 'latin1'); await b.setFile('#b-file', p);
    r = await b.js(`return {msg:$$('b-msg').textContent,bad:$$('b-msg').classList.contains('bad'),open:$$('ask').open,n:rows().length}`);
    ok(r.bad && r.msg.endsWith('Nothing was changed.') && !r.open && r.n === 5 && (await stored()) === before, `NEW: wrong file "${n}" shows a clear message and changes nothing`, r.msg);
  }

  await addJob('Extra', 6);
  const six = await stored();
  await b.setFile('#b-file', file);
  r = await b.js(`return {open:$$('ask').open,head:$$('ask-h').textContent,text:$$('ask-p').textContent,ok:$$('ask-ok').textContent}`);
  ok(r.open && r.text.includes('has 5 jobs') && r.text.includes('now: 6 jobs') && r.ok === 'Replace my data', 'NEW: a good backup asks first, showing its job count', r.text);
  r = await b.js(`clk('ask-no');await new Promise(r=>setTimeout(r,80));return {msg:$$('b-msg').textContent,n:rows().length}`);
  ok(r.msg.includes('cancelled') && r.n === 6 && (await stored()) === six, 'NEW: Cancel on restore changes nothing', r);
  await b.setFile('#b-file', file);
  r = await b.js(`clk('ask-ok');return {msg:$$('b-msg').textContent,n:rows().length,next:$$('next').textContent,tab:document.querySelector('[aria-selected=true]').id}`);
  ok(r.msg === 'Backup restored: 5 jobs.' && r.n === 5 && r.next === 'Next entry: JC-6' && r.tab === 't-settings', 'NEW: restore replaces the data with the backup', r);
  r = await b.js(`clk(document.querySelector('#toast button'));return {n:rows().length,msg:$$('b-msg').textContent}`);
  ok(r.n === 6 && r.msg.includes('undone'), 'NEW: Undo after restore brings the old data back', r);
  await b.setFile('#b-file', file); await b.js(`clk('ask-ok');return 1`);
  await b.reload(); await helpers();
  r = await b.js(`return {n:rows().length,next:$$('next').textContent}`);
  ok(r.n === 5 && r.next === 'Next entry: JC-6', 'NEW: restored data stays after refresh', r);
}

// --- WORKFLOW: each job has its own inspection, estimate and service data (starts from empty data, puts the old data back at the end)
{
  const fs = await import('node:fs'), path = await import('node:path');
  const keep = await b.js(`return localStorage.getItem('workshop-desk-v1')`);
  const st = () => b.js(`return JSON.parse(localStorage.getItem('workshop-desk-v1'))`);
  const steps = id => `[...$$('${id}').querySelectorAll('small')].map(e=>e.textContent).join('|')`;
  await b.js(`localStorage.clear();return 1`); await b.reload(); await helpers();

  // No job selected: the bar asks for one, and the tabs work as simple calculators
  r = await b.js(`const vis=t=>{clk('t-'+t);return !$$('workbar').hidden};const v=['jobs','inspect','estimate','service','settings'].map(vis).join();
    clk('t-estimate');const a={v,title:$$('wb-title').textContent,next:$$('wb-next').textContent,steps:$$('wb-steps').hidden,total:$$('e-total').textContent,save:$$('e-save').disabled,saveText:$$('e-save').textContent,parts:$$('e-parts').hidden};
    clk('t-service');a.svc=$$('svc').innerText;a.ssave=$$('s-save').disabled;clk('t-inspect');clk('chk-oil-Now');a.score=$$('i-score').textContent;return a`);
  ok(r.v === 'false,true,true,true,false', 'WORKFLOW: the Working on bar shows only on Inspection, Cost estimate and Service due', r.v);
  ok(r.title === 'Select a job or add a new one' && r.next === 'Add a new job' && r.steps && r.parts, 'WORKFLOW: with no job it says "Select a job or add a new one"', r);
  ok(r.total === 'Rs 16,340' && r.save && r.saveText === 'Select a job to save the total' && r.svc.includes('km left') && r.ssave && r.score === '0%' && (await st()).chk.oil === 'Now', 'WORKFLOW: with no job the tabs still work as simple calculators', r);

  // Saving a new job needs nothing from the other tabs, and the new job becomes the selected job
  await b.js(`clk('t-estimate');setv('est-hours','');setv('est-rate','');clk('t-service');setv('svc-last','');clk('t-jobs');return 1`);
  await addJob('Alpha', 1);
  r = await b.js(`const s=JSON.parse(localStorage.getItem('workshop-desk-v1'));return {n:rows().length,sel:s.sel,id:s.jobs[0].id,link:!!s.linked[s.jobs[0].id],jn:!$$('jobnext').hidden&&$$('jn-title').textContent,go:$$('jn-go').textContent}`);
  ok(r.n === 1 && r.sel === r.id && r.link && r.jn === 'JC-1, Alpha' && r.go === 'Start inspection', 'WORKFLOW: a saved job is added without data from other tabs, is selected, and shows "Start inspection"', r);
  const A = r.id;

  // Next step opens Inspection, with this job's own (empty) inspection and the 4 steps
  r = await b.js(`clk('jn-go');return {tab:document.querySelector('[aria-selected=true]').id,title:$$('wb-title').textContent,sub:$$('wb-sub').textContent,score:$$('i-score').textContent,steps:${steps('wb-steps')},cur:$$('wb-steps').querySelector('[aria-current]')?.dataset.go,done:$$('wb-steps').querySelectorAll('.done').length}`);
  ok(r.tab === 't-inspect' && r.title === 'JC-1, Alpha' && r.sub === 'Honda Civic · LEA 1' && r.score === 'Not started', 'WORKFLOW: "Start inspection" opens Inspection; the bar shows job number, customer, car and plate', r);
  ok(r.steps === 'Done|To do|To do|To do' && r.cur === 'inspect' && r.done === 1, 'WORKFLOW: progress shows 4 steps, finished ones with a tick and "Done"', r);
  r = await b.js(`for(const k of ['oil','battery','coolant','lights','susp','ac'])clk('chk-'+k+'-Good');const part=${steps('wb-steps')};clk('chk-brakes-Now');clk('chk-tyres-Soon');return {part,steps:${steps('wb-steps')},next:$$('wb-next').textContent,score:$$('i-score').textContent}`);
  ok(r.part.split('|')[1] === '6 of 8 checked' && r.steps === 'Done|Done|To do|To do' && r.next === 'Make estimate', 'WORKFLOW: all 8 points marked = Inspected, next step is "Make estimate"', r);

  // A step opens its tab. The estimate lists the parts from the inspection, with no prices filled in.
  r = await b.js(`clk('[data-go=estimate]');return {tab:document.querySelector('[aria-selected=true]').id,parts:$$('e-parts').innerText,price:$$('est-parts').value,hours:$$('est-hours').value,total:$$('e-total').textContent}`);
  ok(r.tab === 't-estimate', 'WORKFLOW: clicking a step opens its tab', r.tab);
  ok(/Fix now\s+Brakes/.test(r.parts) && /Fix soon\s+Tyres/.test(r.parts) && r.price === '' && r.hours === '' && r.total === 'Rs 0', 'WORKFLOW: Cost estimate lists the "Now" and "Soon" parts, and guesses no prices', r);
  r = await b.js(`setv('est-hours','2');setv('est-rate','1000');setv('est-parts','3000');setv('est-advance','1000');clk('e-save');return {row:rows()[0][8],steps:${steps('wb-steps')},next:$$('wb-next').textContent,note:$$('e-note').textContent}`);
  ok(r.row === 'Rs 5,000' && r.steps === 'Done|Done|Done|To do' && r.next === 'Set next service' && r.note === 'Saved to JC-1: Rs 5,000', 'WORKFLOW: "Save total to job" puts the total in the table and finishes Estimated', r);
  r = await b.js(`clk(document.querySelector('#toast button'));const a={row:rows()[0][8],steps:${steps('wb-steps')}};clk('e-save');return a`);
  ok(r.row === 'Rs 1,000' && r.steps === 'Done|Done|To do|To do', 'WORKFLOW: Undo of "Save total" puts the old cost and step back', r);

  // Service: starts from the job's Ready by date; saving the date finishes the last step
  r = await b.js(`clk('wb-next');const a={tab:document.querySelector('[aria-selected=true]').id,last:$$('svc-last').value,due:JSON.parse(localStorage.getItem('workshop-desk-v1')).jobs[0].due,btn:$$('s-save').textContent};clk('s-save');a.steps=${steps('wb-steps')};a.next=$$('wb-next').textContent;a.note=$$('s-note').textContent;a.saved=JSON.parse(localStorage.getItem('workshop-desk-v1')).linked['${A}'].next;return a`);
  ok(r.tab === 't-service' && r.last === r.due && r.btn === 'Save next service to JC-1' && r.steps === 'Done|Done|Done|Done' && r.next === 'Mark delivered' && r.note.startsWith('Saved for JC-1:') && /^\d{4}-\d\d-\d\d$/.test(r.saved), 'WORKFLOW: "Set next service" saves the date to the job and all 4 steps are done', r);

  // A second job has its own data; changing the job loads that job's data
  await b.js(`clk('t-jobs');return 1`); await addJob('Bravo', 2);
  r = await b.js(`clk('t-estimate');const a={title:$$('wb-title').textContent,hours:$$('est-hours').value,parts:$$('e-parts').innerText};setv('est-hours','5');clk('t-inspect');a.score=$$('i-score').textContent;clk('chk-ac-Soon');clk('t-service');setv('svc-nowKm','777');
    setv('sel-job','${A}');a.aHours=$$('svc-nowKm').value;clk('t-estimate');a.aEst=$$('est-hours').value;clk('t-inspect');a.aScore=$$('i-score').textContent;return a`);
  ok(r.title === 'JC-2, Bravo' && r.hours === '' && r.score === 'Not started' && r.parts.includes('no inspection yet'), 'WORKFLOW: a new job starts with its own empty inspection and estimate', r);
  ok(r.aEst === '2' && r.aScore === '81%' && r.aHours === '', 'WORKFLOW: changing the job in the bar loads that job\'s own data', r);
  await b.reload(); await helpers();
  r = await b.js(`const g=()=>({title:$$('wb-title').textContent,hours:$$('est-hours').value,km:$$('svc-nowKm').value,score:$$('i-score').textContent,ac:$$('chk-ac-Soon').checked});const a=g();setv('sel-job',JSON.parse(localStorage.getItem('workshop-desk-v1')).jobs[1].id);return [a,g()]`);
  ok(r[0].title === 'JC-1, Alpha' && r[0].hours === '2' && r[0].km === '' && r[0].score === '81%' && !r[0].ac, 'WORKFLOW: after a refresh the selected job and its own data are still there', r[0]);
  ok(r[1].title === 'JC-2, Bravo' && r[1].hours === '5' && r[1].km === '777' && r[1].score === '50%' && r[1].ac, 'WORKFLOW: after a refresh the other job still has its own inspection, estimate and service data', r[1]);

  // Job details box
  r = await b.js(`clk('t-jobs');clk(document.querySelector('[aria-label="Open JC-1"]'));return {open:$$('details').open,h:$$('d-h').textContent,list:$$('d-list').innerText,steps:${steps('d-steps')}}`);
  ok(r.open && r.h === 'JC-1, Alpha' && ['Customer', 'Alpha', 'Honda Civic, LEA 1', 'Waiting', '4 of 4 steps done', '81% (8 of 8 checked)', 'Brakes', 'Rs 5,000', 'Rs 4,000', 'Next service'].every(t => r.list.includes(t)) && r.steps === 'Done|Done|Done|Done', 'WORKFLOW: "Open" shows customer, car, status, progress, score, bill, balance and next service', r);
  r = await b.js(`clk('d-go');return {open:$$('details').open,tab:document.querySelector('[aria-selected=true]').id,title:$$('wb-title').textContent}`);
  ok(!r.open && r.tab === 't-inspect' && r.title === 'JC-1, Alpha', 'WORKFLOW: "Work on this job" closes the box and opens the job', r);

  // Delivered: warn first when a part is "Now" or money is still to collect, but allow it
  r = await b.js(`clk('t-jobs');const id='st-${A}';setv(id,'Delivered');const a={open:$$('ask').open,text:$$('ask-p').textContent,ok:$$('ask-ok').textContent,red:$$('ask-ok').classList.contains('fill-danger')};clk('ask-no');await new Promise(r=>setTimeout(r,80));a.after=$$(id).value;a.saved=JSON.parse(localStorage.getItem('workshop-desk-v1')).jobs[0].status;return a`);
  ok(r.open && r.text.includes('Brakes is marked Fix now') && r.text.includes('Rs 4,000 is still to be collected') && r.ok === 'Mark delivered' && !r.red && r.after === 'Waiting' && r.saved === 'Waiting', 'WORKFLOW: Delivered with a "Now" part and a balance warns first; Cancel keeps the status', r);
  r = await b.js(`setv('st-${A}','Delivered');clk('ask-ok');return {open:$$('ask').open,st:rows()[0][9]}`);
  ok(!r.open && r.st === 'Delivered', 'WORKFLOW: ...but you can still mark it delivered', r);
  r = await b.js(`const id=JSON.parse(localStorage.getItem('workshop-desk-v1')).jobs[1].id;setv('st-'+id,'Delivered');return {open:$$('ask').open,st:rows()[1][9]}`);
  ok(!r.open && r.st === 'Delivered', 'WORKFLOW: with nothing to warn about, Delivered needs no question', r);
  r = await b.js(`setv('sel-job','${A}');clk('t-inspect');return {next:$$('wb-next').hidden,jn:$$('jn-go').hidden}`);
  ok(r.next && r.jn, 'WORKFLOW: when every step is done and the car is delivered, no next step is shown', r);

  // Delete removes the job's linked data; Undo brings it all back
  r = await b.js(`clk('t-jobs');clk(document.querySelector('[aria-label="Delete JC-1"]'));const s=JSON.parse(localStorage.getItem('workshop-desk-v1'));const a={link:'${A}' in s.linked,sel:s.sel};clk('t-inspect');a.title=$$('wb-title').textContent;clk(document.querySelector('#toast button'));const t=JSON.parse(localStorage.getItem('workshop-desk-v1'));a.back=t.linked['${A}'];a.sel2=t.sel;a.score=$$('i-score').textContent;return a`);
  ok(!r.link && r.sel === '' && r.title === 'Select a job or add a new one', 'WORKFLOW: deleting a job also deletes its linked data', r);
  ok(r.back && r.back.billed === 5000 && r.back.chk.brakes === 'Now' && r.back.next && r.sel2 === A && r.score === '81%', 'WORKFLOW: Undo of a delete brings the job, its data and the selection back', r);
  r = await b.js(`clk('t-jobs');clk('wipe');clk('ask-ok');const a=JSON.parse(localStorage.getItem('workshop-desk-v1'));clk(document.querySelector('#toast button'));const c=JSON.parse(localStorage.getItem('workshop-desk-v1'));return {gone:Object.keys(a.linked).length,sel:a.sel,back:Object.keys(c.linked).length,billed:c.linked['${A}']?.billed}`);
  ok(r.gone === 0 && r.sel === '' && r.back === 2 && r.billed === 5000, 'WORKFLOW: Delete all removes all linked data, and Undo brings it back', r);

  // Backup holds the linked data, and restore brings it back
  const dl = path.resolve(OUT, 'dl2'); fs.rmSync(dl, { recursive: true, force: true }); fs.mkdirSync(dl, { recursive: true });
  await b.downloadsTo(dl);
  r = await b.js(`clk('t-settings');clk('b-down');return (d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'))(new Date())`);
  const file = path.join(dl, `workshop-backup-${r}.json`);
  for (let i = 0; i < 40 && !fs.existsSync(file); i++) await sleep(100);
  const bk = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  ok(bk && bk.data.linked?.[A]?.billed === 5000 && bk.data.linked[A].chk.brakes === 'Now' && bk.data.sel === A, 'WORKFLOW: the backup file holds each job\'s linked data', bk && bk.data.linked);
  await b.js(`clk('t-jobs');clk('wipe');clk('ask-ok');return 1`);
  await b.setFile('#b-file', file);
  r = await b.js(`clk('ask-ok');clk('t-estimate');return {title:$$('wb-title').textContent,hours:$$('est-hours').value,note:$$('e-note').textContent}`);
  ok(r.title === 'JC-1, Alpha' && r.hours === '2' && r.note === 'Saved to JC-1: Rs 5,000', 'WORKFLOW: restoring the backup brings the linked data back', r);

  // Old data and old backups (made before jobs had linked data) still load
  const old = { tab: 'estimate', seq: 2, jobs: [bk.data.jobs[0], bk.data.jobs[1]], draft: bk.data.draft, est: { job: A, hours: '3', rate: '1500', parts: '8500', fluids: '0', outside: '0', discount: '0', advance: '0' }, svc: bk.data.svc, chk: { oil: 'Soon' }, set: bk.data.set };
  await b.js(`localStorage.setItem('workshop-desk-v1',${JSON.stringify(JSON.stringify(old))});return 1`); await b.reload(); await helpers();
  r = await b.js(`const a={title:$$('wb-title').textContent,hours:$$('est-hours').value,rows:rows().length,next:$$('next').textContent};setv('sel-job',JSON.parse(localStorage.getItem('workshop-desk-v1')).jobs[1].id);a.other=$$('est-hours').value;setv('sel-job','');a.calc=$$('est-hours').value;clk('t-inspect');a.chk=$$('chk-oil-Soon').checked;return a`);
  ok(r.title === 'JC-1, Alpha' && r.hours === '3' && r.other === '' && r.calc === '3' && r.chk && r.rows === 2 && r.next === 'Next entry: JC-3', 'WORKFLOW: old saved data loads; its estimate goes to the job it was picked for', r);
  const oldFile = path.join(dl, 'old-backup.json'); fs.writeFileSync(oldFile, JSON.stringify({ ...bk, data: old }));
  await b.setFile('#b-file', oldFile);
  r = await b.js(`const a={open:$$('ask').open,text:$$('ask-p').textContent};clk('ask-ok');a.rows=rows().length;a.msg=$$('b-msg').textContent;return a`);
  ok(r.open && r.text.includes('has 2 jobs') && r.rows === 2 && r.msg === 'Backup restored: 2 jobs.', 'WORKFLOW: an old backup without linked data still restores', r);

  // Typed HTML in the bar and the details box is shown as text
  await b.js(`clk('t-jobs');return 1`); await addJob('<img src=x onerror=window.hit3=1>', 3);
  r = await b.js(`clk(document.querySelector('[aria-label="Open JC-3"]'));const a={d:!!$$('details').querySelector('img'),h:$$('d-h').textContent};clk('d-no');clk('t-inspect');a.bar=!!$$('workbar').querySelector('img');a.t=$$('wb-title').textContent;await new Promise(r=>setTimeout(r,100));a.hit=!!window.hit3;clk('t-jobs');return a`);
  ok(!r.d && !r.bar && !r.hit && r.t.includes('<img'), 'WORKFLOW: typed HTML in the bar and details box is shown as text, not run', r);

  await b.js(`localStorage.setItem('workshop-desk-v1',${JSON.stringify(keep)});return 1`); await b.reload(); await helpers();
}

// --- PICTURES and CAR ANIMATIONS (starts from empty data, puts the old data back at the end)
{
  const keep = await b.js(`return localStorage.getItem('workshop-desk-v1')`);
  await b.js(`localStorage.clear();sessionStorage.clear();return 1`); await b.reload(); await helpers();

  // The photos are inside the page as WebP, under 500 KB together, and nothing else is loaded from outside
  r = await b.js(`const html=document.documentElement.outerHTML,photos=html.match(/data:image\\/webp;base64,[A-Za-z0-9+\\/=]+/g)||[];
    const ext=[...document.querySelectorAll('img[src],image,source')].map(e=>e.getAttribute('src')||e.getAttribute('href')).filter(u=>u&&!u.startsWith('data:'));
    const urls=(html.match(/url\\(["']?(https?:[^"')]+)/g)||[]);
    const res=performance.getEntriesByType('resource').map(e=>new URL(e.name).hostname).filter(h=>!/^fonts\\.(googleapis|gstatic)\\.com$/.test(h));
    const sizes=await Promise.all(photos.map(p=>new Promise(r=>{const i=new Image();i.onload=()=>r(i.naturalWidth+'x'+i.naturalHeight);i.onerror=()=>r('broken');i.src=p})));
    return {n:new Set(photos).size,kb:Math.round(photos.reduce((a,p)=>a+p.length,0)/1024),sizes,ext,urls,res,
      splash:getComputedStyle($$('splash')).backgroundImage.includes('data:image/webp'),scene:!!document.querySelector('header svg.scene'),
      empty:!!document.querySelector('.empty .empty-pic')&&getComputedStyle(document.querySelector('.empty-pic')).backgroundImage.includes('data:image/webp'),
      plain:[...document.querySelectorAll('.card')].every(c=>getComputedStyle(c).backgroundImage==='none')}`);
  ok(r.n === 2 && r.kb < 500 && r.sizes.every(s => s !== 'broken'), `PICTURES: 2 WebP photos inside the page, ${r.kb} KB together (under 500 KB), both open`, r);
  ok(r.splash && r.scene && r.empty && r.plain, 'PICTURES: photo on the splash, drawn workshop in the header, photo in "No jobs yet"; cards stay plain', r);
  ok(!r.ext.length && !r.urls.length && !r.res.length, 'PICTURES: no picture or file is loaded from outside (only the Google font)', r);

  // Text over the pictures: work out the brightest point of each picture under the dark blue cover
  r = await b.js(`const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
    const rgb=c=>c.match(/[\\d.]+/g).map(Number);
    const shade=rgb(getComputedStyle(document.documentElement).getPropertyValue('--shade')),a=shade[3];
    const worst=async src=>{const i=new Image();await new Promise(r=>{i.onload=r;i.src=src});const c=document.createElement('canvas');c.width=200;c.height=Math.round(200*i.naturalHeight/i.naturalWidth)||100;const x=c.getContext('2d');x.drawImage(i,0,0,c.width,c.height);
      const d=x.getImageData(0,0,c.width,c.height).data;let m=0;for(let k=0;k<d.length;k+=4){const p=[0,1,2].map(j=>shade[j]*a+d[k+j]*(1-a));m=Math.max(m,lum(p))}return m};
    const road=getComputedStyle(document.documentElement).getPropertyValue('--photo-road').match(/url\\("?([^")]+)/)[1];
    const scene='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(document.querySelector('header svg.scene')));
    const texts=[getComputedStyle($$('title')).color,getComputedStyle($$('sub')).color,getComputedStyle($$('splash-name')).color].map(c=>lum(rgb(c)));
    const out={};for(const [k,src] of [['splash photo',road],['header drawing',scene]]){const w=await worst(src);out[k]=Math.min(...texts.map(t=>(Math.max(t,w)+.05)/(Math.min(t,w)+.05))).toFixed(2)}return out`);
  ok(Object.values(r).every(v => +v >= 4.5), 'CONTRAST: white text stays 4.5:1 or better even over the brightest part of each picture', r);

  // Animations: each plays once, short, moves only with transform and opacity, and never blocks a click
  // Moves only: keyframe animations, and transitions of the step car (colour fades on hover are not moves)
  const anims = (where) => b.js(`return document.getAnimations().filter(a=>a.effect?.target&&!a.effect.target.matches('#splash')&&(a instanceof CSSAnimation||a.effect.target.closest('.steps-car'))).map(a=>{const t=a.effect.getComputedTiming(),k=a.effect.getKeyframes().flatMap(f=>Object.keys(f)).filter(p=>!['offset','computedOffset','easing','composite'].includes(p));
    const el=a.effect.target;return {name:a.animationName||a.transitionProperty,where:'${where}',header:!!el.closest('.hroad'),el:(el.closest('[class]')?.className.baseVal??el.closest('[class]')?.className)+'',end:t.endTime,props:[...new Set(k)].join()}})`);
  const header = await anims('page open');
  await b.js(`clk('t-jobs');setv('draft-customer','Car Test');setv('draft-phone','0300 1112223');setv('draft-reg','abc 1');setv('draft-vehicle','Sedan');setv('draft-service','Oil change');setv('draft-mechanic','Ali');setv('draft-due',today(2));setv('draft-cost','100');clk('save');return 1`);
  const added = await anims('job added');
  r = await b.js(`const t=$$('toast').querySelector('.tcar'),u=$$('toast').querySelector('button'),c=t.getBoundingClientRect(),s=$$('toast').querySelector('span').getBoundingClientRect();return {car:t.classList.contains('in')&&!!t.querySelector('svg'),apart:c.right<=s.left+1,saved:JSON.parse(localStorage.getItem('workshop-desk-v1')).jobs.length}`);
  ok(r.car && r.apart && r.saved === 1, 'ANIMATION: a small car drives into the "added to the table" message, beside the text; the job is saved at once', r);
  await b.js(`clk('t-inspect');return 1`); await sleep(50);
  await b.js(`for(const k of ['oil','brakes','tyres','battery','coolant','lights','susp','ac'])clk('chk-'+k+'-Good');return 1`);
  const steps = await anims('step done');
  r = await b.js(`const c=$$('wb-car');return {at:c.style.getPropertyValue('--at'),go:c.classList.contains('go'),road:getComputedStyle($$('wb-road')).pointerEvents,head:getComputedStyle(document.querySelector('.hroad')).pointerEvents}`);
  ok(r.at === '2' && r.go && r.road === 'none' && r.head === 'none', 'ANIMATION: the step car moves to the current step; car roads never take clicks', r);
  await b.js(`clk('t-jobs');setv('st-'+JSON.parse(localStorage.getItem('workshop-desk-v1')).jobs[0].id,'Delivered');return 1`);
  const away = await anims('delivered');
  r = await b.js(`return {away:$$('toast').querySelector('.tcar').classList.contains('away'),text:$$('toast').querySelector('span').textContent}`);
  ok(r.away && r.text === 'JC-1 marked delivered', 'ANIMATION: the car drives away in the "delivered" message', r);
  const all = [...header, ...added, ...steps, ...away];
  const bad = all.filter(a => !Number.isFinite(a.end) || a.end > (a.header ? 4000 : 1500) || a.props.split(',').some(p => p && !['transform', 'opacity'].includes(p)));
  ok(all.length >= 8 && all.some(a => a.header) && all.some(a => !a.header) && !bad.length, `ANIMATION: all ${all.length} moves play once, end within 1.5 s (header drive within 4 s), and use only transform and opacity`, bad.length ? bad : all.map(a => a.name + '@' + a.where + ':' + Math.round(a.end)).join(' '));
  await b.js(`clk('t-jobs');return 1`); const h1 = await b.js(`return document.querySelector('header').getBoundingClientRect().height`);
  await sleep(4200);
  r = await b.js(`return {h:document.querySelector('header').getBoundingClientRect().height,left:document.getAnimations().filter(a=>a.playState==='running').map(a=>a.animationName||a.transitionProperty),x:new DOMMatrix(getComputedStyle(document.querySelector('.hcar')).transform).m41}`);
  ok(r.h === h1 && !r.left.length && r.x > 0, 'ANIMATION: after 4 s nothing is still moving, the header car is parked and the layout did not change', { ...r, before: h1 });

  // Reduced motion: no animation at all, cars simply stand still
  await b.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await b.js(`sessionStorage.clear();return 1`); await b.reload(); await helpers();
  await b.js(`clk('t-jobs');setv('draft-customer','Still Car');setv('draft-phone','0300 1112223');setv('draft-reg','abc 2');setv('draft-vehicle','Sedan');setv('draft-service','Oil change');setv('draft-mechanic','Ali');setv('draft-due',today(2));setv('draft-cost','100');clk('save');clk('t-inspect');clk('chk-oil-Good');return 1`);
  r = await b.js(`return {moving:document.getAnimations().filter(a=>!a.effect.target.matches('#splash')).map(a=>a.animationName||a.transitionProperty),park:new DOMMatrix(getComputedStyle(document.querySelector('.hcar')).transform).m41>0,trans:getComputedStyle($$('wb-car')).transitionDuration}`);
  ok(!r.moving.length && r.park && r.trans === '0s', 'REDUCED MOTION: no car moves; the header car is shown parked', r);
  await b.media([]);

  // Offline: with no network at all the page, its photos and saving still work
  await b.send('Network.enable'); await b.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await b.js(`sessionStorage.clear();return 1`); await b.reload(); await helpers();
  r = await b.js(`const p=[...document.documentElement.outerHTML.matchAll(/data:image\\/webp;base64,[A-Za-z0-9+\\/=]+/g)].map(m=>m[0]);
    const okImg=await Promise.all(p.map(s=>new Promise(r=>{const i=new Image();i.onload=()=>r(i.naturalWidth>0);i.onerror=()=>r(false);i.src=s})));
    const n=rows().length;clk('t-jobs');setv('draft-customer','Offline');setv('draft-phone','0300 1112223');setv('draft-reg','off 1');setv('draft-vehicle','Sedan');setv('draft-service','Oil change');setv('draft-mechanic','Ali');setv('draft-due',today(2));setv('draft-cost','100');clk('save');
    return {online:navigator.onLine,photos:okImg,added:rows().length-n,font:getComputedStyle(document.body).fontFamily.slice(0,30),tabs:document.querySelectorAll('[role=tab]').length}`);
  await b.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  ok(!r.online && r.photos.length === 2 && r.photos.every(Boolean) && r.added === 1 && r.tabs === 5, 'OFFLINE: with no internet the page opens, shows both photos and saves a new job', r);

  await b.js(`localStorage.setItem('workshop-desk-v1',${JSON.stringify(keep)});return 1`); await b.reload(); await helpers();
}

ok(b.errors.length === 0, 'no JavaScript errors', b.errors);

// --- SPLASH screen
{
  const splash = `const s=$$('splash'),a=s.getAnimations().find(x=>x.animationName==='splash-out'),cs=getComputedStyle(s);
    return {shown:!s.hidden&&cs.visibility==='visible'&&cs.opacity==='1',t:a?Math.round(a.currentTime):null,name:$$('splash-name').textContent,
    gone:(s.hidden||cs.visibility==='hidden')&&!s.contains(document.elementFromPoint(innerWidth/2,innerHeight/2))}`;
  const newSession = async () => { await b.js(`sessionStorage.clear();return 1`); await b.reload(); await helpers(); };
  await b.reload(); await helpers();
  r = await b.js(splash);
  ok(!r.shown && r.gone, 'SPLASH: a normal refresh in the same session does not show it', r);
  await newSession(); r = await b.js(splash);
  ok(r.shown && r.t < 1200 && r.name === 'Raza Motors', 'SPLASH: a new session shows it, with the workshop name from Settings', r);
  await sleep(1700); r = await b.js(splash);
  ok(r.gone, 'SPLASH: fades out by itself after about 1.2 seconds', r);
  await newSession(); await b.mouse(400, 300, 'click'); r = await b.js(splash);
  ok(r.gone, 'SPLASH: a click skips it', r);
  await newSession(); await b.key('a', 'KeyA', 65); await sleep(400); r = await b.js(splash);
  ok(r.gone, 'SPLASH: any key skips it', r);
  await b.js(`clk('t-settings');setv('set-name','<img src=x onerror=window.hit2=1>');return 1`);
  await newSession(); r = await b.js(`return {name:$$('splash-name').textContent,img:!!$$('splash').querySelector('img'),hit:!!window.hit2}`);
  ok(r.name === '<img src=x onerror=window.hit2=1>' && !r.img && !r.hit, 'SPLASH: the name is shown as text, not run', r);
  await b.js(`clk('t-settings');setv('set-name','Raza Motors');clk('t-jobs');return 1`);
  await b.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await newSession();
  r = await b.js(`const s=$$('splash'),c=getComputedStyle(s);return {shown:!s.hidden&&c.visibility==='visible',fade:getComputedStyle(document.querySelector('.load i')).animationName,btn:getComputedStyle($$('csv')).transitionDuration}`);
  await sleep(1500); r.gone = await b.js(`const s=$$('splash');return (s.hidden||getComputedStyle(s).visibility==='hidden')`);
  ok(r.shown && r.gone && r.fade === 'none' && r.btn === '0s', 'SPLASH: with reduced motion it shows, has no animation, and still goes away', r);
  await b.media([]);
  // A copy of the page with every script broken: the splash must still go away
  const fs = await import('node:fs'), path = await import('node:path');
  const broken = path.join(OUT, 'broken.html');
  fs.writeFileSync(broken, fs.readFileSync(FILE, 'utf8').replace(/<script>[\s\S]*?<\/script>/g, '<script>throw new Error("broken on purpose")</script>'));
  await b.goto(pathToFileURL(broken).href);
  r = await b.js(`const s=document.getElementById('splash');return getComputedStyle(s).visibility`);
  await sleep(1800);
  const after = await b.js(`const s=document.getElementById('splash'),c=getComputedStyle(s);return {vis:c.visibility,top:s.contains(document.elementFromPoint(innerWidth/2,innerHeight/2))}`);
  ok(r === 'visible' && after.vis === 'hidden' && !after.top, 'SPLASH: if the scripts fail, it still goes away', { r, after });
  await b.goto(); await helpers();
}

// --- DESIGN rules
{
  const sheetCheck = await b.js(`const out={hoverOutside:[],emoji:[]};
    const walk=(rules,inHover)=>{for(const r of rules){if(r instanceof CSSMediaRule)walk(r.cssRules,inHover||/hover:\\s*hover/.test(r.conditionText));else if(r.selectorText&&/:hover/.test(r.selectorText)&&!inHover)out.hoverOutside.push(r.selectorText)}};
    for(const s of document.styleSheets){try{walk(s.cssRules,false)}catch{}}
    out.emoji=(document.body.innerText.match(/\\p{Extended_Pictographic}/gu)||[]);return out`);
  ok(!sheetCheck.hoverOutside.length, 'DESIGN: every hover style is inside @media (hover: hover)', sheetCheck.hoverOutside);
  ok(!sheetCheck.emoji.length, 'DESIGN: no emoji in the page', sheetCheck.emoji);

  // Hover, pressed, focus and disabled on a desktop with a mouse
  await b.size(1366, 900);
  r = await b.js(`clk('t-jobs');const s=document.querySelector('#table .scroll'),a=document.querySelector('[data-a=edit]');return {over:s.scrollWidth-s.clientWidth,tip:a.title,name:a.getAttribute('aria-label'),w:Math.round(a.getBoundingClientRect().width)}`);
  ok(r.over <= 0 && r.tip === 'Edit JC-1' && r.name === 'Edit JC-1' && r.w === 40, 'DESIGN: at 1366px the whole table fits; icon buttons keep a tooltip and a name', r);
  r = await b.js(`clk('t-jobs');clk('cancel');const td=document.querySelectorAll('#table tbody tr')[1].cells[1];td.scrollIntoView({block:'center'});const t=td.getBoundingClientRect(),c=$$('csv').getBoundingClientRect();
    return {td:[t.x+t.width/2,t.y+t.height/2],btn:[c.x+c.width/2,c.y+c.height/2],tdBg:getComputedStyle(td).backgroundColor,btnBg:getComputedStyle($$('csv')).backgroundColor,rect:JSON.stringify(c),speed:getComputedStyle($$('csv')).transitionDuration}`);
  await b.mouse(...r.td);
  const rowHover = await b.js(`return getComputedStyle(document.querySelectorAll('#table tbody tr')[1].cells[1]).backgroundColor`);
  await b.mouse(...r.btn);
  const btnHover = await b.js(`const e=$$('csv');return {bg:getComputedStyle(e).backgroundColor,rect:JSON.stringify(e.getBoundingClientRect())}`);
  await b.mouse(...r.btn, 'press');
  const btnPress = await b.js(`return getComputedStyle($$('csv')).backgroundColor`);
  await b.mouse(5, 5, 'release');
  ok(rowHover !== r.tdBg, 'HOVER: a table row changes colour under the mouse', [r.tdBg, rowHover]);
  ok(btnHover.bg !== r.btnBg && btnHover.rect === r.rect && r.speed.split(', ').every(s => s === '0.15s'), 'HOVER: a button changes colour in 150ms and does not move', { before: r.btnBg, hover: btnHover.bg, speed: r.speed });
  ok(btnPress !== btnHover.bg && btnPress !== r.btnBg, 'PRESSED: a pressed button has its own look', [r.btnBg, btnHover.bg, btnPress]);
  await b.js(`$$('q').focus();return 1`); await b.key('Tab', 'Tab', 9); await b.key('Tab', 'Tab', 9);
  r = await b.js(`const e=document.activeElement,c=getComputedStyle(e);return {id:e.id,outline:c.outlineStyle+' '+c.outlineWidth}`);
  ok(r.id === 'csv' && r.outline === 'solid 3px', 'FOCUS: the keyboard focus ring is a clear 3px outline', r);
  r = await b.js(`clk('t-estimate');setv('sel-job','');await new Promise(r=>setTimeout(r,300));const e=$$('e-save'),c=e.getBoundingClientRect();e.scrollIntoView({block:'center'});const d=e.getBoundingClientRect();return {dis:e.disabled,cursor:getComputedStyle(e).cursor,bg:getComputedStyle(e).backgroundColor,xy:[d.x+d.width/2,d.y+d.height/2]}`);
  await b.mouse(...r.xy);
  const disHover = await b.js(`return getComputedStyle($$('e-save')).backgroundColor`);
  await b.mouse(5, 5);
  ok(r.dis && r.cursor === 'not-allowed' && disHover === r.bg, 'DISABLED: a disabled button looks muted and does not react to hover', { ...r, disHover });

  // Text contrast of at least 4.5:1 (3:1 for large text), light and dark, in every tab and state
  const contrast = `const parse=c=>{const m=c.match(/[\\d.]+/g).map(Number);return m.length>3?m:[...m,1]};
    const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
    const bgOf=e=>{for(;e;e=e.parentElement){const c=parse(getComputedStyle(e).backgroundColor);if(c[3]>.5)return c}return [255,255,255,1]};
    const bad=[];let n=0;
    for(const e of document.querySelectorAll('body *')){
      if(e.closest('[aria-hidden=true],[hidden],script,style,option,svg,:disabled'))continue;
      const cs=getComputedStyle(e);if(!e.getClientRects().length||cs.visibility==='hidden')continue;
      if(![...e.childNodes].some(x=>x.nodeType===3&&x.textContent.trim()))continue;
      n++;const a=lum(parse(cs.color)),z=lum(bgOf(e)),ratio=(Math.max(a,z)+.05)/(Math.min(a,z)+.05),size=parseFloat(cs.fontSize),big=size>=24||size>=18.66&&+cs.fontWeight>=700;
      if(ratio<(big?3:4.5))bad.push(e.tagName+'#'+e.id+' "'+e.textContent.trim().slice(0,24)+'" '+ratio.toFixed(2));
    }return {n,bad}`;
  const fs = await import('node:fs'), path = await import('node:path');
  const notJson = path.join(OUT, 'not-a-backup.json'); fs.writeFileSync(notJson, 'hello');
  await b.js(`const st=[...document.querySelectorAll('[data-st]')];setv(st[0].id,'Delivered');setv(document.querySelectorAll('[data-st]')[1].id,'In progress');
    clk('t-inspect');clk('chk-oil-Good');clk('chk-brakes-Now');clk('chk-tyres-Soon');clk('t-settings');return 1`);
  await b.setFile('#b-file', notJson);
  for (const theme of ['light', 'dark']) {
    await b.media([{ name: 'prefers-color-scheme', value: theme }]);
    const found = [];
    let total = 0;
    for (const step of [`clk('t-jobs');clk('cancel');clk('save')`, `clk(document.querySelector('[aria-label="Edit JC-2"]'))`, `clk('cancel');clk('t-estimate')`, `clk('t-service')`, `clk('t-inspect')`, `clk('t-settings')`, `clk('t-jobs');clk(document.querySelector('[aria-label="Open JC-1"]'))`, `clk('d-no');clk('wipe')`]) {
      r = await b.js(`${step};await new Promise(r=>setTimeout(r,250));${contrast}`);
      total += r.n; found.push(...r.bad);
    }
    await b.js(`clk('ask-no');return 1`);
    const statuses = await b.js(`return [...new Set([...document.querySelectorAll('[data-s]')].map(e=>e.dataset.s))].sort().join()`);
    ok(!found.length && total > 300 && statuses === 'Delivered,In progress,Ready,Waiting', `CONTRAST (${theme}): all ${total} text items reach 4.5:1, incl. errors, edit row, all 4 status labels, inspection marks and the dialog`, found);
  }
  await b.media([]);
  await b.js(`clk('cancel');clk('t-jobs');return 1`);
}

// --- Layout at phone, tablet and desktop sizes
for (const [w, h, m] of [[360, 780, true], [768, 1024, true], [1366, 900, false], [1920, 1080, false]]) {
  await b.size(w, h, m);
  const fade = () => b.js(`await new Promise(r=>setTimeout(r,300));const w=$$('tabs').parentNode;return [w.classList.contains('l'),w.classList.contains('r'),getComputedStyle(w,'::before').opacity,getComputedStyle(w,'::after').opacity].join()`);
  r = await b.js(`clk('t-jobs');return 1`).then(fade);
  const fits = await b.js(`const t=$$('tabs');return t.scrollWidth<=t.clientWidth`);
  if (fits) ok(r === 'false,false,0,0', `NEW: ${w}px all tabs fit, so no fade`, r);
  else {
    ok(r === 'false,true,0,1', `NEW: ${w}px fade shows on the right only, where tabs are hidden`, r);
    r = await b.js(`$$('tabs').scrollLeft=9999;return 1`).then(fade);
    ok(r === 'true,false,1,0', `NEW: ${w}px scrolled to the end, fade moves to the left`, r);
    r = await b.js(`$$('tabs').scrollLeft=0;return 1`).then(fade);
  }
  if (w <= 760) {
    r = await b.js(`const bt=[...document.querySelectorAll('th button')].filter(e=>e.offsetParent);return {n:bt.length,h:Math.round(bt[0]?.getBoundingClientRect().height)}`);
    ok(r.n === 10 && r.h >= 40, `NEW: ${w}px phone shows 10 sort buttons`, r);
  }
  for (const t of ['jobs', 'estimate', 'service', 'inspect', 'settings']) {
    const o = await b.js(`clk('t-${t}');await new Promise(r=>setTimeout(r,80));const tl=$$('tabs'),a=document.querySelector('[aria-selected=true]').getBoundingClientRect(),tr=tl.getBoundingClientRect();
      const wide=[...document.querySelectorAll('main *')].filter(e=>e.offsetParent&&!e.closest('.scroll')&&e.getBoundingClientRect().right>innerWidth+1).map(e=>e.tagName+'#'+e.id+'.'+e.className).slice(0,4);
      return {over:document.documentElement.scrollWidth-innerWidth, tabVisible:a.left>=tr.left-1&&a.right<=tr.right+1, wide}`);
    ok(o.over <= 0 && o.tabVisible && !o.wide.length, `layout ${w}px ${t}: no side scroll, active tab visible`, o);
  }
  await b.js(`clk('t-jobs');return 1`);
}
// --- Screenshots of all 5 tabs: light and dark, phone and desktop
for (const theme of ['light', 'dark']) {
  await b.media([{ name: 'prefers-color-scheme', value: theme }]);
  for (const [w, h, m] of [[360, 780, true], [1366, 900, false]]) {
    await b.size(w, h, m);
    for (const t of ['jobs', 'estimate', 'service', 'inspect', 'settings']) {
      await b.js(`clk('t-${t}');scrollTo(0,0);await new Promise(r=>setTimeout(r,250));return 1`);
      await b.shot(`${OUT}/${theme}-${w}-${t}.png`);
    }
  }
}
await b.media([]);

console.log(`\n${pass} passed, ${fail} failed`);
b.close(); process.exit(0);
