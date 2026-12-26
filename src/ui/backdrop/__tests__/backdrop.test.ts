// The start menu's backdrop player (backdrop.ts) with a fake table, a fake reel and a fake clock:
// loading (the table and the reel side by side, the first clip a newly set-up game made at once),
// the moves and their rests, where a clip is cut (a start of a turn after the clip time, the hard
// limit, the game's end), the fade to black between clips, pausing, still mode (Animation Off, a
// slow device), a clip the reel cannot make, and handing the board to a game.

import { describe, it, expect } from 'vitest';
import type { GameState } from '../../../engine/state';
import type { AnimStep } from '../../../table/transition';
import type { AnimSpeed } from '../../../table/playback';
import type { ThemeId } from '../../../themes';
import type { Show, ShowMove, ShowPrep, ShowSpec } from '../reel';
import { BACKDROP, BackdropPlayer, MINE_1, gameEntry, spacePx, stagePoint, type BackdropClock, type BackdropDeps, type BackdropTable, type ReelApi } from '../backdrop';

// ── Fakes ─────────────────────────────────────────────────────────────────────────────────────────

class FakeClock implements BackdropClock {
  t = 0;
  private seq = 0;
  timers = new Map<number, { at: number; fn: () => void }>();
  now(): number { return this.t; }
  setTimeout(fn: () => void, ms: number): unknown { const id = ++this.seq; this.timers.set(id, { at: this.t + Math.max(0, ms), fn }); return id; }
  clearTimeout(id: unknown): void { this.timers.delete(id as number); }
  idle(fn: () => void): () => void { const id = this.setTimeout(fn, 1); return () => this.clearTimeout(id); }
  /** Run every timer due within `ms`, in order. */
  advance(ms: number): void {
    const end = this.t + ms;
    for (;;) {
      let next: [number, { at: number; fn: () => void }] | null = null;
      for (const e of this.timers) if (e[1].at <= end && (!next || e[1].at < next[1].at || (e[1].at === next[1].at && e[0] < next[0]))) next = e;
      if (!next) break;
      this.timers.delete(next[0]);
      this.t = Math.max(this.t, next[1].at);
      next[1].fn();
    }
    this.t = end;
  }
}

type Call = [string, ...unknown[]];

class FakeTable implements BackdropTable {
  calls: Call[] = [];
  animating = false;
  disposed = false;
  shown: GameState | null = null;
  private ends = new Set<() => void>();
  private frames = new Set<() => void>();
  setGame(g: GameState | null): void { this.stop(); this.shown = g; this.calls.push(['setGame', g ? name(g) : null]); }
  animateTo(g: GameState, steps: readonly AnimStep[], scale?: number): void { this.stop(); this.shown = g; this.animating = steps.length > 0; this.calls.push(['animateTo', name(g), scale]); }
  finishAnimation(): void { this.stop(); this.calls.push(['finish']); }
  isAnimating(): boolean { return this.animating; }
  onAnimationEnd(fn: () => void): () => void { this.ends.add(fn); return () => this.ends.delete(fn); }
  onFrame(fn: () => void): () => void { this.frames.add(fn); return () => this.frames.delete(fn); }
  pinView(o: { at: unknown; screen: { x: number; y: number }; pxPerSpace: number }): boolean { this.calls.push(['pin', o.screen.x, o.screen.y, o.pxPerSpace]); this.pinned = o; return true; }
  pinned: { at: unknown; screen: { x: number; y: number }; pxPerSpace: number } | null = null;
  /** The follow asked for now (null: none). */
  follow: { at: unknown; screen: { x: number; y: number }; smoothMs: number; maxSpeedPx: number; deadPx: number } | null = null;
  followView(o: FakeTable['follow']): boolean { this.follow = o; return true; }
  setAutoFrame(on: boolean): void { this.calls.push(['autoFrame', on]); }
  setCovered(on: boolean): void { this.calls.push(['covered', on]); }
  portals: boolean | null = null;
  setPortalMotion(on: boolean | null): void { this.portals = on; }
  resize(): void { this.calls.push(['resize']); }
  screenPosition(): { x: number; y: number } { return { x: 1, y: 2 }; }
  /** Pictures waiting to be reported drawn; with `drawAtOnce` (the default) each is reported at once. */
  drawAtOnce = true;
  waiting = new Set<() => void>();
  whenDrawn(fn: () => void): () => void {
    this.calls.push(['whenDrawn']);
    if (this.drawAtOnce) { fn(); return () => undefined; }
    this.waiting.add(fn);
    return () => { this.waiting.delete(fn); };
  }
  /** The picture asked for is drawn (as the real table reports it). */
  drawn(): void { const w = [...this.waiting]; this.waiting.clear(); for (const fn of w) fn(); }
  /** The looks asked for, and how long the old picture would fade at the change. A look in `late` waits for its release; one in `bad` cannot be loaded. */
  looks: [ThemeId, number][] = [];
  look: ThemeId | null = null;
  late = new Map<ThemeId, () => void>();
  bad = new Set<ThemeId>();
  hold = new Set<ThemeId>();
  fadingLook = false;
  private lookAsk = 0;
  async changeLook(id: ThemeId, fadeMs: () => number): Promise<boolean> {
    const mine = ++this.lookAsk;
    if (this.hold.has(id)) await new Promise<void>(res => { this.late.set(id, res); });
    if (mine !== this.lookAsk || this.bad.has(id)) return false;
    this.look = id;
    this.looks.push([id, fadeMs()]);
    return true;
  }
  lookFading(): boolean { return this.fadingLook; }
  dropPicture(): void { this.fadingLook = false; }
  dispose(): void { this.disposed = true; this.calls.push(['dispose']); }
  /** The transition playing ends (as the real table tells it). */
  end(): void { if (!this.animating) return; this.animating = false; for (const fn of [...this.ends]) fn(); }
  frame(): void { for (const fn of [...this.frames]) fn(); }
  private stop(): void { if (this.animating) { this.animating = false; for (const fn of [...this.ends]) fn(); } }
  kinds(): string[] { return this.calls.map(c => c[0]); }
}

