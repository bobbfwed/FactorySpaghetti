// The reel behind the start menu: short clips of real games played by bots, at varied stages and
// player counts. No DOM, no 3D, no network: the drawing side (a later package) asks for a clip,
// prepares it in slices while the page stays responsive, then plays its moves one at a time.
//
// How a clip is placed. A whole game is first played by the Hard Bot (in slices: a few hundred
// moves, about 0.2–0.5 s on a desktop), which gives its length in moves. The clip opens at the
// start of a player's turn at a share of that length chosen for its stage (STAGES), moved until
// the stage's condition holds. From there every seat is played by the Show Bot (long belts, the
// next Mine, Teleporters), so the continuation is not the recorded game; it is a legal one.
//
// The visit's first clip does not wait for a recorded game: it opens on a newly set-up game
// (startShow), made at once, and the richer clips above follow it.
//
// Everything is reproducible from the ShowSpec: the game's seed, the dice (a seeded stream as in
// table/botGame.ts), where the clip opens and every move after it. A move the engine refuses is a
// bug and throws; it is never skipped.

import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, createGame, playersOverHandLimit } from '../../engine';
import { createRng, nextIntBelow, nextUint32, shuffle, type RngState } from '../../engine/rng';
import type { BotFn } from '../../bots/botInterface';
import { chooseAction as hardBot } from '../../bots/greedyBot';
import { showBot } from '../../bots/showcase/showBot';
import { moveEvents } from '../../session/events';
import type { TableEvent } from '../../session/room';

export type ShowStage = 'early' | 'mid' | 'late';
/** `stage` 'start': a newly set-up game (startShow), made at once without a recorded game. */
export interface ShowSpec { seed: number; playerCount: 2 | 3 | 4; stage: ShowStage | 'start' }

/** One move of a clip, with everything needed to animate it. */
export interface ShowMove {
  action: Action;
  /** Who made the move (the active player, or the owner deciding about an activated factory). */
  seat: PlayerId;
  prev: GameState;
  next: GameState;
  events: readonly TableEvent[];   // what planTransition needs
  turnStart: boolean;              // true when `next` is the start of a player's turn (a safe place to cut)
}

/** Where a clip comes from (for tests and reports). */
export interface ShowOrigin {
  /** The seed of the game played (the spec's seed, or one derived from it when that game did not fit). */
  readonly gameSeed: number;
  /** Moves of the recorded game before the clip's opening position. */
  readonly openAt: number;
  /** Moves of the whole recorded game (a newly set-up game, startShow: only the setup claims, nothing is recorded). */
  readonly length: number;
}

export interface Show {
  readonly spec: ShowSpec;
  readonly start: GameState;       // the position the clip opens on (always the start of a player's turn)
  readonly origin: ShowOrigin;
  /** The next move, or null when the game is over. */
  next(): ShowMove | null;
}

/** Preparation in slices, so the page stays responsive. */
export interface ShowPrep {
  /** Works for at most about `budgetMs`, returns the Show when ready, else null (call again). */
  step(budgetMs: number): Show | null;
}

/**
 * Where each stage opens, as a share of the recorded game's length. Checked against the owner's
 * description with the Hard Bot's games (2–4 players): early ≈ round 3–5 with 15–29 pieces on the
 * board and one Mine; mid ≈ round 10–14, 30–57 pieces, two Mines; late ≈ round 15–21, 40–85
 * pieces, usually three Mines.
 */
