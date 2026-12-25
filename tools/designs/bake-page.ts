// The page tools/designs/bake.mjs opens: paints the faces of the two chit-board themes with their
// own drawing code and hands them over as PNG. Development only; nothing here is in the game's build.

import survey from '../../src/themes/survey';
import mainboard from '../../src/themes/mainboard';
import { dieLineSvg, extent, finishedFace, paintFace, variantsOf } from '../../src/themes/lib/face';
import { pieceInfo } from '../../src/themes/lib/pieceInfo';
import { PIECE_KINDS, type FlatDesign, type PieceKind } from '../../src/themes/lib/types';

const designs: Record<string, FlatDesign> = { survey, mainboard };
const of = (dir: string): FlatDesign => { const d = designs[dir]; if (!d) throw new Error(`No theme "${dir}": ${Object.keys(designs).join(', ')}`); return d; };

const api = {
  themes: (): string[] => Object.keys(designs),
  design: (dir: string): string => of(dir).id,
  /** Every face of a theme, with the millimetres its picture covers. */
  faces: (dir: string): { kind: PieceKind; variant: number; mmW: number; mmH: number }[] =>
    PIECE_KINDS.flatMap(kind => Array.from({ length: variantsOf(of(dir), kind) }, (_, variant) => { const { hx, hz } = extent(pieceInfo(kind)); return { kind, variant, mmW: hx * 2, mmH: hz * 2 }; })),
  /** One face as a PNG data address. `finished`: as the table shows it (wandering cut, wear); else the bare art for print. */
  face: (dir: string, kind: PieceKind, variant: number, pxPerMm: number, finished: boolean): { url: string; w: number; h: number } => {
    const c = finished ? finishedFace(of(dir), kind, variant, pxPerMm) : paintFace(of(dir), kind, variant, pxPerMm);
    return { url: c.toDataURL('image/png'), w: c.width, h: c.height };
  },
  dieLine: (kind: PieceKind): string => dieLineSvg(pieceInfo(kind)),
};
(window as unknown as { __bake: typeof api; __ready: boolean }).__bake = api;
(window as unknown as { __ready: boolean }).__ready = true;
