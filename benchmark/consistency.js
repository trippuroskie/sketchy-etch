// Run-to-run consistency per model and prompt. Usage: SKETCHY_ETCH_RESULTS=runs/post node benchmark/consistency.js > consistency.json
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const root = resolve(process.env.SKETCHY_ETCH_RESULTS || fileURLToPath(new URL('../runs/', import.meta.url)));
const readJson = file => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

// Ink mask dilated by 2px so near-identical drawings with small offsets still count as overlapping.
function inkMask(file) {
  const png = PNG.sync.read(readFileSync(file));
  const {width: w, height: h, data} = png;
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) ink[i] = data[i * 4] < 128 ? 1 : 0;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!ink[y * w + x]) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h) out[ny * w + nx] = 1;
    }
  }
  return out;
}
const dice = (a, b) => { let both = 0, sa = 0, sb = 0; for (let i = 0; i < a.length; i++) { both += a[i] & b[i]; sa += a[i]; sb += b[i]; } return sa + sb ? 2 * both / (sa + sb) : 1; };
const mean = v => v.reduce((a, b) => a + b, 0) / v.length;
const sd = v => Math.sqrt(mean(v.map(x => (x - mean(v)) ** 2)));
const cv = v => mean(v) ? sd(v) / mean(v) : 0;

const trials = [];
for (const name of readdirSync(root)) {
  if (!name.startsWith('trial-')) continue;
  const run = readJson(join(root, name, 'result.json'));
  const harness = readJson(join(root, name, 'harness.json')) || {};
  if (!run || run.status !== 'submitted') continue;
  trials.push({id: name, model: run.model, task: run.task, requests: harness.requests, cost: harness.cost, provider: harness.servedBy,
    seconds: (Date.parse(run.submittedAt) - Date.parse(run.startedAt)) / 1000, moves: run.moves, inspections: run.inspections,
    outputTokens: harness.completionTokens, mask: inkMask(join(root, name, 'drawing.png'))});
}
const groups = new Map();
for (const t of trials) { const k = t.model + '\u0000' + t.task; (groups.get(k) || groups.set(k, []).get(k)).push(t); }

const cells = [];
for (const [k, runs] of groups) {
  if (runs.length < 2) continue;
  const [model, task] = k.split('\u0000');
  const sims = [];
  for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) sims.push(dice(runs[i].mask, runs[j].mask));
  const metric = f => ({values: runs.map(r => r[f]), mean: mean(runs.map(r => r[f])), cv: cv(runs.map(r => r[f]))});
  cells.push({model, task, n: runs.length, similarity: mean(sims), providers: [...new Set(runs.map(r => r.provider))],
    requests: metric('requests'), seconds: metric('seconds'), moves: metric('moves'), cost: metric('cost'), outputTokens: metric('outputTokens')});
}
const models = [...new Set(cells.map(c => c.model))].sort().map(model => {
  const mine = cells.filter(c => c.model === model);
  const avg = f => mean(mine.map(c => f(c)));
  return {model, prompts: mine.length, similarity: avg(c => c.similarity), cvRequests: avg(c => c.requests.cv), cvSeconds: avg(c => c.seconds.cv),
    cvMoves: avg(c => c.moves.cv), cvCost: avg(c => c.cost.cv), cvOutputTokens: avg(c => c.outputTokens.cv),
    providers: [...new Set(trials.filter(t => t.model === model).map(t => t.provider))]};
});
console.log(JSON.stringify({models, cells}, null, 2));
