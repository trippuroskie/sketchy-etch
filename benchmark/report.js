// Builds docs/data.json (and data.js) for the results page, published with GitHub Pages from docs/.
// Usage: SKETCHY_ETCH_RESULTS=runs/post node benchmark/report.js
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rubrics } from './rubrics.js';

const root = resolve(process.env.SKETCHY_ETCH_RESULTS || fileURLToPath(new URL('../runs/post/', import.meta.url)));
const outDir = fileURLToPath(new URL('../docs/', import.meta.url));
const readJson = (file, fallback = null) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } };
const mean = v => v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
const sd = v => { const m = mean(v); return Math.sqrt(mean(v.map(x => (x - m) ** 2))); };
const round = (x, d = 3) => x == null ? null : Math.round(x * 10 ** d) / 10 ** d;

const scores = readJson(join(root, 'scores.json'), {});
const judges = Object.keys(scores);
const consistency = readJson(join(root, 'consistency.json'), {models: []});

const trials = [];
for (const id of readdirSync(root).filter(n => n.startsWith('trial-')).sort()) {
  const run = readJson(join(root, id, 'result.json'));
  const harness = readJson(join(root, id, 'harness.json'), {});
  if (!run || !harness.stopReason || harness.stopReason === 'running') continue;
  const calls = readFileSync(join(root, id, 'trace.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l))
    .filter(e => e.tool === 'turn_knobs' && e.status === 'ok').map(e => e.args.steps.flatMap(s => [s.dx, s.dy]));
  const lastTrace = JSON.parse(readFileSync(join(root, id, 'trace.jsonl'), 'utf8').trim().split('\n').at(-1));
  const seconds = (Date.parse(run.submittedAt || lastTrace.at) - Date.parse(run.startedAt)) / 1000;
  const judged = judges.map(j => scores[j][id]).filter(Boolean);
  trials.push({id, model: run.model, task: run.task, submitted: run.status === 'submitted', stopReason: harness.stopReason,
    rerun: /rerun/.test(run.settings), seconds: round(seconds, 1), moves: run.moves, inspections: run.inspections, knobCalls: run.knobCalls,
    requests: harness.requests, cost: round(harness.cost, 4), outputTokens: harness.completionTokens, servedBy: harness.servedBy,
    correctness: judged.length ? round(mean(judged.map(s => s.correctness)), 2) : null,
    detail: judged.length ? round(mean(judged.map(s => s.detail)), 2) : null,
    features: judged.length ? rubrics[run.task].map((_, i) => round(mean(judged.map(s => s.features[i] ? 1 : 0)), 2)) : null,
    judges: Object.fromEntries(judges.filter(j => scores[j][id]).map(j => [j, {c: scores[j][id].correctness, d: scores[j][id].detail, r: scores[j][id].rationale}])),
    calls});
}

// Scored set: submitted trials. A rerun stands in for the capped run it replaced; capped runs still count for completion and spend.
const tasks = [...new Set(trials.map(t => t.task))];
const models = [...new Set(trials.map(t => t.model))].sort();
const scored = trials.filter(t => t.submitted && t.correctness != null);
const modelStats = models.map(model => {
  const mine = trials.filter(t => t.model === model && !t.rerun);
  const ok = scored.filter(t => t.model === model);
  const perPrompt = tasks.map(task => ok.filter(t => t.task === task)).filter(g => g.length);
  const promptMeans = f => perPrompt.map(g => mean(g.map(f)));
  const ci = v => v.length > 1 ? 1.96 * sd(v) / Math.sqrt(v.length - 1) : 0;
  const c = promptMeans(t => t.correctness), d = promptMeans(t => t.detail);
  const cons = consistency.models.find(m => m.model === model) || {};
  return {model, trials: mine.length, completed: mine.filter(t => t.submitted).length,
    correctness: round(mean(c), 2), correctnessCi: round(ci(c), 2), detail: round(mean(d), 2), detailCi: round(ci(d), 2),
    costPerDrawing: round(mean(mine.map(t => t.cost)), 4), totalCost: round(mine.reduce((a, t) => a + t.cost, 0), 2),
    seconds: round(mean(ok.map(t => t.seconds)), 1), moves: Math.round(mean(ok.map(t => t.moves))), inspections: round(mean(ok.map(t => t.inspections)), 1),
    requests: round(mean(ok.map(t => t.requests)), 1), outputTokens: Math.round(mean(ok.map(t => t.outputTokens))),
    similarity: round(cons.similarity, 2), cvCost: round(cons.cvCost, 2), cvSeconds: round(cons.cvSeconds, 2), cvMoves: round(cons.cvMoves, 2),
    cvRequests: round(cons.cvRequests, 2), providers: cons.providers || [...new Set(mine.map(t => t.servedBy))],
    byTask: Object.fromEntries(tasks.map(task => { const g = ok.filter(t => t.task === task); return [task, g.length ? {c: round(mean(g.map(t => t.correctness)), 2), d: round(mean(g.map(t => t.detail)), 2)} : null]; }))};
});

const prompts = Object.fromEntries(tasks.map(task => [task, trials.find(t => t.task === task) && readJson(join(root, trials.find(t => t.task === task).id, 'result.json')).prompt.split(' Start at (')[0]]));
const calibration = (() => {
  const human = readJson(join(root, 'calibration', 'human.json'), {});
  return {rated: Object.keys(human).length};
})();
mkdirSync(outDir, {recursive: true});
const data = {generated: new Date().toISOString(), judges, tasks, prompts, rubrics: Object.fromEntries(tasks.map(t => [t, rubrics[t]])),
  calibration, models: modelStats, trials, totalCost: round(trials.reduce((a, t) => a + t.cost, 0), 2)};
writeFileSync(join(outDir, 'data.json'), JSON.stringify(data));
// data.js lets index.html open straight from disk, where browsers block fetch().
writeFileSync(join(outDir, 'data.js'), 'window.SKETCHY_DATA=' + JSON.stringify(data) + ';\n');
console.error(`${trials.length} trials, ${scored.length} scored, ${models.length} models → ${join(outDir, 'data.json')}`);