/** A fake position: only its name matters here. */
const pos = (n: string): GameState => ({ name: n } as unknown as GameState);
const name = (g: GameState): string => (g as unknown as { name: string }).name;

/**
 * A fake clip: `moves` moves; move i is animated when `anim(i)`, starts a turn when `turn(i)`;
 * after the last, the game is over.
 */
function fakeShow(spec: ShowSpec, tag: string, moves: number, anim: (i: number) => boolean, turn: (i: number) => boolean): Show {
  let i = 0;
  let prev = pos(`${tag}:0`);
  return {
    spec, start: prev, origin: { gameSeed: spec.seed, openAt: 0, length: moves },
    next(): ShowMove | null {
      if (i >= moves) return null;
      i++;
      const next = pos(`${tag}:${i}${anim(i) ? ':a' : ''}`);
      const m = { action: { type: 'ROLL_DICE', rolls: [1] }, seat: 0, prev, next, events: [], turnStart: turn(i) } as unknown as ShowMove;
      prev = next;
      return m;
    },
  };
}

interface ReelOpts {
  /** Slices each clip needs. */
  slices?: number;
  /** Specs (by index dealt) whose preparation throws. */
  bad?: Set<number>;
  moves?: number;
  anim?: (i: number) => boolean;
  turn?: (i: number) => boolean;
  /** Making a newly set-up game throws. */
  noStart?: boolean;
}

function fakeReel(o: ReelOpts = {}): ReelApi & { dealt: ShowSpec[]; starts: number[] } {
  const combos: Array<[2 | 3 | 4, ShowSpec['stage']]> = [[2, 'early'], [3, 'mid'], [4, 'late'], [2, 'mid'], [3, 'late']];
  const dealt: ShowSpec[] = [];
  const starts: number[] = [];
  return {
    dealt,
    starts,
    // A newly set-up game: clips named s0, s1, ...
    startShow(seed: number): Show {
      if (o.noStart) throw new Error('Show reel: the setup claims did not end');
      starts.push(seed);
      return fakeShow({ seed, playerCount: 4, stage: 'start' }, `s${starts.length - 1}`, o.moves ?? 1000, o.anim ?? ((): boolean => true), o.turn ?? ((i: number): boolean => i % 4 === 0));
    },
    createSpecPicker: () => () => {
      const [playerCount, stage] = combos[dealt.length % combos.length]!;
      const spec: ShowSpec = { seed: dealt.length + 1, playerCount, stage };
      dealt.push(spec);
      return spec;
    },
    prepareShow(spec: ShowSpec): ShowPrep {
      const index = dealt.indexOf(spec);
      let left = o.slices ?? 3;
      return {
        step(): Show | null {
          if (o.bad?.has(index)) throw new Error('Show reel: the engine refused a move');
          if (--left > 0) return null;
          return fakeShow(spec, `c${index}`, o.moves ?? 1000, o.anim ?? ((): boolean => true), o.turn ?? ((i: number): boolean => i % 4 === 0));
        },
      };
    },
  };
}

interface Rig {
  clock: FakeClock;
  table: FakeTable;
  reel: ReturnType<typeof fakeReel>;
  player: BackdropPlayer;
  view: { board: boolean; black: boolean; log: string[]; fadeMs: number | undefined };
  deps: BackdropDeps;
  speed: { now: AnimSpeed };
  portals: { on: boolean };
  /** The window's size now (change it, then call player.resize()). */
  size: { now: { w: number; h: number } };
  /** Let the promises (borrow, reel loading) settle. */
  settle(): Promise<void>;
}

function rig(o: ReelOpts & { size?: { w: number; h: number }; borrowFails?: boolean; reduced?: boolean; saveData?: boolean; lookMs?: number } = {}): Rig {
  const clock = new FakeClock();
  const table = new FakeTable();
  const reel = fakeReel(o);
  const view = { board: false, black: false, log: [] as string[], fadeMs: undefined as number | undefined };
  const speed = { now: 'normal' as AnimSpeed };
  const portals = { on: true };
  const size = { now: o.size ?? { w: 412, h: 915 } };
  const deps: BackdropDeps = {
    clock,
    view: {
      showBoard: (on, fadeMs) => { view.board = on; view.log.push(on ? 'board' : 'noboard'); if (on) view.fadeMs = fadeMs; },
      black: (on) => { if (on !== view.black) view.log.push(on ? 'black' : 'unblack'); view.black = on; },
      size: () => size.now,
    },
    borrow: () => (o.borrowFails ? Promise.reject(new Error('WebGL unavailable')) : Promise.resolve(table)),
    loadReel: () => Promise.resolve(reel),
    plan: (_p, next) => (name(next).endsWith(':a') ? [{ kind: 'place' } as unknown as AnimStep] : []),
    speed: () => speed.now,
    portals: () => portals.on,
    reducedMotion: () => o.reduced ?? false,
    saveData: () => o.saveData ?? false,
    // Move i of a clip happens at (10 i, -5 i) on the board; moves named "...:x" happen nowhere on it.
    focus: (_p, next) => { const n = Number(name(next).split(':')[1]); return name(next).endsWith(':x') ? null : { x: 10 * n, z: -5 * n }; },
    seed: 7,
  };
  // The looks do not come in turn in the tests of the rest (their own tests set lookMs).
  const player = new BackdropPlayer(deps, { lookMs: o.lookMs ?? 1e9 });
  const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  return { clock, table, reel, player, view, deps, speed, portals, size, settle };
}

/** Start the player on the menu and bring the first board up. */
async function boardUp(r: Rig): Promise<void> {
  r.player.setActive(true);
  r.player.start();
  await r.settle();
  await r.settle();
  r.clock.advance(50);
  await r.settle();
  r.clock.advance(50);
}

