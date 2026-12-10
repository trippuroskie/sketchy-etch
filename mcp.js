import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { screenPng } from './screen-png.js';
import { stepsSchema } from './drawing.js';

const base = 'http://127.0.0.1:' + Number(process.env.SKETCHY_ETCH_PORT || 4317);
const server = new McpServer({ name: 'sketchy-etch', version: '1.0.0' });
async function request(op) {
  let response;
  try {
    response = await fetch(base + (op ? '/command' : '/state'), op && {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(op)
    });
  } catch {
    throw new Error('Start the drawing server with npm start. Expected ' + base);
  }
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}
const result = value => ({ type: 'text', text: JSON.stringify(value) });
server.registerTool('turn_knobs', {
  description: 'Draw connected segments using relative pixel offsets. Positive x moves right and positive y moves down. Each endpoint is clamped to the screen.',
  inputSchema: { steps: stepsSchema }
}, async ({steps}) => ({content:[result(await request({action:'turn',steps}))]}));
server.registerTool('inspect_screen', {
  description: 'Read the current drawing as a PNG plus pen coordinates, screen dimensions and segment count.'
}, async () => {
  const {bitmap, ...state} = await request();
  return {content:[result(state),{type:'image',mimeType:'image/png',data:screenPng({ bitmap, ...state }).toString('base64')}]};
});
server.registerTool('clear_screen', {description:'Erase the drawing and return the pen to the center.'},
  async () => ({content:[result(await request({action:'clear'}))]}));
await server.connect(new StdioServerTransport());
