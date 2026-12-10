import { createDrawing, stepsSchema } from './drawing.js';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';

const port = Number(process.env.SKETCHY_ETCH_PORT || 4317);
const host = '127.0.0.1';
const origin = `http://${host}:${port}`;
const drawing = createDrawing();
const clients = new Set();
const snapshot = () => JSON.stringify(drawing.snapshot());
const frame = () => 'data: ' + snapshot() + '\n\n';
const point = z.object({ x: z.int().min(0).max(319), y: z.int().min(0).max(199) });
const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('turn'), steps: stepsSchema }),
  z.object({ action: z.literal('stroke'), to: point }),
  z.object({ action: z.literal('clear') })
]);
const files = new Map([['/sketchy-toy.jpg',['sketchy-toy.jpg','image/jpeg']], ['/', ['index.html','text/html']], ['/app.js',['app.js','text/javascript']], ['/style.css',['style.css','text/css']]]);
http.createServer(async (req, res) => {
  const send = (code, type, body) => { res.writeHead(code, {'Content-Type': type, 'Cache-Control':'no-store'}); res.end(body); };
  if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin))
    return send(403,'text/plain','Local requests only');
  const path = req.url.split("?")[0];
  try {
    if (req.method === 'GET' && files.has(path)) {
      const [name, type] = files.get(path);
      const body = await readFile(new URL('./public/' + name, import.meta.url)).catch(() => null);
      return body ? send(200,type,body) : send(404,'text/plain','Not found');
    }
    if (req.method === 'GET' && req.url === '/state') return send(200,'application/json',snapshot());
    if (req.method === 'GET' && req.url === '/events') {
      res.writeHead(200, {'Content-Type':'text/event-stream', 'Cache-Control':'no-cache'});
      res.write(frame());
      clients.add(res);
      res.on('close', () => clients.delete(res));
      return;
    }
    if (req.method === 'POST' && req.url === '/command') {
      if (req.headers['content-type'] !== 'application/json') return send(415,'text/plain','Expected JSON');
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 32768) return send(413,'text/plain','Command too large');
        chunks.push(chunk);
      }
      const op = command.parse(JSON.parse(Buffer.concat(chunks).toString()));
      if (op.action === 'clear') drawing.clear();
      else if (op.action === 'stroke') drawing.strokeTo(op.to);
      else op.steps.forEach(drawing.turn);
      const update = frame();
      for (const client of clients) {
        if (client.writableLength > 262144) client.destroy();
        else client.write(update);
      }
      return send(200,'application/json',JSON.stringify(drawing.summary()));
    }
    send(404,'text/plain','Unknown route');
  } catch (e) {
    send(e instanceof SyntaxError || e instanceof z.ZodError ? 400 : 500,'text/plain','Request failed');
  }
}).listen(port,host,() => console.log('Sketchy Etch at ' + origin));
