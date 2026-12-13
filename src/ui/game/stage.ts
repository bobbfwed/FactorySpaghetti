// The stage: between room updates and the screen. Every new room goes into the playback queue
// (src/table/playback.ts); the queue says when to snap and when to animate which transition, and
// the stage carries that out on the 3D table (animateTo / setGame), on the HTML effects layer
// (flights to and from the players) and in sound. The game screen draws the *displayed* room
// (`stage.room`) and offers input only when `stage.drained`.
//
// The setup of the board (src/table/setup.ts): when the first room the stage gets shows a new game
// at its setup claims, the table first shows the starting pieces going from stack 1 to a set-aside
// pile and round the first Mine. Until the 3D table is ready it waits; while the introduction holds
// the game (introPending) the table shows the picture before the setup and stays still. Rooms that
// arrive meanwhile wait outside the playback queue and are received once the setup has played, so
// the lag cap neither drops nor squeezes the setup and their own budget starts after it.

import type { GameState } from '../../engine/state';
import { introPending, type Room } from '../../session/room';
import type { Table, Target } from '../../table/types';
import { Playback, SPEED_FACTOR, snapReason, type AnimSpeed, type PlayCommand } from '../../table/playback';
import { beforeSetup, mineOnly, planSetup } from '../../table/setup';
import { DUR, isTableStep, planTransition, soundOf, type AnimStep, type TransitionPlan } from '../../table/transition';
import type { Feel } from './feel';
import type { FxLayer, Point } from './fx';
import type { Sound } from './sound';

export interface Entry { room: Room; json: string; plan: TransitionPlan | null }

/** What the screen is told each time the displayed room changes. */
export interface Shown {
  room: Room;
  /** The transition being played into this room, or null for a snap. */
  plan: TransitionPlan | null;
  /** Multiplier applied to the plan's times (speed and compression). */
  scale: number;
}

export interface StageHost {
  table(): Table | null;
  me(): number | null;
  feel(): Feel;
  readonly sound: Sound;
  readonly fx: FxLayer;
  /** Page position of a table target (null target or off screen: null). */
  point(t: Target | null): Point | null;
  /** Page position of a player's area (seat plate, or your own area). */
  seatPoint(player: number): Point;
  seatColor(player: number): string;
  /** Somewhere sensible on the table when a flight has no known end. */
  centre(): Point;
  shown(info: Shown): void;
  drained(): void;
  /**
   * The board handed over from the start menu (clearFirst) has been cleared away, or given up: the
   * table now shows this game (the screen may set its own colours on it now).
   */
  cleared?(): void;
}

/**
 * The hand-over from the start menu's board to the setup of a new game (clearFirst), at Normal
 * speed (ms). All at once: the menu's shade fades (`scrim`), every piece but Mine 1 lifts away
 * (`lift`), and the camera glides from the menu's view straight to the new game's (`glideMin` for a
 * short way up to `glideMax` for a screen's diagonal or more). Once the board is clear the new
 * game's piles grow in at their places (at least `pilesIn`); when the glide has ended the setup plays.
 */
export const HANDOVER_TIMES = { scrim: 300, lift: 800, glideMin: 900, glideMax: 1200, pilesIn: 250 } as const;

/** When in its step a sound plays (0 = at the start, 1 = at the end). */
const SOUND_AT: Partial<Record<AnimStep['kind'], number>> = { dice: 0, belt: 0.7, flow: 0.95, toPlayer: 0.85, fromPlayer: 0.85, appear: 0.2 };

export interface StageOptions {
  /** Show the setup of the board when the first room is a new game at its setup claims (the game screen). */
  setup?: boolean;
}

/** Games whose setup has been shown in this visit (seed and player count): reopening the game screen does not show it again. */
const setupsShown = new Set<string>();
/** Forget which setups were shown (for tests). */
export function forgetShownSetups(): void { setupsShown.clear(); }

/** The setup being shown (see the top of this file). */
interface SetupRun {
  /** The room the setup leads to: the first room, kept up to date while its game stays the same. */
  first: Room;
  firstJson: string;
  /** The table before the setup (setup.ts beforeSetup) and the plan of the setup. */
  before: GameState;
  plan: TransitionPlan;
  /** Rooms with later states, received once the setup has played. */
  queued: Room[];
  /**
   * Waiting for the 3D table, held for the introduction, clearing the start menu's board away and
   * gliding to the game's view (clearFirst), or playing (until `end`, the end of the whole setup).
   */
  state: 'wait' | 'held' | 'clearing' | 'gliding' | 'playing';
  end: number;
}

