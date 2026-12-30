// The introduction's holdings as piles and its Control Modules as single travelling pieces, on the
// guide's stage with a fake document and a fake view: the wells and the tray always equal the
// engine's state at the start and the end of every step; a piece paid leaves from the pile's last
// occupied place for the building, a piece gained lands on the next free place; the module that
// leaves the tray is the one the engine places, and after an upgrade the old one is back in its
// own place. The guide's own examples keep the game's way.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CONTROL_MODULE_MAX } from '../../../engine/config';
import type { GameState } from '../../../engine/state';
import { planTransition } from '../../../table/transition';
import * as PLAYS from '../../guide/content/plays';
import * as MORE from '../../guide/content/morePlays';
import { FigureCache, type FigureRenderer, type PlayView } from '../../guide/figures/jobs';
import { buildTimeline, stepTiming, type MoveRun } from '../../guide/figures/play';
import { PILE_CAP, PILE_WORD, held, type PileKind } from '../../guide/figures/piles';
import type { PlayExample } from '../../guide/figures/types';
import { FakeEl, installFakeDom } from '../../guide/__tests__/fakeDom';
import { buildIntro, type BuiltBoard } from '../build';
import { INTRO } from '../content';

const intro = buildIntro(INTRO);

// ── A fake document whose places, tray cells and picture points can be told apart ──

let uninstall: () => void = () => undefined;
let DomStage: typeof import('../../guide/figures/playMount').DomStage;
const proto = FakeEl.prototype as unknown as {
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number; right: number; bottom: number; x: number; y: number };
  animate: (frames: Keyframe[]) => unknown;
};
const origRect = proto.getBoundingClientRect, origAnimate = proto.animate;
const box = (left: number, top: number, w = 10): ReturnType<typeof origRect> => ({ left, top, width: w, height: w, right: left + w, bottom: top + w, x: left, y: top });
const KINDS: readonly PileKind[] = ['power', 'ore', 'plate', 'sphere', 'tesseract'];

beforeAll(async () => {
  uninstall = installFakeDom();
  proto.getBoundingClientRect = function (this: FakeEl): ReturnType<typeof origRect> {
    // A well's places: well by kind, place by index; tray cells by their position in the tray.
    if (this.dataset.place !== undefined) {
      let e: FakeEl | null = this.parentNode as FakeEl | null;
      while (e && e.dataset.well === undefined) e = e.parentNode as FakeEl | null;
      const kind = (e?.dataset.well ?? '0-power').split('-')[1] as PileKind;
      return box(1000 + KINDS.indexOf(kind) * 100 + Number(this.dataset.place) * 10, 600);
    }
    if (this.classList.contains('tg-mod') && this.parentNode) {
      const i = (this.parentNode as FakeEl).children.indexOf(this);
      return box(2000 + i * 30, 700, 24);
    }
    return origRect.call(this);
  };
  proto.animate = function (this: FakeEl & { frames?: Keyframe[] }, frames: Keyframe[]): unknown {
    this.frames = frames;
    return { pause: (): void => undefined, cancel: (): void => undefined, currentTime: 0 };
  };
  ({ DomStage } = await import('../../guide/figures/playMount'));
});
afterAll(() => {
  proto.getBoundingClientRect = origRect;
  proto.animate = origAnimate;
  uninstall();
});

/** Where the fake view puts things on the picture: a point of its own for every target. */
function whereOf(at: unknown): { x: number; y: number } {
  const s = JSON.stringify(at);
  let hsh = 7;
  for (const c of s) hsh = (hsh * 31 + c.charCodeAt(0)) % 100003;
  return { x: (hsh % 97) / 100, y: ((hsh >> 3) % 89) / 100 };
}
function cache(): FigureCache {
  const view: PlayView = { alive: true, ratio: 1, use: () => undefined, show: () => undefined, animate: () => undefined, draw: () => false, where: (at: unknown) => whereOf(at), module: (id: string) => ({ ...whereOf({ piece: id, centre: true }), w: 0.05, h: 0.05, mm: 0.003 }) } as unknown as PlayView;
  const r: FigureRenderer = { render: async () => null, stage: async () => view, dispose: () => undefined };
  return new FigureCache(async () => r, { setTimer: () => 0, clearTimer: () => undefined });
}
/** The picture box is 340 x 190 at (0, 0), as is the flight layer: a fraction of the picture in layer pixels. */
const onPic = (f: { x: number; y: number }): { x: number; y: number } => ({ x: f.x * 340, y: f.y * 190 });

type Stage = InstanceType<typeof DomStage>;
async function stageOf(b: BuiltBoard): Promise<{ stage: Stage; side: FakeEl; fx: () => FakeEl }> {
  const wrap = new FakeEl('div'), pic = new FakeEl('div'), side = new FakeEl('div');
  wrap.append(pic, side);
  const stage = new DomStage(b.example, b.timeline, pic as unknown as HTMLElement, side as unknown as HTMLElement, cache());
  expect(await stage.prepare()).toBe(true);
  return { stage, side, fx: () => wrap.querySelector('.g-pfx')! };
}

