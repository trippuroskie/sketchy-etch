import { fileURLToPath } from 'node:url';
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createDrawing, stepsSchema } from '../drawing.js';
import { screenPng } from '../screen-png.js';

const tasks = {
  castle: 'Draw a recognizable castle with two towers, a crenellated wall, and an arched gate.',
  bicycle: 'Draw a recognizable bicycle with two wheels, a triangular frame, handlebars, and a seat.',
  sailboat: 'Draw a recognizable sailboat with a hull, a mast, two sails, and waves.',
  pelican: 'Draw a recognizable pelican riding a bicycle, with the pelican\'s long beak and throat pouch, two bicycle wheels, a frame, and the pelican seated on the bike.',
  mountains: 'Draw a recognizable mountain landscape with three mountain peaks, the middle one tallest, a lake at their base, two pine trees, and a sun in the sky.',
  lighthouse: 'Draw a recognizable lighthouse on rocks with a large ocean wave breaking against it, showing the tower, the lantern room at the top with light beams, the rocks, and a curling wave with spray hitting the base.',
  cube: 'Draw a recognizable Rubik\'s cube in 3D perspective, with three visible faces each divided into a 3×3 grid of squares.'
};
const [model, task = 'castle', settings = 'unspecified'] = process.argv.slice(2);
if (!model || !Object.hasOwn(tasks, task)) {
  throw new Error('Usage: node benchmark/run.js MODEL_ID castle|bicycle|sailboat|mountains|pelican|lighthouse|cube [SETTINGS]');
}
const limits = { steps: 1500, inspections: 20 };
const prompt = tasks[task] + ' Start at (160,100) on a blank 320×200 screen. Every move leaves a connected line. You may retrace. Use up to 1500 relative steps and 20 inspections. Call submit when finished.';
const root = resolve(process.env.SKETCHY_ETCH_RESULTS || fileURLToPath(new URL('../runs/', import.meta.url)));
mkdirSync(root, {recursive: true});
let dir;
function trialDir() {
  if (!dir) {
    dir = mkdtempSync(join(root, 'trial-'));
    console.error('Benchmark artifacts:', dir);
  }
  return dir;
}
const drawing = createDrawing();
const metrics = { steps: 0, knobCalls: 0, inspections: 0, rejectedCalls: 0, travelPixels: 0 };
let startedAt, submittedAt;
const server = new McpServer({name: 'sketchy-etch-benchmark', version: '1.0.0'}, {instructions: prompt});
const text = value => ({type: 'text', text: JSON.stringify(value)});
function record(tool, args, status) {
  const at = new Date().toISOString();
  if (!startedAt) {
    startedAt = at;
    trialDir();
    writeFileSync(join(dir, 'drawing.png'), screenPng(drawing.snapshot()));
  }
  appendFileSync(join(trialDir(), 'trace.jsonl'), JSON.stringify({at, tool, args, status, ...drawing.summary()}) + '\n');
}
function save() {
  const result = {version: 1, model, settings, task, prompt, limits, status: submittedAt ? 'submitted' : 'incomplete',
    startedAt, submittedAt, ...drawing.summary(), ...metrics};
  writeFileSync(join(dir, 'result.tmp'), JSON.stringify(result, null, 2));
  renameSync(join(dir, 'result.tmp'), join(dir, 'result.json'));
}
function reject(tool, args, reason) {
  metrics.rejectedCalls++;
  record(tool, args, reason);
  save();
  return {isError: true, content: [text(reason)]};
}
function checkpoint() {
  writeFileSync(join(dir, 'drawing.tmp'), screenPng(drawing.snapshot()));
  renameSync(join(dir, 'drawing.tmp'), join(dir, 'drawing.png'));
  save();
}
server.registerTool('get_task', {description: 'Read the drawing prompt and limits.'}, () => {
  record('get_task', {}, 'ok');
  save();
  return {content: [text({prompt, limits})]};
});
server.registerTool('turn_knobs', {
  description: 'Move the pen in connected relative steps. Positive dx is right and positive dy is down. Endpoints clamp at the edges.',
  inputSchema: {steps: stepsSchema}
}, ({steps}) => {
  if (submittedAt || metrics.steps + steps.length > limits.steps)
    return reject('turn_knobs', {steps}, submittedAt ? 'Already submitted' : 'Step limit exceeded');
  for (const step of steps) {
    const before = drawing.summary();
    drawing.turn(step);
    const after = drawing.summary();
    metrics.travelPixels += Math.hypot(after.x - before.x, after.y - before.y);
  }
  metrics.steps += steps.length;
  metrics.knobCalls++;
  record('turn_knobs', {steps}, 'ok');
  checkpoint();
  return {content: [text({...drawing.summary(), remainingSteps: limits.steps - metrics.steps})]};
});
server.registerTool('inspect_screen', {description: 'See the current drawing and pen position.'}, () => {
  if (submittedAt || metrics.inspections >= limits.inspections)
    return reject('inspect_screen', {}, submittedAt ? 'Already submitted' : 'Inspection limit exceeded');
  metrics.inspections++;
  record('inspect_screen', {}, 'ok');
  save();
  return {content: [text(drawing.summary()), {type:'image', mimeType:'image/png', data:screenPng(drawing.snapshot()).toString('base64')}]};
});
server.registerTool('submit', {description: 'Finish this trial and save the final drawing.'}, () => {
  submittedAt ??= new Date().toISOString();
  record('submit', {}, 'ok');
  save();
  return {content: [text({submitted: true, ...drawing.summary(), ...metrics})]};
});
await server.connect(new StdioServerTransport());