/** Play: each animated move ends at once when its frame comes (one frame per 16 ms of clock). */
function play(r: Rig, ms: number, frameMs = 16): void {
  const end = r.clock.t + ms;
  while (r.clock.t < end) {
    r.clock.advance(frameMs);
    if (r.table.animating) { r.table.frame(); r.table.end(); }
  }
}

const B = BACKDROP;

describe('BackdropPlayer', () => {
  it('borrows the table and loads the reel side by side, opens at once on a newly set-up game with Mine 1 pinned at the centre', async () => {
    const r = rig({ slices: 4 });
    let reelAsked = 0;
    let tableAsked = 0;
    const loadReel = r.deps.loadReel;
    const borrow = r.deps.borrow;
    // Neither answers until both have been asked.
    let go: () => void = () => undefined;
    const both = new Promise<void>(res => { go = res; });
    r.deps.loadReel = async (): Promise<ReelApi> => { reelAsked++; await both; return loadReel(); };
    r.deps.borrow = async (onLost): Promise<BackdropTable | null> => { tableAsked++; await both; return borrow(onLost); };
    r.player.setActive(true);
    expect(r.table.calls).toEqual([]);
    r.player.start();
    expect([reelAsked, tableAsked]).toEqual([1, 1]);
    expect(r.player.phase).toBe('loading');
    expect(r.view.board).toBe(false);
    go();
    await r.settle();
    await r.settle();
    // No clock time passed: nothing was prepared in slices, the board is up.
    expect(r.clock.t).toBe(0);
    expect(r.table.calls[0]).toEqual(['autoFrame', false]);
    expect(r.view.board).toBe(true);
    expect(r.player.phase).toBe('playing');
    // Emptied first, then the clip's opening position, then the Mine to the middle at the phone's scale.
    const k = r.table.calls.findIndex(c => c[0] === 'setGame' && c[1] === 's0:0');
    expect(r.table.calls[k - 1]).toEqual(['setGame', null]);
    expect(r.table.calls[k + 1]).toEqual(['pin', 206, 457.5, B.phoneSpacePx]);
    expect(r.player.stats.clips.map(c => c.spec.stage)).toEqual(['start']);
    expect(r.reel.starts).toEqual([7]);
    // The next clip (a game under way) is prepared in slices only once the board has faded in, while
    // the first one plays (its work would hold up the fade's frames).
    expect(r.reel.dealt).toHaveLength(0);
    r.clock.advance(B.showMs - 1);
    expect(r.reel.dealt).toHaveLength(0);
    r.clock.advance(10);
    expect(r.reel.dealt.map(s => `${s.playerCount}/${s.stage}`)).toEqual(['2/early']);
  });

  it('a newly set-up game is made only when no clip is ready, and never twice with the same seed', async () => {
    const r = rig();
    await boardUp(r);
    expect(r.reel.starts).toEqual([7]);
    r.clock.advance(B.showMs + 50);
    // A game takes the table; back on the menu, the clip prepared meanwhile opens (no new set-up game).
    r.player.setActive(false);
    r.clock.advance(B.graceMs + 1);
    r.player.setActive(true);
    await r.settle();
    r.clock.advance(50);
    expect(r.player.stats.clips.map(c => c.spec.stage)).toEqual(['start', 'early']);
    expect(r.reel.starts).toEqual([7]);

    // Back on the menu before the next clip was ready: another newly set-up game, with its own seed.
    const s = rig({ slices: 1_000_000 });
    await boardUp(s);
    s.player.setActive(false);
    s.clock.advance(B.graceMs + 1);
    s.player.setActive(true);
    await s.settle();
    s.clock.advance(50);
    expect(s.player.stats.clips.map(c => c.spec.stage)).toEqual(['start', 'start']);
    expect(s.reel.starts).toEqual([7, 8]);
  });

  it('a newly set-up game that cannot be made: the first clip is prepared the usual way instead', async () => {
    const r = rig({ noStart: true });
    await boardUp(r);
    expect(r.view.board).toBe(true);
    expect(r.player.stats.errors).toBe(1);
    expect(r.player.stats.clips.map(c => c.spec.stage)).toEqual(['early']);
  });

  it('while no board shows, the preparation works in longer slices; once it shows, in short ones', async () => {
    const r = rig({ noStart: true });
    const asked: number[] = [];
    const prepareShow = r.reel.prepareShow.bind(r.reel);
    r.reel.prepareShow = (spec): ShowPrep => { const p = prepareShow(spec); return { step: (ms): Show | null => { asked.push(ms); return p.step(ms); } }; };
    await boardUp(r);
    play(r, 1000);
    // The first clip before the board showed, the next one while it plays.
    expect(asked[0]).toBe(B.quietSliceMs);
    expect(asked.at(-1)).toBe(B.sliceMs);
    expect(B.quietSliceMs).toBeLessThan(50);
  });

  it('on a desktop pins Mine 1 in the middle at the size for the window, and pins again on a resize', async () => {
    const r = rig({ size: { w: 1440, h: 900 } });
    await boardUp(r);
    expect(r.table.calls.filter(c => c[0] === 'pin').at(-1)).toEqual(['pin', 720, 450, 180]);
    r.table.calls = [];
    r.player.resize();
    expect(r.table.calls).toEqual([['resize'], ['pin', 720, 450, 180]]);
  });

  it('a resize pins again in the middle at the new size, across the phone/desktop boundary both ways', async () => {
    const r = rig({ size: { w: 1440, h: 900 } });
    await boardUp(r);
    r.size.now = { w: 1920, h: 1080 };
    r.table.calls = [];
    r.player.resize();
    expect(r.table.calls).toEqual([['resize'], ['pin', 960, 540, 216]]);
    // Narrowed to a phone's width: the phone's size of a space.
    r.size.now = { w: 800, h: 900 };
    r.table.calls = [];
    r.player.resize();
    expect(r.table.calls).toEqual([['resize'], ['pin', 400, 450, B.phoneSpacePx]]);
    // And wide again.
    r.size.now = { w: 900, h: 800 };
    r.table.calls = [];
    r.player.resize();
    expect(r.table.calls).toEqual([['resize'], ['pin', 450, 400, 150]]);
  });

  it('animates a move, rests about a second, then the next; moves that show nothing follow at once', async () => {
    const r = rig({ anim: i => i === 1 || i === 4 });
    await boardUp(r);
    r.table.calls = [];
    r.clock.advance(B.firstMs);
    expect(r.table.calls).toEqual([['animateTo', 's0:1:a', 1]]);
    r.table.end();
    r.clock.advance(B.restMs - 1);
    expect(r.table.calls).toHaveLength(1);
    // Moves 2 and 3 show nothing: drawn at once, one after another without a rest (each on its own
    // zero-delay timer, so the page can breathe between them); move 4 animates.
    r.clock.advance(1);
    expect(r.table.calls.slice(1)).toEqual([['setGame', 's0:2'], ['setGame', 's0:3'], ['animateTo', 's0:4:a', 1]]);
  });

  it('cuts a clip at the first start of a turn after its time (the set-up game: startClipMs; a game under way: clipMs), with a fade to black between clips', async () => {
    // Turns start only every 10th move; each move takes a frame and a rest.
    const r = rig({ turn: i => i % 10 === 0 });
    await boardUp(r);
    /** Play until the fade to black begins; the moves made by then. */
    const untilBlack = (): number => {
      let moves = -1;
      while (!r.view.black && r.clock.t < 10 * B.hardMs) {
        play(r, 1, 1);
        if (r.view.black) moves = r.player.stats.moves;
      }
      return moves;
    };
    play(r, B.startClipMs - 2000);
    expect(r.player.stats.clips).toHaveLength(1);
    expect(r.view.log).toEqual(['board']);
    r.table.calls = [];
    const firstMoves = untilBlack();
    const firstLasted = r.clock.t - r.player.stats.clips[0]!.at;
    // The newly set-up game is cut early (the next clip is ready), but not before startClipMs.
    expect(firstLasted).toBeGreaterThanOrEqual(B.startClipMs);
    expect(firstLasted).toBeLessThan(B.clipMs);
    expect(firstMoves % 10).toBe(0);
    expect(r.player.phase).toBe('fading');
    // Black: no moves; after the fade the next game's opening position is put on, then the fade back in.
    r.table.calls = [];
    r.clock.advance(B.fadeMs - 2);
    expect(r.table.calls.filter(c => c[0] === 'animateTo' || c[0] === 'setGame')).toEqual([]);
    r.clock.advance(2);
    expect(r.table.calls.filter(c => c[0] === 'setGame')).toEqual([['setGame', null], ['setGame', 'c0:0']]);
    expect(r.view.log).toEqual(['board', 'black', 'unblack']);
    expect(r.player.stats.fades).toBe(1);
    r.clock.advance(B.fadeMs);
    expect(r.player.phase).toBe('playing');
    play(r, 3000);
    expect(r.table.calls.some(c => c[0] === 'animateTo' && String(c[1]).startsWith('c0:'))).toBe(true);
    // A game under way plays at least clipMs, and is cut at a start of a turn too.
    const secondMoves = untilBlack();
    expect(r.clock.t - r.player.stats.clips[1]!.at).toBeGreaterThanOrEqual(B.clipMs);
    expect((secondMoves - firstMoves) % 10).toBe(0);
    // The clips are different kinds of game (the picker deals them).
    r.clock.advance(B.fadeMs);
    const [a, b, c] = r.player.stats.clips.map(c => c.spec);
    expect(a!.stage).toBe('start');
    expect(`${b!.playerCount}/${b!.stage}`).not.toBe(`${c!.playerCount}/${c!.stage}`);
  });

  it('ends a clip at the hard limit when no turn starts', async () => {
    const r = rig({ turn: () => false });
    await boardUp(r);
    while (!r.view.black && r.clock.t < B.hardMs + 20_000) play(r, 100);
    const el = r.player.stats.clips[0]!.at;
    expect(r.clock.t - el).toBeGreaterThanOrEqual(B.hardMs);
    expect(r.clock.t - el).toBeLessThan(B.hardMs + B.restMs + 500);
  });

  it('a game that ends early: its last position stays until the next clip, then the fade', async () => {
    const r = rig({ moves: 5 });
    await boardUp(r);
    play(r, 10_000);
    expect(r.table.calls.filter(c => c[0] === 'animateTo' && String(c[1]).startsWith('s0:'))).toHaveLength(5);
    expect(r.player.stats.fades).toBe(1);
    expect(r.player.stats.clips).toHaveLength(2);
  });

  it('pauses while hidden or covered (no moves, no preparation, the clip time stands still) and goes on after', async () => {
    const r = rig({ turn: () => true });
    await boardUp(r);
    play(r, 3000);
    const moves = r.player.stats.moves;
    r.player.setHidden(true);
    expect(r.player.phase).toBe('paused');
    play(r, B.hardMs * 2);
    expect(r.player.stats.moves).toBe(moves);
    expect(r.player.stats.fades).toBe(0);
    r.player.setHidden(false);
    play(r, 3000);
    expect(r.player.stats.moves).toBeGreaterThan(moves);
    // The time hidden did not count: no fade yet.
    expect(r.player.stats.fades).toBe(0);
    r.player.setCovered(true);
    expect(r.table.calls.at(-1)).toEqual(['covered', true]);
    const m2 = r.player.stats.moves;
    play(r, 20_000);
    expect(r.player.stats.moves).toBe(m2);
    r.player.setCovered(false);
    play(r, 2000);
    expect(r.player.stats.moves).toBeGreaterThan(m2);
  });

  it('Animation Off: one still position of a game under way (not a newly set-up one), no moves, no other games', async () => {
    const r = rig();
    r.speed.now = 'off';
    await boardUp(r);
    expect(r.view.board).toBe(true);
    expect(r.player.phase).toBe('still');
    expect(r.player.stillReason).toBe('off');
    play(r, B.hardMs * 3);
    expect(r.player.stats.moves).toBe(0);
    expect(r.player.stats.fades).toBe(0);
    expect(r.player.stats.clips.map(c => c.spec.stage)).toEqual(['early']);
    expect(r.reel.dealt).toHaveLength(1);
    expect(r.reel.starts).toEqual([]);
  });

  /** Moves animate with 60 ms between frames until the player finds the device too slow. */
  function slowFrames(r: Rig, ms: number): void {
    const end = r.clock.t + ms;
    while (r.clock.t < end && r.player.stillReason === null) {
      r.clock.advance(60);
      if (r.table.animating) {
        for (let k = 0; k < 6; k++) { r.table.frame(); r.clock.advance(60); }
        r.table.end();
      }
    }
  }

  it('a device that cannot keep up: after the newly set-up game, still on the opening position of the game under way that is ready', async () => {
    const r = rig({ turn: () => true });
    await boardUp(r);
    slowFrames(r, B.clipMs + 5000);
    expect(r.player.stillReason).toBe('slow');
    expect(r.player.stats.frameMs).toBeGreaterThan(B.slowFrameMs);
    const moves = r.player.stats.moves;
    play(r, B.hardMs * 2);
    expect(r.player.stats.moves).toBe(moves);
    expect(r.player.stats.fades).toBe(1);
    expect(r.player.stats.clips.map(c => c.spec.stage)).toEqual(['start', 'early']);
    expect(r.table.shown && name(r.table.shown)).toBe('c0:0');
    expect(r.player.phase).toBe('still');
  });

  it('a device that cannot keep up: after a game under way, still as it is for the rest of the visit', async () => {
    const r = rig({ turn: () => true, noStart: true });
    await boardUp(r);
    slowFrames(r, B.clipMs + 5000);
    expect(r.player.stillReason).toBe('slow');
    const moves = r.player.stats.moves;
    play(r, B.hardMs * 2);
    expect(r.player.stats.moves).toBe(moves);
    expect(r.player.stats.fades).toBe(0);
    expect(r.player.stats.clips).toHaveLength(1);
  });

  it('a clip the reel cannot make is skipped for the next one', async () => {
    const r = rig({ bad: new Set([0]) });
    await boardUp(r);
    r.clock.advance(B.showMs + 50);
    expect(r.player.stats.errors).toBe(1);
    expect(r.view.board).toBe(true);
    while (r.player.stats.clips.length < 2) play(r, 200);
    expect(r.player.stats.clips.map(c => c.spec.seed)).toEqual([7, 2]);
  });

  it('no table (no WebGL): the menu stays as it was, nothing is tried again', async () => {
    const r = rig({ borrowFails: true });
    await boardUp(r);
    play(r, 10_000);
    expect(r.view.board).toBe(false);
    expect(r.player.phase).toBe('failed');
    expect(r.reel.dealt).toHaveLength(0);
  });

  it('hands the board on screen to a game that opens (case 1), and nothing when it was fading (case 2)', async () => {
    const r = rig();
    await boardUp(r);
    play(r, 3000);
    // An animation is running when the game starts: it is finished, and the final position is handed on.
    while (!r.table.animating) r.clock.advance(16);
    const shown = r.table.shown;
    r.player.setActive(false);
    expect(r.view.board).toBe(false);
    expect(r.table.animating).toBe(false);
    const h = r.player.handOver();
    expect(h?.board).toBe(shown);
    // Asked once only; and nothing moves any more.
    expect(r.player.handOver()).toBeNull();
    const moves = r.player.stats.moves;
    r.clock.advance(5000);
    expect(r.player.stats.moves).toBe(moves);

    const f = rig({ moves: 3 });
    await boardUp(f);
    while (!f.view.black) play(f, 16);
    f.player.setActive(false);
    expect(f.player.handOver()).toEqual({ board: null, look: null });
  });

  it('a board still fading in is not handed over (the game fades in instead)', async () => {
    const r = rig();
    await boardUp(r);
    expect(r.view.board).toBe(true);
    r.player.setActive(false);
    expect(r.player.handOver()).toEqual({ board: null, look: null });
  });

  it('no hand-over from another screen, or long after leaving; the table is given back after the grace time', async () => {
    const r = rig();
    expect(r.player.handOver()).toBeNull();
    await boardUp(r);
    expect(r.player.handOver()).toBeNull();
    r.player.setActive(false);
    r.clock.advance(B.graceMs + 1);
    expect(r.table.disposed).toBe(true);
    expect(r.player.handOver()).toBeNull();
    // Back on the menu: the table is borrowed again and a new game fades in.
    r.player.setActive(true);
    await r.settle();
    r.clock.advance(50);
    await r.settle();
    r.clock.advance(50);
    expect(r.view.board).toBe(true);
    expect(r.player.stats.clips).toHaveLength(2);
  });

  it('a game screen takes the table (lost): everything stops; back on the menu a new game fades in', async () => {
    const r = rig();
    let lost: (() => void) | null = null;
    r.deps.borrow = (onLost): Promise<BackdropTable> => { lost = onLost; return Promise.resolve(r.table); };
    await boardUp(r);
    r.player.setActive(false);
    lost!();
    r.clock.advance(B.graceMs + 1);
    expect(r.table.disposed).toBe(false);
    r.player.setActive(true);
    await r.settle();
    r.clock.advance(100);
    await r.settle();
    r.clock.advance(100);
    expect(r.view.board).toBe(true);
    expect(r.player.stats.clips).toHaveLength(2);
    expect(MINE_1).toEqual({ kind: 'piece', pieceId: 'mine-1' });
  });

  it('a borrow that comes back empty (a game took the table while it loaded) is asked again once the menu is back', async () => {
    const r = rig();
    const pending: Array<(t: BackdropTable | null) => void> = [];
    let calls = 0;
    r.deps.borrow = (): Promise<BackdropTable | null> => { calls++; return new Promise(res => { pending.push(res); }); };
    r.player.setActive(true);
    r.player.start();
    expect(calls).toBe(1);
    // A game opens while the table loads, and the player comes back to the menu before it is ready.
    r.player.setActive(false);
    r.player.setActive(true);
    expect(calls).toBe(1);
    // The first borrow was overtaken by the game screen's: it comes back empty.
    pending[0]!(null);
    await r.settle();
    expect(calls).toBe(2);
    pending[1]!(r.table);
    await r.settle();
    r.clock.advance(50);
    await r.settle();
    r.clock.advance(50);
    expect(r.view.board).toBe(true);
  });

  it('the board shows only once its first picture is drawn, then fades in over showMs; the first move comes firstMs after', async () => {
    const r = rig();
    r.table.drawAtOnce = false;
    await boardUp(r);
    // The opening position is on the table and asked to be drawn, out of sight.
    expect(r.table.calls.map(c => c[0])).toContain('whenDrawn');
    expect(r.table.shown && name(r.table.shown)).toBe('s0:0');
    expect(r.view.board).toBe(false);
    expect(r.player.phase).toBe('loading');
    // No moves while it waits, however long the drawing takes (up to the safety limit).
    r.clock.advance(B.drawWaitMs - 200);
    expect(r.view.board).toBe(false);
    expect(r.player.stats.moves).toBe(0);
    expect(r.player.stats.boardAt).toBeNull();
    r.table.drawn();
    expect(r.view.board).toBe(true);
    expect(r.view.fadeMs).toBe(B.showMs);
    expect(r.player.stats.boardAt).toBe(r.clock.t);
    expect(r.player.phase).toBe('playing');
    // The board fades in before anything moves.
    r.clock.advance(B.firstMs - 1);
    expect(r.player.stats.moves).toBe(0);
    r.clock.advance(1);
    expect(r.player.stats.moves).toBe(1);
    expect(B.firstMs).toBeGreaterThanOrEqual(B.showMs);
    expect(B.showMs).toBeGreaterThanOrEqual(600);
    expect(B.showMs).toBeLessThanOrEqual(1200);
  });

  it('a table that never reports the picture drawn: the board shows anyway after drawWaitMs', async () => {
    const r = rig();
    r.table.drawAtOnce = false;
    await boardUp(r);
    r.clock.advance(B.drawWaitMs - 101);
    expect(r.view.board).toBe(false);
    r.clock.advance(2);
    expect(r.view.board).toBe(true);
    // A late report changes nothing.
    r.table.drawn();
    expect(r.view.log).toEqual(['board']);
  });

  it('Animation Off or the device\'s reduced-motion setting: the board fades in quickly (quickShowMs)', async () => {
    const off = rig();
    off.speed.now = 'off';
    await boardUp(off);
    expect(off.view.board).toBe(true);
    expect(off.view.fadeMs).toBe(B.quickShowMs);

    const reduced = rig({ reduced: true });
    await boardUp(reduced);
    expect(reduced.view.fadeMs).toBe(B.quickShowMs);
    expect(B.quickShowMs).toBeLessThanOrEqual(200);
    // Only a board fully in view is handed to a game: with the quick fade, after quickShowMs.
    reduced.clock.advance(B.quickShowMs);
    reduced.player.setActive(false);
    expect(reduced.player.handOver()?.board).not.toBeNull();
  });

  it('hidden while the picture is drawn: the wait stops, and starts again when the page shows', async () => {
    const r = rig();
    r.table.drawAtOnce = false;
    await boardUp(r);
    r.player.setHidden(true);
    expect(r.table.waiting.size).toBe(0);
    r.clock.advance(B.drawWaitMs * 2);
    expect(r.view.board).toBe(false);
    r.player.setHidden(false);
    expect(r.table.waiting.size).toBe(1);
    r.table.drawn();
    expect(r.view.board).toBe(true);
  });

  it('leaving the menu while the board waits to be drawn: the wait stops, nothing is handed to the game', async () => {
    const r = rig();
    r.table.drawAtOnce = false;
    await boardUp(r);
    expect(r.table.waiting.size).toBe(1);
    r.player.setActive(false);
    expect(r.table.waiting.size).toBe(0);
    expect(r.player.handOver()).toEqual({ board: null, look: null });
    r.table.drawn();
    r.clock.advance(B.drawWaitMs * 2);
    expect(r.view.log).toEqual([]);
  });

  it('the table taken by another screen while the board waits to be drawn: the board never shows', async () => {
    const r = rig();
    let lost: (() => void) | null = null;
    r.deps.borrow = (onLost): Promise<BackdropTable> => { lost = onLost; return Promise.resolve(r.table); };
    r.table.drawAtOnce = false;
    await boardUp(r);
    expect(r.table.waiting.size).toBe(1);
    lost!();
    expect(r.table.waiting.size).toBe(0);
    r.clock.advance(B.drawWaitMs * 2);
    expect(r.view.log.filter(e => e === 'board')).toEqual([]);
    expect(r.view.board).toBe(false);
  });

  it('the backdrop failing while the board waits to be drawn: the board never shows', async () => {
    const r = rig();
    r.table.drawAtOnce = false;
    await boardUp(r);
    // Reached in play through the reel or the table failing; called directly here.
    (r.player as unknown as { fail(): void }).fail();
    expect(r.table.waiting.size).toBe(0);
    r.table.drawn();
    r.clock.advance(B.drawWaitMs * 2);
    expect(r.view.board).toBe(false);
    expect(r.player.phase).toBe('failed');
  });

  it('back on the menu while the board is still on the table: it fades in again once drawn, not at once', async () => {
    const r = rig();
    await boardUp(r);
    play(r, 3000);
    r.player.setActive(false);
    expect(r.view.board).toBe(false);
    r.clock.advance(1000);
    r.table.drawAtOnce = false;
    r.table.calls = [];
    r.player.setActive(true);
    await r.settle();
    // The first look is asked for; the view is pinned (a frame is asked for) before the wait.
    expect(r.table.kinds()).toEqual(['pin', 'pin', 'whenDrawn']);
    expect(r.view.board).toBe(false);
    r.table.drawn();
    expect(r.view.board).toBe(true);
    expect(r.view.fadeMs).toBe(B.showMs);
    const moves = r.player.stats.moves;
    play(r, B.firstMs + B.restMs + 100);
    expect(r.player.stats.moves).toBeGreaterThan(moves);
  });

  it('portals follow the player\'s setting, and stand still on a still board', async () => {
    const r = rig();
    r.portals.on = false;
    await boardUp(r);
    expect(r.table.portals).toBe(false);
    r.portals.on = true;
    r.player.portalsChanged();
    expect(r.table.portals).toBe(true);

    const still = rig();
    still.speed.now = 'off';
    await boardUp(still);
    expect(still.player.stillReason).toBe('off');
    expect(still.table.portals).toBe(false);
    still.player.portalsChanged();
    expect(still.table.portals).toBe(false);
  });
});