/** What the wells show: count and filled places, by kind. */
function wells(side: FakeEl): Map<string, { n: number; filled: number; ghosts: number; label: string }> {
  const out = new Map<string, { n: number; filled: number; ghosts: number; label: string }>();
  for (const w of side.querySelectorAll('[data-well]')) {
    const kind = w.dataset.well!.split('-')[1]!;
    out.set(w.dataset.well!, {
      n: Number(w.querySelector('.num')!.textContent), filled: w.querySelectorAll('.g-wpiece').length,
      // Empty places are faint outlines of the well's own kind.
      ghosts: w.querySelectorAll(`.g-wghost.k-${kind}`).length, label: w.getAttribute('aria-label') ?? '',
    });
  }
  return out;
}
function expectWells(side: FakeEl, b: BuiltBoard, g: GameState, what: string): void {
  const shown = wells(side);
  if (!b.example.side?.holdings?.length) { expect(shown.size, what).toBe(0); return; }
  expect(shown.size, what).toBeGreaterThan(0);
  for (const [key, v] of shown) {
    const [p, kind] = key.split('-') as [string, PileKind];
    const n = held(g, Number(p), kind);
    expect(v.n, `${what}: ${key}`).toBe(n);
    expect(v.filled, `${what}: ${key} places`).toBe(Math.min(n, PILE_CAP[kind]));
    expect(v.ghosts, `${what}: ${key} empty places`).toBe(PILE_CAP[kind] - Math.min(n, PILE_CAP[kind]));
    expect(v.label).toBe(`${PILE_WORD[kind]}: ${n}`);
  }
}
/** The modules the tray shows in their places (null: no tray shown). */
function tray(side: FakeEl): number[] | null {
  const t = side.querySelector('.g-ptray');
  if (!t || t.hidden) return null;
  const cells = t.querySelectorAll('.tg-mod');
  return cells.map((c, i) => (c.classList.contains('empty') ? 0 : CONTROL_MODULE_MAX - i)).filter(n => n > 0).sort((a, z) => a - z);
}
function expectTray(side: FakeEl, g: GameState, player: number, what: string): void {
  const shown = tray(side);
  if (shown === null) return;
  expect(shown, what).toEqual([...g.players[player]!.controlModules].sort((a, z) => a - z));
}

const boardSteps = intro.steps.filter(s => s.picture.kind === 'board').map(s => {
  const pic = s.picture as Extract<typeof s.picture, { kind: 'board' }>;
  return { step: s, board: intro.boards[pic.board]!, first: pic.first, last: pic.last };
});
const moves = (b: BuiltBoard, first: number, last: number): MoveRun[] => b.timeline.steps.slice(first, last + 1).flatMap(s => s.moves);
const MODULE_MOVES = new Set(['SETUP_CLAIM', 'CLAIM_BUILDING', 'UPGRADE_BUILDING']);

describe('the introduction\'s piles and tray equal the engine\'s state', () => {
  it('at the start (as played, and as Play again starts it) and at the end (at rest: Back, stills) of every step', async () => {
    for (const { step, board, first, last } of boardSteps) {
      const { stage, side } = await stageOf(board);
      const from = board.timeline.steps[first]!.from, after = board.timeline.steps[last]!.after;
      const player = board.example.side?.player ?? 0;
      const what = `step ${step.index + 1}`;
      stage.panelFor(first);
      stage.begin(first, 1);
      expectWells(side, board, from, `${what} start`);
      expectTray(side, from, player, `${what} start`);
      stage.rest(last);
      expectWells(side, board, after, `${what} end`);
      expectTray(side, after, player, `${what} end`);
      // Play again: back to the start.
      stage.begin(first, 1);
      expectWells(side, board, from, `${what} again`);
      expectTray(side, from, player, `${what} again`);
      stage.dispose();
    }
  });

  it('the tray is shown exactly in the steps that put a Control Module on a building or swap one', async () => {
    for (const { step, board, first, last } of boardSteps) {
      if (!board.example.side?.tray) continue;
      const { stage, side } = await stageOf(board);
      stage.rest(last);
      const uses = moves(board, first, last).some(m => MODULE_MOVES.has(m.action.type));
      expect(tray(side) !== null, `step ${step.index + 1}`).toBe(uses);
      stage.dispose();
    }
    expect(boardSteps.filter(s => moves(s.board, s.first, s.last).some(m => MODULE_MOVES.has(m.action.type))).length).toBe(5);
  });
});

