// Live progress page for a results folder. Usage: SKETCHY_ETCH_RESULTS=runs/post node benchmark/monitor.js [port]
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(process.env.SKETCHY_ETCH_RESULTS || fileURLToPath(new URL('../runs/', import.meta.url)));
const port = Number(process.argv[2] || 4318);
const readJson = file => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

function state(dir, run, harness) {
  if (run.status === 'submitted') return 'submitted';
  if (harness.stopReason === 'running') return 'running';
  // Trials started before the harness wrote "running" still show their placeholder; trust recent activity.
  const touched = Math.max(...['result.json', 'harness.json'].map(f => existsSync(join(dir, f)) ? statSync(join(dir, f)).mtimeMs : 0));
  if (!harness.stopReason || Date.now() - touched < 900_000) return 'running';
  return 'stopped';
}

function snapshot() {
  const trials = [];
  if (!existsSync(root)) return {root, trials};
  for (const entry of readdirSync(root, {withFileTypes: true})) {
    if (!entry.isDirectory() || !entry.name.startsWith('trial-')) continue;
    const dir = join(root, entry.name);
    const run = readJson(join(dir, 'result.json'));
    if (!run) continue;
    const harness = readJson(join(dir, 'harness.json')) || {};
    const end = run.submittedAt ? Date.parse(run.submittedAt) : Date.now();
    trials.push({id: entry.name, model: run.model, task: run.task, prompt: run.prompt, state: state(dir, run, harness),
      stopReason: harness.stopReason, moves: run.moves, inspections: run.inspections, cost: harness.cost ?? null,
      startedAt: run.startedAt, seconds: run.startedAt ? (end - Date.parse(run.startedAt)) / 1000 : 0});
  }
  return {root, trials};
}