describe('BackdropPlayer: the camera follows the play', () => {
  it('a clip opens with Mine 1 at the stage point; then each move that shows something pulls the aim to the middle of the last three', async () => {
    const r = rig({ anim: i => i !== 2 });
    await boardUp(r);
    expect(r.table.pinned).toMatchObject({ at: MINE_1, screen: { x: 206, y: 457.5 }, pxPerSpace: B.phoneSpacePx });
    expect(r.table.follow).toBeNull();
    const aims: unknown[] = [];
    for (let k = 0; k < 5; k++) { play(r, B.restMs + 20); aims.push(r.table.follow?.at); }
    // Moves 1, 3, 4, 5, 6 animate (move 2 shows nothing: no focus); focus i = (10 i, -5 i).
    const mid = (...n: number[]): { x: number; y: number; z: number } => ({ x: 10 * n.reduce((a, b) => a + b, 0) / n.length, y: 0, z: -5 * n.reduce((a, b) => a + b, 0) / n.length });
    expect(aims[0]).toEqual(mid(1));
    expect(r.player.aimPoint()).not.toBeNull();
    expect(r.table.follow).toMatchObject({ screen: { x: 206, y: 457.5 }, smoothMs: B.followSmoothMs, maxSpeedPx: B.followMaxPx, deadPx: B.followDeadPx });
    const last = r.table.follow!.at as { x: number; z: number };
    const n = r.player.stats.moves;
    const moves = Array.from({ length: n }, (_, i) => i + 1).filter(i => i !== 2).slice(-B.followMoves);
    expect(last).toEqual(mid(...moves));
  });

  it('no drift in still mode (Mine 1 rests at the stage point), while paused, or away from the menu', async () => {
    const still = rig();
    still.speed.now = 'off';
    await boardUp(still);
    play(still, 20_000);
    expect(still.table.follow).toBeNull();
    expect(still.table.pinned).toMatchObject({ at: MINE_1, screen: { x: 206, y: 457.5 } });

    const r = rig();
    await boardUp(r);
    play(r, 3000);
    expect(r.table.follow).not.toBeNull();
    r.player.setHidden(true);
    expect(r.table.follow).toBeNull();
    play(r, 5000);
    expect(r.table.follow).toBeNull();
    r.player.setHidden(false);
    expect(r.table.follow).not.toBeNull();
    r.player.setCovered(true);
    expect(r.table.follow).toBeNull();
    r.player.setCovered(false);
    expect(r.table.follow).not.toBeNull();
    r.player.setActive(false);
    expect(r.table.follow).toBeNull();
  });

  it('on a desktop the play stays in the middle of the screen, at the size for the window, clip after clip', async () => {
    const r = rig({ size: { w: 1440, h: 900 }, turn: () => true });
    await boardUp(r);
    expect(r.table.pinned).toMatchObject({ at: MINE_1, screen: { x: 720, y: 450 }, pxPerSpace: 180 });
    play(r, 3000);
    expect(r.table.follow?.screen).toEqual({ x: 720, y: 450 });
    while (r.player.stats.clips.length < 2) play(r, 200);
    expect(r.table.pinned).toMatchObject({ at: MINE_1, screen: { x: 720, y: 450 }, pxPerSpace: 180 });
    play(r, 3000);
    expect(r.table.follow?.screen).toEqual({ x: 720, y: 450 });
    while (r.player.stats.clips.length < 3) play(r, 200);
    expect(r.table.pinned?.screen).toEqual({ x: 720, y: 450 });
  });
});