describe('a piece paid or gained travels as itself', () => {
  it('a paid Power Token leaves the last occupied place for the building; a gained piece lands on the next free place; the count changes as each leaves or lands', async () => {
    let paid = 0, gained = 0;
    for (const { step, board, first, last } of boardSteps) {
      if (!board.example.side?.piles) continue;
      const { stage, side, fx } = await stageOf(board);
      for (let i = first; i <= last; i++) {
        const st = board.timeline.steps[i]!;
        const timing = stepTiming(st, 1, !!board.example.side.tray, true);
        st.moves.forEach((m, j) => {
          const flights = m.plan.steps.filter((s): s is Extract<typeof s, { kind: 'toPlayer' | 'fromPlayer' }> => (s.kind === 'toPlayer' || s.kind === 'fromPlayer') && s.item !== 'card' && s.item !== 'module' && s.item !== 'teleporter');
          if (!flights.length) return;
          const seg = timing.segments[j]!;
          const base = seg.at + seg.lead;
          stage.begin(i, 1);
          // Play up to this move: everything before it has happened.
          for (let t = 0; t < base; t += 20) stage.tick(i, t);
          stage.tick(i, base);
          const tokens = fx().querySelectorAll('.g-wfly') as (FakeEl & { frames?: Keyframe[] })[];
          const first0 = flights[0]!;
          const kind = first0.item as PileKind;
          const before = held(m.before, first0.player, kind);
          const tok = tokens[0]!;
          const xy = (k: Keyframe): { x: number; y: number } => {
            const mm = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(String(k.transform))!;
            return { x: Number(mm[1]), y: Number(mm[2]) };
          };
          const start = xy(tok.frames![0]!), end = xy(tok.frames![tok.frames!.length - 1]!);
          const place = (index: number): { x: number; y: number } => ({ x: 1000 + KINDS.indexOf(kind) * 100 + Math.min(index, PILE_CAP[kind] - 1) * 10 + 5, y: 605 });
          const pl = m.before.players[first0.player]!;
          // From no particular place (a Mine's resource point): from the player's meeple.
          const there = (first0.kind === 'toPlayer' ? first0.from : first0.to)
            ?? (pl.meepleSlotIndex !== null ? { kind: 'mineSlot', pieceId: pl.meepleOnPieceId, slot: pl.meepleSlotIndex } : { kind: 'piece', pieceId: pl.meepleOnPieceId });
          const boardPt = onPic(whereOf(there));
          if (first0.kind === 'fromPlayer') {
            paid++;
            expect(start, `step ${step.index + 1}: leaves the last occupied place`).toEqual(place(before - 1));
            if (kind === 'power') {
              // Used up at the building: it ends in the building's Control Module, shrunk into it.
              expect(there).toMatchObject({ kind: 'piece' });
              const mod = onPic(whereOf({ piece: (there as { pieceId: string }).pieceId, centre: true }));
              expect(end.x).toBeCloseTo(mod.x, 6);
              expect(end.y).toBeCloseTo(mod.y, 6);
              const sc = (f: Keyframe): number => Number(/scale\(([\d.]+)\)/.exec(String(f.transform))![1]);
              const n = tok.frames!.length;
              expect(sc(tok.frames![n - 1]!)).toBeLessThanOrEqual(sc(tok.frames![n - 2]!) * 0.1);
              expect(xy(tok.frames![n - 2]!)).toEqual(xy(tok.frames![n - 1]!));
            } else {
              expect(end.x).toBeCloseTo(boardPt.x, 6);
              expect(end.y).toBeCloseTo(boardPt.y, 6);
            }
          } else {
            gained++;
            // A Power Token made by a Power Plant comes out of the building's Control Module.
            const made = kind === 'power' && (there as { kind?: string }).kind === 'piece'
              ? onPic(whereOf({ piece: (there as { pieceId: string }).pieceId, centre: true })) : boardPt;
            expect(start.x).toBeCloseTo(made.x, 6);
            expect(start.y).toBeCloseTo(made.y, 6);
            expect(end, `step ${step.index + 1}: lands on the next free place`).toEqual(place(before));
          }
          // The well counts each piece as it leaves or lands, and ends at the engine's count.
          const w0 = before;
          let t = base + first0.at + 2;
          stage.tick(i, t);
          if (first0.kind === 'fromPlayer') expect(wells(side).get(`${first0.player}-${kind}`)!.n, `step ${step.index + 1} part ${i} t ${t} base ${base} at ${first0.at} count ${first0.count}`).toBe(w0 - 1);
          t = base + first0.at + 560 - 5;
          stage.tick(i, t);
          if (first0.kind === 'toPlayer') expect(wells(side).get(`${first0.player}-${kind}`)!.n).toBe(w0);
          stage.tick(i, base + first0.at + 560 + 5);
          if (first0.kind === 'toPlayer') expect(wells(side).get(`${first0.player}-${kind}`)!.n).toBe(w0 + 1);
          stage.tick(i, seg.at + seg.lead + seg.anim + 1);
          expect(wells(side).get(`${first0.player}-${kind}`)!.n).toBe(held(m.after, first0.player, kind));
        });
      }
      stage.dispose();
    }
    expect(paid).toBeGreaterThanOrEqual(3);
    expect(gained).toBeGreaterThanOrEqual(2);
  });
});