/** The start menu's board, to clear away before the setup (Stage.clearFirst). */
interface Handover {
  /** The picture on the table, until the clearing starts. */
  board: GameState | null;
  /** The table's camera is still held (automatic framing off). */
  viewHeld: boolean;
}

export class Stage {
  private readonly q = new Playback<Entry>();
  private resync = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly soundTimers = new Set<ReturnType<typeof setTimeout>>();
  private disposed = false;
  private wasDrained = true;
  /** The first room has come (the setup is shown, if at all, only for it). */
  private firstSeen = false;
  private setupRun: SetupRun | null = null;
  private setupTimer: ReturnType<typeof setTimeout> | null = null;
  private handover: Handover | null = null;
  /** Counters for checks: transitions played, snaps, skips. */
  readonly stats = { played: 0, snaps: 0, skips: 0 };
  /** The transition started last (for checks and screenshots): its steps, start time and scale. */
  lastPlay: { seq: number; steps: readonly AnimStep[]; start: number; scale: number } | null = null;

  constructor(private readonly host: StageHost, private readonly opts: StageOptions = {}) {
    this.q.setSpeed(host.feel().speed);
  }

  /** The room on screen (may lag the newest while transitions play). */
  get room(): Room | null { return this.setupRun ? this.setupRun.first : this.q.shown?.data.room ?? null; }
  /** The newest room received. */
  get newest(): Room | null {
    const s = this.setupRun;
    return s ? s.queued[s.queued.length - 1] ?? s.first : this.q.newest?.data.room ?? null;
  }
  /** Nothing playing or waiting: the screen shows the newest state. */
  get drained(): boolean { return !this.setupRun && this.q.drained; }
  /** The setup of the board is being shown (or waits for the table or the introduction). */
  get settingUp(): boolean { return this.setupRun !== null; }
  /** Where the setup is: waiting for the table, held for the introduction, playing; null when none is shown. */
  get setupState(): SetupRun['state'] | null { return this.setupRun?.state ?? null; }
  lagMs(): number {
    const s = this.setupRun;
    if (s) return s.state === 'playing' ? Math.max(0, s.end - performance.now()) : 0;
    return this.q.lagMs(performance.now());
  }
  /** Transitions played, and skipped by the lag cap (for checks). */
  get queueCounts(): { played: number; skipped: number } { return { ...this.q.counts }; }

  /** The connection dropped or a new host took over: the next new state snaps. */
  markResync(): void { this.resync = true; }

