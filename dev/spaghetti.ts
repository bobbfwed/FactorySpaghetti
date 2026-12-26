// Development page (not part of the production build): the belt-spaghetti board of the README
// picture (src/play/__tests__/spaghettiFixture.ts: a 4-player late game played by Hard Bots, with
// long routes added as legal belt moves). Two modes:
//   /dev/spaghetti.html             numbers, densest areas; stores the game on this device as the
//                                   saved game of room SPAGH (seen by Ann) and offers a .fsgame file
//   /dev/spaghetti.html?show=table  the bare 3D table with that position, full window, no game
//                                   interface; window.__shot steers the camera for screenshots
// Options: seed=N (another seed with the same recipe); with show=table also theme=printed|survey|
// mainboard|colony|frost.

import { RECIPE, buildSpaghetti, denseAreas, names, type Built } from '../src/play/__tests__/spaghettiFixture';
import { packSaveFile, toSave } from '../src/session/save';
import { localStorageStore, writeSave } from '../src/session/store';
import type { PlayerColor, Table, Target } from '../src/table/types';
import { themeOf } from '../src/themes';
import { bufferSlotWorld, pointNormal, pointWorld, positionsWithRole, beltCurve, sampleCurve } from '../src/table/layout';

declare const __APP_VERSION__: string;

const params = new URLSearchParams(location.search);
const status = document.getElementById('status')!;

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function build(): Built | null {
  const seed = Number(params.get('seed') ?? RECIPE.seed);
  return buildSpaghetti({ ...RECIPE, seed });
}

function numbers(b: Built): string[] {
  const s = b.stats, r = b.recipe;
  return [
    `Seed ${s.seed}, round ${s.round}, move ${s.seq}. Ann (seat 1, Blue) is a person, in her actions step; Bea, Cy and Dee are Hard Bots.`,
    `Belts: ${s.belts} in all; by player ${s.beltsByPlayer.map((n, i) => `${names(i)} ${n}`).join(', ')}.`,
    `Of these, ${s.added} belts in ${s.routes} added routes (longest ${s.longestRoute} belts); the bots laid the other ${s.belts - s.added}.`,
    `Board: ${s.pieces} pieces (${s.piecesLeft} left in the stacks), ${s.mines} Mines, ${s.claimed} claimed buildings, ${s.teleporters} Teleporters, ${s.meeples} meeples on the board.`,
    `Tesseracts: ${s.tesseracts.map((n, i) => `${names(i)} ${n}`).join(', ')}.`,
    `Recipe: seed ${r.seed}; from round ${r.fromRound} with all three Mines in play, ${r.routesPerTurn} routes of 3 to ${r.maxRoute} belts at the start of each player's actions step (at most ${r.perPlayer} added belts per player), until ${r.beltTarget} belts; then on until at most ${r.piecesLeft} pieces are left and it is Ann's actions step.`,
  ];
}

function areaLines(b: Built): string[] {
  return denseAreas(b.room.game!, 12).map((a, i) => `${i + 1}. ${a.pieceId} (${a.type}): ${a.near1} belts within one step, ${a.near2} within two`);
}

async function storeMode(): Promise<void> {
  status.textContent = 'Playing the game…';
  await new Promise(r => setTimeout(r, 30));
  const b = build();
  if (!b) { status.textContent = 'This seed ends before the late board is reached: try another seed.'; return; }
  const meta = { savedAt: Date.now(), app: String(__APP_VERSION__).split('+')[0] ?? '0.0.0' };
  const ok = writeSave(localStorageStore(), b.room, meta);
  status.textContent = [
    ...numbers(b),
    ok ? 'Stored on this device as the saved game of room SPAGH.' : 'Could not store the game on this device: use the save file.',
  ].join('\n');
  document.getElementById('areas')!.textContent = areaLines(b).join('\n');
  const file = document.getElementById('file') as HTMLButtonElement;
  file.disabled = false;
  file.onclick = async (): Promise<void> => { download('belt-spaghetti.fsgame', await packSaveFile(toSave(b.room, meta))); };
  (window as unknown as { __built?: unknown }).__built = { stats: b.stats, recipe: b.recipe, areas: denseAreas(b.room.game!, 12) };
}

// ── The bare table, steered by script ────────────────────────────────────────

/** Waits for the next drawn frame. */
const nextFrame = (): Promise<void> => new Promise(r => requestAnimationFrame(() => r()));

