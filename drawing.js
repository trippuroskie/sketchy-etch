import { z } from 'zod';

export const stepSchema = z.object({ dx: z.int().min(-319).max(319), dy: z.int().min(-199).max(199) });
export const stepsSchema = z.array(stepSchema).min(1).max(256);

export function createDrawing() {
  const width = 320, height = 200;
  const ink = Buffer.alloc(width * height / 8);
  let x, y, moves;
  function clear() {
    ink.fill(0);
    x = width / 2;
    y = height / 2;
    moves = 0;
  }
  clear();
  function mark() {
    const i = y * width + x;
    ink[i >> 3] |= 1 << (i & 7);
  }
  function turn({ dx, dy }) {
    const endX = Math.max(0, Math.min(width - 1, x + dx));
    const endY = Math.max(0, Math.min(height - 1, y + dy));
    if (endX === x && endY === y) return;
    const ax = Math.abs(endX - x), ay = Math.abs(endY - y);
    const sx = Math.sign(endX - x), sy = Math.sign(endY - y);
    let error = ax - ay;
    mark();
    while (x !== endX || y !== endY) {
      const twice = 2 * error;
      if (twice > -ay) { error -= ay; x += sx; }
      if (twice < ax) { error += ax; y += sy; }
      mark();
    }
    moves++;
  }
  const summary = () => ({ width, height, x, y, moves });
  function strokeTo(to) {
    mark();
    turn({ dx: to.x - x, dy: to.y - y });
  }
  const snapshot = () => ({ ...summary(), bitmap: ink.toString('base64') });
  return { clear, turn, strokeTo, summary, snapshot };
}