describe('a Control Module travels as one piece', () => {
  it('the module leaving the tray is the one the engine places, from its own place, landing on the building; the table shows it there from the next moment', async () => {
    let n = 0;
    for (const { board, first, last } of boardSteps) {
      // A board without the tray (the quick Bonus Tesseract boards) shows modules arriving as the game does.
      if (!board.example.side?.travel) continue;
      for (let i = first; i <= last; i++) {
        const st = board.timeline.steps[i]!;
        st.moves.forEach((m, j) => {
          if (!MODULE_MOVES.has(m.action.type)) return;
          n++;
          // The table neither drops it in nor sends one home: the stage flies them.
          expect(m.plan.steps.some(s => s.kind === 'module' || s.kind === 'unmodule')).toBe(false);
          void j;
        });
      }
      for (let i = first; i <= last; i++) {
        const st = board.timeline.steps[i]!;
        const m = st.moves.find(x => MODULE_MOVES.has(x.action.type));
        if (!m) continue;
        const { stage, side, fx } = await stageOf(board);
        const piece = (m.action as { pieceId: string }).pieceId;
        // The one that is new on the building (it may carry others already).
        const had = m.before.board.find(p => p.id === piece)!.claims.map(c => c.controlModule);
        const placed = m.after.board.find(p => p.id === piece)!.claims.find(c => c.ownerId === m.seat && !had.includes(c.controlModule))!.controlModule;
        const seg = stepTiming(st, 1, true, true).segments[st.moves.indexOf(m)]!;
        stage.panelFor(i);
        stage.begin(i, 1);
        for (let t = 0; t <= seg.at + 2; t += 20) stage.tick(i, t);
        const tokens = fx().querySelectorAll('.g-flymod') as (FakeEl & { frames?: Keyframe[] })[];
        const xy = (k: Keyframe): { x: number; y: number } => {
          const mm = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(String(k.transform))!;
          return { x: Number(mm[1]), y: Number(mm[2]) };
        };
        const cell = (num: number): { x: number; y: number } => ({ x: 2000 + (CONTROL_MODULE_MAX - num) * 30 + 12, y: 712 });
        const goes = tokens[tokens.length - 1]!;
        expect(goes.textContent).toBe(String(placed));
        expect(xy(goes.frames![0]!)).toEqual(cell(placed));
        if (m.action.type === 'UPGRADE_BUILDING') {
          const old = m.action.oldModule;
          const home = tokens[0]!;
          expect(home.textContent).toBe(String(old));
          expect(xy(home.frames![home.frames!.length - 1]!)).toEqual(cell(old));
          // Old one home first: once it has landed the tray shows it in its own place, the new one still in its place.
          for (let t = seg.at; t <= seg.at + 600; t += 20) stage.tick(i, t);
          expect(tray(side)).toEqual([...m.before.players[m.seat]!.controlModules, old].sort((a, z) => a - z));
        }
        // It lands as the lead-in ends, where the module sits on the building; from then on the state after.
        for (let t = seg.at; t <= seg.at + seg.lead - 30; t += 20) stage.tick(i, t);
        expect(tray(side)).not.toContain(placed);
        stage.tick(i, seg.at + seg.lead + seg.anim + 1);
        expect(tray(side)).toEqual([...m.after.players[m.seat]!.controlModules].sort((a, z) => a - z));
        stage.rest(i);
        if (m.action.type === 'UPGRADE_BUILDING') expect(tray(side)).toContain(m.action.oldModule);
        stage.dispose();
      }
    }
    expect(n).toBe(5);
  });
});

describe('the guide and the game keep their way', () => {
  it('no guide example sets the introduction\'s options; their moves play the game\'s plans', () => {
    const all = [...Object.values(PLAYS), ...Object.values(MORE)].filter((x): x is PlayExample => !!x && typeof x === 'object' && 'steps' in x && 'start' in x);
    expect(all.length).toBeGreaterThan(10);
    for (const ex of all) {
      expect(ex.side?.piles ?? false).toBe(false);
      expect(ex.side?.travel ?? false).toBe(false);
      expect(ex.side?.trayUsedOnly ?? false).toBe(false);
      expect(ex.throwDice).toBeUndefined();
      for (const st of buildTimeline(ex).steps) for (const m of st.moves) expect(m.plan).toEqual(planTransition(m.before, m.after, m.events));
    }
  });
});