describe('stagePoint', () => {
  it('the middle of the screen, on a phone and on a desktop', () => {
    expect(stagePoint({ w: 412, h: 915 })).toEqual({ x: 206, y: 457.5 });
    expect(stagePoint({ w: 900, h: 800 })).toEqual({ x: 450, y: 400 });
    expect(stagePoint({ w: 1440, h: 900 })).toEqual({ x: 720, y: 450 });
    expect(stagePoint({ w: 2560, h: 1440 })).toEqual({ x: 1280, y: 720 });
  });
});

describe('spacePx: the size of a board space', () => {
  it('a phone: the phone size, whatever the height', () => {
    expect(spacePx({ w: 412, h: 915 }, B)).toBe(78);
    expect(spacePx({ w: 899, h: 2000 }, B)).toBe(B.phoneSpacePx);
  });
  it('a desktop: follows the window, between the smallest and the largest size', () => {
    expect(spacePx({ w: 1440, h: 900 }, B)).toBe(180);
    expect(spacePx({ w: 1920, h: 1080 }, B)).toBe(216);
    expect(spacePx({ w: 2560, h: 1440 }, B)).toBe(288);
    expect(spacePx({ w: 900, h: 800 }, B)).toBe(150);
    expect(spacePx({ w: 3840, h: 2160 }, B)).toBe(300);
  });
  it('a wide but short window: the width does not make the board larger than the height allows', () => {
    expect(spacePx({ w: 2400, h: 1000 }, B)).toBe(200);
  });
});