  receive(room: Room): void {
    const g = room.game;
    if (!g || this.disposed) return;
    if (this.setupRun) { this.duringSetup(room); return; }
    if (!this.firstSeen) {
      this.firstSeen = true;
      if (this.beginSetup(room, g)) return;
    }
    const last = this.q.newest;
    const json = JSON.stringify(g);
    if (last && last.seq === room.seq && last.data.json === json) {
      // Same state (seats, settings or deadlines changed): keep the newest room for its seats.
      last.data.room = room;
      if (this.q.shown === last) this.host.shown({ room, plan: null, scale: 0 });
      return;
    }
    const lastGame = last?.data.room.game ?? null;
    const reason = snapReason(
      last && lastGame ? { seq: last.seq, game: String(lastGame.seed) } : null,
      { seq: room.seq, game: String(g.seed), events: room.lastEvents.length },
      { speed: this.q.speed, resync: this.resync, hidden: typeof document !== 'undefined' && document.hidden, tableReady: !!this.host.table() },
    );
    this.resync = false;
    let plan: TransitionPlan | null = null;
    if (!reason && lastGame) {
      try { plan = planTransition(lastGame, g, room.lastEvents); } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('Could not plan the animation of this move; showing it at once.', err);
      }
    }
    const me = this.host.me();
    const active = g.turnOrder[g.activePlayerIndex];
    const urgent = me !== null && g.pendingFactoryOps.some(o => o.ownerId === me && active !== me);
    this.run(this.q.push({ seq: room.seq, data: { room, json, plan }, baseMs: plan?.baseMs ?? 0 }, performance.now(), { snap: !plan, urgent }));
  }

  /**
   * Jump to the newest state (a tap on the table, the Skip button, the page hidden). A setup whose
   * game waits for the introduction (even while the table is still loading) stays as it is: the
   * introduction decides when the game opens.
   */
  skip(): void {
    if (this.setupRun) {
      if (this.setupWaitsForIntro()) return;
      this.stats.skips++;
      this.endSetup(true);
      return;
    }
    if (this.q.drained) return;
    this.stats.skips++;
    this.run(this.q.skip());
  }

  /** Animation Off during a setup ends it, unless the game waits for the introduction: then it ends when the wait does (advanceSetup). */
  setSpeed(speed: AnimSpeed): void {
    this.run(this.q.setSpeed(speed));
    if (speed === 'off' && this.setupRun && !this.setupWaitsForIntro()) this.endSetup(true);
  }

  /**
   * A setup waits for the 3D table and will play as soon as it is ready: a new game not held for
   * the introduction, animation on, the page in view.
   */
  setupWillPlay(): boolean {
    const s = this.setupRun;
    if (!s || s.state !== 'wait') return false;
    return !introPending(s.queued[s.queued.length - 1] ?? s.first) && this.q.speed !== 'off' && !pageHidden();
  }

  /**
   * Call before tableReady, when the table still shows the start menu's board (`board`) with its
   * camera held (Table.setAutoFrame off) and the setup will play (setupWillPlay): before the setup,
   * every piece but Mine 1 lifts away, then the camera glides to the game's view (HANDOVER_TIMES,
   * at the animation speed). Skipping jumps to the end of it all. If the setup does not play after
   * all, the camera is let go at once and the game is shown as usual. False when there is no setup
   * to lead into (nothing changes).
   */
  clearFirst(board: GameState): boolean {
    if (!this.setupWillPlay()) return false;
    this.handover = { board, viewHeld: true };
    return true;
  }

  /** The 3D table finished loading: show the displayed state on it (or start the setup). */
  tableReady(): void {
    if (this.setupRun) { this.advanceSetup(); return; }
    this.skip();
    const r = this.room;
    if (r?.game) this.host.table()?.setGame(r.game);
  }

  // ── The setup of the board ─────────────────────────────────────────────────────────────────

  /** The room the setup leads to (the newest one received during it) still waits for the introduction. */
  private setupWaitsForIntro(): boolean {
    const s = this.setupRun;
    return !!s && introPending(s.queued[s.queued.length - 1] ?? s.first);
  }

  /**
   * The first room: show the setup if it is a new game at its setup claims (not a resumed one, on
   * hold), not shown before in this visit, with animation on and the page in view. While the game
   * waits for the introduction, animation Off and a hidden page are looked at only when the wait
   * ends: until then the table keeps the picture before the setup.
   */
  private beginSetup(room: Room, g: GameState): boolean {
    if (!this.opts.setup || room.hold) return false;
    if (!introPending(room) && (this.q.speed === 'off' || pageHidden())) return false;
    if (setupsShown.has(setupKey(g))) return false;
    const before = beforeSetup(g);
    const plan = planSetup(g);
    if (!before || !plan) return false;
    this.setupRun = { first: room, firstJson: JSON.stringify(g), before, plan, queued: [], state: 'wait', end: 0 };
    this.wasDrained = false;
    this.host.shown({ room, plan: null, scale: 0 });
    this.advanceSetup();
    return true;
  }

  /**
   * A room during the setup: the same game keeps its place (newest seats), a later one waits.
   * Another game, or the first room after a reconnect (unless the game still waits for the
   * introduction), ends the setup at once and follows the usual rules for snapping.
   */
  private duringSetup(room: Room): void {
    const s = this.setupRun!;
    const g = room.game!, first = s.first.game!;
    if (g.seed !== first.seed || g.playerCount !== first.playerCount || (this.resync && !introPending(room))) {
      s.queued.push(room);
      this.endSetup(true);
      return;
    }
    const json = JSON.stringify(room.game);
    const last = s.queued[s.queued.length - 1];
    if (last && last.seq === room.seq && JSON.stringify(last.game) === json) {
      s.queued[s.queued.length - 1] = room;
    } else if (!last && s.first.seq === room.seq && s.firstJson === json) {
      s.first = room;
      this.host.shown({ room, plan: null, scale: 0 });
    } else {
      s.queued.push(room);
    }
    if (s.state !== 'playing') this.advanceSetup();
  }

  /** Move the setup on: hold it for the introduction, start it, or give it up (animation off, page hidden). */
  private advanceSetup(): void {
    const s = this.setupRun;
    const table = this.host.table();
    if (!s || !table || s.state === 'playing' || s.state === 'clearing' || s.state === 'gliding') return;
    const latest = s.queued[s.queued.length - 1] ?? s.first;
    if (introPending(latest)) {
      // The table shows the picture before the setup, laid out and framed for the starting position.
      if (s.state !== 'held') table.animateTo(s.first.game!, s.plan.steps, 1, { from: s.before, hold: true });
      s.state = 'held';
      this.letGo(table);
      return;
    }
    if (this.q.speed === 'off' || pageHidden()) { this.endSetup(true); return; }
    // Shown from now on: a game screen opened again on this game does not play it again.
    setupsShown.add(setupKey(setupGame(s)));
    const scale = SPEED_FACTOR[this.q.speed];
    if (this.handover?.board) { this.clearAway(s, table, this.handover.board, scale); return; }
    this.playSetup(s, table, scale);
  }

  /**
   * The hand-over (clearFirst): the menu's shade fades, every piece but Mine 1 lifts away, a rest,
   * then the camera glides to the game's view over the picture before the setup, and the setup plays.
   */
  private clearAway(s: SetupRun, table: Table, board: GameState, scale: number): void {
    const T = HANDOVER_TIMES;
    const ho = this.handover!;
    ho.board = null;
    const bare = mineOnly(board);
    let lift: TransitionPlan | null = null;
    try { lift = bare ? planTransition(board, bare, []) : null; } catch { lift = null; }
    if (!bare || !lift) { this.letGo(table); this.playSetup(s, table, scale); return; }
    const liftScale = lift.baseMs > 0 ? (T.lift / lift.baseMs) * scale : scale;
    const liftMs = T.lift * scale;
    const now = performance.now();
    s.state = 'clearing';
    this.clearSounds();
    this.host.fx.clear();
    table.finishAnimation();
    // All at once: the piles stay where they are and go too (nothing but Mine 1 stays), and the
    // camera, still held, glides from the menu's view straight to the new game's.
    table.animateTo(bare, lift.steps, liftScale, { keepLayout: true, piles: { dir: 'out', ms: liftMs } });
    const glideMs = Math.max(liftMs, table.frameGame(s.first.game!, { minMs: T.glideMin * scale, maxMs: T.glideMax * scale }));
    s.end = now + glideMs + s.plan.baseMs * scale;
    this.setupTimer = setTimeout(() => {
      this.setupTimer = null;
      this.boardCleared(s, table, scale, Math.max(T.pilesIn * scale, glideMs - liftMs));
      this.setupTimer = setTimeout(() => { this.setupTimer = null; this.glided(s, table, scale); }, Math.max(0, glideMs - liftMs));
    }, liftMs);
  }

  /** The board is clear: the picture before the setup, its piles growing in at their places while the camera glides on. */
  private boardCleared(s: SetupRun, table: Table, scale: number, pilesMs: number): void {
    if (this.setupRun !== s || this.disposed) return;
    s.state = 'gliding';
    this.host.cleared?.();
    table.animateTo(s.first.game!, s.plan.steps, scale, { from: s.before, hold: true, piles: { dir: 'in', ms: pilesMs } });
  }

  /** The glide has ended (the camera is at the game's view): the camera is let go, the setup plays. */
  private glided(s: SetupRun, table: Table, scale: number): void {
    if (this.setupRun !== s || this.disposed) return;
    if (this.handover) this.handover.viewHeld = false;
    // Framed at once for the game now shown: the same view the glide has reached.
    table.setAutoFrame(true);
    this.playSetup(s, table, scale);
  }

  /** No hand-over after all (or it is over): the camera moves by itself again, at once; the screen owns the table. */
  private letGo(table: Table | null): void {
    const ho = this.handover;
    if (!ho) return;
    this.handover = null;
    if (ho.viewHeld) table?.setAutoFrame(true);
    this.host.cleared?.();
  }

  private playSetup(s: SetupRun, table: Table, scale: number): void {
    if (this.setupRun !== s || this.disposed) return;
    this.handover = null;
    s.state = 'playing';
    const now = performance.now();
    s.end = now + s.plan.baseMs * scale;
    this.stats.played++;
    this.lastPlay = { seq: s.first.seq, steps: s.plan.steps, start: now, scale };
    this.clearSounds();
    this.host.fx.clear();
    table.animateTo(s.first.game!, s.plan.steps, scale, { from: s.before });
    for (const st of s.plan.steps) {
      const name = soundOf(st);
      if (name) this.soundAt((st.at + st.dur * (SOUND_AT[st.kind] ?? 0.85)) * scale, name);
    }
    this.host.shown({ room: s.first, plan: s.plan, scale });
    this.setupTimer = setTimeout(() => { this.setupTimer = null; this.endSetup(false); }, Math.max(0, s.end - now));
  }

  /**
   * The setup has played (or is skipped, or given up): the playback queue starts at the starting
   * position, and the rooms that came meanwhile are received now, in order. `skipAll`: show the
   * newest of them at once too.
   */
  private endSetup(skipAll: boolean): void {
    const s = this.setupRun;
    if (!s) return;
    this.setupRun = null;
    if (this.setupTimer) { clearTimeout(this.setupTimer); this.setupTimer = null; }
    if (this.disposed) return;
    // Played, skipped or given up after the introduction: the game has opened in this visit.
    setupsShown.add(setupKey(setupGame(s)));
    const handingOver = s.state === 'clearing' || s.state === 'gliding' || this.handover !== null;
    const viewHeld = this.handover?.viewHeld ?? false;
    this.run(this.q.reset({ seq: s.first.seq, data: { room: s.first, json: s.firstJson, plan: null }, baseMs: 0 }));
    if (handingOver) {
      // Skipped (or given up) during the hand-over from the start menu: the camera goes straight to
      // the game's view too (held once more, asked to frame, let go: framed at once).
      const table = this.host.table();
      if (table) {
        if (!viewHeld) table.setAutoFrame(false);
        table.recenter();
        table.setAutoFrame(true);
      }
      const told = s.state === 'gliding';
      this.handover = null;
      if (!told) this.host.cleared?.();
    }
    for (const r of s.queued) this.receive(r);
    if (skipAll) this.run(this.q.skip());
  }

  private run(cmds: readonly PlayCommand<Entry>[]): void {
    if (this.disposed) return;
    for (const c of cmds) {
      if (c.kind === 'snap') this.snap(c.item.data);
      else this.play(c.item.data, c.scale);
    }
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const at = this.q.nextAt();
    if (at !== null) this.timer = setTimeout(() => { this.timer = null; this.run(this.q.tick(performance.now())); }, Math.max(0, at - performance.now()));
    // Tell the screen when the picture has caught up (also when the last transition simply ended).
    const drained = this.q.drained;
    if (drained && (cmds.length > 0 || !this.wasDrained)) this.host.drained();
    this.wasDrained = drained;
  }

  private snap(e: Entry): void {
    this.stats.snaps++;
    this.clearSounds();
    this.host.fx.clear();
    if (e.room.game) this.host.table()?.setGame(e.room.game);
    this.host.shown({ room: e.room, plan: null, scale: 0 });
  }

  private play(e: Entry, scale: number): void {
    const plan = e.plan;
    const game = e.room.game;
    if (!plan || !game) { this.snap(e); return; }
    this.stats.played++;
    this.lastPlay = { seq: e.room.seq, steps: plan.steps, start: performance.now(), scale };
    this.clearSounds();
    this.host.fx.clear();
    this.host.table()?.animateTo(game, plan.steps, scale);
    for (const s of plan.steps) {
      if (!isTableStep(s)) this.flight(s, scale);
      const name = soundOf(s);
      if (name) this.soundAt((s.at + s.dur * (SOUND_AT[s.kind] ?? 0.85)) * scale, name);
    }
    this.host.shown({ room: e.room, plan, scale });
  }

  private flight(s: AnimStep, scale: number): void {
    if (s.kind !== 'toPlayer' && s.kind !== 'fromPlayer') return;
    const seat = this.host.seatPoint(s.player);
    const there = (s.kind === 'toPlayer' ? this.host.point(s.from) : this.host.point(s.to)) ?? this.host.centre();
    const [from, to] = s.kind === 'toPlayer' ? [there, seat] : [seat, there];
    this.host.fx.flight(s.item, s.count, from, to, {
      delay: s.at * scale, dur: DUR.flight * scale, gap: DUR.flightGap * scale,
      color: s.item === 'card' || s.item === 'module' ? this.host.seatColor(s.player) : undefined,
    });
  }

  private soundAt(ms: number, name: Parameters<Sound['play']>[0]): void {
    const sound = this.host.sound;
    if (ms <= 0) { sound.play(name); return; }
    const t = setTimeout(() => { this.soundTimers.delete(t); sound.play(name); }, ms);
    this.soundTimers.add(t);
  }

  private clearSounds(): void {
    for (const t of this.soundTimers) clearTimeout(t);
    this.soundTimers.clear();
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.setupTimer) clearTimeout(this.setupTimer);
    this.clearSounds();
  }
}

/** Which game a setup belongs to (setupsShown). */
function setupKey(g: Pick<GameState, 'seed' | 'playerCount'>): string {
  return `${g.seed}/${g.playerCount}`;
}

function setupGame(s: SetupRun): GameState {
  return s.first.game!;
}

function pageHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden;
}