async function tableMode(): Promise<void> {
  document.body.classList.add('bare');
  const b = build();
  if (!b) { status.textContent = 'This seed ends before the late board is reached.'; return; }
  const g = b.room.game!;
  const { createTable } = await import('../src/table');
  const canvas = document.getElementById('table') as HTMLCanvasElement;
  const table: Table = await createTable(canvas, { modelsBase: '../models' });
  const COLORS: readonly PlayerColor[] = ['blue', 'red', 'orange', 'green'];
  table.setPlayerColors(COLORS);
  table.setPortalMotion(false);
  table.setHomeView(0, 4);
  table.setGame(g);
  addEventListener('resize', () => table.resize());
  const t0 = performance.now();
  await table.setTheme?.(themeOf(params.get('theme')));
  const themeMs = Math.round(performance.now() - t0);

  const rect = (): DOMRect => canvas.getBoundingClientRect();
  const at = (t: Target): { x: number; y: number } | null => table.screenPosition(t);
  /** Zoom by `f` about canvas point (x, y), the way a user would: a wheel event there. */
  const wheel = (x: number, y: number, f: number): void => {
    const r = rect();
    canvas.dispatchEvent(new WheelEvent('wheel', { clientX: r.left + x, clientY: r.top + y, deltaY: -Math.log(f) / 0.0015, cancelable: true }));
  };
  /** Waits until the camera has stopped moving (two board points still for three frames) and nothing animates. */
  async function still(): Promise<void> {
    let same = 0, last = '';
    for (let i = 0; i < 600 && same < 3; i++) {
      await nextFrame();
      const k = JSON.stringify([at({ kind: 'cell', q: 0, r: 0 }), at({ kind: 'cell', q: 3, r: -2 }), table.isAnimating()]);
      same = k === last ? same + 1 : 0;
      last = k;
    }
  }
  /** Screen area (px²) one board cell takes now: the parallelogram of two neighbouring cell steps. */
  function cellArea(): number {
    const o = at({ kind: 'cell', q: 0, r: 0 }), a = at({ kind: 'cell', q: 1, r: 0 }), c = at({ kind: 'cell', q: 0, r: 1 });
    if (!o || !a || !c) return 1;
    return Math.abs((a.x - o.x) * (c.y - o.y) - (a.y - o.y) * (c.x - o.x));
  }
  /**
   * Move screen point (x, y) to the middle M: zooming out by 2 about M takes the point to halfway
   * between it and M; zooming back in by 2 about the point's old place then lands it on M.
   */
  function centre(x: number, y: number): void {
    const r = rect();
    wheel(r.width / 2, r.height / 2, 0.5);
    wheel(x, y, 2);
  }
  const owner = (id: string): string | null => {
    const p = g.board.find(x => x.id === id);
    const c = p?.claims[0];
    return c ? names(c.ownerId) : null;
  };
  const beltsOn = (id: string): number => g.belts.filter(x => x.pieceId === id).length;

  type Spec = { piece?: string; pieces?: string[]; q?: number; r?: number; tiles?: number };
  const shot = {
    /**
     * Every board piece with its owner, the belts on it and where it is on screen now (x, y in
     * canvas CSS pixels from the top-left corner; outside 0..width / 0..height when off screen).
     */
    pieces: () => g.board.map(p => ({ id: p.id, type: p.type, owner: owner(p.id), belts: beltsOn(p.id), ...(at({ kind: 'piece', pieceId: p.id }) ?? { x: NaN, y: NaN }) })),
    /** The densest areas (centre piece, belts within one and two steps). */
    areas: (n = 12) => denseAreas(g, n),
    /**
     * Centre on a piece, the middle of several pieces, or a space (q, r), and zoom so that about
     * `tiles` board tiles (9 to 25; default the number of pieces given, else 12) fill the window.
     */
    async frame(spec: Spec | string | string[]): Promise<void> {
      const s: Spec = typeof spec === 'string' ? { piece: spec } : Array.isArray(spec) ? { pieces: spec } : spec;
      const ids = s.pieces ?? (s.piece ? [s.piece] : []);
      const tiles = Math.min(25, Math.max(9, s.tiles ?? (ids.length > 1 ? ids.length : 12)));
      const point = (): { x: number; y: number } | null => {
        if (ids.length > 0) {
          const ps = ids.map(id => at({ kind: 'piece', pieceId: id })).filter((p): p is { x: number; y: number } => !!p);
          if (ps.length === 0) return null;
          return { x: ps.reduce((n, p) => n + p.x, 0) / ps.length, y: ps.reduce((n, p) => n + p.y, 0) / ps.length };
        }
        return at({ kind: 'cell', q: s.q ?? 0, r: s.r ?? 0 });
      };
      await still();
      for (let i = 0; i < 3; i++) { const p = point(); if (p) centre(p.x, p.y); await nextFrame(); }
      const r = rect();
      wheel(r.width / 2, r.height / 2, Math.sqrt((r.width * r.height) / cellArea() / tiles));
      await nextFrame();
      for (let i = 0; i < 2; i++) { const p = point(); if (p) centre(p.x, p.y); await nextFrame(); }
      await still();
    },
    /** Turn the table by `steps` turns of 30°, as the turn button does. */
    async turn(steps: number): Promise<void> { table.rotateBy(steps); await still(); },
    async topDown(on: boolean): Promise<void> { table.setTopDown(on); await still(); },
    /** Zoom in (factor above 1) or out about the middle of the window. */
    async zoom(factor: number): Promise<void> { const r = rect(); wheel(r.width / 2, r.height / 2, factor); await still(); },
    /** Back to the whole table. */
    async whole(): Promise<void> { table.recenter(); await still(); },
    /** Resolves once the models are drawn and nothing moves. */
    async ready(): Promise<void> { await still(); table.renderNow(); await nextFrame(); },
    /** How many board cells fit in the window now (for checks). */
    tilesInView: (): number => { const r = rect(); return (r.width * r.height) / cellArea(); },
    table, themeMs, game: g,
    /** The ways of Ore out of a Mine, from the pit to each exit and a little on, as flowPath.ts gives them. */
    minePaths: (mine: Parameters<typeof pointWorld>[0] & { id: string }) => positionsWithRole(mine, 'ore_output').map((pos) => {
      const e = pointWorld(mine, pos, 0), n = pointNormal(mine, pos);
      return [bufferSlotWorld(mine, 'output', 0), { x: e.x + n.x * 4.65, z: e.z + n.z * 4.65 }];
    }),
    /** The printed way along a belt, as a transition's flow step has it. */
    beltPath: (piece: Parameters<typeof beltCurve>[0], b: { fromPoint: number; toPoint: number }) => sampleCurve(beltCurve(piece, b.fromPoint, b.toPoint), 12).pts,
  };
  (window as unknown as { __shot?: unknown }).__shot = shot;
  await shot.ready();
  (window as unknown as { __ready?: boolean }).__ready = true;
}

void (params.get('show') === 'table' ? tableMode() : storeMode());
