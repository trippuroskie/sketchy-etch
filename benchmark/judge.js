// Scores drawings with vision-model judges through OpenRouter.
// Usage: OPENROUTER_API_KEY=... SKETCHY_ETCH_RESULTS=runs/post node benchmark/judge.js [--all] [--judges a,b,c]
// Default scores the calibration sample into calibration/judges.json; --all scores every submitted trial into scores.json.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { rubrics, scales } from './rubrics.js';

const {values: opt} = parseArgs({options: {all: {type: 'boolean', default: false},
  judges: {type: 'string', default: 'anthropic/claude-opus-5.5,openai/gpt-6.2-sol,google/gemini-4-neon'},
  concurrency: {type: 'string', default: '6'}}});
const key = process.env.OPENROUTER_API_KEY;
if (!key) throw new Error('Set OPENROUTER_API_KEY');
const root = resolve(process.env.SKETCHY_ETCH_RESULTS || fileURLToPath(new URL('../runs/', import.meta.url)));
const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } };
const outPath = opt.all ? join(root, 'scores.json') : join(root, 'calibration', 'judges.json');

const trialIds = opt.all
  ? readdirSync(root).filter(n => n.startsWith('trial-') && readJson(join(root, n, 'result.json'), {}).status === 'submitted')
  : readJson(join(root, 'calibration', 'sample.json'), []).map(s => s.trial);
const out = readJson(outPath, {});
const jobs = [];
for (const judge of opt.judges.split(','))
  for (const id of trialIds) if (!out[judge]?.[id]) jobs.push({judge, id});
console.error(`${jobs.length} judgments to run → ${outPath}`);

async function judgeOne({judge, id}) {
  const run = readJson(join(root, id, 'result.json'), {});
  const features = rubrics[run.task];
  const image = readFileSync(join(root, id, 'drawing.png')).toString('base64');
  const text = `You are judging a drawing made on Sketchy Etch, a virtual line-drawing toy: one continuous dark line on a gray 320×200 screen, so stray connecting lines are expected and should only count against the drawing when they hurt readability. Judge only what is visible.

The artist was asked: "${run.prompt.split(' Start at (')[0]}"

Required features, in order:
${features.map((f, i) => `${i + 1}. ${f}`).join('\n')}

Give two independent scores.
${scales.correctness}
${scales.detail}

Reply with only JSON: {"features": [true or false for each required feature, in order], "correctness": integer 1-10, "detail": integer 1-10, "rationale": "one or two sentences covering both scores"}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', headers: {'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'Sketchy Etch benchmark judge'},
      body: JSON.stringify({model: judge, usage: {include: true}, messages: [{role: 'user', content: [
        {type: 'text', text}, {type: 'image_url', image_url: {url: `data:image/png;base64,${image}`}}]}]})
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) { console.error(`${judge} ${id}: ${JSON.stringify(body.error || res.status)}`); continue; }
    const content = body.choices?.[0]?.message?.content || '';
    try {
      const parsed = JSON.parse(content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1));
      if (!Array.isArray(parsed.features) || parsed.features.length !== features.length || !(parsed.correctness >= 1 && parsed.correctness <= 10) || !(parsed.detail >= 1 && parsed.detail <= 10)) throw new Error('bad shape');
      return {features: parsed.features.map(Boolean), overall: Math.round(parsed.correctness), correctness: Math.round(parsed.correctness), detail: Math.round(parsed.detail), rationale: String(parsed.rationale || ''), cost: body.usage?.cost || 0};
    } catch { console.error(`${judge} ${id}: unparseable reply, retrying`); }
  }
  return null;
}

let spent = 0, done = 0;
const workers = Array.from({length: Number(opt.concurrency)}, async () => {
  while (jobs.length) {
    const job = jobs.shift();
    const result = await judgeOne(job);
    done++;
    if (result) { (out[job.judge] ??= {})[job.id] = result; spent += result.cost; writeFileSync(outPath, JSON.stringify(out, null, 2)); }
    console.error(`[${done}] ${job.judge} ${job.id} → ${result ? `correct ${result.correctness} · detail ${result.detail}` : 'failed'} · total $${spent.toFixed(3)}`);
  }
});
await Promise.all(workers);
console.log(JSON.stringify({judgments: done, spent: Number(spent.toFixed(4)), out: outPath}));
