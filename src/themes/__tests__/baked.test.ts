// The baked faces of the chit-board themes (public/themes/<theme>, written by
// `node tools/designs/bake.mjs`) fit the drawing code they were baked from, and the manifest lists
// every face the theme has. A theme that has not been baked is painted in the browser instead, and
// is not checked here.

import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BAKED_DIR, BLEED, extent, faceFile, variantsOf, type BakeManifest } from '../lib/face';
import { pieceInfo } from '../lib/pieceInfo';
import { PIECE_KINDS, type FlatDesign } from '../lib/types';
import survey from '../survey';
import mainboard from '../mainboard';

const ROOT = join(__dirname, '..', '..', '..');
const DESIGNS: Readonly<Record<string, FlatDesign>> = { survey, mainboard };

/** As tools/designs/bake.mjs: the files a theme's pictures are drawn from, and one hash over them. */
function sourceFiles(dir: string): string[] {
  const walk = (d: string): string[] => readdirSync(join(ROOT, d)).flatMap(f => (statSync(join(ROOT, d, f)).isDirectory() ? walk(`${d}/${f}`) : [`${d}/${f}`]));
  return [...walk(`src/themes/${dir}`), ...walk(`src/themes/shared-${dir}`), 'src/themes/lib/face.ts', 'src/themes/lib/flat.ts', 'src/themes/lib/noise.ts', 'src/themes/lib/pieceInfo.ts'].filter(f => !f.includes('__tests__')).sort();
}
function sourceHash(files: readonly string[]): string {
  const h = createHash('sha256');
  for (const f of files) { h.update(f); h.update('\0'); h.update(readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n')); h.update('\0'); }
  return h.digest('hex').slice(0, 16);
}

describe('baked faces of the chit-board themes', () => {
  it('every baked theme is one of the designs that say where their faces are', () => {
    expect(Object.values(BAKED_DIR).sort()).toEqual(Object.keys(DESIGNS).sort());
    for (const [dir, d] of Object.entries(DESIGNS)) expect(BAKED_DIR[d.id]).toBe(dir);
  });

  for (const [dir, design] of Object.entries(DESIGNS)) {
    const folder = join(ROOT, 'public', 'themes', dir), file = join(folder, 'manifest.json');
    it.skipIf(!existsSync(file))(`${dir}: the pictures were baked from the drawing code as it is now`, () => {
      const m = JSON.parse(readFileSync(file, 'utf8')) as BakeManifest;
      expect(m.design).toBe(design.id);
      expect(m.bleed).toBe(BLEED);
      expect(m.source, `the drawing code of "${dir}" has changed: bake again with  node tools/designs/bake.mjs ${dir}`).toBe(sourceHash(sourceFiles(dir)));
    });
    it.skipIf(!existsSync(file))(`${dir}: every face is there, in the size the piece needs`, () => {
      const m = JSON.parse(readFileSync(file, 'utf8')) as BakeManifest;
      const wanted = PIECE_KINDS.flatMap(kind => Array.from({ length: variantsOf(design, kind) }, (_, variant) => ({ kind, variant })));
      expect(m.faces.map(f => f.file).sort()).toEqual(wanted.map(f => faceFile(f.kind, f.variant)).sort());
      let bytes = 0;
      for (const f of m.faces) {
        const { hx, hz } = extent(pieceInfo(f.kind));
        expect(f.mmW).toBeCloseTo(hx * 2, 2);
        expect(f.mmH).toBeCloseTo(hz * 2, 2);
        expect(f.w).toBe(Math.round(hx * 2 * m.pxPerMm));
        expect(f.h).toBe(Math.round(hz * 2 * m.pxPerMm));
        expect(existsSync(join(folder, f.file)), f.file).toBe(true);
        bytes += statSync(join(folder, f.file)).size;
      }
      // A theme's pictures stay under 2.5 MB.
      expect(bytes).toBeLessThan(2.5 * 1048576);
    });
  }
});
