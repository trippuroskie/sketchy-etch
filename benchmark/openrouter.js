// Runs one benchmark trial with an OpenRouter model.
// Usage: OPENROUTER_API_KEY=... node benchmark/openrouter.js MODEL_ID castle|bicycle|sailboat|mountains|pelican|lighthouse|cube [SETTINGS]
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const [model, task = 'castle', settings = 'OpenRouter defaults'] = process.argv.slice(2);
const key = process.env.OPENROUTER_API_KEY;
if (!model || !key) throw new Error('Usage: OPENROUTER_API_KEY=... node benchmark/openrouter.js MODEL_ID castle|bicycle|sailboat|mountains|pelican|lighthouse|cube [SETTINGS]');
const maxTurns = Number(process.env.SKETCHY_ETCH_MAX_TURNS || 60);
const maxCost = Number(process.env.SKETCHY_ETCH_MAX_COST || 1);
const instruction = 'Use only the sketchy-etch-benchmark tools. Call get_task, draw the requested subject, then submit.';

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL('./run.js', import.meta.url)), model, task, settings + ' · OpenRouter harness'],
  env: {...process.env},
  stderr: 'pipe'
});
let dir;
transport.stderr.on('data', chunk => {
  const text = chunk.toString();
  dir ??= text.match(/Benchmark artifacts: (.+)/)?.[1].trim();
  if (!text.startsWith('Benchmark artifacts:')) process.stderr.write(text);
});
const client = new Client({name: 'sketchy-etch-openrouter', version: '1.0.0'});
await client.connect(transport);
const tools = (await client.listTools()).tools.map(t => ({type: 'function', function: {
  name: t.name, description: t.description || '', parameters: t.inputSchema || {type: 'object', properties: {}}
}}));

const usage = {cost: 0, promptTokens: 0, completionTokens: 0, requests: 0};
const messages = [{role: 'user', content: instruction}];
let submitted = false, servedBy, stopReason = 'running';
function saveHarness() {
  if (!dir) return;
  writeFileSync(join(dir, 'harness.json'), JSON.stringify({harness: 'openrouter', model, servedBy, stopReason, ...usage}, null, 2));
}

try {
  for (let turn = 0; turn < maxTurns && !submitted; turn++) {
    if (usage.cost >= maxCost) { stopReason = `cost cap $${maxCost}`; break; }
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'Sketchy Etch benchmark'},
      body: JSON.stringify({model, messages, tools, usage: {include: true}})
    });
    const body = await res.json();
    if (!res.ok || body.error) throw new Error(`OpenRouter ${res.status}: ${JSON.stringify(body.error || body)}`);
    usage.requests++;
    usage.cost += body.usage?.cost || 0;
    usage.promptTokens += body.usage?.prompt_tokens || 0;
    usage.completionTokens += body.usage?.completion_tokens || 0;
    servedBy ??= body.provider;
    const message = body.choices[0].message;
    messages.push({role: 'assistant', content: message.content || '', tool_calls: message.tool_calls});
    if (!message.tool_calls?.length) {
      // Nudge once if the model stops talking to the tools; give up on a second plain reply.
      if (messages.at(-2)?.content === 'Continue using the tools. Call submit when the drawing is finished.') { stopReason = 'model stopped calling tools'; break; }
      messages.push({role: 'user', content: 'Continue using the tools. Call submit when the drawing is finished.'});
      continue;
    }
    const images = [];
    for (const call of message.tool_calls) {
      let args = {};
      try { args = JSON.parse(call.function.arguments || '{}'); } catch {}
      const result = await client.callTool({name: call.function.name, arguments: args});
      const text = result.content.filter(c => c.type === 'text').map(c => c.text).join('\n');
      images.push(...result.content.filter(c => c.type === 'image'));
      messages.push({role: 'tool', tool_call_id: call.id, content: (result.isError ? 'Error: ' : '') + text});
      if (call.function.name === 'submit' && !result.isError) submitted = true;
    }
    // Tool messages are text-only on most providers, so screenshots follow as a user message.
    if (images.length) messages.push({role: 'user', content: [
      {type: 'text', text: 'Screen from inspect_screen:'},
      ...images.map(i => ({type: 'image_url', image_url: {url: `data:${i.mimeType};base64,${i.data}`}}))
    ]});
    saveHarness();
  }
  if (submitted) stopReason = 'submitted';
  else if (stopReason === 'running') stopReason = 'turn limit';
} catch (error) {
  stopReason = 'error: ' + error.message;
  throw error;
} finally {
  saveHarness();
  await client.close();
  console.log(JSON.stringify({model, trial: dir, stopReason, cost: usage.cost, requests: usage.requests}));
}
