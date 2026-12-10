import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDrawing } from '../drawing.js';
import { screenPng } from '../screen-png.js';

const toy = fileURLToPath(new URL('../public/toy.jpg', import.meta.url));
const fps = 24, stepsPerSecond = 24;

export function renderTrial(dir) {
  const run = JSON.parse(readFileSync(join(dir, 'result.json')));
  if (run.status !== 'submitted') throw new Error('Cannot render unfinished trial: ' + dir);
  const trace = readFileSync(join(dir, 'trace.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const steps = trace.filter(e => e.tool === 'turn_knobs' && e.status === 'ok').flatMap(e => e.args.steps);
  const drawing = createDrawing();
  const scratch = mkdtempSync(join(tmpdir(), 'sketchy-etch-video-'));
  try {
    // Composite each ink mask onto the original glass, preserving its texture.
    const mask = Buffer.alloc(320 * 200);
    const chunks = [];
    function capture() {
      const bits = Buffer.from(drawing.snapshot().bitmap, 'base64');
      for (let i = 0; i < mask.length; i++) mask[i] = bits[i >> 3] & (1 << (i & 7)) ? 255 : 0;
      chunks.push(Buffer.from(mask));
    }
    capture();
    for (const step of steps) { drawing.turn(step); capture(); }
    if (run.moves !== drawing.summary().moves || !screenPng(drawing.snapshot()).equals(readFileSync(join(dir, 'drawing.png'))))
      throw new Error('Replayed trace differs from the submitted drawing: ' + dir);
    const frames = join(scratch, 'mask.gray');
    writeFileSync(frames, Buffer.concat(chunks));
    function ffmpeg(args) {
      const r = spawnSync('ffmpeg', ['-v','error','-y',...args], {encoding:'utf8'});
      if (r.error || r.status !== 0) throw r.error || new Error(r.stderr);
    }
    const film = join(dir, 'replay.mp4');
    const filter = '[0:v]scale=750:622[base];[1:v]scale=469:332:flags=neighbor,format=gray[alpha];color=c=0x343733:s=470x332:r=24,format=rgb24,crop=469:332[color];[color][alpha]alphamerge[ink];[base][ink]overlay=140:135:shortest=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=1[v]';
    ffmpeg(['-loop','1','-framerate',String(fps),'-i',toy,'-f','rawvideo','-pixel_format','gray','-video_size','320x200','-framerate',String(stepsPerSecond),'-i',frames,'-filter_complex',filter,'-map','[v]','-t',String(chunks.length / fps + 1),'-an','-c:v','libx264','-crf','18','-movflags','+faststart',film]);
    ffmpeg(['-sseof','-0.5','-i',film,'-frames:v','1',join(dir,'poster.png')]);
  } finally { rmSync(scratch,{recursive:true,force:true}); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const dir of process.argv.slice(2)) renderTrial(dir);
}
