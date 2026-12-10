// Runs many OpenRouter trials with a concurrency limit and a total spend cap.
// Usage: OPENROUTER_API_KEY=... node benchmark/batch.js --models a,b --tasks castle,cube --runs 3 --budget 40 [--concurrency 4]
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const {values: opt} = parseArgs({options: {
  models: {type: 'string'}, tasks: {type: 'string', default: 'castle'}, runs: {type: 'string', default: '1'},
  budget: {type: 'string', default: '10'}, concurrency: {type: 'string', default: '4'}
}});
if (!opt.models || !process.env.OPENROUTER_API_KEY) throw new Error('Usage: OPENROUTER_API_KEY=... node benchmark/batch.js --models a,b --tasks castle,cube --runs 3 --budget 40');
const budget = Number(opt.budget), concurrency = Number(opt.concurrency);
const perTrialCap = Number(process.env.SKETCHY_ETCH_MAX_COST || 1);
const jobs = [];
// Interleave runs so a budget stop leaves every model with a similar number of trials.
for (let r = 0; r < Number(opt.runs); r++)
  for (const task of opt.tasks.split(','))
    for (const model of opt.models.split(',')) jobs.push({model, task});

let spent = 0, running = 0, done = 0, skipped = 0;
const results = [];
const script = fileURLToPath(new URL('./openrouter.js', import.meta.url));
function runJob({model, task}) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [script, model, task], {env: process.env, stdio: ['ignore', 'pipe', 'pipe']});
    let out = '', err = '';
    child.stdout.on('data', c => out += c);
    child.stderr.on('data', c => err += c);
    child.on('close', code => {
      let summary;
      try { summary = JSON.parse(out.trim().split('\n').at(-1)); } catch { summary = {model, stopReason: 'harness crashed: ' + err.trim().split('\n').at(-1), cost: 0}; }
      resolve({task, code, ...summary});
    });
  });
}
await new Promise(finish => {
  const next = () => {
    while (running < concurrency && jobs.length) {
      // Reserve the worst case for trials already in flight so the cap holds.
      if (spent + (running + 1) * perTrialCap > budget) { skipped = jobs.length; jobs.length = 0; break; }
      const job = jobs.shift();
      running++;
      runJob(job).then(r => {
        running--; done++; spent += r.cost || 0; results.push(r);
        console.error(`[${done}] ${r.model} ${r.task} → ${r.stopReason} · $${(r.cost || 0).toFixed(4)} · total $${spent.toFixed(2)}`);
        next();
      });
    }
    if (!running && !jobs.length) finish();
  };
  next();
});
console.log(JSON.stringify({trials: done, skipped, spent: Number(spent.toFixed(4)), results}, null, 2));