describe('gameEntry: how a game screen opens after the menu', () => {
  const board = { name: 'menu' } as unknown as GameState;
  it('keeps the board only when it was in view, in the game\'s own look, and the setup will play', () => {
    expect(gameEntry({ board, look: 'frost' }, 'frost', true, false)).toBe('keep');
    expect(gameEntry({ board, look: 'frost' }, 'frost', false, false)).toBe('fade');
    expect(gameEntry({ board: null, look: null }, 'frost', true, false)).toBe('fade');
    expect(gameEntry({ board, look: 'survey' }, 'frost', true, false)).toBe('fade');
    expect(gameEntry({ board, look: null }, 'printed', true, false)).toBe('fade');
  });
  it('fades in from black from the menu, except with Animation Off; as before from any other screen', () => {
    expect(gameEntry({ board: null, look: null }, 'frost', false, true)).toBe('plain');
    expect(gameEntry(null, 'frost', true, false)).toBe('plain');
    expect(gameEntry(null, 'frost', false, false)).toBe('plain');
  });
});

describe('BackdropPlayer: the look of the board', () => {
  it('the board first shows once its first look (that of new games) is there, out of sight until then', async () => {
    const r = rig();
    r.table.hold.add('colony');
    await boardUp(r);
    expect(r.view.board).toBe(false);
    expect(r.table.shown).not.toBeNull();
    r.clock.advance(5000);
    expect(r.view.board).toBe(false);
    r.table.late.get('colony')!();
    await r.settle();
    expect(r.view.board).toBe(true);
    expect(r.table.looks).toEqual([['colony', 0]]);
    expect(r.player.stats.clips).toHaveLength(1);
  });

  it('a first look that takes too long: the board shows as the table has it, and the look fades in when it comes', async () => {
    const r = rig();
    r.table.hold.add('colony');
    await boardUp(r);
    play(r, B.lookWaitMs);
    expect(r.view.board).toBe(true);
    r.table.late.get('colony')!();
    await r.settle();
    expect(r.table.looks).toEqual([['colony', B.lookFadeMs]]);
  });

  it('in turn: the bots finish their move and wait with the next one, and go on once the look is there', async () => {
    const r = rig({ lookMs: 5000 });
    await boardUp(r);
    r.table.hold.add('survey');
    play(r, 4000);
    while (!r.table.animating) r.clock.advance(1);
    expect(r.clock.t).toBeLessThan(5000);
    r.clock.advance(1100); // its turn comes in the middle of a move
    await r.settle();
    expect(r.table.late.has('survey')).toBe(false);
    r.table.end();
    r.clock.advance(60);
    await r.settle();
    expect(r.table.late.has('survey')).toBe(true);
    expect(r.table.follow).toBeNull();
    const moves = r.player.stats.moves;
    play(r, B.lookRestMs - 200);
    expect(r.player.stats.moves).toBe(moves);
    r.table.late.get('survey')!();
    await r.settle();
    expect(r.table.look).toBe('survey');
    play(r, B.restMs + 100);
    expect(r.player.stats.moves).toBeGreaterThan(moves);
  });

  it('a look that takes long holds the bots up only for a moment', async () => {
    const r = rig({ lookMs: 5000 });
    r.table.hold.add('survey');
    await boardUp(r);
    while (!r.table.late.has('survey')) { play(r, 16); await r.settle(); }
    const moves = r.player.stats.moves;
    play(r, B.lookRestMs + B.restMs + 200);
    expect(r.player.stats.moves).toBeGreaterThan(moves);
    expect(r.table.look).toBe('colony');
  });

  it('the camera rests while one look fades into the next', async () => {
    const r = rig();
    await boardUp(r);
    play(r, 6000);
    expect(r.table.follow).not.toBeNull();
    r.table.fadingLook = true;
    r.player.setLook('frost');
    await r.settle();
    expect(r.table.follow).toBeNull();
    play(r, B.lookFadeMs + 50);
    expect(r.table.follow).toBeNull();
    r.table.fadingLook = false;
    play(r, 200);
    expect(r.table.follow).not.toBeNull();
  });

  it.each([['reduced motion', { reduced: true }], ['data saving', { saveData: true }], ['Animation Off', {}]] as const)('%s: the first look stays', async (what, o) => {
    const r = rig({ ...o, lookMs: 5000 });
    if (what === 'Animation Off') r.speed.now = 'off';
    await boardUp(r);
    play(r, 60_000);
    await r.settle();
    expect(r.table.looks.map(l => l[0])).toEqual(['colony']);
    // The look chosen in the lobby is shown all the same, with a quick fade where motion is not wanted.
    r.player.setLook('frost');
    await r.settle();
    expect(r.table.looks.at(-1)).toEqual(['frost', what === 'data saving' ? B.lookFadeMs : B.quickShowMs]);
  });

  it('the hand-over tells the game the look of the board; not while a look still fades', async () => {
    const r = rig();
    await boardUp(r);
    r.player.setLook('frost');
    await r.settle();
    play(r, 3000);
    r.player.setLook(null); // the page leaves the lobby
    r.player.setActive(false);
    expect(r.player.handOver()).toMatchObject({ look: 'frost', board: r.table.shown });
    const f = rig();
    await boardUp(f);
    play(f, 3000);
    f.table.fadingLook = true;
    f.player.setActive(false);
    expect(f.player.handOver()).toEqual({ board: null, look: null });
  });

  it('back on the menu after a game: the first look again', async () => {
    const r = rig();
    await boardUp(r);
    r.player.setLook('frost');
    await r.settle();
    r.player.setLook(null);
    r.player.setActive(false);
    r.clock.advance(B.graceMs + 1);
    r.player.setActive(true);
    await r.settle();
    expect(r.table.looks.map(l => l[0])).toEqual(['colony', 'frost', 'colony']);
  });
});