const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Benchmark Monitor</title><style>
:root{--bg:#fff;--fg:#1d1d1f;--muted:#6e6e73;--line:#e3e3e8;--card:#f6f6f8;--ok:#1a7f37;--run:#b26b00;--bad:#c62828;--accent:#0a66d8}
@media (prefers-color-scheme:dark){:root{--bg:#0f0f10;--fg:#ededed;--muted:#9a9aa0;--line:#2a2a2e;--card:#1a1a1d;--ok:#4ac26b;--run:#f0b54a;--bad:#ff6b6b;--accent:#5aa2ff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 system-ui;font-variant-numeric:tabular-nums}
header{position:sticky;top:0;z-index:2;background:var(--bg);border-bottom:1px solid var(--line);padding:16px clamp(16px,3vw,40px) 0}
h1{font-size:20px;margin:0}.top{display:flex;justify-content:space-between;align-items:baseline;gap:16px;flex-wrap:wrap}
.stats{display:flex;gap:20px;flex-wrap:wrap;color:var(--muted);font-size:13px}.stats b{color:var(--fg);font-size:16px;margin-right:4px}
.tabs{display:flex;gap:4px;overflow-x:auto;margin-top:12px}.tabs button{font:inherit;background:none;border:0;border-bottom:3px solid transparent;color:var(--muted);padding:8px 12px;cursor:pointer;white-space:nowrap}
.tabs button[aria-selected=true]{color:var(--fg);border-color:var(--accent);font-weight:600}.tabs small{margin-left:6px;font-size:12px}
main{padding:20px clamp(16px,3vw,40px) 60px;max-width:1500px;margin:0 auto}.prompt{color:var(--muted);margin:0 0 20px;max-width:900px}
.model{margin-bottom:28px}.model h2{font-size:16px;margin:0 0 10px;display:flex;gap:10px;align-items:baseline}.model h2 span{font-weight:400;color:var(--muted);font-size:13px}
.runs{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(340px,100%),1fr));gap:14px}
.run{background:var(--card);border-radius:10px;padding:8px;border:2px solid transparent}.run.running{border-color:var(--run)}.run.stopped{border-color:var(--bad)}
.run img{width:100%;aspect-ratio:8/5;display:block;border-radius:6px;background:#ddd;image-rendering:pixelated;cursor:zoom-in}
.meta{display:flex;justify-content:space-between;gap:8px;font-size:13px;color:var(--muted);padding:6px 2px 0}.meta .st{font-weight:600}
.submitted .st{color:var(--ok)}.running .st{color:var(--run)}.stopped .st{color:var(--bad)}
.empty{aspect-ratio:8/5;border:2px dashed var(--line);border-radius:10px;display:grid;place-items:center;color:var(--muted);font-size:13px}
dialog{border:0;padding:0;background:none;max-width:96vw}dialog::backdrop{background:rgba(0,0,0,.8)}dialog img{width:min(1280px,96vw);image-rendering:pixelated;display:block;border-radius:8px}
dialog p{color:#eee;text-align:center;margin:8px 0 0}dialog canvas{width:min(1280px,94vw);aspect-ratio:8/5;image-rendering:pixelated;display:block;border-radius:8px;background:#dcdcdc}
.ctl{display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap}.ctl button,.ctl select{font:inherit;font-size:14px;padding:6px 12px;border-radius:8px;border:1px solid #555;background:#222;color:#eee;cursor:pointer}
.ctl input{flex:1;min-width:160px}.pos{font-size:13px;color:#bbb!important;font-variant-numeric:tabular-nums}
</style>
<header><div class="top"><h1>Benchmark progress</h1><div class="stats" id="stats"></div></div><nav class="tabs" id="tabs" role="tablist"></nav></header>
<main><p class="prompt" id="prompt"></p><div id="models"></div></main>
<dialog id="zoom"><canvas id="replay" width="320" height="200" aria-label="Drawing replay"></canvas>
<div class="ctl"><button id="play" type="button">Pause</button><button id="restart" type="button">Restart</button>
<input id="scrub" type="range" min="0" value="0" aria-label="Replay position"><select id="speed" aria-label="Replay speed">
<option value="120">Slow</option><option value="400" selected>Normal</option><option value="1600">Fast</option><option value="1000000">Final</option></select>
<button id="closeZoom" type="button">Close</button></div><p id="cap"></p><p id="pos" class="pos"></p></dialog>
<script>
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
let data={trials:[]},current=decodeURIComponent(location.hash.slice(1));
const label={submitted:'Done',running:'Drawing…',stopped:'Stopped'};
function render(){
  const trials=data.trials, tasks=[...new Set(trials.map(t=>t.task))].sort();
  if(!tasks.includes(current))current=tasks[0]||'';
  const count=s=>trials.filter(t=>t.state===s).length;
  document.getElementById('stats').innerHTML='<span><b>'+count('submitted')+'</b>done</span><span><b>'+count('running')+'</b>drawing</span><span><b>'+count('stopped')+'</b>stopped</span><span><b>$'+trials.reduce((s,t)=>s+(t.cost||0),0).toFixed(2)+'</b>spent</span>';
  document.getElementById('tabs').innerHTML=tasks.map(t=>{const ts=trials.filter(x=>x.task===t);return '<button role="tab" data-task="'+esc(t)+'" aria-selected="'+(t===current)+'">'+esc(t)+'<small>'+ts.filter(x=>x.state==='submitted').length+'/'+ts.length+'</small></button>'}).join('');
  const inTask=trials.filter(t=>t.task===current);
  document.getElementById('prompt').textContent=inTask[0]?.prompt||'';
  const models=[...new Set(trials.map(t=>t.model))].sort();
  document.getElementById('models').innerHTML=models.map(m=>{
    const runs=inTask.filter(t=>t.model===m).sort((a,b)=>(a.startedAt||'').localeCompare(b.startedAt||''));
    const spent=runs.reduce((s,t)=>s+(t.cost||0),0);
    return '<section class="model"><h2>'+esc(m)+'<span>'+runs.filter(r=>r.state==='submitted').length+' done · $'+spent.toFixed(3)+'</span></h2><div class="runs">'+
      (runs.map((t,i)=>'<figure class="run '+t.state+'" style="margin:0"><img alt="'+esc(m)+' run '+(i+1)+'" data-id="'+t.id+'" data-cap="'+esc(m+' · '+current+' · run '+(i+1)+' · click to replay')+'" src="/img/'+t.id+'?'+t.moves+'-'+t.state+'">'+
        '<figcaption class="meta"><span class="st">Run '+(i+1)+' · '+(t.state==='stopped'?esc(t.stopReason):label[t.state])+'</span><span>'+t.moves+' moves · '+Math.round(t.seconds)+'s'+(t.cost!=null?' · $'+t.cost.toFixed(3):'')+'</span></figcaption></figure>').join('')||'<div class="empty">Not started</div>')+'</div></section>'}).join('');
}
document.getElementById('tabs').onclick=e=>{const b=e.target.closest('button');if(!b)return;current=b.dataset.task;history.replaceState(null,'','#'+encodeURIComponent(current));render()};
const zoom=document.getElementById('zoom'),cv=document.getElementById('replay'),ctx=cv.getContext('2d');
const W=320,H=200,INK=45,BG=220;let px=[],stepAt=[],callAt=[],moves=0,shown=0,playing=false,last=0,raf=0;
// Same Bresenham walk and edge clamping as drawing.js, so the replay matches the saved bitmap.
function build(calls){px=[];stepAt=[];callAt=[];moves=0;let x=W/2,y=H/2;
 calls.forEach((steps,c)=>{for(const {dx,dy} of steps){const ex=Math.max(0,Math.min(W-1,x+dx)),ey=Math.max(0,Math.min(H-1,y+dy));
  if(ex===x&&ey===y)continue;moves++;const ax=Math.abs(ex-x),ay=Math.abs(ey-y),sx=Math.sign(ex-x),sy=Math.sign(ey-y);let err=ax-ay;
  const push=()=>{px.push(y*W+x);stepAt.push(moves);callAt.push(c+1)};push();
  while(x!==ex||y!==ey){const t=2*err;if(t>-ay){err-=ay;x+=sx}if(t<ax){err+=ax;y+=sy}push()}}});}
const img=ctx.createImageData(W,H);
function paint(n){img.data.fill(BG);for(let i=3;i<img.data.length;i+=4)img.data[i]=255;
 for(let i=0;i<n;i++){const o=px[i]*4;img.data[o]=img.data[o+1]=img.data[o+2]=INK}
 if(n){const p=px[n-1],o=p*4;img.data[o]=208;img.data[o+1]=40;img.data[o+2]=40}
 ctx.putImageData(img,0,0);document.getElementById('scrub').value=n;
 document.getElementById('pos').textContent=n?('Move '+stepAt[n-1]+' of '+moves+' · knob call '+callAt[n-1]+' of '+(callAt.at(-1)||0)):'Pen at start (160, 100)'}
function frame(t){if(!playing)return;const rate=+document.getElementById('speed').value;const dt=last?(t-last)/1000:0;last=t;
 shown=Math.min(px.length,shown+Math.max(1,Math.round(rate*dt)));paint(shown);if(shown>=px.length){setPlaying(false);return}raf=requestAnimationFrame(frame)}
function setPlaying(on){playing=on;document.getElementById('play').textContent=on?'Pause':(shown>=px.length?'Replay':'Play');cancelAnimationFrame(raf);if(on){if(shown>=px.length)shown=0;last=0;raf=requestAnimationFrame(frame)}}
document.getElementById('models').onclick=async e=>{const el=e.target.closest('img');if(!el)return;
 document.getElementById('cap').textContent=el.dataset.cap;zoom.showModal();
 const calls=await (await fetch('/trace/'+el.dataset.id)).json();build(calls);
 const sc=document.getElementById('scrub');sc.max=px.length;shown=0;paint(0);setPlaying(true)};
document.getElementById('play').onclick=()=>setPlaying(!playing);
document.getElementById('restart').onclick=()=>{shown=0;paint(0);setPlaying(true)};
document.getElementById('scrub').oninput=e=>{setPlaying(false);shown=+e.target.value;paint(shown)};
document.getElementById('speed').onchange=()=>{if(!playing&&shown<px.length)setPlaying(true)};
document.getElementById('closeZoom').onclick=()=>zoom.close();
zoom.onclick=e=>{if(e.target===zoom)zoom.close()};zoom.onclose=()=>setPlaying(false);
async function tick(){try{data=await (await fetch('/data')).json();render()}catch{}}
tick();setInterval(tick,3000);
</script></html>`;

createServer((req, res) => {
  if (req.url === '/') return res.writeHead(200, {'content-type': 'text/html; charset=utf-8'}).end(page);
  if (req.url === '/data') return res.writeHead(200, {'content-type': 'application/json'}).end(JSON.stringify(snapshot()));
  const traceId = req.url.match(/^\/trace\/(trial-[\w-]+)$/)?.[1];
  if (traceId && existsSync(join(root, traceId, 'trace.jsonl'))) {
    const calls = readFileSync(join(root, traceId, 'trace.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l))
      .filter(e => e.tool === 'turn_knobs' && e.status === 'ok').map(e => e.args.steps);
    return res.writeHead(200, {'content-type': 'application/json'}).end(JSON.stringify(calls));
  }
  const id = req.url.match(/^\/img\/(trial-[\w-]+)/)?.[1];
  const file = id && join(root, id, 'drawing.png');
  if (file && existsSync(file)) return res.writeHead(200, {'content-type': 'image/png', 'cache-control': 'max-age=3600'}).end(readFileSync(file));
  res.writeHead(404).end();
}).listen(port, '127.0.0.1', () => console.log(`Monitoring ${root} at http://127.0.0.1:${port}`));
