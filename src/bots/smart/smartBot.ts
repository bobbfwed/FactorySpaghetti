// The decision procedure of the Hard Bot (id 'greedy', the Smart Bot until 2026-11-28), and with
// a level's switches (config.ts) of the Medium and Easy Bots. It began 2026-11-27 as a copy of the play-style
// bots' procedure (styles/styleBot.ts) and is improved here one measured step at a time; every
// step and its numbers are in docs/SMART_BOT_LOG.md. It follows a plan the way a player does:
// decide whether to run an activated factory, put the drawn piece where it feeds its own
// buildings, spend on what the plan needs (belts, a teleporter, a card, the next Mine) while
// keeping the materials for the next recipe, place the meeple where the round end pays most, and
// at the round end claim and upgrade for the dice in play. Every step reads the state through
// styles/analysis.ts and is checked by applyAction before it is returned, so it never sends a
// move the engine refuses.
//
// Deterministic: nothing here reads the clock or Math.random; ties go to the first candidate in
// the engine's own move order. The hidden order of the face-down stacks and of the Leverage deck
// is never read — only what a player at the table could know.

import type { Action } from '../../engine/actions';
import type { BoardPiece, CardType, GameState, HexCoord, Material, PieceType, Player, PlayerId } from '../../engine/state';
import type { BotFn } from '../botInterface';
import { applyAction, legalActions } from '../../engine/reducer';
import { actingAs } from '../../engine/rules/roundEndTogether';
import { botMay, botMoves } from '../botInterface';
import { cardGain, leastWorthDiscard, withRoundEndTake } from '../handLimit';
import { nextOfPlan, roundEndPlans, upgradePointWorth } from '../roundEndPlan';
import { overHandLimit } from '../../engine/rules/handLimit';
import {
  BELT_COST, BONUS_THRESHOLDS, INVENTORY_CAP, LEVERAGE_HAND, MATERIAL_VALUES, MAX_CARDS_PLAYED_PER_TURN,
  MAX_CLAIMS_PER_BUILDING, MINE_COSTS, PLAY_ON_DRAW_CARDS, POWER_TOKEN_CAP, ROUND_END_CARD, ROUND_END_UPGRADES,
  cardCost, pieceTemplate, teleporterCost, tesseractsToWin,
} from '../../engine/config';
import { tessNearness, withBonusesInPlay } from '../winTarget';
import { leavesMeepleUnowned } from '../../engine/rules/cards';
import { payMaterials } from '../../engine/rules/flow';
import { freeTeleporterSlots, teleporterOn, withTeleporter } from '../../engine/rules/teleporters';
import { lossIfModuleLeaves, mayAddClaim } from '../../engine/rules/ownership';
import { adjAt, getRole } from '../../engine/rules/flow';
import { canLoadMaterial, factoryProduct } from '../../engine/rules/recipes';
import { findInputCompletion } from '../../engine/rules/production';
import { mineSlotReward, cappedAmount } from '../../engine/rules/mineRewards';
import { hexNeighbours, coveredByWaitingMine, isCoordsOccupied, mineBeforeOverstock, mineSecondaryCoord } from '../../engine/rules/pieces';
import { longestBeltChain } from '../../engine/rules/beltWeaver';
import { tesseractCount, resourcePoints } from '../../engine/rules/scoring';
import {
  MATS, PRODUCT, POWER_COST, across, bufferedValue, cardsABuyMayBring, fedFraction, feedAt,
  hexDistance,
  isBuilding, myBuildings, myModules, outputFeedsMine, owns, pointsWithRole, powerYield, runWorth,
  runsPerRound, unfedInputs, withoutLesserMineUpgrades,
} from '../styles/analysis';
import { hitChance, nextMineWeight, stateDice } from '../styles/dice';
import { longRoute, routeToInput, thisTurnChainEnd } from '../styles/routes';
import type { SmartConfig as Style } from './config';
import { SMART_STYLE } from './config';
import type { Style as BaseStyle } from '../styles/style';

// ── Context ───────────────────────────────────────────────────────────────────

interface Ctx {
  readonly state: GameState;
  readonly me: PlayerId;
  readonly style: Style;
  readonly p: Player;
  /** Worth of one Power Token right now. */
  readonly pv: number;
  /** Extra worth per unit of each material for the plan (on top of its point value). */
  readonly need: Record<Material, number>;
  /** Rounds the game is likely to last (pieces left / players), at most 10 — the planning horizon. */
  readonly horizon: number;
  /** How much the next Mine's dice weigh in module choices. */
  readonly fw: number;
  readonly ownsTess: boolean;
  /** Materials to keep for the next recipe (not spent on purchases). */
  readonly reserve: Record<Material, number>;
  /** Points lead over the best opponent (inventory value). */
  readonly lead: number;
  /** The board is about to run out: buy nothing that only pays back over later rounds. */
  readonly thrifty: boolean;
  /** Worth of each building with my modules as they stand (filled on first use; speed only). */
  readonly valueCache: Map<string, number>;
  /** How much of each building's recipe arrives by itself, and whether its output is carried away (filled on first use; speed only). */
  readonly siteCache: Map<string, { readonly fed: number; readonly carriesAway: boolean }>;
  /** Where its home group is centred (its starting buildings), when the level has a narrow view; else null. */
  readonly anchors: readonly HexCoord[] | null;
  /** What each Leverage card kind is worth in this position (filled on first use; speed only). */
  readonly cards: Map<CardType, CardView>;
  /** claimSetWorth with nothing changed, and the other players' highest module and building count (filled on first use; speed only). */
  readonly memo: { claimBase?: number; otherMax?: number; otherDistinct?: number };
}

/**
 * The bot's starting buildings (the setup claims), the centre of a narrow view of the board.
 * The setup pieces are the first ones on the board after the first Mine; if the bot no longer
 * holds any of them, its buildings now; with none, the first Mine.
 */
function homeAnchors(state: GameState, me: PlayerId): HexCoord[] {
  const setup = state.board.slice(1, 1 + 4 * state.playerCount).filter(b => isBuilding(b) && owns(b, me));
  if (setup.length > 0) return setup.map(b => b.coord);
  const mine = myBuildings(state, me);
  if (mine.length > 0) return mine.map(b => b.coord);
  return state.board.length > 0 ? [state.board[0]!.coord] : [];
}

const TESS_WIN_WORTH = 23;

function makeCtx(state: GameState, me: PlayerId, styleIn: Style): Ctx {
  // The rules that depend on the number of players (#66, ../winTarget.ts): a Bonus Tesseract not used
  // weighs nothing, and the Tesseracts held count as nearer the win when fewer are needed.
  const style = withBonusesInPlay(styleIn, state.playerCount);
  const p = state.players[me]!;
  const mine = myBuildings(state, me);
  const ownsTess = mine.some(b => b.type === 'tesseractFact');
  const ownsSphere = mine.some(b => b.type === 'sphereFact');
  const wantPower = ownsTess ? 3 : ownsSphere ? 2 : 1;
  let pv = style.powerValue;
  // Power balance: a token is worth more when short of what my buildings burn, less near the cap.
  if (style.ablate?.power) { /* ablation: a flat token value */ } else if (p.powerTokens < wantPower) pv *= 1.8;
  else if (p.powerTokens >= 8) pv *= 0.5;
  let piecesLeft = 0;
  for (const s of state.stacks) piecesLeft += s.pieces.length;
  const roundsLeft = piecesLeft / state.playerCount;
  // Power Tokens score no points: as the board runs out they are only worth the runs left.
  if (style.endgamePower && state.pendingMineIds.length === 0) pv *= Math.max(0.15, Math.min(1, roundsLeft / 2.5));

  const inv = p.inventory;
  const need: Record<Material, number> = { ore: 0, plate: 0, sphere: 0, tesseract: 0 };
  const reserve: Record<Material, number> = { ore: 0, plate: 0, sphere: 0, tesseract: 0 };
  const held = tessNearness(state, me);
  // A real Tesseract is the goal: worth its points plus a share of the win, more as the win nears.
  need.tesseract = style.hoard ? 6 : 14 + 6 * held;
  if (ownsTess) {
    if (inv.sphere < 1) need.sphere += 6;
    if (inv.plate < 1) need.plate += 2.5;
    if (inv.ore + inv.plate < 2) need.ore += 0.8;
    reserve.sphere = 1; reserve.plate = 1; reserve.ore = 1;
  } else if (state.mineCount >= 2 && !style.hoard) {
    if (inv.sphere < 1) need.sphere += 2;
  }
  if (ownsSphere && inv.plate < 2) need.plate += 1;
  // A level that does not plan its recipes (Easy): keeps nothing back for the next recipe and
  // values its inputs only half as much.
  if (!style.saveForRecipes) {
    need.sphere *= 0.5; need.plate *= 0.5; need.ore *= 0.5;
    reserve.sphere = 0; reserve.plate = 0; reserve.ore = 0;
  }
  // One Tesseract from the win: what the last Tesseract Factory run needs (three Power Tokens and
  // its inputs) is worth much more than usual.
  if (style.closer && held >= 3 && ownsTess) {
    if (p.powerTokens < 3) pv *= 2;
    if (inv.sphere < 1) need.sphere += 6;
    if (inv.plate < 1) need.plate += 3;
  }
  // In the last round or so a material is worth its points and nothing more: no later recipe needs it.
  if (style.endgamePoints && roundsLeft <= 1.2 && state.pendingMineIds.length === 0) for (const m of MATS) need[m] = 0;
  // Materials beyond the 6-per-material limit are worth nothing more.
  for (const m of MATS) if (inv[m] >= INVENTORY_CAP) need[m] = -MATERIAL_VALUES[m];

  const horizon = Math.max(1, Math.min(10, piecesLeft / state.playerCount));
  const fw = state.mineCount >= 3 ? 0 : Math.max(nextMineWeight(state), style.lookAheadDice * (state.mineCount === 1 ? 0.6 : 0.4));
  const mePts = resourcePoints(p);
  let best = 0;
  for (const o of state.players) if (o.id !== me) best = Math.max(best, resourcePoints(o));
  const thrifty = style.endgameThrift && roundsLeft <= 1.5 && state.pendingMineIds.length === 0;
  const anchors = style.home ? homeAnchors(state, me) : null;
  return {
    state, me, style, p, pv, need, horizon, fw, ownsTess, reserve, lead: mePts - best, thrifty, valueCache: new Map(), siteCache: new Map(), anchors,
    cards: new Map(), memo: {},
  };
}

/** claimSetWorth with nothing changed, computed once per decision. */
function claimBase(ctx: Ctx): number {
  return ctx.memo.claimBase ??= claimSetWorth(ctx, new Map());
}

// ── Level switches (Medium and Easy; all of them do nothing at the Hard Bot's values) ──

/** 1 for a building in the bot's home group (or with the whole board in view), else the level's outside factor. */
function homeFactor(ctx: Ctx, b: BoardPiece): number {
  const home = ctx.style.home;
  if (!home || !ctx.anchors || ctx.anchors.length === 0) return 1;
  let d = Infinity;
  for (const a of ctx.anchors) d = Math.min(d, hexDistance(a, b.coord));
  return d <= home.radius ? 1 : home.outside;
}

/**
 * A number in [0, 1) that is a function of the public state, the player and `salt` (which choice
 * is being made): the level's "dice" for an imperfect choice. Deterministic — the same state
 * always gives the same choice, so a game replays exactly from its seed (no Math.random).
 */
