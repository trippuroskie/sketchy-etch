// Blind human rating page plus human-vs-judge comparison.
// Usage: SKETCHY_ETCH_RESULTS=runs/post node benchmark/calibrate.js [port] [sampleSize]
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { rubrics, scale } from './rubrics.js';

const root = resolve(process.env.SKETCHY_ETCH_RESULTS || fileURLToPath(new URL('../runs/', import.meta.url)));
const port = Number(process.argv[2] || 4319);
const size = Number(process.argv[3] || 30);
const dir = join(root, 'calibration');
mkdirSync(dir, {recursive: true});
const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } };
const taskText = prompt => prompt.split(' Start at (')[0];

function trials() {
  return readdirSync(root, {withFileTypes: true}).filter(e => e.isDirectory() && e.name.startsWith('trial-'))
    .map(e => ({id: e.name, ...readJson(join(root, e.name, 'result.json'), {})})).filter(r => r.status === 'submitted');
}
// Stratified sample: cycle through tasks, and within a task prefer the model seen least so far.
function buildSample() {
  const pool = trials().sort(() => Math.random() - 0.5);
  const tasks = [...new Set(pool.map(t => t.task))];
  const used = new Map(), picked = [];
  while (picked.length < size && pool.length) {
    let progress = false;
    for (const task of tasks) {
      const options = pool.filter(t => t.task === task);
      if (!options.length || picked.length >= size) continue;
      options.sort((a, b) => (used.get(a.model) || 0) - (used.get(b.model) || 0));
      const choice = options[0];
      pool.splice(pool.indexOf(choice), 1);
      used.set(choice.model, (used.get(choice.model) || 0) + 1);
      picked.push({key: randomBytes(4).toString('hex'), trial: choice.id, task: choice.task, prompt: taskText(choice.prompt)});
      progress = true;
    }
    if (!progress) break;
  }
  return picked.sort(() => Math.random() - 0.5);
}
const samplePath = join(dir, 'sample.json');
if (!existsSync(samplePath)) writeFileSync(samplePath, JSON.stringify(buildSample(), null, 2));
const sample = readJson(samplePath, []);
const humanPath = join(dir, 'human.json');

function comparison() {
  const human = readJson(humanPath, {});
  const judges = readJson(join(dir, 'judges.json'), {});
  const rows = sample.map(s => {
    const run = readJson(join(root, s.trial, 'result.json'), {});
    return {...s, model: run.model, features: rubrics[s.task], human: human[s.key] || null,
      judges: Object.fromEntries(Object.entries(judges).map(([judge, scores]) => [judge, scores[s.trial] || null]))};
  });
  return {rows, judges: Object.keys(judges)};
}

const css = `:root{--bg:#fff;--fg:#1d1d1f;--muted:#6e6e73;--line:#e3e3e8;--card:#f6f6f8;--accent:#0a66d8;--ok:#1a7f37;--bad:#c62828}
@media (prefers-color-scheme:dark){:root{--bg:#0f0f10;--fg:#ededed;--muted:#9a9aa0;--line:#2a2a2e;--card:#1a1a1d;--accent:#5aa2ff;--ok:#4ac26b;--bad:#ff6b6b}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 system-ui;font-variant-numeric:tabular-nums}
main{max-width:1100px;margin:0 auto;padding:24px 16px 80px}h1{font-size:20px;margin:0 0 4px}.muted{color:var(--muted)}
button{font:inherit;cursor:pointer;border:1px solid var(--line);background:var(--card);color:var(--fg);border-radius:8px;padding:8px 12px}
button.on{background:var(--accent);border-color:var(--accent);color:#fff}a{color:var(--accent)}`;

