// The hand-over from the start menu's board to a new game (Stage.clearFirst): with the setup about
// to play, every piece but Mine 1 lifts away, the camera (held until then) glides to the game's
// view, then the setup plays as usual; skipping jumps to the end of it all. In every other case
// (the game waits for the introduction, Animation Off, a resumed game) there is no hand-over and
// the camera is let go at once. Checked with a fake table.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createGame } from '../../../engine/rules/setup';
import { applyAction, legalActions } from '../../../engine/reducer';
import type { GameState, PlayerId } from '../../../engine/state';
import type { Action } from '../../../engine/actions';
import { moveEvents } from '../../../session/events';
import { newLobbyRoom, type Room } from '../../../session/room';
import type { Table } from '../../../table/types';
import type { AnimStep } from '../../../table/transition';
import { mineOnly, planSetup } from '../../../table/setup';
import { HANDOVER_TIMES, Stage, forgetShownSetups, type StageHost } from '../stage';
import { defaultFeel, type Feel } from '../feel';
import type { FxLayer } from '../fx';
import type { Sound } from '../sound';
import { playersOverHandLimit } from '../../../engine/rules/handLimit';

type Call =
  | { kind: 'setGame'; game: GameState | null }
  | { kind: 'animateTo'; game: GameState; steps: readonly AnimStep[]; scale?: number; from?: GameState; hold?: boolean; keepLayout?: boolean; piles?: { dir: 'out' | 'in'; ms: number } }
  | { kind: 'finish' }
  | { kind: 'autoFrame'; on: boolean; glideMs?: number }
  | { kind: 'recenter' }
  | { kind: 'frameGame'; game: GameState; minMs: number; maxMs: number };

type FakeHost = StageHost & { calls: Call[]; feelNow: Feel; clearedAt: number[]; ready: boolean; far: number };

function fakeHost(): FakeHost {
  const calls: Call[] = [];
  const table = {
    setGame: (game: GameState | null) => { calls.push({ kind: 'setGame', game }); },
    animateTo: (game: GameState, steps: readonly AnimStep[], scale?: number, opts?: { from?: GameState; hold?: boolean; keepLayout?: boolean; piles?: { dir: 'out' | 'in'; ms: number } }) => {
      calls.push({
        kind: 'animateTo', game, steps, ...(scale !== undefined ? { scale } : {}), ...(opts?.from ? { from: opts.from } : {}), ...(opts?.hold ? { hold: true } : {}),
        ...(opts?.keepLayout ? { keepLayout: true } : {}), ...(opts?.piles ? { piles: opts.piles } : {}),
      });
    },
    finishAnimation: () => { calls.push({ kind: 'finish' }); },
    setAutoFrame: (on: boolean, o?: { glideMs?: number }) => { calls.push({ kind: 'autoFrame', on, ...(o?.glideMs !== undefined ? { glideMs: o.glideMs } : {}) }); },
    recenter: () => { calls.push({ kind: 'recenter' }); },
    // The glide's time grows with how far the view travels (host.far: 0 near, 1 a screen's diagonal or more).
    frameGame: (game: GameState, o: { minMs: number; maxMs: number }) => {
      calls.push({ kind: 'frameGame', game, minMs: o.minMs, maxMs: o.maxMs });
      return o.minMs + (o.maxMs - o.minMs) * host.far;
    },
  } as unknown as Table;
  const host: FakeHost = {
    calls, feelNow: defaultFeel(false), clearedAt: [], ready: false, far: 0.5,
    // The game screen has the table only once it is borrowed, just before tableReady.
    table: () => (host.ready ? table : null),
    me: () => 0,
    feel: () => host.feelNow,
    sound: { play: () => undefined } as unknown as Sound,
    fx: { flight: () => undefined, clear: () => undefined } as unknown as FxLayer,
    point: () => ({ x: 10, y: 10 }),
    seatPoint: () => ({ x: 100, y: 100 }),
    seatColor: () => '#fff',
    centre: () => ({ x: 50, y: 50 }),
    shown: () => undefined,
    drained: () => undefined,
    cleared: () => { host.clearedAt.push(calls.length); },
  };
  return host;
}

/** A position some way into a game (the start menu's board): pieces, belts, claims, a second Mine maybe. */
function menuBoard(seed = 11, moves = 120): GameState {
  let g = createGame(seed, 3);
  for (let i = 0; i < moves && !g.gameOver; i++) {
    const pending = g.pendingFactoryOps[0];
    const id = (playersOverHandLimit(g)[0] ?? (pending ? pending.ownerId : g.turnOrder[g.activePlayerIndex])) as PlayerId;
    const a: Action = g.phase === 'roll' && !pending && playersOverHandLimit(g).length === 0 ? { type: 'ROLL_DICE', rolls: Array.from({ length: g.mineCount }, () => 1 + (i % 6)) } : legalActions(g, id)[0]!;
    const res = applyAction(g, a);
    if (!res.ok) throw new Error(res.error.message);
    void moveEvents(g, res.state, a, id);
    g = res.state;
  }
  return g;
}

