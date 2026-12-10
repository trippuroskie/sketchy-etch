import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderTrial } from './video.js';

const root = process.env.SKETCHY_ETCH_RESULTS || fileURLToPath(new URL('../runs/', import.meta.url));
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
const groups = new Map();
for (const entry of readdirSync(root, {withFileTypes:true})) {
  if (!entry.isDirectory() || !entry.name.startsWith('trial-')) continue;
  const path = join(root, entry.name);
  const run = JSON.parse(readFileSync(join(path, 'result.json'), 'utf8'));
  const group = groups.get(run.task) || [];
  group.push({run, path, id:entry.name});
  groups.set(run.task, group);
}
console.log(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sketchy Etch model comparison</title><style>
*{box-sizing:border-box}body{margin:0 auto;padding:clamp(18px,4vw,56px);max-width:1600px;color:#222;background:#fff;font:16px/1.45 system-ui}h1{font-size:clamp(27px,4vw,52px);letter-spacing:-.055em;margin:0}h2{text-transform:capitalize;font-size:22px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:18px}figure{margin:0;min-width:0}video,img{width:100%;height:auto;display:block}figcaption{font-weight:650;font-size:18px;text-align:center}p{text-wrap:pretty}dl{display:flex;justify-content:center;gap:26px;margin:12px 0;font-variant-numeric:tabular-nums}dt{font-size:13px;color:#585858}dd{margin:0;font-size:22px;font-weight:550}button{cursor:pointer;font:inherit;border:1px solid #ccc;border-radius:8px;background:white;color:#222;padding:8px 15px}button:hover{background:#f3f3f3}small{color:#555}header{border-bottom:1px solid #ddd;padding-bottom:18px}.actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
</style><header><h1>Sketchy Etch model comparison</h1></header>`);
for (const [task, trials] of groups) {
  console.log('<h2>'+escape(task)+'</h2><p>'+escape(trials[0].run.prompt)+'</p><div class="actions"><button type="button" data-action="play">Replay together</button><button type="button" data-action="final">Show final drawings</button><label><input type="checkbox"> Blind review</label></div><section>');
  for (const {run,path,id} of trials.sort((a,b)=>a.run.model.localeCompare(b.run.model))) {
    const complete = run.status === 'submitted';
    if (complete && (!existsSync(join(path,'replay.mp4')) || !existsSync(join(path,'poster.png')))) renderTrial(path);
    const data = file => readFileSync(join(path,file)).toString('base64');
    const media = complete ? `<video controls muted playsinline preload="metadata" aria-label="${escape(run.model)} drawing replay" poster="data:image/png;base64,${data('poster.png')}" src="data:video/mp4;base64,${data('replay.mp4')}"></video>` : `<img alt="Incomplete drawing" src="data:image/png;base64,${data('drawing.png')}">`;
    const harness = existsSync(join(path,'harness.json')) ? JSON.parse(readFileSync(join(path,'harness.json'),'utf8')) : {};
    const cost = typeof harness.cost === 'number' ? '$'+harness.cost.toFixed(harness.cost < 0.1 ? 4 : 2) : '—';
    const seconds = complete ? ((Date.parse(run.submittedAt)-Date.parse(run.startedAt))/1000).toFixed(1)+' s' : 'Incomplete';
    console.log(`<figure>${media}<figcaption><span class="model">${escape(run.model)}</span><span class="trial" hidden>${escape(id)}</span></figcaption><dl><div><dt>Total time</dt><dd>${seconds}</dd></div><div><dt>Moves</dt><dd>${run.moves}</dd></div><div><dt>Cost</dt><dd>${cost}</dd></div></dl><details><summary>Prompt and tool use</summary><p>${escape(run.prompt)}</p>${run.knobCalls} knob calls · ${run.inspections} inspections · ${Math.round(run.travelPixels)} pixels traveled${harness.promptTokens!=null ? ` · ${harness.promptTokens.toLocaleString('en-US')} input / ${harness.completionTokens.toLocaleString('en-US')} output tokens` : ''}${harness.servedBy ? ` · served by ${escape(harness.servedBy)}` : ''}<br><small>${escape(run.settings)}</small></details></figure>`);
  }
  console.log('</section>');
}
console.log(`<p><small>Total time runs from the first benchmark call to submission. Moves count knob steps that displaced the pen. Cost is the API spend OpenRouter reported for the trial; — means the client did not record it. Replays show recorded steps at 24 per second and omit thinking pauses.</small></p>
<script>for(const bar of document.querySelectorAll('.actions'))bar.onclick=e=>{
const section=bar.nextElementSibling;
if(e.target.matches('input')){for(const figure of section.children){figure.querySelector('.model').hidden=e.target.checked;figure.querySelector('.trial').hidden=!e.target.checked}return}
const action=e.target.dataset.action;if(!action)return;
for(const v of bar.nextElementSibling.querySelectorAll('video')){v.pause();if(action==='play'){v.currentTime=0;v.play().catch(()=>{})}else v.load()}
}</script></html>`);