export const STAGES: Readonly<Record<ShowStage, { readonly from: number; readonly to: number }>> = {
  early: { from: 0.10, to: 0.22 },
  mid: { from: 0.40, to: 0.60 },
  late: { from: 0.72, to: 0.88 },
};
/** A late clip opens at least this many moves before the recorded game's end. */
export const LATE_MOVES_LEFT = 40;
/** Games tried (the spec's seed, then derived ones) before giving up. */
const MAX_GAMES = 8;
/** A recorded game longer than this is cut there (never seen; a guard). */
const MAX_RECORDED = 5000;
/** A clip ends after this many moves even if the game goes on (never reached in a clip of ~45 s). */
const MAX_CLIP = 3000;

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** A seed derived from `seed` for purpose `salt` (murmur3's finaliser over the pair). */
function derive(seed: number, salt: number): number {
  let h = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** True when `next` is the start of a player's turn (the place-a-piece step has just begun). */
export function isTurnStart(prev: GameState, next: GameState): boolean {
  return !next.gameOver && next.phase === 'placePiece' && prev.phase !== 'placePiece';
}

// ── Playing a bot game one move at a time ─────────────────────────────────────

/** A bot game with seeded dice (as table/botGame.ts), one move per step. */
class Game {
  state: GameState;
  rng: RngState;
  moves = 0;

  constructor(state: GameState, rng: RngState, private readonly bot: BotFn) {
    this.state = state;
    this.rng = rng;
  }

  /** One move (a pending factory decision first, else the active player's); null when the game is over. */
  step(): ShowMove | null {
    const prev = this.state;
    if (prev.gameOver) return null;
    const pending = prev.pendingFactoryOps[0];
    // A discard over the hand limit (#62) first.
    const over = playersOverHandLimit(prev)[0];
    const seat = (over ?? (pending ? pending.ownerId : prev.turnOrder[prev.activePlayerIndex])) as PlayerId | undefined;
    if (seat === undefined) return null;
    let action: Action;
    if (prev.phase === 'roll' && !pending && over === undefined) {
      const rolls: number[] = [];
      for (let i = 0; i < prev.mineCount; i++) {
        const [v, next] = nextIntBelow(this.rng, 6);
        this.rng = next;
        rolls.push(v + 1);
      }
      action = { type: 'ROLL_DICE', rolls };
    } else {
      action = this.bot(prev, seat);
    }
    const res = applyAction(prev, action);
    if (!res.ok) throw new Error(`Show reel: the engine refused ${JSON.stringify(action)} for seat ${seat}: ${res.error.code} ${res.error.message}`);
    const next = res.state;
    this.state = next;
    this.moves++;
    return { action, seat, prev, next, events: moveEvents(prev, next, action, seat), turnStart: isTurnStart(prev, next) };
  }
}

// ── Choosing where a clip opens ───────────────────────────────────────────────

/** The start of a turn in the recorded game: the position, the dice stream there and the move count. */
interface Mark { readonly state: GameState; readonly rng: RngState; readonly at: number }

/** Whether a mark may open a clip of `stage` (the stage's condition, without the share). */
function fits(stage: ShowStage, m: Mark, length: number): boolean {
  if (m.state.gameOver) return false;
  switch (stage) {
    // Every player has finished a whole turn after the setup claims (the first round is over).
    case 'early': return m.state.round >= 2;
    case 'mid': return m.state.mineCount >= 2;
    case 'late': return length - m.at >= LATE_MOVES_LEFT;
  }
}

/**
 * The opening mark for `stage`: the start of a turn nearest the share `target` of the game, then
 * later until the stage's condition holds (a late clip: earlier, to keep moves before the end).
 * null when no start of a turn fits.
 */
export function chooseOpening<M extends Mark>(marks: readonly M[], length: number, stage: ShowStage, target: number): M | null {
  if (marks.length === 0) return null;
  const want = target * length;
  let i = 0;
  for (let j = 1; j < marks.length; j++) if (Math.abs(marks[j]!.at - want) < Math.abs(marks[i]!.at - want)) i = j;
  if (stage === 'late') {
    for (let j = i; j >= 0; j--) if (fits(stage, marks[j]!, length)) return marks[j]!;
    return null;
  }
  for (let j = i; j < marks.length; j++) {
    const m = marks[j]!;
    if (fits(stage, m, length) && length - m.at >= LATE_MOVES_LEFT) return m;
  }
  return null;
}

// ── Preparing a clip ──────────────────────────────────────────────────────────

export function prepareShow(spec: ShowSpec): ShowPrep {
  if (spec.stage === 'start') {
    const s = openFresh(spec);
    return { step: () => s };
  }
  const stage: ShowStage = spec.stage;
  let attempt = 0;
  let gameSeed = spec.seed >>> 0;
  let rec: Game | null = null;
  let marks: Mark[] = [];
  let show: Show | null = null;

  const begin = (): void => {
    gameSeed = attempt === 0 ? spec.seed >>> 0 : derive(spec.seed, attempt);
    rec = new Game(createGame(gameSeed, spec.playerCount), createRng(gameSeed ^ 0x5eed), hardBot);
    marks = [];
  };

  /** The recorded game is over: open the clip, or move on to the next game. */
  const finish = (r: Game): Show | null => {
    const [u] = nextUint32(createRng(derive(spec.seed, 1000 + attempt)));
    const { from, to } = STAGES[stage];
    const target = from + (to - from) * (u / 4294967296);
    const open = chooseOpening(marks, r.moves, stage, target);
    if (open) return makeShow(spec, open, { gameSeed, openAt: open.at, length: r.moves });
    attempt++;
    if (attempt >= MAX_GAMES) throw new Error(`Show reel: no ${stage} opening in ${MAX_GAMES} games for ${JSON.stringify(spec)}`);
    rec = null;
    return null;
  };

  return {
    step(budgetMs: number): Show | null {
      if (show) return show;
      const t0 = now();
      do {
        if (!rec) { begin(); continue; }
        const r: Game = rec;
        const m = r.moves < MAX_RECORDED ? r.step() : null;
        if (m) {
          if (m.turnStart) marks.push({ state: m.next, rng: r.rng, at: r.moves });
          continue;
        }
        show = finish(r);
        if (show) return show;
      } while (now() - t0 < budgetMs);
      return null;
    },
  };
}

// ── A newly set-up game ───────────────────────────────────────────────────────

/** Player counts of a clip that opens on a newly set-up game (the more players, the more pieces round Mine 1). */
export const START_PLAYERS: readonly (3 | 4)[] = [3, 4];
/** The setup claims of a fresh game are never more than this many moves (a guard). */
const MAX_CLAIMS = 12;

/**
 * A clip that opens on a newly set-up game (Mine 1 with the starting pieces round it), made at
 * once: no game is recorded first. The setup claims (a Control Module on each player's starting
 * Plate Factory and Power Plant, a few milliseconds) are played before it opens, so it opens at the
 * first turn of round 1; from there every seat is played by the Show Bot. For the visit's first
 * board, which must not wait for a recorded game.
 */
export function startShow(seed: number): Show {
  const s = derive(seed >>> 0, 2000);
  return openFresh({ seed: s, playerCount: START_PLAYERS[s % START_PLAYERS.length]!, stage: 'start' });
}

function openFresh(spec: ShowSpec): Show {
  const gameSeed = spec.seed >>> 0;
  const g = new Game(createGame(gameSeed, spec.playerCount), createRng(gameSeed ^ 0x5eed), showBot);
  while (!g.state.gameOver && g.state.phase !== 'placePiece') {
    if (g.moves >= MAX_CLAIMS) throw new Error(`Show reel: the setup claims did not end for ${JSON.stringify(spec)}`);
    g.step();
  }
  return makeShow(spec, { state: g.state, rng: g.rng, at: g.moves }, { gameSeed, openAt: g.moves, length: g.moves });
}

function makeShow(spec: ShowSpec, open: Mark, origin: ShowOrigin): Show {
  const game = new Game(open.state, open.rng, showBot);
  return {
    spec,
    start: open.state,
    origin,
    next: () => (game.moves < MAX_CLIP ? game.step() : null),
  };
}

// ── What to show next ─────────────────────────────────────────────────────────

const COMBOS: ReadonlyArray<{ playerCount: 2 | 3 | 4; stage: ShowStage }> = ([2, 3, 4] as const).flatMap(
  playerCount => (['early', 'mid', 'late'] as const).map(stage => ({ playerCount, stage })),
);

/**
 * Chooses what to show next: deals the nine combinations of player count (2, 3, 4) and stage from
 * a shuffled bag, refilled when empty, never the same combination twice in a row; each spec gets
 * a fresh seed.
 */
export function createSpecPicker(seed: number): () => ShowSpec {
  let rng = createRng(seed);
  let bag: Array<{ playerCount: 2 | 3 | 4; stage: ShowStage }> = [];
  let last: { playerCount: 2 | 3 | 4; stage: ShowStage } | null = null;
  return () => {
    if (bag.length === 0) {
      [bag, rng] = shuffle(COMBOS, rng);
      // The bag is dealt from its end: keep the last combination of the old bag from coming first.
      if (last && bag[bag.length - 1] === last) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1]!, bag[0]!];
    }
    const c = bag.pop()!;
    last = c;
    const [s, next] = nextUint32(rng);
    rng = next;
    return { seed: s, playerCount: c.playerCount, stage: c.stage };
  };
}