const newGame = (seed = 3): Room => ({ ...newLobbyRoom('ABCDE', 'Ann'), phase: 'playing' as const, game: createGame(seed, 2), seq: 0 });

describe('Stage: the hand-over from the start menu', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); forgetShownSetups(); });
  afterEach(() => { vi.useRealTimers(); });

  it('mineOnly: Mine 1 alone, empty, unclaimed; the piles stay', () => {
    const b = menuBoard();
    expect(b.board.length).toBeGreaterThan(9);
    const m = mineOnly(b)!;
    expect(m.board.map(p => p.id)).toEqual(['mine-1']);
    expect(m.board[0]!.claims).toEqual([]);
    expect(m.belts).toEqual([]);
    expect(m.players.every(p => p.meepleOnPieceId === null)).toBe(true);
    expect(m.stacks).toBe(b.stacks);
    expect(m.cardDeck).toBe(b.cardDeck);
    expect(m.board[0]!.coord).toEqual(createGame(1, 2).board[0]!.coord);
    expect(mineOnly({ ...b, board: b.board.filter(p => p.id !== 'mine-1') })).toBeNull();
  });

  it('case 1: the board lifts away round Mine 1, the camera glides, then the setup plays', () => {
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    const room = newGame();
    stage.receive(room);
    expect(stage.setupWillPlay()).toBe(true);
    const board = menuBoard();
    expect(stage.clearFirst(board)).toBe(true);
    host.ready = true;
    stage.tableReady();
    const T = HANDOVER_TIMES;
    // At once, together: any running animation finished, the lift-away, and the glide to the game's view.
    expect(host.calls.map(c => c.kind)).toEqual(['finish', 'animateTo', 'frameGame']);
    expect(stage.settingUp).toBe(true);
    const lift = host.calls[1]!;
    if (lift.kind !== 'animateTo') throw new Error('lift');
    expect(lift.game.board.map(p => p.id)).toEqual(['mine-1']);
    expect(lift.steps.length).toBeGreaterThan(5);
    // The piles keep their places and go away with everything else.
    expect(lift.keepLayout).toBe(true);
    expect(lift.piles).toEqual({ dir: 'out', ms: T.lift });
    // The lift-away lasts about T.lift (its steps scaled to it).
    const liftEnd = Math.max(...lift.steps.map(s => s.at + s.dur)) * (lift.scale ?? 1);
    expect(liftEnd).toBeGreaterThan(T.lift * 0.6);
    expect(liftEnd).toBeLessThanOrEqual(T.lift + 1);
    // The glide goes to the new game's own view, in 0.9 to 1.2 s depending on the way.
    expect(host.calls[2]).toEqual({ kind: 'frameGame', game: room.game, minMs: T.glideMin, maxMs: T.glideMax });
    const glideMs = T.glideMin + (T.glideMax - T.glideMin) * host.far;
    expect(host.clearedAt).toEqual([]);
    vi.advanceTimersByTime(T.lift);
    // The board is clear: the game's colours, the picture before the setup held still while the camera
    // (still held) glides on, the new game's piles growing in at their own places.
    expect(host.clearedAt).toEqual([3]);
    const hold = host.calls[3]!;
    expect(hold).toMatchObject({ kind: 'animateTo', game: room.game, hold: true, piles: { dir: 'in', ms: glideMs - T.lift } });
    expect(hold.kind === 'animateTo' && hold.keepLayout).toBeFalsy();
    expect(host.calls.some(c => c.kind === 'autoFrame')).toBe(false);
    vi.advanceTimersByTime(glideMs - T.lift - 1);
    expect(host.calls).toHaveLength(4);
    vi.advanceTimersByTime(1);
    // The glide has ended: the camera is let go (framed at once on the same view) and the setup plays.
    expect(host.calls[4]).toEqual({ kind: 'autoFrame', on: true });
    const play = host.calls[5]!;
    expect(play).toMatchObject({ kind: 'animateTo', game: room.game, scale: 1 });
    expect(play.kind === 'animateTo' && play.hold).toBeFalsy();
    vi.advanceTimersByTime(planSetup(room.game!)!.baseMs + 10);
    expect(stage.settingUp).toBe(false);
    expect(stage.drained).toBe(true);
    expect(host.calls.at(-1)).toMatchObject({ kind: 'setGame', game: room.game });
  });

  it('from a far-away view the glide takes longer (up to 1.2 s); the setup waits for it', () => {
    for (const far of [0, 1]) {
      forgetShownSetups();
      const host = fakeHost();
      host.far = far;
      const stage = new Stage(host, { setup: true });
      const room = newGame();
      stage.receive(room);
      stage.clearFirst(menuBoard());
      host.ready = true;
      stage.tableReady();
      const glideMs = far ? HANDOVER_TIMES.glideMax : HANDOVER_TIMES.glideMin;
      vi.advanceTimersByTime(glideMs - 1);
      expect(stage.setupState).toBe('gliding');
      expect(host.calls.some(c => c.kind === 'autoFrame')).toBe(false);
      vi.advanceTimersByTime(1);
      expect(stage.setupState).toBe('playing');
      expect(stage.lagMs()).toBeCloseTo(planSetup(room.game!)!.baseMs, -1);
    }
  });

  it('follows the animation speed (Fast: half the time)', () => {
    const host = fakeHost();
    host.feelNow = { ...host.feelNow, speed: 'fast' };
    const stage = new Stage(host, { setup: true });
    stage.receive(newGame());
    stage.clearFirst(menuBoard());
    host.ready = true;
    stage.tableReady();
    const T = HANDOVER_TIMES;
    expect(host.calls[1]).toMatchObject({ kind: 'animateTo', piles: { dir: 'out', ms: T.lift / 2 } });
    expect(host.calls[2]).toMatchObject({ kind: 'frameGame', minMs: T.glideMin / 2, maxMs: T.glideMax / 2 });
    const glideMs = (T.glideMin + (T.glideMax - T.glideMin) * host.far) / 2;
    vi.advanceTimersByTime(glideMs);
    expect(host.calls.at(-2)).toEqual({ kind: 'autoFrame', on: true });
    expect(stage.setupState).toBe('playing');
  });

  it('a tap skips the whole sequence: the starting position at once, the camera framed at once', () => {
    for (const at of [0, 10, HANDOVER_TIMES.lift - 1, HANDOVER_TIMES.lift + 50, HANDOVER_TIMES.glideMin + 100]) {
      forgetShownSetups();
      const host = fakeHost();
      const stage = new Stage(host, { setup: true });
      const room = newGame();
      stage.receive(room);
      stage.clearFirst(menuBoard());
      host.ready = true;
      stage.tableReady();
      vi.advanceTimersByTime(at);
      const n = host.calls.length;
      expect(stage.settingUp).toBe(true);
      stage.skip();
      const after = host.calls.slice(n);
      // Shown at once; the camera, held all through the hand-over, asked to frame and let go: framed at once.
      expect(after).toEqual([{ kind: 'setGame', game: room.game }, { kind: 'recenter' }, { kind: 'autoFrame', on: true }]);
      expect(host.clearedAt).toHaveLength(1);
      expect(stage.settingUp).toBe(false);
      expect(stage.drained).toBe(true);
      vi.advanceTimersByTime(10_000);
      expect(host.calls.slice(n)).toEqual(after);
    }
  });

  it('case 2: no hand-over when the setup will not play (introduction wait, Animation Off, a resumed game)', () => {
    const intro = fakeHost();
    const s1 = new Stage(intro, { setup: true });
    s1.receive({ ...newGame(), introWait: [0] });
    expect(s1.setupWillPlay()).toBe(false);
    expect(s1.clearFirst(menuBoard())).toBe(false);

    forgetShownSetups();
    const off = fakeHost();
    off.feelNow = { ...off.feelNow, speed: 'off' };
    const s2 = new Stage(off, { setup: true });
    s2.receive(newGame());
    expect(s2.setupWillPlay()).toBe(false);
    expect(s2.clearFirst(menuBoard())).toBe(false);

    forgetShownSetups();
    const resumed = fakeHost();
    const s3 = new Stage(resumed, { setup: true });
    s3.receive({ ...newGame(), hold: true });
    expect(s3.clearFirst(menuBoard())).toBe(false);
    resumed.ready = true;
    s3.tableReady();
    expect(resumed.calls.some(c => c.kind === 'autoFrame')).toBe(false);
  });

  it('the game comes to wait for the introduction before the table is ready: the camera is let go at once, nothing lifts', () => {
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    const room = newGame();
    stage.receive(room);
    expect(stage.clearFirst(menuBoard())).toBe(true);
    stage.receive({ ...room, introWait: [0] });
    host.ready = true;
    stage.tableReady();
    expect(host.calls.map(c => c.kind)).toEqual(['animateTo', 'autoFrame']);
    expect(host.calls[0]).toMatchObject({ hold: true, game: room.game });
    expect(host.calls[1]).toEqual({ kind: 'autoFrame', on: true });
    expect(host.clearedAt).toEqual([2]);
  });

  it('Animation turned Off during the hand-over ends it all at once', () => {
    const host = fakeHost();
    const stage = new Stage(host, { setup: true });
    const room = newGame();
    stage.receive(room);
    stage.clearFirst(menuBoard());
    host.ready = true;
    stage.tableReady();
    vi.advanceTimersByTime(HANDOVER_TIMES.scrim + 50);
    stage.setSpeed('off');
    expect(stage.settingUp).toBe(false);
    expect(host.calls.slice(-3)).toEqual([{ kind: 'setGame', game: room.game }, { kind: 'recenter' }, { kind: 'autoFrame', on: true }]);
  });
});