const ratePage = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rate Drawings</title><style>${css}
.wrap{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(260px,1fr);gap:24px;margin-top:16px}@media (max-width:760px){.wrap{grid-template-columns:1fr}}
img{width:100%;aspect-ratio:8/5;image-rendering:pixelated;border-radius:8px;background:#ddd;display:block}
.prompt{font-size:16px;margin:0 0 14px}label{display:flex;gap:10px;align-items:center;padding:8px 10px;border:1px solid var(--line);border-radius:8px;margin-bottom:6px;cursor:pointer}
.scores{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin:8px 0 14px}textarea{width:100%;font:inherit;background:var(--card);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:8px;min-height:60px}
.bar{height:6px;background:var(--line);border-radius:3px;overflow:hidden;margin:10px 0}.bar div{height:100%;background:var(--accent)}.nav{display:flex;gap:8px;justify-content:space-between;margin-top:12px}
small{color:var(--muted)}</style><main><h1>Rate the drawings</h1><div class="muted" id="count"></div><div class="bar"><div id="bar"></div></div>
<div class="wrap"><div><img id="img" alt="Drawing to rate"></div><div><p class="prompt" id="prompt"></p><div id="features"></div>
<div style="margin-top:14px"><b>Overall</b> <small>keys 1–9, 0 = 10</small></div><div class="scores" id="scores"></div>
<small>${scale}</small><p><textarea id="note" placeholder="Optional note: what drove your score?"></textarea></p>
<div class="nav"><button id="prev">← Back</button><button id="next" class="on">Save and next →</button></div></div></div>
<p id="done" hidden>All rated. <a href="/compare">See how the judges compare →</a></p></main>
<script>
let items=[],ratings={},i=0,score=null;
const $=id=>document.getElementById(id);
async function load(){const d=await (await fetch('/api/sample')).json();items=d.items;ratings=d.ratings;i=Math.max(0,items.findIndex(x=>!ratings[x.key]));if(i<0)i=0;show()}
function show(){const it=items[i],r=ratings[it.key]||{};score=r.overall??null;
 const n=Object.keys(ratings).length;$('count').textContent='Drawing '+(i+1)+' of '+items.length+' · '+n+' rated';$('bar').style.width=(100*n/items.length)+'%';
 $('done').hidden=n<items.length;$('img').src='/img/'+it.key;$('prompt').textContent=it.prompt;
 $('features').innerHTML=it.features.map((f,k)=>'<label><input type="checkbox" data-k="'+k+'"'+(r.features?.[k]?' checked':'')+'> '+f.replace(/[&<>]/g,'')+'</label>').join('');
 $('scores').innerHTML=Array.from({length:10},(_,k)=>'<button data-s="'+(k+1)+'"'+(score===k+1?' class="on"':'')+'>'+(k+1)+'</button>').join('');$('note').value=r.note||''}
$('scores').onclick=e=>{const s=e.target.dataset.s;if(!s)return;score=+s;for(const b of $('scores').children)b.classList.toggle('on',+b.dataset.s===score)};
async function save(){if(score==null){alert('Pick an overall score first.');return false}
 const it=items[i],body={key:it.key,overall:score,features:[...$('features').querySelectorAll('input')].map(x=>x.checked),note:$('note').value};
 await fetch('/api/rate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});ratings[it.key]=body;return true}
$('next').onclick=async()=>{if(await save()){i=Math.min(items.length-1,i+1);show()}};$('prev').onclick=()=>{i=Math.max(0,i-1);show()};
document.onkeydown=e=>{if(e.target.tagName==='TEXTAREA')return;if(/^[0-9]$/.test(e.key)){$('scores').querySelector('[data-s="'+(e.key==='0'?10:e.key)+'"]').click()}else if(e.key==='Enter')$('next').click()};
load();</script></html>`;

const comparePage = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Judge Agreement</title><style>${css}
table{border-collapse:collapse;width:100%;margin:12px 0 28px}th,td{border-bottom:1px solid var(--line);padding:8px;text-align:left;vertical-align:top}th{font-size:12px;color:var(--muted)}
.row{display:grid;grid-template-columns:280px 1fr;gap:16px;padding:16px 0;border-bottom:1px solid var(--line)}@media (max-width:700px){.row{grid-template-columns:1fr}}
.row img{width:100%;image-rendering:pixelated;border-radius:6px;background:#ddd}.pill{display:inline-block;min-width:34px;text-align:center;padding:2px 8px;border-radius:12px;background:var(--card);font-weight:600}
.why{color:var(--muted);font-size:13px;margin:2px 0 8px}.wrapx{overflow-x:auto}</style><main><h1>How the judges compare with you</h1><p class="muted" id="sub"></p><div class="wrapx" id="summary"></div><h2 style="font-size:17px">Biggest disagreements first</h2><div id="rows"></div></main>
<script>
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
function rank(a){const s=a.map((v,i)=>[v,i]).sort((x,y)=>x[0]-y[0]),r=Array(a.length);for(let i=0;i<s.length;){let j=i;while(j+1<s.length&&s[j+1][0]===s[i][0])j++;for(let k=i;k<=j;k++)r[s[k][1]]=(i+j)/2;i=j+1}return r}
function pearson(x,y){const n=x.length,mx=x.reduce((a,b)=>a+b)/n,my=y.reduce((a,b)=>a+b)/n;let sxy=0,sx=0,sy=0;for(let i=0;i<n;i++){sxy+=(x[i]-mx)*(y[i]-my);sx+=(x[i]-mx)**2;sy+=(y[i]-my)**2}return sxy/Math.sqrt(sx*sy)}
(async()=>{const {rows,judges}=await (await fetch('/api/compare')).json();const rated=rows.filter(r=>r.human);
 document.getElementById('sub').textContent=rated.length+' of '+rows.length+' drawings rated by you · '+(judges.length?judges.join(', '):'judges have not run yet');
 const panel=r=>{const v=judges.map(j=>r.judges[j]?.overall).filter(x=>x!=null);return v.length?v.reduce((a,b)=>a+b)/v.length:null};
 const cols=[...judges,'Panel average'];
 const stat=name=>{const pairs=rated.map(r=>[r.human.overall,name==='Panel average'?panel(r):r.judges[name]?.overall]).filter(p=>p[1]!=null);
  if(pairs.length<3)return null;const h=pairs.map(p=>p[0]),j=pairs.map(p=>p[1]);
  let fa=0,fn=0;for(const r of rated){const jr=name==='Panel average'?null:r.judges[name];if(!jr?.features)continue;r.human.features.forEach((f,k)=>{fn++;if(f===jr.features[k])fa++})}
  return {n:pairs.length,rho:pearson(rank(h),rank(j)),mae:pairs.reduce((s,p)=>s+Math.abs(p[0]-p[1]),0)/pairs.length,bias:pairs.reduce((s,p)=>s+p[1]-p[0],0)/pairs.length,feat:fn?fa/fn:null}};
 document.getElementById('summary').innerHTML='<table><tr><th>Judge</th><th>Rank agreement (Spearman)</th><th>Avg gap</th><th>Leniency vs you</th><th>Feature checks matching you</th></tr>'+cols.map(c=>{const s=stat(c);return '<tr><td>'+esc(c)+'</td>'+(s?'<td>'+s.rho.toFixed(2)+'</td><td>'+s.mae.toFixed(1)+' pts</td><td>'+(s.bias>=0?'+':'')+s.bias.toFixed(1)+'</td><td>'+(s.feat==null?'—':Math.round(100*s.feat)+'%')+'</td>':'<td colspan="4" class="muted">Not enough data yet</td>')+'</tr>'}).join('')+'</table>';
 const gap=r=>r.human&&panel(r)!=null?Math.abs(r.human.overall-panel(r)):-1;
 document.getElementById('rows').innerHTML=rated.sort((a,b)=>gap(b)-gap(a)).map(r=>'<div class="row"><div><img src="/img/'+r.key+'" alt=""><div class="muted" style="font-size:13px;margin-top:4px">'+esc(r.model)+' · '+esc(r.task)+'</div></div><div><div>You <span class="pill">'+r.human.overall+'</span>'+(r.human.note?' <span class="why">“'+esc(r.human.note)+'”</span>':'')+'</div>'+
  judges.map(j=>{const s=r.judges[j];return s?'<div style="margin-top:8px">'+esc(j)+' <span class="pill">'+s.overall+'</span><div class="why">'+esc(s.rationale)+'</div></div>':''}).join('')+'</div></div>').join('');
})();</script></html>`;

createServer(async (req, res) => {
  if (req.url === '/') return res.writeHead(200, {'content-type': 'text/html; charset=utf-8'}).end(ratePage);
  if (req.url === '/compare') return res.writeHead(200, {'content-type': 'text/html; charset=utf-8'}).end(comparePage);
  if (req.url === '/api/sample') return res.writeHead(200, {'content-type': 'application/json'}).end(JSON.stringify({
    items: sample.map(s => ({key: s.key, task: s.task, prompt: s.prompt, features: rubrics[s.task]})), ratings: readJson(humanPath, {})}));
  if (req.url === '/api/compare') return res.writeHead(200, {'content-type': 'application/json'}).end(JSON.stringify(comparison()));
  if (req.url === '/api/rate' && req.method === 'POST') {
    let body = ''; for await (const chunk of req) body += chunk;
    const rating = JSON.parse(body);
    if (!sample.some(s => s.key === rating.key)) return res.writeHead(400).end();
    const all = readJson(humanPath, {}); all[rating.key] = {...rating, at: new Date().toISOString()};
    writeFileSync(humanPath, JSON.stringify(all, null, 2));
    return res.writeHead(204).end();
  }
  const key = req.url.match(/^\/img\/([0-9a-f]+)$/)?.[1];
  const item = key && sample.find(s => s.key === key);
  if (item) return res.writeHead(200, {'content-type': 'image/png'}).end(readFileSync(join(root, item.trial, 'drawing.png')));
  res.writeHead(404).end();
}).listen(port, '127.0.0.1', () => console.log(`Rate ${sample.length} drawings at http://127.0.0.1:${port}`));
