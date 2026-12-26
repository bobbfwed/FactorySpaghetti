// The small pictures of the looks of the board (the host's choice in the lobby and the game menu):
// public/themes/thumbs/<theme id>.webp, 320 x 200, each at most 20 KB. Development only.
//
//   node tools/designs/thumbs.mjs <theme id>=<picture.png> [more ...] [--at 0.36,0.5,0.3] [--out <dir>]
//     --at x,y,w   the part to show: its centre and its width as shares of the picture (the height
//                  follows from 320 x 200). One picture may have its own: survey=board.png@0.4,0.5,0.25
//
// Take the pictures with tools/designs/shoot.mjs (the view "board", the same for every theme), so
// all the small pictures show the same part of the same board. `sharp` comes with other packages.

import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const W = 320, H = 200, MAX_BYTES = 20_000;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
let at = '0.36,0.5,0.3', out = join(root, 'public/themes/thumbs');
const jobs = [];
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--at') { at = args[++i]; continue; }
  if (args[i] === '--out') { out = resolve(args[++i]); continue; }
  const m = /^([a-z]+)=(.+?)(?:@([\d.]+,[\d.]+,[\d.]+))?$/.exec(args[i]);
  if (!m) { console.error(`not understood: ${args[i]}\nusage: node tools/designs/thumbs.mjs <theme id>=<picture.png>[@x,y,w] ... [--at x,y,w] [--out dir]`); process.exit(2); }
  jobs.push({ id: m[1], file: m[2], at: m[3] });
}
if (!jobs.length) { console.error('usage: node tools/designs/thumbs.mjs <theme id>=<picture.png>[@x,y,w] ... [--at x,y,w] [--out dir]'); process.exit(2); }
mkdirSync(out, { recursive: true });

for (const job of jobs) {
  const { width, height } = await sharp(job.file).metadata();
  const [cx, cy, share] = (job.at ?? at).split(',').map(Number);
  const w = Math.min(width, Math.round(width * share), Math.floor(height * W / H)), h = Math.round(w * H / W);
  const left = Math.max(0, Math.min(width - w, Math.round(cx * width - w / 2)));
  const top = Math.max(0, Math.min(height - h, Math.round(cy * height - h / 2)));
  const small = await sharp(job.file).extract({ left, top, width: w, height: h }).resize(W, H).toBuffer();
  let data, quality = 88;
  do { quality -= 6; data = await sharp(small).webp({ quality, effort: 6 }).toBuffer(); } while (data.length > MAX_BYTES && quality > 30);
  const file = join(out, `${job.id}.webp`);
  writeFileSync(file, data);
  console.log(`${file}  ${data.length} bytes, quality ${quality}, from ${w} x ${h}`);
  if (data.length > MAX_BYTES) process.exitCode = 1;
}