function chance(ctx: Ctx, salt: number): number {
  const s = ctx.state;
  let h = 2166136261 >>> 0;
  const mix = (x: number): void => { h = Math.imul(h ^ (x >>> 0), 16777619) >>> 0; };
  mix(salt); mix(s.seed); mix(s.round); mix(s.activePlayerIndex); mix(ctx.me);
  mix(s.board.length); mix(s.belts.length); mix(s.beltsPlacedThisTurn.length);
  mix(s.cardsPlayedThisTurn); mix(s.pendingFactoryOps.length); mix(s.cardDeck.length);
  for (let i = 0; i < s.phase.length; i++) mix(s.phase.charCodeAt(i));
  for (const p of s.players) {
    mix(p.inventory.ore); mix(p.inventory.plate); mix(p.inventory.sphere); mix(p.inventory.tesseract);
    mix(p.powerTokens); mix(p.freeActionCredits); mix(p.hand.length); mix(p.beltsRemaining);
    mix(p.teleportersRemaining); mix(p.controlModules.length);
  }
  for (const st of s.stacks) mix(st.pieces.length);
  // Final avalanche (murmur3 fmix32) so nearby states give unrelated numbers.
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Whether the bot overlooks an optional purchase or play right now (never at the Hard level). */
function forgets(ctx: Ctx, salt: number): boolean {
  return ctx.style.forgetRate > 0 && chance(ctx, salt) < ctx.style.forgetRate;
}

/**
 * The best-scored item, as pickBest; at a level with imperfect choices, sometimes a good one
 * instead: one scoring within mistakeMargin × the best score (at least `floor` wide) and at
 * least `minScore`. At the Hard level this is exactly pickBest.
 */
function choose<T>(ctx: Ctx, items: readonly T[], score: (t: T) => number, salt: number, floor = 0.5, minScore = -Infinity): { item: T; score: number } | null {
  if (ctx.style.mistakeRate <= 0) return pickBest(items, score);
  const scored = items.map(item => ({ item, score: score(item) }));
  let best: { item: T; score: number } | null = null;
  for (const x of scored) if (best === null || x.score > best.score) best = x;
  if (!best || !Number.isFinite(best.score) || chance(ctx, salt) >= ctx.style.mistakeRate) return best;
  const tol = ctx.style.mistakeMargin * Math.max(Math.abs(best.score), floor);
  const b = best;
  const near = scored.filter(x => x !== b && Number.isFinite(x.score) && x.score >= b.score - tol && x.score >= minScore);
  if (near.length === 0) return best;
  return near[Math.floor(chance(ctx, salt + 104729) * near.length)]!;
}

// ── Features (with the switches that turn one off, to measure what it is worth) ──

/** How much of a building's recipe arrives by itself (supply connectivity), 0–1. */
function fedOf(ctx: Ctx, state: GameState, b: BoardPiece): number {
  return ctx.style.ablate?.supply ? 0.5 : fedFraction(state, b, ctx.me);
}

/** Expected runs per round of a building with these modules (expected production, from the dice odds). */
function runsOf(ctx: Ctx, state: GameState, mods: readonly number[]): number {
  const flat = (): number => {
    // Every reachable sum equally likely (ignores the bell shape of several dice).
    const lo = state.mineCount;
    const hi = 6 * state.mineCount;
    return mods.filter(m => m >= lo && m <= hi).length / (hi - lo + 1) * state.playerCount;
  };
  if (ctx.style.ablate?.dice) return flat();
  const sharp = ctx.style.diceSharpness;
  if (sharp < 1) return sharp * runsPerRound(state, mods, ctx.fw) + (1 - sharp) * flat();
  return runsPerRound(state, mods, ctx.fw);
}

/** A building's worth per round to me (as analysis.buildingValue, through the switches above). */
function valueOf(ctx: Ctx, b: BoardPiece, mods: readonly number[]): number {
  if (mods.length === 0) return 0;
  // What reaches the building and leaves it does not depend on its modules: worked out once per decision (speed only).
  let site = ctx.siteCache.get(b.id);
  if (!site) {
    site = {
      fed: fedOf(ctx, ctx.state, b),
      carriesAway: teleporterOn(b.output) === ctx.me || b.type === 'powerPlant' || outputFeedsMine(ctx.state, b, ctx.me),
    };
    ctx.siteCache.set(b.id, site);
  }
  return runsOf(ctx, ctx.state, mods) * runWorth(b.type, ctx.pv) * (0.35 + 0.65 * site.fed) * (site.carriesAway ? 1 : 0.25);
}

function worth(ctx: Ctx, m: Material): number {
  return MATERIAL_VALUES[m] + ctx.need[m];
}

/** The bot's sense of its own economy: inventory, power and what sits in its buffers. */
function econ(ctx: Ctx, s: GameState): number {
  const p = s.players[ctx.me]!;
  let v = 0;
  for (const m of MATS) v += p.inventory[m] * worth(ctx, m);
  v += powerWorth(ctx, p.powerTokens);
  for (const b of s.board) {
    if (b.type === 'mine' || !owns(b, ctx.me)) continue;
    v += buffersWorth(ctx, b);
  }
  return v;
}

/** What the material in one of my buildings' buffers is worth to me (as econ counts it). */
function buffersWorth(ctx: Ctx, b: BoardPiece): number {
  let v = 0;
  if (b.output) for (const x of b.output.slots) if (x) v += 0.75 * worth(ctx, x);
  if (b.input) for (const x of b.input.slots) if (x && x !== 'ore') v += 0.4 * MATERIAL_VALUES[x];
  return v;
}

/**
 * Worth of holding `tokens` Power Tokens. Tokens are fuel: the first few (enough for the next
 * Tesseract run) are worth a lot, later ones less, and none past what a turn or two can burn —
 * so a bot never trades a Sphere for ten tokens it will not use.
 */
function powerWorth(ctx: Ctx, tokens: number): number {
  let v = 0;
  for (let i = 0; i < tokens; i++) v += ctx.pv * (i < 3 ? 1.5 : i < 6 ? 0.8 : 0.25);
  return v;
}

/** The listed move that leaves the bot's economy best (null if none is listed). */
function bestByEcon(ctx: Ctx, acts: readonly Action[]): { a: Action; gain: number } | null {
  const base = econ(ctx, ctx.state);
  let best: { a: Action; gain: number } | null = null;
  for (const a of acts) {
    const s = after(ctx.state, a);
    if (!s) continue;
    const gain = econ(ctx, s) - base;
    if (best === null || gain > best.gain + 1e-9) best = { a, gain };
  }
  return best;
}

/** Moves of the step itself, without the Leverage card plays now listed in every step of the turn. */
function stepMoves(acts: readonly Action[]): Action[] {
  return acts.filter(a => a.type !== 'PLAY_CARD' && !((a.type === 'CLAIM_BUILDING' || a.type === 'UPGRADE_BUILDING') && a.fromProductionIncrease === true));
}

function legal(state: GameState, a: Action): boolean {
  return applyAction(state, a).ok;
}

function after(state: GameState, a: Action): GameState | null {
  const r = applyAction(state, a);
  return r.ok ? r.state : null;
}

/** Can `cost` be paid while keeping the reserve for the next recipe? */
function affordable(ctx: Ctx, cost: number, ignoreReserve = false): boolean {
  const left = payMaterials(ctx.p.inventory, cost);
  if (!left) return false;
  if (ignoreReserve) return true;
  return MATS.every(m => left[m] >= Math.min(ctx.reserve[m], ctx.p.inventory[m]));
}

function pickBest<T>(items: readonly T[], score: (t: T) => number): { item: T; score: number } | null {
  let best: { item: T; score: number } | null = null;
  for (const it of items) {
    const s = score(it);
    if (best === null || s > best.score) best = { item: it, score: s };
  }
  return best;
}

// ── Entry point ───────────────────────────────────────────────────────────────

/**
 * For tests: what the bot thinks its Control Modules are worth if they stood as in `changes`
 * (building id → my modules on it; other buildings as they are) — production over the planning
 * horizon plus the Bonus Tesseracts held or approached.
 */
export function claimWorthFor(state: GameState, me: PlayerId, style: Style, changes: ReadonlyMap<string, number[]>): number {
  return claimSetWorth(makeCtx(state, me, style), new Map(changes));
}

/** For tests: the bot's worth of one Power Token and its extra worth of each material right now. */
export function valuesFor(state: GameState, me: PlayerId, style: Style): { power: number; need: Record<Material, number> } {
  const ctx = makeCtx(state, me, style);
  return { power: ctx.pv, need: { ...ctx.need } };
}

export function makeSmartBot(style: Style): BotFn {
  const fn: BotFn = (state: GameState, me: PlayerId): Action => decide(state, me, style);
  // Its card valuation, for the simulator's per-card statistics.
  fn.cardWorth = (state, me) => { const ctx = makeCtx(state, me, style); return (c: CardType): number => cardValueFor(ctx, c); };
  return fn;
}

/**
 * For tests: what the bot (with style 'position') thinks each of the listed card kinds is worth in
 * this position: `now` what playing it does now (its best play), `hold` what keeping it for a later
 * turn is worth, `value` the larger, which every card decision uses.
 */
export function cardViewFor(state: GameState, me: PlayerId, style: Style, card: CardType): { now: number; hold: number; value: number } {
  const v = cardView(makeCtx(state, me, style), card);
  return { ...v, value: Math.max(v.now, v.hold) };
}

/** The card valuation a decision uses: from the position, or the fixed table (by the style and the measurement switch). */
function cardValueFor(ctx: Ctx, card: CardType, decision?: 'buy' | 'discard' | 'ore'): number {
  const table = ctx.style.cardValuation === 'table' || (decision !== undefined && ctx.style.tableFor?.[decision] === true);
  return table ? cardWorth(ctx, card) : cardValue(ctx, card);
}

function decide(state: GameState, me: PlayerId, style: Style): Action {
  // A hand over the limit (#62), on any turn: the card worth least goes (between equals, the newest).
  if (overHandLimit(state, me)) {
    const ctx = makeCtx(state, me, style);
    const d = leastWorthDiscard(state, me, c => cardValueFor(ctx, c, 'discard'));
    if (d) return d;
  }
  if (state.phase === 'roll' && !state.pendingFactoryOps.some(e => e.ownerId === me)) {
    return { type: 'ROLL_DICE', rolls: stateDice(state, me) };
  }
  const ctx = makeCtx(state, me, style);
  let a: Action | null = null;
  if (state.pendingFactoryOps.some(e => e.ownerId === me)) a = decidePending(ctx);
  else {
    switch (state.phase) {
      case 'setupClaimPF':
      case 'setupClaimPP': a = decideSetup(ctx); break;
      case 'placePiece': a = decidePlacePiece(ctx); break;
      case 'actions': a = decideActions(ctx); break;
      // Between the rounds (#63): the pieces of a free Overstock Supplies, as in the actions step.
      case 'cardDeal': a = decideActions(ctx); break;
      case 'placeMeeple': a = decideMeeple(ctx); break;
      case 'roundEnd': a = decideRoundEnd(ctx); break;
      default: break;
    }
  }
  // In a round end taken together a move the bot built itself names the bot (#61).
  const move = a && actingAs(state, me, a);
  const chosen = move && legal(state, move) ? move : fallback(state, me);
  // The free card or Ore instead with the round-end Done (#68), when the engine lists the Ore.
  return withRoundEndTake(state, me, chosen, style.roundEndTake, () => c => cardValueFor(ctx, c, 'ore'), () => worth(ctx, 'ore'));
}

/**
 * A safe listed move: end the step when possible, else the first one listed, leaving out the moves
 * a bot never makes (botMay). `listed`: the engine's list (given by tests).
 */
export function fallback(state: GameState, me: PlayerId, listed: readonly Action[] = legalActions(state, me)): Action {
  const acts = listed.filter(botMay);
  const end = acts.find(x => x.type === 'END_ACTIONS' || x.type === 'END_TURN' || x.type === 'SKIP_FACTORY_ROLL');
  const a = end ?? acts[0];
  if (!a) throw new Error(`Smart Bot: no legal move for player ${me} in phase "${state.phase}"`);
  return a;
}

// ── Run or skip an activated factory ──────────────────────────────────────────

function decidePending(ctx: Ctx): Action | null {
  // Each listed run names what it takes from the inventory through the input teleporter (its
  // supply); weigh each against what is handed over and take the best, else skip. A Power Plant
  // with the bot's teleporter must run (no skip is listed), so the best run is taken anyway —
  // usually with nothing supplied.
  const acts = botMoves(ctx.state, ctx.me);
  const first = acts.find(a => a.type === 'OPERATE_BUILDING' || a.type === 'SKIP_FACTORY_ROLL');
  const pieceId = first && (first.type === 'OPERATE_BUILDING' || first.type === 'SKIP_FACTORY_ROLL') ? first.pieceId : null;
  const mine = acts.filter(a => (a.type === 'OPERATE_BUILDING' || a.type === 'SKIP_FACTORY_ROLL') && a.pieceId === pieceId);
  const skip = mine.find(a => a.type === 'SKIP_FACTORY_ROLL');
  const best = bestByEcon(ctx, mine.filter(a => a.type === 'OPERATE_BUILDING'));
  // A level that misses things (Easy) sometimes lets a roll of its Plate or Sphere Factory or
  // Power Plant pass on another player's turn. A Tesseract Factory run is never missed.
  if (best && skip && ctx.style.missRunRate > 0 && ctx.state.board.find(b => b.id === pieceId)?.type !== 'tesseractFact' &&
    chance(ctx, 15) < ctx.style.missRunRate) return skip;
  if (best && (best.gain > 0.01 || !skip)) return best.a;
  return skip ?? null;
}

// ── Setup claims ──────────────────────────────────────────────────────────────

function decideSetup(ctx: Ctx): Action | null {
  const acts = botMoves(ctx.state, ctx.me);
  const best = choose(ctx, acts, a => {
    if (a.type !== 'SETUP_CLAIM') return -Infinity;
    const piece = ctx.state.board.find(b => b.id === a.pieceId);
    if (!piece) return -Infinity;
    // A building whose input faces a Mine ore exit runs by itself; one whose output faces
    // another building's input can start a chain.
    let s = 10 * fedOf(ctx, ctx.state, piece);
    for (const pos of pointsWithRole(piece, 'output_buffer')) {
      const n = across(ctx.state.board, piece.coord, piece.rotation ?? 0, pos);
      if (n && n.role === 'input_buffer') s += 1;
    }
    return s;
  }, 1);
  return best?.item ?? null;
}

// ── Draw and place a piece ────────────────────────────────────────────────────

/** How much the bot wants a piece of each kind right now. */
function typeWants(ctx: Ctx): Record<PieceType, number> {
  const mine = myBuildings(ctx.state, ctx.me);
  const has = (t: PieceType): boolean => mine.some(b => b.type === t);
  return {
    tesseractFact: has('tesseractFact') ? 1.2 : 3,
    sphereFact: has('sphereFact') ? 1 : 1.6,
    plateFact: 1,
    powerPlant: ctx.p.powerTokens < 3 ? 1.3 : 0.6,
    blank: ctx.style.bonusWeight.beltWeaver >= 1 ? 1 : 0.4,
    mine: 0,
  };
}

/** Would the bot like the game to end soon? (Ahead on points, hoarding style.) */
function wantsEnd(ctx: Ctx): boolean {
  if (ctx.style.hurryWhenAhead && ctx.lead >= 4) return true; // the board-exhaustion ending would go my way
  return ctx.style.hoard && ctx.lead > 0;
}

function decideDraw(ctx: Ctx, acts: readonly Action[]): Action | null {
  const want = typeWants(ctx);
  const hurry = wantsEnd(ctx) || ctx.style.mineAppetite >= 0.9;
  const best = choose(ctx, acts, a => {
    if (a.type !== 'DRAW_PIECE') return -Infinity;
    const pieces = ctx.state.stacks[a.stackIndex].pieces; // kinds left are public; the order is not read
    if (pieces.length === 0) return -Infinity;
    let s = 0;
    for (const pc of pieces) s += want[pc.type];
    s /= pieces.length;
    if (hurry) s += 3 / pieces.length; // empty the shortest stack: the next Mine (or the end) comes sooner
    return s;
  }, 2);
  return best?.item ?? null;
}

function accepts(type: PieceType, m: Material): boolean {
  const n = type === 'sphereFact' ? 2 : type === 'tesseractFact' ? 3 : 1;
  return canLoadMaterial(type, new Array<Material | null>(n).fill(null), m);
}

/** Input points of the bot's own buildings that nothing feeds yet (as piece:pos keys). */
function myUnfedPoints(ctx: Ctx): Set<string> {
  const out = new Set<string>();
  for (const b of myBuildings(ctx.state, ctx.me)) for (const u of unfedInputs(ctx.state, b, ctx.me)) out.add(`${b.id}:${u.pos}`);
  return out;
}

const TYPE_SCALE: Record<PieceType, number> = { tesseractFact: 2, sphereFact: 1.4, plateFact: 1, powerPlant: 0.8, blank: 1, mine: 0 };

/**
 * How good a spot is for a piece of `type`: inputs facing Mine ore or a fitting output of the
 * bot's own buildings, the output facing one of its own inputs, belt points next to its unfed
 * inputs (for blanks). An opponent's building touching it neither feeds it nor draws from it
 * (RULES_CHANGES.md #51), so such a neighbour counts as neutral.
 */
function placementScore(ctx: Ctx, type: PieceType, coord: { q: number; r: number }, rot: number, unfed: Set<string>): number {
  const board = ctx.state.board;
  const product = PRODUCT[type];
  const me = ctx.me;
  let s = 0;
  for (const pt of pieceTemplate({ type, id: '__new' }).points) {
    const n = across(board, coord, rot, pt.position);
    if (!pt.enabled) { if (n && n.role === 'ore_output') s -= 0.15; continue; }
    if (pt.role === 'input_buffer') {
      if (!n) { s += 0.1; continue; }
      if (n.role === 'ore_output') s += accepts(type, 'ore') ? 1 : -0.2;
      else if (n.role === 'output_buffer') {
        const m = PRODUCT[n.piece.type];
        // Another player's output no longer passes into my building (#51): neutral (0).
        if (m && accepts(type, m)) s += owns(n.piece, me) ? 1.6 : n.piece.claims.length > 0 ? 0 : 0.4;
        else s -= 0.3;
      } else if (n.role === 'belt') s += 0.15;
      else s -= 0.3;
    } else if (pt.role === 'output_buffer') {
      if (!n) { s += 0.1; continue; }
      if (n.role === 'input_buffer') {
        // My output no longer leaks into another player's building (#51): neutral (0).
        if (product && accepts(n.piece.type, product)) s += owns(n.piece, me) ? 1.6 : n.piece.claims.length > 0 ? 0 : 0.3;
        else s -= 0.3;
      } else if (n.role === 'belt') s += 0.15;
      else s -= 0.2;
    } else if (pt.role === 'belt' && n) {
      if (n.role === 'ore_output') s += type === 'blank' ? 0.2 : -0.1;
      else if (n.role === 'input_buffer' && owns(n.piece, me)) s += unfed.has(`${n.piece.id}:${n.pos}`) ? 0.6 : 0.05;
      else if (n.role === 'output_buffer' && owns(n.piece, me)) s += 0.2;
    }
  }
  s *= TYPE_SCALE[type];
  let near = Infinity;
  for (const b of board) if (isBuilding(b) && owns(b, me)) near = Math.min(near, hexDistance(b.coord, coord));
  if (near !== Infinity) s -= 0.05 * near;
  return s;
}

/**
 * Scores spots for a piece of `type`: how well it fits my buildings, less (when placeDeny is on)
 * how well it would fit the best-placed opponent's — a building put where another player's
 * outputs already reach it is one they claim next.
 */
function spotScorer(ctx: Ctx, type: PieceType): (coord: { q: number; r: number }, rot: number) => number {
  const unfed = myUnfedPoints(ctx);
  const deny = ctx.style.placeDeny;
  const home = ctx.style.home;
  const anchors = ctx.anchors;
  if (home && anchors && anchors.length > 0 && type !== 'blank') {
    // A narrow view: a building is put near home, where the bot will look after it.
    return (c, r) => {
      let d = Infinity;
      for (const a of anchors) d = Math.min(d, hexDistance(a, c));
      return placementScore(ctx, type, c, r, unfed) - 0.3 * Math.max(0, d - home.radius);
    };
  }
  if (deny <= 0 || !isBuilding({ type } as BoardPiece)) return (c, r) => placementScore(ctx, type, c, r, unfed);
  const others = ctx.state.players.filter(o => o.id !== ctx.me).map(o => {
    const oc = makeCtx(ctx.state, o.id, ctx.style);
    return { oc, unfed: myUnfedPoints(oc) };
  });
  return (c, r) => {
    let worst = 0;
    for (const o of others) worst = Math.max(worst, placementScore(o.oc, type, c, r, o.unfed));
    return placementScore(ctx, type, c, r, unfed) - deny * worst;
  };
}

function mineSpotScore(ctx: Ctx, mineId: string, coord: { q: number; r: number }, rot: number): number {
  const state = ctx.state;
  const mine: BoardPiece = {
    id: mineId, type: 'mine', coord, rotation: rot, claims: [], input: null,
    output: { slots: [null], teleporters: [] },
  };
  const board2 = [...state.board, mine];
  const sec = mineSecondaryCoord(coord, rot);
  let s = 0;
  for (const b of state.board) {
    if (!isBuilding(b) || !b.input) continue;
    if (hexDistance(b.coord, coord) !== 1 && hexDistance(b.coord, sec) !== 1) continue;
    for (const pos of pointsWithRole(b, 'input_buffer')) {
      const n = adjAt(b.coord, b.rotation ?? 0, pos, board2);
      if (!n || n.piece.id !== mineId || getRole(mine, n.pos) !== 'ore_output') continue;
      if (feedAt(state, b, pos, ctx.me) || !accepts(b.type, 'ore')) continue;
      s += owns(b, ctx.me) ? 3 : b.claims.length > 0 ? -2 : 0.4;
    }
  }
  for (const nb of hexNeighbours(coord)) if (!isCoordsOccupied(nb, board2)) s += 0.25;
  return s;
}

/** Where the dropped Mine goes, among the listed moves `acts`. */
function placeDroppedMine(ctx: Ctx, acts: Action[]): Action | null {
  const id = ctx.state.pendingMineIds[0]!;
  return choose(ctx, acts.filter(a => a.type === 'PLACE_MINE'), a =>
    a.type === 'PLACE_MINE' ? mineSpotScore(ctx, id, a.coord, a.rotation ?? 0) : -Infinity, 3)?.item ?? null;
}

function decidePlacePiece(ctx: Ctx): Action | null {
  const state = ctx.state;
  // The last step before the roll the bot is asked in (the simulator rolls for it): a card whose
  // effect does not wait for what the roll produces is played here, so the roll can use it.
  if (ctx.style.cardValuation === 'position' && !ctx.style.tableFor?.preRoll) {
    const pre = (forgets(ctx, 16) ? null : playCardPosition(ctx, BEFORE_THE_ROLL)) ?? spendProductionIncrease(ctx);
    if (pre) return pre;
  }
  const acts = stepMoves(botMoves(state, ctx.me));
  if (acts.length === 0) return null;
  if (acts[0]!.type === 'DRAW_PIECE') return decideDraw(ctx, acts);
  if (acts[0]!.type === 'PLACE_MINE') return placeDroppedMine(ctx, acts);
  const first = acts[0]!;
  if (first.type !== 'PLACE_PIECE') return null;
  const top = state.stacks[first.stackIndex].pieces[0]; // the drawn piece, face-up now
  if (!top) return null;
  const score = spotScorer(ctx, top.type);
  return choose(ctx, acts, a => a.type === 'PLACE_PIECE' ? score(a.coord, a.rotation ?? 0) : -Infinity, 4)?.item ?? null;
}

// ── Claims and upgrades ───────────────────────────────────────────────────────

function maxOtherModule(state: GameState, me: PlayerId): number {
  let m = 0;
  for (const b of state.board) for (const c of b.claims) if (c.ownerId !== me) m = Math.max(m, c.controlModule);
  return m;
}

function distinctClaimed(state: GameState, who: PlayerId): number {
  return state.board.filter(b => isBuilding(b) && owns(b, who)).length;
}

function maxOtherDistinct(state: GameState, me: PlayerId): number {
  let m = 0;
  for (const o of state.players) if (o.id !== me) m = Math.max(m, distinctClaimed(state, o.id));
  return m;
}

const TOP_MODULE = 18;

/**
 * Worth of my modules on all buildings after a change — production over the planning horizon
 * (discounted: plans slip) plus the Bonus Tesseracts they hold or move towards — so a claim or
 * upgrade is judged by the difference it makes.
 */
function claimSetWorth(ctx: Ctx, changes: Map<string, number[]>): number {
  const { state, me } = ctx;
  let v = 0;
  let myMax = 0;
  let distinct = 0;
  let tessFactories = 0;
  // A narrow view (Medium, Easy): a building far from home is worth less, and adds less breadth.
  const narrow = ctx.anchors !== null;
  let breadthCount = 0;
  for (const b of state.board) {
    if (!isBuilding(b)) continue;
    const changed = changes.get(b.id);
    const mods = changed ?? myModules(b, me);
    if (mods.length === 0) continue;
    distinct++;
    if (b.type === 'tesseractFact') tessFactories++;
    for (const m of mods) myMax = Math.max(myMax, m);
    let bv = changed ? undefined : ctx.valueCache.get(b.id);
    if (bv === undefined) {
      bv = valueOf(ctx, b, mods);
      if (!changed) ctx.valueCache.set(b.id, bv);
    }
    if (narrow) {
      const f = homeFactor(ctx, b);
      v += bv * ctx.horizon * 0.6 * f;
      breadthCount += f;
    } else v += bv * ctx.horizon * 0.6;
  }
  // A Tesseract Factory is the gateway to real Tesseracts: the first one is worth a lot.
  if (tessFactories > 0 && !ctx.style.hoard) v += 14;
  const w = ctx.style.bonusWeight;
  // The Investor: highest Control Module in play, at least 10; a tie keeps it with its holder,
  // so the first to reach 18 keeps it for good. Climbing is worth something on the way.
  const otherMax = ctx.memo.otherMax ??= maxOtherModule(state, me);
  const holdsInvestor = ctx.p.bonusTesseracts.investor;
  const leads = myMax >= BONUS_THRESHOLDS.investor && (myMax > otherMax || (holdsInvestor && myMax >= otherMax));
  const climb = ctx.style.investorClimb;
  if (climb >= 1) {
    if (otherMax < TOP_MODULE || leads) {
      const locked = leads && myMax >= TOP_MODULE;
      const share = locked ? 1 : (leads ? 0.6 : 0) + 0.4 * Math.max(0, Math.min(1, (myMax - 3) / (TOP_MODULE - 3)));
      v += TESS_WIN_WORTH * w.investor * share;
      // Reaching 18 while leading ends the race for good (a tie keeps it with its holder).
      if (locked) v += TESS_WIN_WORTH * w.investor * ctx.style.lockBonus;
    }
  } else {
    // Less or no climb (levels): The Investor counts fully while the bot holds the highest
    // module; the climb towards 18 counts only `climb` times as much as the Hard Bot counts it.
    let share = leads ? 1 : 0;
    if (climb > 0 && (otherMax < TOP_MODULE || leads)) {
      const locked = leads && myMax >= TOP_MODULE;
      const hard = locked ? 1 : (leads ? 0.6 : 0) + 0.4 * Math.max(0, Math.min(1, (myMax - 3) / (TOP_MODULE - 3)));
      share = climb * hard + (1 - climb) * share;
    }
    v += TESS_WIN_WORTH * w.investor * share;
  }
  // Factory Empire: most distinct buildings claimed, at least 6 (a tie keeps it with its holder).
  const otherDistinct = ctx.memo.otherDistinct ??= maxOtherDistinct(state, me);
  const empire = distinct >= BONUS_THRESHOLDS.factoryEmpire &&
    (distinct > otherDistinct || (ctx.p.bonusTesseracts.factoryEmpire && distinct >= otherDistinct));
  v += TESS_WIN_WORTH * w.factoryEmpire * (empire ? 1 : 0.4 * Math.min(1, distinct / BONUS_THRESHOLDS.factoryEmpire));
  v += (narrow ? breadthCount : distinct) * ctx.style.breadth;
  // Taking a Bonus Tesseract away from another player costs them one: worth more the closer
  // they are to four.
  if (ctx.style.denyWeight > 0) {
    for (const o of state.players) {
      if (o.id === me) continue;
      const threat = 0.5 + 0.25 * tesseractCount(state, o.id);
      if (o.bonusTesseracts.investor && leads) v += TESS_WIN_WORTH * ctx.style.denyWeight * threat;
      if (o.bonusTesseracts.factoryEmpire && empire) v += TESS_WIN_WORTH * ctx.style.denyWeight * threat;
    }
  }
  return v;
}

function claimChangeGain(ctx: Ctx, a: Action, base: number): number {
  const { state, me } = ctx;
  const changes = new Map<string, number[]>();
  if (a.type === 'CLAIM_BUILDING') {
    const b = state.board.find(x => x.id === a.pieceId);
    if (!b) return -Infinity;
    changes.set(b.id, [...myModules(b, me), a.controlModule]);
  } else if (a.type === 'UPGRADE_BUILDING') {
    const b = state.board.find(x => x.id === a.pieceId);
    if (!b) return -Infinity;
    const mods = myModules(b, me);
    const i = mods.indexOf(a.oldModule);
    if (i < 0) return -Infinity;
    mods[i] = a.newModule;
    changes.set(b.id, mods);
  } else if (a.type === 'PLAY_CARD' && a.cardType === 'changingPriorities' && a.pieceId && a.toPieceId && a.controlModule !== undefined) {
    const from = state.board.find(x => x.id === a.pieceId);
    const to = state.board.find(x => x.id === a.toPieceId);
    if (!from || !to) return -Infinity;
    const fm = myModules(from, me);
    fm.splice(fm.indexOf(a.controlModule), 1);
    changes.set(from.id, fm);
    changes.set(to.id, [...myModules(to, me), a.controlModule]);
    // Moving my last module off it: its material goes to the bank (RULES_CHANGES.md #58).
    if (lossIfModuleLeaves(from, me).materials > 0) return claimSetWorth(ctx, changes) - base - buffersWorth(ctx, from);
  } else if (a.type === 'PLAY_CARD' && a.cardType === 'shortSale' && a.pieceId) {
    const b = state.board.find(x => x.id === a.pieceId);
    const low = [...ctx.p.controlModules].filter(m => m >= state.mineCount).sort((x, y) => x - y)[0];
    if (!b || low === undefined) return -Infinity;
    changes.set(b.id, [...myModules(b, me), low]);
  } else return -Infinity;
  return claimSetWorth(ctx, changes) - base;
}

// ── Meeple ────────────────────────────────────────────────────────────────────

/** Value of upgrade credits: the best claim (and the upgrade left over) they could buy. */
function creditsWorth(ctx: Ctx, credits: number): number {
  const { state, me } = ctx;
  const base = claimSetWorth(ctx, new Map());
  let best = 0;
  const floor = state.mineCount;
  const mods = ctx.p.controlModules.filter(m => m >= floor);
  for (const b of state.board) {
    if (!isBuilding(b)) continue;
    if (!mayAddClaim(b, me)) continue;
    if (myModules(b, me).length >= 3) continue;
    for (const m of mods) {
      if (m - floor + 1 > credits) continue;
      const g = claimSetWorth(ctx, new Map([[b.id, [...myModules(b, me), m]]])) - base;
      if (g > best) best = g;
    }
  }
  // Or upgrades on what I hold.
  for (const b of myBuildings(state, me)) {
    const cur = myModules(b, me);
    cur.forEach((old, i) => {
      for (const m of mods) {
        if (m <= old || m - old > credits) continue;
        const next = [...cur]; next[i] = m;
        const g = claimSetWorth(ctx, new Map([[b.id, next]])) - base;
        if (g > best) best = g;
      }
    });
  }
  return best;
}

/** Worth of a Mine's upgrade point paying `credits`: with one amount of upgrades (#74), what it adds to the best plan of the round end. */
function pointWorth(ctx: Ctx, credits: number): number {
  const how = ROUND_END_UPGRADES.oneBucket ? ctx.style.upgradePoint : 'single';
  return how === 'plan' ? upgradePointWorth(ctx.state, ctx.me, credits, changes => claimSetWorth(ctx, changes)) : creditsWorth(ctx, credits);
}

/** What the meeple on one of my buildings yields at the round end: collect + one run. */
function harvestWorth(ctx: Ctx, b: BoardPiece): number {
  let v = 0;
  if (b.output) for (const x of b.output.slots) if (x && ctx.p.inventory[x] < INVENTORY_CAP) v += worth(ctx, x);
  const inv = ctx.p.inventory;
  if (b.type === 'powerPlant') {
    const room = POWER_TOKEN_CAP - ctx.p.powerTokens;
    if (room <= 0) return v;
    let bestRun = Math.min(room, powerYield(b.input?.slots[0] ?? null)) * ctx.pv;
    if (b.input && b.input.slots[0] === null) {
      for (const m of ['ore', 'plate', 'sphere'] as Material[]) {
        if (inv[m] <= 0) continue;
        bestRun = Math.max(bestRun, Math.min(room, powerYield(m)) * ctx.pv - worth(ctx, m));
      }
    }
    return v + bestRun;
  }
  if (!b.input || !b.output) return v;
  // A Mine refills its directly fed inputs before the round-end turns.
  const inputPts = pointsWithRole(b, 'input_buffer');
  const slots = b.input.slots.map((x, i): Material | null => {
    if (x) return x;
    const f = feedAt(ctx.state, b, inputPts[i]!, ctx.me);
    return f && f.material === 'ore' && f.viaBelts === 0 ? 'ore' : null;
  });
  let product: Material | null = slots.every(x => x !== null) ? factoryProduct(b.type, slots) : null;
  let consumed = 0;
  if (!product) {
    const comp = findInputCompletion(b.type, slots, inv);
    if (comp) {
      product = factoryProduct(b.type, comp.newSlots);
      for (const m of MATS) consumed += (inv[m] - comp.newInventory[m]) * worth(ctx, m);
    }
  }
  if (product && ctx.p.powerTokens >= POWER_COST[product]) {
    const gain = worth(ctx, product) - consumed - POWER_COST[product] * ctx.pv;
    if (gain > 0) v += gain;
  }
  return v;
}

function decideMeeple(ctx: Ctx): Action | null {
  const { state } = ctx;
  // A lower Mine's upgrade point is never better than a higher one's (it pays fewer Mine credits).
  const acts = withoutLesserMineUpgrades(state, stepMoves(botMoves(state, ctx.me)));
  if (acts.length === 1) return acts[0]!;
  const creditCache = new Map<number, number>();
  const best = choose(ctx, acts, a => {
    if (a.type !== 'PLACE_MEEPLE') return -Infinity;
    const piece = state.board.find(b => b.id === a.pieceId);
    if (!piece) return -Infinity;
    if (piece.type === 'mine') {
      if (a.slotIndex === 1) {
        // Each Mine's upgrade point pays the credits printed on it (2 / 3 / 4).
        const r = mineSlotReward(state, piece.id, 1);
        const credits = r && r.kind === 'credits' ? r.amount : state.mineCount + 1;
        if (!creditCache.has(credits)) creditCache.set(credits, pointWorth(ctx, credits));
        return creditCache.get(credits)! + ctx.style.meepleUpgrade;
      }
      const r = mineSlotReward(state, piece.id, 0);
      if (!r || r.kind !== 'material') return -Infinity;
      return cappedAmount(ctx.p.inventory, r.material, r.amount) * worth(ctx, r.material) + ctx.style.meepleMine;
    }
    return harvestWorth(ctx, piece);
  }, 5, 1);
  return best?.item ?? null;
}

// ── Round end ─────────────────────────────────────────────────────────────────

function decideRoundEnd(ctx: Ctx): Action | null {
  const { state, me } = ctx;
  const acts = botMoves(state, me);
  // One amount of upgrades (#74): the claim and the upgrades as one plan.
  if (ROUND_END_UPGRADES.oneBucket && ctx.style.roundEndUpgrades === 'plan') {
    const plan = choose(ctx, roundEndPlans(state, me, changes => claimSetWorth(ctx, changes)), x => x.gain, 6, 1, 0.01);
    const step = plan && nextOfPlan(plan.item, acts);
    return step ?? roundEndRun(ctx, acts) ?? acts.find(a => a.type === 'END_ACTIONS') ?? null;
  }
  const base = claimSetWorth(ctx, new Map());

  // 1. Claims (the Mine's free claim), then upgrades (Mine credits, then the free upgrades).
  let kinds: ReadonlyArray<'claim' | 'mineUpgrade' | 'freeUpgrade'> = ['claim', 'mineUpgrade', 'freeUpgrade'];
  if (ctx.style.planCredits) {
    const planned = planCreditSpend(ctx, acts, base);
    if (planned) return planned;
    if (planned === null) kinds = ['freeUpgrade']; // the plan is to spend no Mine credit
  }
  for (const kind of kinds) {
    const cands = acts.filter(a =>
      kind === 'claim' ? a.type === 'CLAIM_BUILDING'
        : kind === 'mineUpgrade' ? a.type === 'UPGRADE_BUILDING' && a.fromMineCredit === true
          : a.type === 'UPGRADE_BUILDING' && a.fromMineCredit !== true);
    const best = choose(ctx, cands, a => claimChangeGain(ctx, a, base), 6 + kinds.indexOf(kind), 1, 0.06);
    if (best && best.score > 0.05) return best.item;
  }

  // 2. The meeple's building: collect, run once, collect again.
  const conv = roundEndRun(ctx, acts);
  if (conv) return conv;
  return acts.find(a => a.type === 'END_ACTIONS') ?? null;
}

/**
 * The Mine credits as one plan: a claim is judged together with the best upgrade its leftover
 * credits still buy, and against spending all the credits on upgrades instead. Returns the first
 * step of the best plan, null to spend nothing, or undefined when there is no claim to weigh
 * (the ordinary order then applies).
 */
function planCreditSpend(ctx: Ctx, acts: readonly Action[], base: number): Action | null | undefined {
  const claims = acts.filter(a => a.type === 'CLAIM_BUILDING');
  if (claims.length === 0) return undefined;
  const followUp = (s: GameState): number => {
    const c2 = makeCtx(s, ctx.me, ctx.style);
    const b2 = claimSetWorth(c2, new Map());
    let best = 0;
    for (const u of botMoves(s, ctx.me)) {
      if (u.type !== 'UPGRADE_BUILDING' || u.fromMineCredit !== true) continue;
      best = Math.max(best, claimChangeGain(c2, u, b2));
    }
    return best;
  };
  const scored = claims.map(a => ({ a, g: claimChangeGain(ctx, a, base) })).sort((x, y) => y.g - x.g).slice(0, 6);
  let best: { a: Action | null; v: number } = { a: null, v: 0.05 };
  for (const { a, g } of scored) {
    const s = after(ctx.state, a);
    if (!s) continue;
    const v = g + followUp(s);
    if (v > best.v) best = { a, v };
  }
  // Upgrades only (no claim): the best Mine-credit upgrade, then what is left.
  for (const u of acts) {
    if (u.type !== 'UPGRADE_BUILDING' || u.fromMineCredit !== true) continue;
    const g = claimChangeGain(ctx, u, base);
    if (g <= best.v) continue;
    const s = after(ctx.state, u);
    const v = g + (s ? followUp(s) : 0);
    if (v > best.v) best = { a: u, v };
  }
  return best.a;
}

function roundEndRun(ctx: Ctx, acts: readonly Action[]): Action | null {
  const { state } = ctx;
  const collect = acts.find(a => a.type === 'COLLECT_OUTPUT');
  if (collect) return collect;
  // The meeple's run: the plain run or one naming what its input teleporter takes from the inventory.
  const run = bestByEcon(ctx, acts.filter(a => a.type === 'OPERATE_BUILDING'));
  if (run && run.gain > 0.01) return run.a;
  const p = ctx.p;
  if (p.meepleOperatedThisRound || p.meepleOnPieceId === null || p.meepleSlotIndex !== null) return null;
  const b = state.board.find(x => x.id === p.meepleOnPieceId);
  if (!b || !b.input) return null;
  const loads = acts.filter(a => a.type === 'LOAD_BUILDING_INPUT');
  if (loads.length === 0) return null;
  if (b.type === 'powerPlant') {
    const room = POWER_TOKEN_CAP - p.powerTokens;
    const best = pickBest(loads, a => a.type === 'LOAD_BUILDING_INPUT'
      ? Math.min(room, powerYield(a.material)) * ctx.pv - worth(ctx, a.material) - Math.min(room, 1) * ctx.pv : -Infinity);
    return best && best.score > 0 ? best.item : null;
  }
  // Complete a recipe from the inventory only when the run is worth more than what it uses.
  const comp = findInputCompletion(b.type, b.input.slots, p.inventory);
  if (!comp) return null;
  const product = factoryProduct(b.type, comp.newSlots);
  if (!product || p.powerTokens < POWER_COST[product]) return null;
  let used = 0;
  for (const m of MATS) used += (p.inventory[m] - comp.newInventory[m]) * worth(ctx, m);
  if (worth(ctx, product) - used - POWER_COST[product] * ctx.pv <= 0) return null;
  for (let i = 0; i < b.input.slots.length; i++) {
    if (b.input.slots[i] === null && comp.newSlots[i]) {
      const m = comp.newSlots[i]!;
      const load = loads.find(a => a.type === 'LOAD_BUILDING_INPUT' && a.material === m);
      if (load) return load;
    }
  }
  return null;
}

// ── Actions step ──────────────────────────────────────────────────────────────

function decideActions(ctx: Ctx): Action | null {
  const { state, me } = ctx;
  // A dropped Mine lies on the Overstock Supplies pieces: it goes first (#70).
  if (mineBeforeOverstock(state)) return placeDroppedMine(ctx, botMoves(state, me));
  if (state.overstockPieces.length > 0) {
    const piece = state.overstockPieces[0]!;
    const score = spotScorer(ctx, piece.type);
    const acts = botMoves(state, me).filter(a => a.type === 'PLACE_OVERSTOCK_PIECE');
    return choose(ctx, acts, a => a.type === 'PLACE_OVERSTOCK_PIECE' ? score(a.coord, a.rotation ?? 0) : -Infinity, 10)?.item ?? null;
  }
  // A level that overlooks things (Medium, Easy) may pass over a card play, the next Mine, a
  // Teleporter or a belt for now; it may notice it again after its next move. A Production
  // Increase already played is always spent.
  const position = ctx.style.cardValuation === 'position';
  return (forgets(ctx, 11) ? null : position && !ctx.style.tableFor?.play ? playCardPosition(ctx) : playCard(ctx))
    ?? spendProductionIncrease(ctx)
    ?? (forgets(ctx, 12) ? null : buyMine(ctx))
    ?? (forgets(ctx, 13) ? null : buyTeleporter(ctx))
    ?? (forgets(ctx, 14) ? null : layBelts(ctx))
    ?? (position && !ctx.style.tableFor?.buy ? buyCardPosition(ctx) : buyCard(ctx))
    ?? { type: 'END_ACTIONS' };
}

function spendProductionIncrease(ctx: Ctx): Action | null {
  if (ctx.state.productionIncreaseBudget <= 0) return null;
  const acts = botMoves(ctx.state, ctx.me).filter(a =>
    (a.type === 'CLAIM_BUILDING' || a.type === 'UPGRADE_BUILDING') && a.fromProductionIncrease === true);
  const base = claimSetWorth(ctx, new Map());
  const best = pickBest(acts, a => claimChangeGain(ctx, a, base));
  return best && best.score > 0.05 ? best.item : null;
}

// ── The next Mine ─────────────────────────────────────────────────────────────

/** Change in per-round production value for `who` if one more die were rolled. */
function diceShift(ctx: Ctx, who: PlayerId): number {
  const { state } = ctx;
  let d = 0;
  for (const b of state.board) {
    if (!isBuilding(b)) continue;
    const w = runWorth(b.type, ctx.style.powerValue);
    for (const c of b.claims) {
      if (c.ownerId !== who) continue;
      d += (hitChance(c.controlModule, state.mineCount + 1) - hitChance(c.controlModule, state.mineCount)) * w * state.playerCount;
    }
  }
  return d;
}

function buyMine(ctx: Ctx): Action | null {
  const { state, me, style } = ctx;
  if (ctx.thrifty || state.unplacedMines.length === 0 || state.pendingMineIds.length > 0) return null;
  const cost = MINE_COSTS[2 - state.unplacedMines.length];
  if (cost === undefined || !affordable(ctx, cost, style.mineAppetite >= 0.9)) return null;
  let others = 0;
  for (const o of state.players) if (o.id !== me) others += diceShift(ctx, o.id);
  others /= Math.max(1, state.playerCount - 1);
  const swing = (diceShift(ctx, me) - others) * ctx.horizon;
  // Mine 2 opens the stacks with the Tesseract Factories; a Mine also raises the Mine rewards.
  const access = state.mineCount === 1 ? 8 : 4;
  const score = swing + access + style.mineAppetite * 14 - cost * (1.2 - 0.6 * style.mineAppetite);
  if (score <= 0) return null;
  const id = state.unplacedMines[0]!.id;
  const acts = botMoves(state, me).filter(a => a.type === 'BUY_MINE');
  return pickBest(acts, a => a.type === 'BUY_MINE' ? mineSpotScore(ctx, id, a.coord, a.rotation ?? 0) : -Infinity)?.item ?? null;
}

// ── Teleporters ───────────────────────────────────────────────────────────────

// What a teleporter of mine on `b` is worth: on the output, the runs it carries away; on input
// `inputIndex`, the share of the recipe it adds (#55: it supplies that one input and cuts it off
// from belts, so an input my belts or a Mine already feed gains nothing — the bot picks an input
// its supply chain does not reach).
function teleporterWorth(ctx: Ctx, b: BoardPiece, buffer: 'input' | 'output', inputIndex = 0): number {
  const { state, me } = ctx;
  const mods = myModules(b, me);
  const runs = runsOf(ctx, state, mods);
  const product = PRODUCT[b.type];
  if (buffer === 'output') {
    if (!product || !b.output) return 0;
    if (outputFeedsMine(state, b, me)) return 0.1;
    // Without it the output buffer holds one piece until the meeple comes: most runs are lost.
    const fed = 0.3 + 0.7 * fedOf(ctx, state, b);
    return runs * worth(ctx, product) * fed * ctx.horizon * 0.45;
  }
  if (!b.input || b.type === 'powerPlant') return 0;
  const withMine: BoardPiece = { ...b, input: withTeleporter(b.input, inputIndex, me) };
  const gain = ctx.style.ablate?.supply ? 0.25 : fedFraction(state, withMine, me) - fedFraction(state, b, me);
  if (gain <= 0) return 0;
  return runs * runWorth(b.type, ctx.pv) * gain * ctx.horizon * (b.type === 'tesseractFact' ? 0.6 : 0.3);
}

function buyTeleporter(ctx: Ctx): Action | null {
  const { state, style } = ctx;
  if (ctx.thrifty || ctx.p.teleportersRemaining <= 0 || style.teleporterAppetite <= 0) return null;
  const cost = teleporterCost(state.globalTeleporterCount);
  if (!affordable(ctx, cost, style.teleporterAppetite >= 0.9)) return null;
  const cands: Array<{ a: Action; v: number }> = [];
  for (const b of myBuildings(state, ctx.me)) {
    const f = ctx.anchors ? homeFactor(ctx, b) : 1;
    for (const inputIndex of freeTeleporterSlots(b.input)) {
      cands.push({ a: { type: 'PLACE_TELEPORTER', pieceId: b.id, bufferType: 'input', inputIndex }, v: teleporterWorth(ctx, b, 'input', inputIndex) * f });
    }
    if (freeTeleporterSlots(b.output).length > 0) {
      cands.push({ a: { type: 'PLACE_TELEPORTER', pieceId: b.id, bufferType: 'output' }, v: teleporterWorth(ctx, b, 'output') * f });
    }
  }
  const best = pickBest(cands, c => c.v);
  if (!best) return null;
  if (best.score * (0.5 + style.teleporterAppetite) <= cost + 1.5) return null;
  return best.item.a;
}

// ── Belts ─────────────────────────────────────────────────────────────────────

function beltBudget(ctx: Ctx): number {
  let buyable = 0;
  let inv = ctx.p.inventory;
  while (buyable < 8 && !ctx.thrifty) {
    const next = payMaterials(inv, BELT_COST);
    if (!next || !MATS.every(m => next[m] >= Math.min(ctx.reserve[m], ctx.p.inventory[m]))) break;
    inv = next;
    buyable++;
  }
  return ctx.p.beltsRemaining + buyable;
}

/** The next belt to lay (or buy) for the bot's supply plan, or for a Belt Weaver chain. */
function layBelts(ctx: Ctx): Action | null {
  const { state, me, style } = ctx;
  const budget = beltBudget(ctx);
  if (budget <= 0) return null;

  // Belt Weaver: a deliberately long chain, when the style wants the bonus and nobody can beat it cheaply.
  if (style.bonusWeight.beltWeaver >= 1 && !ctx.p.bonusTesseracts.beltWeaver) {
    const weave = weaverStep(ctx, budget);
    if (weave) return weave;
  }

  const buildings = myBuildings(state, me)
    .map(b => ({ b, v: valueOf(ctx, b, myModules(b, me)) * (ctx.anchors ? homeFactor(ctx, b) : 1) }))
    .sort((x, y) => y.v - x.v);
  for (const { b, v } of buildings) {
    if (v <= 0.05) continue;
    for (const u of unfedInputs(state, b, me)) {
      const route = routeToInput(state, me, b, u.pos, u.wants, Math.min(budget, style.maxRouteBelts));
      if (!route || route.belts.length === 0) continue;
      const next = route.belts[0]!;
      const place: Action = { type: 'PLACE_BELT', pieceId: next.pieceId, fromPoint: next.fromPoint, toPoint: next.toPoint };
      if (ctx.p.beltsRemaining <= 0) return legal(state, { type: 'BUY_BELT' }) ? { type: 'BUY_BELT' } : null;
      if (legal(state, place)) return place;
    }
  }
  return null;
}

function weaverStep(ctx: Ctx, budget: number): Action | null {
  const { state, me } = ctx;
  let best = 0;
  for (const o of state.players) if (o.id !== me) best = Math.max(best, longestBeltChain(state, o.id));
  const target = Math.max(BONUS_THRESHOLDS.beltWeaver, best + 1);
  const mine = longestBeltChain(state, me);
  if (mine >= target) return null;
  // Lay the whole chain in one turn, source end first; each step continues the chain begun
  // this turn (belts placed this turn are its first part).
  const cont = thisTurnChainEnd(state, me);
  // A new chain needs at least `target` belts: without them the search cannot succeed (speed).
  if (!cont && budget < target) return null;
  const route = longRoute(state, me, target, target + 2, ctx.style.weaveBudget, cont);
  if (!route || route.length === 0) return null;
  if (!cont && route.length > budget) return null;
  if (ctx.p.beltsRemaining <= 0 || (!cont && ctx.p.beltsRemaining < route.length)) {
    return legal(state, { type: 'BUY_BELT' }) ? { type: 'BUY_BELT' } : null;
  }
  const blt = route[0]!;
  const place: Action = { type: 'PLACE_BELT', pieceId: blt.pieceId, fromPoint: blt.fromPoint, toPoint: blt.toPoint };
  return legal(state, place) ? place : null;
}

// ── Leverage cards ────────────────────────────────────────────────────────────

/** A rough worth of each card to this bot right now (for buying; plays are valued exactly). */
function cardWorth(ctx: Ctx, card: CardType): number {
  const { state } = ctx;
  switch (card) {
    case 'embezzlement': return worth(ctx, 'sphere');
    case 'mineInspection': return state.mineCount * worth(ctx, 'plate');
    case 'productionIncrease': return 4;
    case 'shortSale': return 5;
    case 'scoutingDrone': return wantsEnd(ctx) ? 5 : 3.5;
    case 'personalJetPack': return Math.max(1, bufferedValue(state, ctx.me) * 0.8);
    case 'rdTaxWriteOff': return ctx.p.teleportersRemaining > 0 ? 3 + teleporterCost(state.globalTeleporterCount) : 0;
    case 'netSurplusSellOff': return 2.5 * ctx.pv;
    case 'changingPriorities': return 2;
    case 'solarFlare': return 2 * ctx.pv - 1;
    case 'overstockSupplies': return wantsEnd(ctx) ? 5 : 0.5;
    case 'assetForfeiture': return 1.5;
    case 'sinkHole': return 0.5;
  }
}

function buyCard(ctx: Ctx): Action | null {
  const { state, style } = ctx;
  // Judged on what a player at the table can know: the deck and the other players' hands are
  // hidden, so the card could be any of those (analysis.ts, cardsABuyMayBring).
  const pool = cardsABuyMayBring(state, ctx.me);
  if (pool.length === 0 || ctx.thrifty) return null;
  const cost = cardCost(state.mineCount);
  if (!affordable(ctx, cost)) return null;
  // With a full hand a card is worth only what it adds over the card then discarded (#62).
  let sum = 0;
  for (const c of pool) sum += cardGain(state, ctx.me, c, card => cardWorth(ctx, card));
  const expected = sum / pool.length;
  if (expected * (0.6 + style.cardAppetite) <= cost) return null;
  return { type: 'BUY_CARD' };
}

function playCard(ctx: Ctx): Action | null {
  const { state, me, style } = ctx;
  if (state.cardsPlayedThisTurn >= 2 || ctx.p.hand.length === 0) return null;
  const acts = botMoves(state, me).filter(a => a.type === 'PLAY_CARD');
  if (acts.length === 0) return null;
  const base = claimSetWorth(ctx, new Map());
  const econBase = econ(ctx, state);
  let unfed: Set<string> | null = null;
  let best: { a: Action; v: number } | null = null;
  for (const a of acts) {
    if (a.type !== 'PLAY_CARD') continue;
    let v: number;
    switch (a.cardType) {
      case 'shortSale':
      case 'changingPriorities':
        v = claimChangeGain(ctx, a, base);
        break;
      case 'productionIncrease':
        v = piWorth(ctx, base);
        break;
      case 'scoutingDrone':
        unfed ??= myUnfedPoints(ctx);
        v = droneWorth(ctx, a, unfed);
        break;
      case 'rdTaxWriteOff': {
        const b = state.board.find(x => x.id === a.pieceId);
        v = b && a.bufferType ? teleporterWorth(ctx, b, a.bufferType, a.inputIndex) + teleporterCost(state.globalTeleporterCount) * 0.5 : -Infinity;
        break;
      }
      case 'sinkHole':
        v = sinkHoleWorth(ctx, a);
        break;
      default: {
        const s = after(state, a);
        v = s ? econ(ctx, s) - econBase : -Infinity;
        if (a.cardType === 'netSurplusSellOff' && s) v += 0.3 * (state.playerCount - 1);
      }
    }
    if (best === null || v > best.v) best = { a, v };
  }
  return best && best.v >= style.cardPlayThreshold ? best.a : null;
}

function piWorth(ctx: Ctx, base: number): number {
  // Four upgrade units this turn: the best single claim or upgrade they buy (a lower bound).
  const { state, me } = ctx;
  const floor = state.mineCount;
  let best = 0;
  for (const b of state.board) {
    if (!isBuilding(b)) continue;
    const mods = myModules(b, me);
    if (!mayAddClaim(b, me)) continue;
    if (mods.length < 3) {
      for (const m of ctx.p.controlModules) {
        if (m < floor || m - floor + 1 > 4) continue;
        best = Math.max(best, claimSetWorth(ctx, new Map([[b.id, [...mods, m]]])) - base);
      }
    }
    mods.forEach((old, i) => {
      for (const m of ctx.p.controlModules) {
        if (m <= old || m - old > 4 || m < floor) continue;
        const next = [...mods]; next[i] = m;
        best = Math.max(best, claimSetWorth(ctx, new Map([[b.id, next]])) - base);
      }
    });
  }
  return best;
}

function droneWorth(ctx: Ctx, a: Action, unfed: Set<string>): number {
  if (a.type !== 'PLAY_CARD' || a.stackIndex === undefined || a.pieceIndex === undefined || !a.coord) return -Infinity;
  // The Scouting Drone lets its player look through the stack, so the kind of piece is known.
  const piece = ctx.state.stacks[a.stackIndex].pieces[a.pieceIndex];
  if (!piece) return -Infinity;
  const want = typeWants(ctx)[piece.type];
  const spot = placementScore(ctx, piece.type, a.coord, a.rotation ?? 0, unfed);
  let v = want * 1.5 + spot;
  if (wantsEnd(ctx)) v += 3 / Math.max(1, ctx.state.stacks[a.stackIndex].pieces.length);
  return v;
}

function sinkHoleWorth(ctx: Ctx, a: Action): number {
  if (a.type !== 'PLAY_CARD' || !a.pieceId) return -Infinity;
  const b = ctx.state.board.find(x => x.id === a.pieceId);
  if (!b || !isBuilding(b)) return -Infinity;
  // The belts lying on the piece go to the bank (RULES_CHANGES.md #56): mine are lost (a belt
  // must be bought again), an opponent's loss is a small gain.
  const beltsHere = ctx.state.belts.filter(x => x.pieceId === b.id);
  const mine = beltsHere.filter(x => x.ownerId === ctx.me).length;
  const beltLoss = mine * BELT_COST - (beltsHere.length - mine) * 0.3 * BELT_COST;
  // Deny an unclaimed Tesseract Factory that sits fed next to an opponent's output.
  if (b.type !== 'tesseractFact') return -beltLoss;
  let s = 0.5 - beltLoss;
  for (const pos of pointsWithRole(b, 'input_buffer')) {
    const f = feedAt(ctx.state, b, pos, ctx.me);
    if (f && f.material !== 'ore') {
      const src = ctx.state.board.find(x => x.id === f.fromPieceId);
      if (src && src.claims.length > 0 && !owns(src, ctx.me)) s += 2;
    }
  }
  return s;
}

// ── Leverage cards from the position (cardValuation 'position') ──────────────
//
// One valuation for every card decision: what a card is worth to the bot in this position, in the
// unit of econ (resource points with the plan's premiums). `now` is what its best play does now (the
// exact change of the bot's economy where econ sees it, and the effect econ is blind to: a claim, a
// teleporter, a factory freed to run again, a rival's loss), `hold` what keeping it for a later turn
// is worth, judged from simple facts of the position. The card's worth is the larger of the two;
// it is played when playing now is worth more than keeping it. Every value is computed at most once
// per decision.

interface CardView { readonly now: number; readonly hold: number }

/** Cards whose effect does not wait for what the roll produces: played before the roll. */
const BEFORE_THE_ROLL: ReadonlySet<CardType> = new Set<CardType>([
  'productionIncrease', 'changingPriorities', 'netSurplusSellOff', 'embezzlement', 'sinkHole', 'rdTaxWriteOff',
]);

/** The worth of a card kind to the bot now: the larger of playing it now and keeping it. */
function cardValue(ctx: Ctx, card: CardType): number {
  const v = cardView(ctx, card);
  return Math.max(v.now, v.hold);
}

/**
 * A loss to rival `o` against a gain of mine: a share per opponent (as buyMine divides the dice
 * shift among them), more the closer they are to the Tesseracts to win.
 */
function rivalWeight(ctx: Ctx, o: PlayerId): number {
  const t = Math.min(3, tessNearness(ctx.state, o));
  return (0.5 + 0.25 * t) / Math.max(1, ctx.state.playerCount - 1);
}

function cardView(ctx: Ctx, card: CardType): CardView {
  let v = ctx.cards.get(card);
  if (!v) v = remember(ctx, card, computeCardView(ctx, card));
  return v;
}

function remember(ctx: Ctx, card: CardType, v: CardView): CardView {
  // A card still in the hand when the game ends is worth nothing: near the end, keeping one is
  // worth half as much (the board about to run out, or a player one Tesseract from the win).
  const kept = endNear(ctx) ? { now: v.now, hold: 0.5 * v.hold } : v;
  ctx.cards.set(card, kept);
  return kept;
}

/** Short Sale, Changing Priorities and Sink Hole from the gain of their best play. */
function claimCardView(ctx: Ctx, card: 'shortSale' | 'changingPriorities' | 'sinkHole', best: number): CardView {
  if (card === 'sinkHole') return { now: best, hold: 0.5 * best + 0.3 };
  if (card === 'shortSale') return { now: best, hold: 0.7 * best + (best < 1 && buildingsLeftInStacks(ctx.state) ? 2 : 0) };
  return { now: best, hold: 0.6 * best + (myBuildings(ctx.state, ctx.me).length >= 2 ? 0.5 : 0) };
}

function endNear(ctx: Ctx): boolean {
  if (ctx.horizon <= 2) return true;
  return ctx.state.players.some(o => tesseractCount(ctx.state, o.id) >= tesseractsToWin(ctx.state.playerCount) - 1);
}

function computeCardView(ctx: Ctx, card: CardType): CardView {
  const { state, me, p } = ctx;
  const same = (x: number): CardView => ({ now: x, hold: x });
  switch (card) {
    // Played as soon as drawn (only a purchase or the free card brings them): their effect.
    case 'mineInspection': return same(cappedAmount(p.inventory, 'plate', state.mineCount) * worth(ctx, 'plate'));
    case 'solarFlare': {
      let v = powerWorth(ctx, Math.min(POWER_TOKEN_CAP, p.powerTokens + 2)) - powerWorth(ctx, p.powerTokens);
      for (const o of state.players) {
        if (o.id !== me) v -= (Math.min(POWER_TOKEN_CAP, o.powerTokens + 2) - o.powerTokens) * ctx.style.powerValue * rivalWeight(ctx, o.id);
      }
      return same(v);
    }
    case 'overstockSupplies': return same(wantsEnd(ctx) ? 5 : 0.5);
    // A Sphere: as good later as now, so it is played unless the inventory is full of them.
    case 'embezzlement': {
      const now = p.inventory.sphere < INVENTORY_CAP ? worth(ctx, 'sphere') : 0;
      return { now, hold: 0.8 * (MATERIAL_VALUES.sphere + Math.max(0, ctx.need.sphere)) };
    }
    // A claim for free with the lowest module: worth what the best building claimed adds; while
    // nothing worth claiming is open, a building still to come may be.
    case 'shortSale': {
      const low = lowestFreeModule(ctx);
      if (low === undefined) return same(0);
      const base = claimBase(ctx);
      let best = 0;
      for (const b of state.board) {
        if (!isBuilding(b) || !mayAddClaim(b, me) || b.claims.length >= MAX_CLAIMS_PER_BUILDING) continue;
        best = Math.max(best, claimChangeGain(ctx, { type: 'PLAY_CARD', cardType: 'shortSale', pieceId: b.id }, base));
      }
      return claimCardView(ctx, card, best);
    }
    case 'changingPriorities': return claimCardView(ctx, card, bestPriorityMove(ctx));
    case 'productionIncrease': {
      const best = piWorth(ctx, claimBase(ctx));
      return { now: best, hold: 0.75 * best + 0.5 };
    }
    case 'scoutingDrone': {
      // Cheap estimate from the kinds left in the open stacks; a play is judged exactly (droneWorth).
      const want = typeWants(ctx);
      // Nothing comes from under a Mine still waiting to be placed (#70), but that Mine is on the
      // board by the bot's next turn: such a stack counts for keeping the card, not for playing it now.
      let now = 0, later = 0;
      for (const [i, st] of state.stacks.entries()) {
        if (!st.available) continue;
        const covered = coveredByWaitingMine(state, i);
        for (const pc of st.pieces) {
          later = Math.max(later, want[pc.type]);
          if (!covered) now = Math.max(now, want[pc.type]);
        }
      }
      const v = (best: number): number => best * 2 + (wantsEnd(ctx) ? 1.5 : 0);
      return { now: v(now), hold: 0.8 * v(later) };
    }
    case 'rdTaxWriteOff': {
      if (p.teleportersRemaining <= 0) return same(0);
      let best = 0;
      for (const b of myBuildings(state, me)) {
        for (const i of freeTeleporterSlots(b.input)) best = Math.max(best, teleporterWorth(ctx, b, 'input', i));
        if (freeTeleporterSlots(b.output).length > 0) best = Math.max(best, teleporterWorth(ctx, b, 'output'));
      }
      const v = best + 0.5 * teleporterCost(state.globalTeleporterCount);
      return { now: v, hold: 0.85 * v };
    }
    case 'netSurplusSellOff': {
      const now = sellOffWorth(ctx, p.powerTokens);
      // Kept, it is worth what it brings once the bot has spent a few tokens.
      return { now, hold: 0.6 * sellOffWorth(ctx, Math.max(0, p.powerTokens - 2)) };
    }
    // Material builds up in output buffers between turns: kept, they are worth what the next
    // turn is expected to bring.
    case 'personalJetPack': return { now: jetPackWorth(ctx, false), hold: 0.7 * jetPackWorth(ctx, true) };
    case 'assetForfeiture': return { now: forfeitureWorth(ctx, false), hold: 0.7 * forfeitureWorth(ctx, true) };
    case 'sinkHole': {
      let best = 0;
      for (const b of state.board) if (b.type !== 'mine' && b.claims.length === 0) best = Math.max(best, sinkGain(ctx, b));
      return claimCardView(ctx, card, best);
    }
  }
}

function lowestFreeModule(ctx: Ctx): number | undefined {
  let low: number | undefined;
  for (const m of ctx.p.controlModules) if (m >= ctx.state.mineCount && (low === undefined || m < low)) low = m;
  return low;
}

function buildingsLeftInStacks(state: GameState): boolean {
  return state.stacks.some(s => s.pieces.some(pc => pc.type !== 'blank'));
}

/** The best gain of moving one of my Control Modules to another building (Changing Priorities). */
function bestPriorityMove(ctx: Ctx): number {
  const { state, me } = ctx;
  const base = claimBase(ctx);
  const targets = state.board.filter(t => isBuilding(t) && mayAddClaim(t, me) && t.claims.length < MAX_CLAIMS_PER_BUILDING);
  let best = 0;
  for (const from of myBuildings(state, me)) {
    if (leavesMeepleUnowned(state, me, from.id)) continue;
    for (const c of from.claims) {
      if (c.ownerId !== me || c.controlModule < state.mineCount) continue;
      for (const to of targets) {
        if (to.id === from.id) continue;
        const a: Action = { type: 'PLAY_CARD', cardType: 'changingPriorities', pieceId: from.id, toPieceId: to.id, controlModule: c.controlModule };
        best = Math.max(best, claimChangeGain(ctx, a, base));
      }
    }
  }
  return best;
}

/** Net Surplus Sell Off holding `mine` tokens: the tokens taken (clockwise, up to the cap) and the rivals' loss. */
function sellOffWorth(ctx: Ctx, mine: number): number {
  const { state, me } = ctx;
  const order = state.turnOrder;
  const at = order.indexOf(me);
  let cur = mine;
  let loss = 0;
  for (let i = 1; i < order.length && cur < POWER_TOKEN_CAP; i++) {
    const o = order[(at + i) % order.length]!;
    const give = Math.min(3, state.players[o]!.powerTokens, POWER_TOKEN_CAP - cur);
    cur += give;
    loss += give * ctx.style.powerValue * rivalWeight(ctx, o);
  }
  return powerWorth(ctx, cur) - powerWorth(ctx, mine) + loss;
}

/**
 * Personal Jet Pack: the material in my factories' output buffers comes into the inventory (econ
 * counts it a quarter more there), and a factory whose full output blocked its next run can run
 * again before my meeple would come. `expected`: with the buffers as the next turn is likely to
 * find them (an empty one fills at the rate its factory runs; one carried away never holds any).
 */
function jetPackWorth(ctx: Ctx, expected: boolean): number {
  const { state, me } = ctx;
  const inv = { ...ctx.p.inventory };
  let v = 0;
  for (const b of state.board) {
    if (b.type === 'mine' || b.type === 'blank' || b.type === 'powerPlant' || !b.output || !owns(b, me)) continue;
    const product = PRODUCT[b.type];
    const held = b.output.slots[0] ?? null;
    if (!product || (!held && !expected)) continue;
    const m = held ?? product;
    if (inv[m] >= INVENTORY_CAP) continue;
    const runs = runsOf(ctx, state, myModules(b, me));
    const fed = 0.35 + 0.65 * fedOf(ctx, state, b);
    let chance = 1;
    if (!held) {
      if (teleporterOn(b.output) === me) continue;
      chance = Math.min(1, runs * fed);
    }
    if (chance <= 0) continue;
    inv[m]++;
    v += chance * (0.25 * worth(ctx, m) + Math.min(1, runs) * runWorth(b.type, ctx.pv) * fed * 0.6);
  }
  return v;
}

/**
 * Asset Forfeiture: every Plate in every output buffer, mine up to the limit; the rivals lose
 * theirs. `expected`: as the next turn is likely to find them (each claimed Plate Factory whose
 * output is not carried away by a teleporter fills at the rate it runs).
 */
function forfeitureWorth(ctx: Ctx, expected: boolean): number {
  const { state, me } = ctx;
  let total = 0;
  let mine = 0;
  let loss = 0;
  for (const b of state.board) {
    if (!b.output) continue;
    let plates = 0;
    for (const x of b.output.slots) if (x === 'plate') plates++;
    if (plates === 0 && expected && b.type === 'plateFact' && b.claims.length > 0 && teleporterOn(b.output) === null && b.output.slots[0] === null) {
      plates = Math.min(1, runsPerRound(state, myModules(b, b.claims[0]!.ownerId), ctx.fw) * 0.6);
    }
    if (plates === 0) continue;
    total += plates;
    if (owns(b, me)) mine += plates;
    else if (b.claims.length > 0) loss += plates * 0.75 * MATERIAL_VALUES.plate * rivalWeight(ctx, b.claims[0]!.ownerId);
  }
  const taken = Math.min(total, Math.max(0, INVENTORY_CAP - ctx.p.inventory.plate));
  return taken * worth(ctx, 'plate') - mine * 0.75 * worth(ctx, 'plate') + loss;
}

/**
 * Sink Hole on unclaimed piece `b`: the belts on it go to the bank and the routes over it are cut
 * (a rival's loss counts at rivalWeight, mine fully), and an unclaimed building is gone for whoever
 * it would feed.
 */
function sinkGain(ctx: Ctx, b: BoardPiece): number {
  const { state, me } = ctx;
  let v = 0;
  const beltsHere = state.belts.filter(x => x.pieceId === b.id);
  if (beltsHere.length > 0) {
    const owners = new Set<PlayerId>();
    for (const x of beltsHere) {
      owners.add(x.ownerId);
      v += x.ownerId === me ? -BELT_COST : BELT_COST * rivalWeight(ctx, x.ownerId);
    }
    const cut: GameState = {
      ...state,
      board: state.board.filter(x => x.id !== b.id),
      belts: state.belts.filter(x => x.pieceId !== b.id),
    };
    const turns = Math.min(ctx.horizon, 4);
    for (const t of state.board) {
      if (!isBuilding(t) || t.claims.length === 0 || hexDistance(t.coord, b.coord) > 6) continue;
      const o = t.claims[0]!.ownerId;
      if (!owners.has(o)) continue;
      const drop = fedFraction(state, t, o) - fedFraction(cut, t, o);
      if (drop <= 0) continue;
      const lossPerRound = drop * 0.65 * runsPerRound(state, myModules(t, o), ctx.fw) * runWorth(t.type, ctx.style.powerValue);
      v += o === me ? -lossPerRound * turns : lossPerRound * turns * rivalWeight(ctx, o);
    }
  }
  if (isBuilding(b)) {
    for (const o of state.players) {
      const f = fedFraction(state, b, o.id);
      if (f < 0.5) continue;
      const w = runWorth(b.type, ctx.style.powerValue) * f * 0.6;
      v += o.id === me ? -w : w * rivalWeight(ctx, o.id);
    }
  }
  return v;
}

/** What one listed card play does now (the exact gain the bot uses to choose among plays). */
function playGain(ctx: Ctx, a: Action, unfed: () => Set<string>): number {
  if (a.type !== 'PLAY_CARD') return -Infinity;
  switch (a.cardType) {
    case 'shortSale':
    case 'changingPriorities':
      return claimChangeGain(ctx, a, claimBase(ctx));
    case 'scoutingDrone':
      return droneWorth(ctx, a, unfed());
    case 'rdTaxWriteOff': {
      const b = ctx.state.board.find(x => x.id === a.pieceId);
      return b && a.bufferType ? teleporterWorth(ctx, b, a.bufferType, a.inputIndex) + teleporterCost(ctx.state.globalTeleporterCount) * 0.5 : -Infinity;
    }
    case 'sinkHole': {
      const b = ctx.state.board.find(x => x.id === a.pieceId);
      return b ? sinkGain(ctx, b) : -Infinity;
    }
    // One play each, no target: the card's own value now.
    default:
      return cardView(ctx, a.cardType).now;
  }
}

/**
 * The card play worth making now, if any (only kinds in `only` when given). A card is played when
 * what it does now is worth more than keeping it. With a full hand and a free card coming at the
 * round end (#63), the card the bot values least would be thrown away there: keeping any card is
 * then worth that much less, so a marginal card is played rather than lost.
 */
function playCardPosition(ctx: Ctx, only?: ReadonlySet<CardType>): Action | null {
  const { state, me, style } = ctx;
  if (state.cardsPlayedThisTurn >= MAX_CARDS_PLAYED_PER_TURN || ctx.p.hand.length === 0) return null;
  if (only && !ctx.p.hand.some(c => only.has(c))) return null;
  const acts = botMoves(state, me).filter(a => a.type === 'PLAY_CARD' && (!only || only.has(a.cardType)));
  if (acts.length === 0) return null;
  let pressure = 0;
  if (ROUND_END_CARD.enabled && ctx.p.hand.length >= LEVERAGE_HAND.limit) {
    pressure = Infinity;
    for (const c of ctx.p.hand) pressure = Math.min(pressure, cardValue(ctx, c));
    pressure = Math.max(0, pressure);
  }
  const floor = pressure > 0 ? 0.25 : style.cardPlayThreshold;
  let unfed: Set<string> | null = null;
  const lazyUnfed = (): Set<string> => (unfed ??= myUnfedPoints(ctx));
  // The gain of every listed play; the best Short Sale, Changing Priorities and Sink Hole plays are
  // also the "now" of those cards (computed once, speed only).
  const gains = acts.map(a => playGain(ctx, a, lazyUnfed));
  for (const card of ['shortSale', 'changingPriorities', 'sinkHole'] as const) {
    if (ctx.cards.has(card)) continue;
    let top = -Infinity;
    acts.forEach((a, i) => { if (a.type === 'PLAY_CARD' && a.cardType === card) top = Math.max(top, gains[i]!); });
    if (top > -Infinity) remember(ctx, card, claimCardView(ctx, card, Math.max(0, top)));
  }
  let best: { a: Action; edge: number } | null = null;
  for (let i = 0; i < acts.length; i++) {
    const a = acts[i]!;
    if (a.type !== 'PLAY_CARD') continue;
    const gain = gains[i]!;
    if (!(gain >= floor)) continue;
    const keep = Math.max(0, cardView(ctx, a.cardType).hold - pressure);
    const edge = gain - keep;
    if (edge <= 0) continue;
    if (best === null || edge > best.edge) best = { a, edge };
  }
  return best?.a ?? null;
}

/**
 * Buy a card when the expected worth of the card drawn (over the cards a purchase may bring, as a
 * player at the table can know them) is well above what the price takes from the inventory. A card
 * kept is still in the hand when the free card comes (#63): when that would take the hand over the
 * limit, a card counts only for what it adds over the least valued card.
 */
function buyCardPosition(ctx: Ctx): Action | null {
  const { state, me, style } = ctx;
  const pool = cardsABuyMayBring(state, me);
  if (pool.length === 0 || ctx.thrifty) return null;
  const cost = cardCost(state.mineCount);
  if (!affordable(ctx, cost)) return null;
  const left = payMaterials(ctx.p.inventory, cost);
  if (!left) return null;
  let paid = 0;
  for (const m of MATS) paid += (ctx.p.inventory[m] - left[m]) * worth(ctx, m);
  const hand = ctx.p.hand;
  const coming = ROUND_END_CARD.enabled ? 1 : 0;
  const full = hand.length + 1 + coming > LEVERAGE_HAND.limit;
  let least = Infinity;
  if (full) for (const c of hand) least = Math.min(least, cardValue(ctx, c));
  if (!Number.isFinite(least)) least = 0;
  let sum = 0;
  for (const c of pool) {
    const v = cardValue(ctx, c);
    sum += PLAY_ON_DRAW_CARDS.has(c) || !full ? v : Math.max(0, v - least);
  }
  const expected = sum / pool.length;
  if (expected * (0.6 + style.cardAppetite) <= Math.max(paid, 0.5 * cost)) return null;
  return { type: 'BUY_CARD' };
}

// ── The same card valuation for the play-style bots (styles/styleBot.ts) ──────

/** A style's priorities on top of the Hard Bot's, judged with the card valuation from the position. */
const styleConfigs = new WeakMap<BaseStyle, Style>();

/**
 * The card decisions of this procedure for a play-style bot: its own priorities (Power Token worth,
 * bonus weights, card appetite and play threshold, ...) on top of the Hard Bot's, with the card
 * valuation from the position. `value` is a card's worth (discard, Ore choice, statistics); `play`
 * the card play worth making now, if any; `buy` a purchase, if one is worth it.
 */
export function cardSenseFor(state: GameState, me: PlayerId, base: BaseStyle): { value: (c: CardType) => number; play: () => Action | null; buy: () => Action | null } {
  let style = styleConfigs.get(base);
  if (!style) {
    style = { ...SMART_STYLE, ...base, cardValuation: 'position' };
    styleConfigs.set(base, style);
  }
  const ctx = makeCtx(state, me, style);
  return { value: c => cardValue(ctx, c), play: () => playCardPosition(ctx), buy: () => buyCardPosition(ctx) };
}
