// The play controller: turns "what the rules allow right now" (legalActions) into "what the
// player can touch, and what each touch does". Pure logic — no DOM, no Three.js. The table and
// the HTML interface render `view` and forward taps here; every action this sends comes from
// legalActions for the current state (the dice roll excepted, which the host fills in).

import type {
  Action,
  ClaimBuildingAction,
  LoadBuildingInputAction,
  PlaceMeepleAction,
  PlayCardAction,
  UpgradeBuildingAction,
} from '../engine/actions';
import type { BoardPiece, CardType, GameState, HexCoord, Material, PieceType, Player, PlayerId } from '../engine/state';
import { playersOverHandLimit } from '../engine/rules/handLimit';
import { BELT_COST, CONTROL_MODULE_MAX, INVENTORY_CAP, LEVERAGE_HAND, MAX_CARDS_PLAYED_PER_TURN, MINE_COSTS, POWER_TOKEN_CAP, cardCost, pieceTemplate, teleporterCost, tesseractsToWin } from '../engine/config';
import { applyAction } from '../engine/reducer';
import { cappedAmount, mineSlotReward } from '../engine/rules/mineRewards';
import { claimBudget } from '../engine/rules/roundEndUpgrades';
import { coveredByWaitingMine, mineBeforeOverstock, piecesExhausted, revealedStack as revealedStackOf } from '../engine/rules/pieces';
import { cardsLeftToDraw } from '../engine/rules/cards';
import { freeCardComing, oreChoiceFor, oreInsteadAmount } from '../engine/rules/cardDeal';
import { sameMove } from '../engine/actions';
import { moduleBelowFloor } from '../engine/rules/modules';
import { beltLaidThisTurn } from '../engine/rules/flow';
import { hasTeleporter, teleportersOf } from '../engine/rules/teleporters';
import { lossIfModuleLeaves } from '../engine/rules/ownership';
import type { RoutePoint } from '../engine/routing';
import { refusalText } from '../app/gameText';
import { waitingMineLabel } from '../session/mineDrop';
import { drawnTiers, placement, planningState as planningStateOf, planRoute, reachableEnds, refusalNow, remaining, routeEnds, stillPossible, tiers, type RouteSeg, type Seg } from './route';
import type { Ghost, Target } from '../table/types';
import type { Item, PlayView, Prompt, Selection, SupplyView, TrayEntry } from './types';
import {
  EXCHANGE_GETS, MATERIALS, actionKey, activeId, canSupply, collectable, exchangeOutcome, factoryRunCost, inputWaitsForFeed, inventoryValue, isBuilding,
  legalFor, neededSets, nextMinePrice, paymentWithChange, pieceById, runBlock, runPreview, teleporterSpotFree,
} from './info';
import {
  CARD_NAME, CARD_TEXT, MATERIAL_NAME, W, amountOf, materialList, pieceName, playerName, selectionLabel, supplyWords,
} from './words';
import { cardDealFacts, claimWaitingFor, roundEndFacts, roundEndNotes, tesseractWaitText, waitingLine, waitingMoves } from './roundEnd';
import { skippedNote, skippedOn, skippedUpgrades } from './skipped';
import { ABOUT_ITEM, aboutLabel } from './about';
import { collectAfterRun, tileSymbols, type TileSymbol } from './tileSymbols';
import { autoStepOf } from './autoStep';
import { finishQuestion } from './finishQuestion';
import { loadQuestion, needlessOreLoad } from './needlessLoad';

// ── Modes (what is "picked up") ───────────────────────────────────────────────

type PlaceSrc =
  | { kind: 'stack'; stack: 0 | 1 | 2 }
  | { kind: 'mine' }
  | { kind: 'buyMine' }
  | { kind: 'overstock' }
  | { kind: 'drone'; stack: 0 | 1 | 2; index: number };

type UpSrc = 'pi' | 'endOfRound' | 'mineCredit';
type ClaimSrc = 'pi' | 'free';
type Buf = 'input' | 'output';

type Mode =
  | { k: 'idle' }
  | { k: 'setupClaim'; pieceId: string }
  | { k: 'place'; src: PlaceSrc; coord: HexCoord | null; rotation: number; auto: boolean }
  | { k: 'menu'; pieceId: string }
  | { k: 'opMenu'; pieceId: string }
  | { k: 'claim'; src: ClaimSrc; pieceId: string }
  | { k: 'upgradeOld'; src: UpSrc; pieceId: string }
  | { k: 'upgrade'; src: UpSrc; pieceId: string; old: number }
  | { k: 'belt'; start: RoutePoint | null }
  /** A planned belt route is shown (the plan itself is kept in `plan`). */
  | { k: 'route' }
  /** Remove a belt: my removable belts are lit; one may be selected for removal. */
  | { k: 'removeBelt'; beltId: string | null }
  | { k: 'teleporter'; pick: TpSpot | null; whichOn: string | null }
  | { k: 'exchange' }
  /** One material pressed in my inventory: break it down, awaiting confirmation. */
  | { k: 'exchangeOne'; give: Material }
  | { k: 'card'; card: CardType; a: string | null; b: string | null; module: number | null; spot: TpSpot | null; whichOn: string | null }
  | { k: 'drone' }
  | { k: 'meeple'; pieceId: string; slot: 0 | 1 | null }
  | { k: 'pi' }
  /**
   * Finish pressed at a round end while the free claim waits (taken together, #61) or with free
   * upgrades left that could be used now: asked once. `take`: the Done pressed (the card or the Ore, #68).
   */
  | { k: 'finishAsk'; take?: Action }
  /** "Load 1 Ore" chosen for an input a Mine fills by itself (needlessLoad.ts): asked once. */
  | { k: 'loadAsk'; load: LoadBuildingInputAction }
  /** "Run and collect" on the meeple's building with several ways to run it: which supply first. */
  | { k: 'runCollect'; pieceId: string }
  /** My hand is over the limit (#62): the card chosen to discard, awaiting its Discard button. */
  | { k: 'discard'; card: CardType | null };

/** What is picked up now, as the tutorial reads it (PlayController.gesture). */
export type PlayGesture = Mode;

/** Where a teleporter may go: one input of a building (`input` = its index, #55) or its output (`input` null). */
export interface TpSpot { readonly pieceId: string; readonly buffer: Buf; readonly input: number | null }

const IDLE: Mode = { k: 'idle' };

/** Routes to hovered end points, by state, then `player|start|end` (PlayController.hoverRouteFor). */
const hoverRoutes = new WeakMap<GameState, Map<string, RouteSeg[] | null>>();

/** Modes of a Leverage card being played or a Production Increase being spent: any step of my own turn. */
function isExtraMode(m: Mode): boolean {
  return m.k === 'card' || m.k === 'drone' || m.k === 'pi' || m.k === 'menu' || m.k === 'claim'
    || m.k === 'upgradeOld' || m.k === 'upgrade' || (m.k === 'place' && m.src.kind === 'drone');
}

/** Actions-step modes in which a tap on the Leverage deck buys a card (nothing waits for a particular pick). */
const DECK_MODES: ReadonlySet<Mode['k']> = new Set<Mode['k']>(['idle', 'menu', 'belt', 'route', 'removeBelt', 'exchange', 'pi']);

/** Rotation order for the rotate button: single tiles turn 0→5; a mine's second hex walks clockwise. */
const TILE_ROT_ORDER = [0, 1, 2, 3, 4, 5] as const;
const MINE_ROT_ORDER = [0, 2, 5, 1, 3, 4] as const;

const NO_TARGET_CARDS: ReadonlySet<CardType> = new Set<CardType>([
  'embezzlement', 'netSurplusSellOff', 'productionIncrease', 'personalJetPack', 'assetForfeiture',
]);

// ── Small helpers ─────────────────────────────────────────────────────────────

type Of<T extends Action['type']> = Extract<Action, { type: T }>;

function ofType<T extends Action['type']>(legal: readonly Action[], t: T): Of<T>[] {
  return legal.filter((a): a is Of<T> => a.type === t);
}

/** The spot a listed teleporter move names: an input (the first when none is named) or the output. */
function tpSpotOf(pieceId: string, buffer: Buf, inputIndex: number | undefined): TpSpot {
  return { pieceId, buffer, input: buffer === 'input' ? inputIndex ?? 0 : null };
}
const sameSpot = (x: TpSpot, y: TpSpot): boolean => x.pieceId === y.pieceId && x.buffer === y.buffer && x.input === y.input;
/** The table target of a spot: that one input (its stub, material and teleporter), or the output. */
function spotTarget(s: TpSpot): Target {
  return s.input === null ? { kind: 'buffer', pieceId: s.pieceId, buffer: s.buffer } : { kind: 'buffer', pieceId: s.pieceId, buffer: s.buffer, slot: s.input };
}
/** "the output", "the input", "input 2". */
function spotWords(piece: BoardPiece, s: TpSpot): string {
  return W.spotName(s.buffer, s.input, piece.input?.slots.length ?? 0);
}
/** The spot is one of several inputs: say what a teleporter there does to the others. */
const severalInputs = (piece: BoardPiece, s: TpSpot): boolean => s.buffer === 'input' && (piece.input?.slots.length ?? 0) > 1;
/** What lies in input `i` of the building, in rulebook words, or null when it is empty. */
function holds(piece: BoardPiece, i: number): string | null {
  const m = piece.input?.slots[i] ?? null;
  return m ? MATERIAL_NAME[m] : null;
}

export function targetKey(t: Target): string {
  switch (t.kind) {
    case 'cell': return `cell:${t.q},${t.r}`;
    case 'piece': return `piece:${t.pieceId}`;
    case 'point': return `point:${t.pieceId}:${t.point}`;
    case 'buffer': return `buffer:${t.pieceId}:${t.buffer}${t.slot === undefined ? '' : `:${t.slot}`}`;
    case 'mineSlot': return `mineSlot:${t.pieceId}:${t.slot}`;
    case 'belt': return `belt:${t.beltId}`;
    case 'stack': return `stack:${t.index}`;
    case 'deck': return 'deck';
    case 'discard': return 'discard';
  }
}

const sameCoord = (a: HexCoord, b: HexCoord): boolean => a.q === b.q && a.r === b.r;

function claimSrc(a: ClaimBuildingAction): ClaimSrc | null {
  if (a.fromProductionIncrease) return 'pi';
  if (a.fromFreeClaim) return 'free';
  return null;
}

function upSrc(a: UpgradeBuildingAction): UpSrc | null {
  if (a.fromProductionIncrease) return 'pi';
  if (a.fromMineCredit) return 'mineCredit';
  if (a.freeCredits !== undefined) return 'endOfRound';
  return null;
}

type PlaceLike = Of<'PLACE_PIECE'> | Of<'PLACE_MINE'> | Of<'BUY_MINE'> | Of<'PLACE_OVERSTOCK_PIECE'> | PlayCardAction;

function coordOf(a: PlaceLike): HexCoord | null {
  return a.coord ?? null;
}

// ── View builder ──────────────────────────────────────────────────────────────

class Builder {
  readonly view: PlayView;
  readonly taps = new Map<string, () => void>();
  readonly fns = new Map<string, () => void>();
  readonly reasons = new Map<string, string>();
  onPrimary: (() => void) | null = null;
  onConfirm: (() => void) | null = null;
  onRotate: ((steps: number) => void) | null = null;

  constructor(view: PlayView) { this.view = view; }

  lit(t: Target, fn: () => void): void {
    const k = targetKey(t);
    if (!this.taps.has(k)) this.view.targets.push(t);
    this.taps.set(k, fn);
  }

  /** A tap that does something without the target glowing (another choice beside the selected one). */
  quiet(t: Target, fn: () => void): void {
    const k = targetKey(t);
    if (!this.taps.has(k)) (this.view.quietTargets ??= []).push(t);
    this.taps.set(k, fn);
  }

  clearTargets(): void {
    this.view.targets = [];
    delete this.view.quietTargets;
    this.taps.clear();
  }

  item(it: Item, fn?: () => void): Item {
    if (it.enabled && fn) this.fns.set(it.id, fn);
    else if (it.reason) this.reasons.set(it.id, it.reason);
    return it;
  }
}

function emptyView(): PlayView {
  return {
    step: 'waiting', stepIndex: null, myTurn: false, activePlayer: null, instruction: '', notes: [],
    primary: null, targets: [], ghost: null, confirmBar: null, selection: null, menu: null,
    tray: [], bank: [], inventory: [], totalValue: null, hand: [], prompts: [], choices: null, route: null, beltStart: null, hoverRoute: null,
    meeplePick: null, hint: null,
  };
}

// ── Controller ────────────────────────────────────────────────────────────────

export interface PlayControllerOptions {
  /** Hands an action to the session layer (which sends it to the host). */
  send: (action: Action) => void;
  /** Display name of a seat, for "Red is placing a piece". Default "Player N". */
  names?: (id: PlayerId) => string;
  /** Show the information card of a part (the menu's last entry, "About the …"; src/play/about.ts). Never a move. */
  about?: (target: Target) => void;
}

export class PlayController {
  private game: GameState | null = null;
  private me: PlayerId | null = null;
  private mode: Mode = IDLE;
  private piActive = false;
  private queue: Action[] = [];
  private queueSent: Action | null = null;
  private hintText: string | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly sendFn: (action: Action) => void;
  private readonly aboutFn: ((target: Target) => void) | null;
  private readonly nameOf: (id: PlayerId) => string;
  private current: Builder = new Builder(emptyView());
  /**
   * The belt route planned last, kept on this device for the rest of the page's life (not saved,
   * not sent): its unlaid part is offered again when "Lay a belt" is opened on a later turn.
   */
  private plan: Seg[] | null = null;
  /**
   * The ids of the belts on the board when `plan` was made. A belt of the plan is "this route's"
   * only if it was not already there, so taking back a route never picks up an earlier route.
   */
  private planBase: ReadonlySet<string> = new Set();
  /** The piece being taken back to be placed again (#69), and where it was: it is first shown there. */
  private replacing: { pieceId: string; coord: HexCoord; rotation: number } | null = null;
  /** The lit target under the mouse or pen (hover), or null. */
  private hovered: Target | null = null;

  constructor(opts: PlayControllerOptions) {
    this.sendFn = opts.send;
    this.aboutFn = opts.about ?? null;
    this.nameOf = opts.names ?? ((id: PlayerId): string => playerName(id));
    this.render(false);
  }

  get view(): PlayView { return this.current.view; }

  /**
   * Which step of a gesture the player is in (read-only): what is picked up and chosen so far. The
   * tutorial's marks (src/advice/marks.ts) read it to point at the next thing to tap.
   */
  get gesture(): Readonly<PlayGesture> { return this.mode; }

  /**
   * Belt moves the player has already chosen (a route being laid, bought for or taken back) are
   * still being sent one by one. Read-only: the tutorial holds its next belt tip back meanwhile.
   */
  get layingBelts(): boolean {
    return [...this.queue, ...(this.queueSent ? [this.queueSent] : [])]
      .some(a => a.type === 'PLACE_BELT' || a.type === 'BUY_BELT' || a.type === 'REMOVE_BELT');
  }

  /**
   * The player is laying a belt: choosing where it starts or ends, or a planned route is shown
   * (read-only). The game screen then opens no information card and snaps taps to the lit points.
   */
  get beltMode(): boolean {
    const k = this.mode.k;
    return (k === 'belt' || k === 'route') && this.current.view.selection?.kind === 'belt';
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** A new state arrived (or my seat changed). Recompute; keep the selection only if it is still possible. */
  update(game: GameState | null, me: PlayerId | null): void {
    const prev = this.game;
    const seatChanged = me !== this.me;
    this.game = game;
    this.me = me;
    this.hintText = null;
    if (seatChanged || !game || me === null || game.gameOver) {
      this.mode = IDLE; this.queue = []; this.queueSent = null; this.piActive = false; this.replacing = null;
      // A planned route belongs to the seat (and game) that planned it: never offered to another.
      this.dropPlan();
    } else {
      if (this.piActive && (game.productionIncreaseBudget <= 0 || !this.piActions(game, me).length)) {
        this.piActive = false;
        if (this.mode.k === 'pi') this.mode = IDLE;
      }
      if (prev !== game) this.pumpQueue(prev);
    }
    this.render(true);
  }

  /** The host refused the last move: drop any selection and route in progress, and say why. */
  refused(message: string): void {
    this.queue = []; this.queueSent = null;
    this.replacing = null;
    this.mode = IDLE;
    this.render(false);
    this.hintText = message;
    this.current.view.hint = message;
    this.notify();
  }

  tap(target: Target): void {
    // The discard pile is only looked at (the game screen shows the cards played): never a move,
    // and what the player was doing stays as it was.
    if (target.kind === 'discard') return;
    const fn = this.tapFn(target);
    if (fn) { this.hintText = null; fn(); this.render(false); return; }
    // Step 4: a tap anywhere but a glowing spot puts back the spot chosen so far, so Confirm is
    // only ever offered for the spot the player pressed last.
    if (this.mode.k === 'meeple') {
      this.mode = IDLE;
      this.hintText = W.meepleOffTarget;
      this.render(false);
      return;
    }
    this.hintText = this.whyNot(target);
    this.render(false);
  }

  /** What a tap on `target` does now: its own, its buffer's or its piece's lit action, if any. */
  private tapFn(target: Target): (() => void) | undefined {
    return this.current.taps.get(targetKey(target))
      // One input of a buffer (#55) stands for its whole buffer where only the buffer is lit.
      ?? (target.kind === 'buffer' && target.slot !== undefined
        ? this.current.taps.get(targetKey({ kind: 'buffer', pieceId: target.pieceId, buffer: target.buffer }))
        : undefined)
      ?? (target.kind === 'buffer' || target.kind === 'point' || target.kind === 'mineSlot'
        ? this.current.taps.get(targetKey({ kind: 'piece', pieceId: target.pieceId }))
        : undefined);
  }

  /** Whether a tap on `target` would do something now (information cards open only where it would not). */
  acts(target: Target): boolean {
    return target.kind !== 'discard' && this.tapFn(target) !== undefined;
  }

  /** Why a tap on `target` does nothing now (the notice `tap` would give), without changing anything. */
  reason(target: Target): string | null {
    if (target.kind === 'discard') return null;
    if (this.mode.k === 'meeple') return W.meepleOffTarget;
    return this.whyNot(target);
  }

  /**
   * A tap that hit nothing on the table (past the table's edge): closes a building menu and puts
   * back a meeple spot awaiting confirmation; anything else stays as it is.
   */
  tapNothing(): void {
    if (this.current.view.menu || this.mode.k === 'meeple') this.cancel();
  }

  choose(id: string): void {
    const fn = this.current.fns.get(id);
    if (fn) { this.hintText = null; fn(); this.render(false); return; }
    this.hintText = this.current.reasons.get(id) ?? W.notLit;
    this.render(false);
  }

  primary(): void {
    const fn = this.current.onPrimary;
    const p = this.current.view.primary;
    if (fn && p?.enabled) { this.hintText = null; fn(); this.render(false); return; }
    if (p && !p.enabled) { this.hintText = p.hint ?? null; this.render(false); }
  }

  confirm(): void {
    const fn = this.current.onConfirm;
    if (!fn) return;
    this.hintText = null;
    fn();
    this.render(false);
  }

  cancel(): void {
    // While queued steps (a route being laid, a route being taken back) are being sent one by one,
    // Escape and the ✕ close panels only: stopping half-way would leave belts half laid or half
    // taken back with the plan already gone. The steps finish, or stop for their own reasons as
    // before (a refused move, a step no longer legal, a seat change).
    if (this.queue.length > 0 || this.queueSent !== null) {
      if (this.mode.k !== 'route' && this.mode.k !== 'pi') this.mode = IDLE;
      this.hintText = null;
      this.render(false);
      return;
    }
    if (this.mode.k === 'pi') this.piActive = false;
    // The ✕ of a planned route (and Escape) drops its unlaid part, like its "Cancel" button; belts
    // already laid stay. "Keep the plan for a later turn" is the way to put a plan aside.
    if (this.mode.k === 'route') this.dropPlan();
    this.mode = IDLE;
    this.queue = []; this.queueSent = null;
    this.hintText = null;
    this.render(false);
  }

  rotate(steps = 1): void {
    const fn = this.current.onRotate;
    if (!fn) return;
    fn(steps);
    this.render(false);
  }

  /**
   * The mouse or pen is over this lit target (null: over nothing lit, or away). It changes nothing
   * the player has chosen and nothing that is allowed: with a belt's start chosen, it only shows
   * the route to a hovered end point (view.hoverRoute), the same route a tap there would plan.
   */
  hover(target: Target | null): void {
    const same = (this.hovered === null && target === null)
      || (this.hovered !== null && target !== null && targetKey(this.hovered) === targetKey(target));
    if (same) return;
    this.hovered = target;
    const g = this.game, me = this.me, m = this.mode;
    const v = this.current.view;
    const next = g && me !== null && m.k === 'belt' && m.start && v.beltStart ? this.hoverRouteFor(g, me, m.start) : null;
    if (next === v.hoverRoute) return;
    v.hoverRoute = next;
    this.notify();
  }

  // ── Plumbing ────────────────────────────────────────────────────────────────

  private notify(): void {
    for (const fn of [...this.listeners]) fn();
  }

  private send(action: Action, next: Mode = IDLE): void {
    this.mode = next;
    // A purchase paid with change: say what it leaves, right away (not only in a tooltip).
    const paid = this.purchaseHint(action);
    if (paid) this.hintText = paid;
    this.sendFn(action);
  }

  /** "Paid 3. You keep 1 Plate and 2 Ore." for a purchase that gives change; null otherwise. */
  private purchaseHint(a: Action): string | null {
    const g = this.game, me = this.me;
    const player = g && me !== null ? g.players[me] : undefined;
    if (!g || !player) return null;
    const price = a.type === 'BUY_CARD' ? cardCost(g.mineCount)
      : a.type === 'BUY_BELT' ? BELT_COST
        : a.type === 'BUY_MINE' ? nextMinePrice(g, MINE_COSTS)
          : a.type === 'PLACE_TELEPORTER' ? teleporterCost(g.globalTeleporterCount) : null;
    if (price === null) return null;
    const k = keptAfter(player, [price]);
    return k ? W.paidKeep(price, k.kept, k.lost) : null;
  }

  private setMode(m: Mode): void { this.mode = m; }

  private render(fromUpdate: boolean): void {
    let b = this.newBuilder();
    if (!this.build(b)) {
      if (fromUpdate && !this.isSoft(this.mode)) this.hintText = this.goneReason(this.mode) ?? W.selectionGone;
      this.mode = IDLE;
      b = this.newBuilder();
      this.build(b);
    }
    b.view.hint = this.hintText;
    this.current = b;
    this.notify();
  }

  private newBuilder(): Builder {
    return new Builder(emptyView());
  }

  /** Selections that disappear quietly when the state moves on (nothing the player chose is lost). */
  private isSoft(m: Mode): boolean {
    return (m.k === 'place' && m.auto) || (m.k === 'belt' && m.start === null) || m.k === 'pi' || m.k === 'idle'
      || m.k === 'route' || (m.k === 'removeBelt' && m.beltId === null) || m.k === 'finishAsk' || m.k === 'loadAsk';
  }

  /**
   * Why a half-made choice was put back after another player's move, when the state says it
   * plainly: the building being claimed was claimed by someone else first. Null otherwise.
   */
  private goneReason(m: Mode): string | null {
    const g = this.game, me = this.me;
    if (!g || me === null || (m.k !== 'claim' && m.k !== 'menu')) return null;
    const piece = pieceById(g, m.pieceId);
    const other = piece?.claims.find(c => c.ownerId !== me);
    if (!piece || !other || piece.claims.some(c => c.ownerId === me)) return null;
    return W.claimTakenBy(this.nameOf(other.ownerId), pieceName(piece.type));
  }

  /** Whether `me` may make moves now: their turn, or (round end taken together) their own round-end steps. */
  private canAct(g: GameState, me: PlayerId): boolean {
    const f = roundEndFacts(g, me);
    if (f) return !!f.mine && !f.mine.finished;
    return activeId(g) === me;
  }

  /** Why nothing can be done now when the player may not act: not their turn, or their round-end steps are finished. */
  private offTurn(g: GameState, me: PlayerId): string {
    return roundEndFacts(g, me)?.mine?.finished ? W.roundEndFinished : W.notYourTurn;
  }

  // ── Route queue (multi-belt route helper) ───────────────────────────────────

  private startQueue(actions: Action[]): void {
    this.queue = [...actions];
    this.queueSent = null;
    this.pumpQueue(null);
  }

  /** Send the next queued route step once the previous one has shown up in the state. */
  private pumpQueue(prev: GameState | null): void {
    const g = this.game, me = this.me;
    if (!g || me === null) return;
    if (this.queueSent && prev && !this.progressed(prev, g, this.queueSent)) return;
    this.queueSent = null;
    if (this.queue.length === 0) return;
    const next = this.queue[0]!;
    const legal = legalFor(g, me);
    if (next.type === 'END_TURN') {
      // The turn ends by itself once the meeple is down, when ending it is the only move left.
      this.queue = [];
      const only = legal.length === 1 && legal[0]!.type === 'END_TURN' ? legal[0]! : null;
      if (only) { this.queueSent = only; this.sendFn(only); }
      return;
    }
    const match = next.type === 'PLACE_BELT'
      ? ofType(legal, 'PLACE_BELT').find(a => a.pieceId === next.pieceId
        && ((a.fromPoint === next.fromPoint && a.toPoint === next.toPoint)
          || (a.fromPoint === next.toPoint && a.toPoint === next.fromPoint)))
      : legal.find(a => actionKey(a) === actionKey(next));
    if (!match) {
      this.queue = [];
      this.hintText = next.type === 'COLLECT_OUTPUT' ? W.collectAfterRunFailed : W.routeStopped;
      return;
    }
    this.queue.shift();
    this.queueSent = match;
    this.sendFn(match);
  }

  private progressed(prev: GameState, next: GameState, a: Action): boolean {
    const me = this.me;
    if (me === null) return true;
    if (a.type === 'BUY_BELT') {
      return (next.players[me]?.beltsRemaining ?? 0) > (prev.players[me]?.beltsRemaining ?? 0);
    }
    if (a.type === 'PLACE_MEEPLE') return next.players[me]?.meepleOnPieceId != null;
    if (a.type === 'PLACE_BELT') {
      return next.belts.some(b => b.pieceId === a.pieceId && b.ownerId === me
        && ((b.fromPoint === a.fromPoint && b.toPoint === a.toPoint) || (b.fromPoint === a.toPoint && b.toPoint === a.fromPoint)));
    }
    if (a.type === 'REMOVE_BELT') return !next.belts.some(b => b.id === a.beltId);
    // The run of "Run and collect": my meeple's building has run (other players' round-end moves
    // arriving in between change nothing of mine and are waited through).
    if (a.type === 'OPERATE_BUILDING' && a.ownerId === undefined) return next.players[me]?.meepleOperatedThisRound === true;
    return true;
  }

  /** "Run and collect": the run, then (once it shows in the state) the collect the engine lists after it. */
  private runAndCollect(run: Of<'OPERATE_BUILDING'>): void {
    const g = this.game, me = this.me;
    if (!g || me === null) return;
    const collect = collectAfterRun(g, me, run);
    this.mode = IDLE;
    this.startQueue(collect ? [run, collect] : [run]);
  }

  // ── The view ────────────────────────────────────────────────────────────────

  /** Builds the view for the current mode; false if the mode is no longer possible. */
  private build(b: Builder): boolean {
    const g = this.game, me = this.me;
    const v = b.view;
    if (!g || me === null) {
      v.instruction = g ? W.spectating : W.noGame;
      return true;
    }
    const player = g.players[me];
    if (!player) { v.instruction = W.spectating; return true; }
    const active = activeId(g);
    v.activePlayer = active;
    v.stepIndex = stepIndexOf(g);
    if (g.gameOver) {
      v.step = 'over';
      v.stepIndex = null;
      v.tray = baseTray(b, player, g.mineCount);
      v.totalValue = inventoryValue(player);
      const how = W.gameOverHow(g.gameOverReason, tesseractsToWin(g.playerCount));
      v.instruction = g.winner !== null ? W.gameOverWinner(this.nameOf(g.winner), how)
        : g.tiedWinners.length ? W.gameOverTie(g.tiedWinners.map(id => this.nameOf(id)).join(', '), how)
          : W.gameOverNone;
      return true;
    }

    const legal = legalFor(g, me);
    // At a round end taken together (#61) every player who has not finished acts, wherever the
    // pointer (the engine's active player) is.
    const myTurn = this.canAct(g, me);
    v.myTurn = myTurn;
    v.tray = baseTray(b, player, g.mineCount);
    v.totalValue = inventoryValue(player);
    const myPending = g.pendingFactoryOps.filter(e => e.ownerId === me);
    v.bank = this.bankItems(b, g, player, legal, myTurn, myPending.length > 0);
    v.inventory = this.inventoryItems(b, g, player, legal, myTurn, myPending.length > 0);
    v.hand = this.handItems(b, g, player, legal, myTurn, myPending.length > 0);
    v.prompts = this.promptsFor(b, g, me, player, legal);

    // A hand over the limit (#62) comes before everything else, in any step and on any turn.
    const over = playersOverHandLimit(g);
    if (over.length > 0) return this.buildDiscard(b, g, me, player, legal, over);
    if (this.mode.k === 'discard') this.mode = IDLE;

    if (myPending.length > 0) return this.buildPending(b, g, myTurn, myPending.length);
    if (!myTurn) return this.buildWaiting(b, g, active);

    if (this.mode.k === 'idle') this.mode = this.defaultMode(g, me, legal);

    switch (g.phase) {
      case 'setupClaimPF':
      case 'setupClaimPP': return this.buildSetup(b, g, legal);
      case 'placePiece': return this.buildPlace(b, g, me, player, legal);
      case 'roll': return this.buildRoll(b, g, me, player, legal);
      case 'actions': return this.buildActions(b, g, me, player, legal);
      case 'placeMeeple': return this.buildMeeple(b, g, me, player, legal);
      case 'roundEnd': return this.buildRoundEnd(b, g, me, player, legal);
      case 'cardDeal': return this.buildCardDeal(b, g, legal);
    }
  }

  /** The idle state of the current step: a forced placement takes over when one is owed. */
  private defaultMode(g: GameState, me: PlayerId, legal: readonly Action[]): Mode {
    if (g.turnOrder[g.activePlayerIndex] !== me) return IDLE;
    // A Production Increase played this turn, outside the actions step: spend it first (Done returns to the step).
    if ((g.phase === 'placePiece' || g.phase === 'roll' || g.phase === 'placeMeeple')
      && this.piActive && g.productionIncreaseBudget > 0 && this.piActions(g, me).length > 0) return { k: 'pi' };
    if (g.phase === 'placePiece') {
      const again = this.placeAgain(g, legal);
      if (again) return again;
      if (ofType(legal, 'PLACE_MINE').length > 0) return { k: 'place', src: { kind: 'mine' }, coord: null, rotation: 0, auto: true };
      const stacks = [...new Set(ofType(legal, 'PLACE_PIECE').map(a => a.stackIndex))];
      if (stacks.length === 1) return { k: 'place', src: { kind: 'stack', stack: stacks[0]! }, coord: null, rotation: 0, auto: true };
    }
    if (g.phase === 'actions' || g.phase === 'cardDeal') {
      // A dropped Mine goes before the Overstock Supplies pieces from the stack under it (#70).
      if (ofType(legal, 'PLACE_MINE').length > 0) return { k: 'place', src: { kind: 'mine' }, coord: null, rotation: 0, auto: true };
      if (ofType(legal, 'PLACE_OVERSTOCK_PIECE').length > 0) {
        return { k: 'place', src: { kind: 'overstock' }, coord: null, rotation: 0, auto: true };
      }
      if (this.piActive && g.productionIncreaseBudget > 0 && this.piActions(g, me).length > 0) return { k: 'pi' };
    }
    return IDLE;
  }

  /**
   * The piece just taken back (#69) starts where it was, ready to be turned or moved a space, so a
   * small correction is quick. Once only: after that the step goes on as usual.
   */
  private placeAgain(g: GameState, legal: readonly Action[]): Mode | null {
    const r = this.replacing;
    if (!r) return null;
    this.replacing = null;
    const at = { coord: { q: r.coord.q, r: r.coord.r }, rotation: r.rotation, auto: false };
    if (g.pendingMineIds[0] === r.pieceId) {
      return ofType(legal, 'PLACE_MINE').some(a => sameCoord(a.coord, r.coord)) ? { k: 'place', src: { kind: 'mine' }, ...at } : null;
    }
    const spot = ofType(legal, 'PLACE_PIECE').find(a => sameCoord(a.coord, r.coord) && g.stacks[a.stackIndex].pieces[0]?.id === r.pieceId);
    return spot ? { k: 'place', src: { kind: 'stack', stack: spot.stackIndex }, ...at } : null;
  }

  // ── Pending factory activations (any turn) ──────────────────────────────────

  private promptsFor(b: Builder, g: GameState, me: PlayerId, player: Player, legal: readonly Action[]): Prompt[] {
    const total = g.lastRoll ? g.lastRoll.reduce((x, y) => x + y, 0) : 0;
    const myTurn = activeId(g) === me;
    const out: Prompt[] = [];
    for (const e of g.pendingFactoryOps) {
      if (e.ownerId !== me) continue;
      const piece = pieceById(g, e.pieceId);
      if (!piece) continue;
      // Every listed way to run it: from its input, and with each supply through my input teleporter.
      const runs = ofType(legal, 'OPERATE_BUILDING').filter(a => a.pieceId === e.pieceId && a.ownerId === me);
      const skip = ofType(legal, 'SKIP_FACTORY_ROLL').find(a => a.pieceId === e.pieceId && a.ownerId === me);
      const mine = piece.claims.filter(c => c.ownerId === me).map(c => c.controlModule);
      const module = mine.find(m => m === total) ?? mine[0] ?? 0;
      const anchor: Target = { kind: 'piece', pieceId: piece.id };
      const title = W.promptTitle(pieceName(piece.type), module, total);
      const timeout = myTurn ? null : W.promptTimeout;
      if (canSupply(piece, me)) {
        // My teleporter is on its input and a slot is empty: the supply chooser.
        const supply = this.supplyView(piece, player, runs, false);
        out.push({
          id: `op:${piece.id}`, anchor, title, detail: supply.missing ? `${supply.heading} ${supply.missing}` : supply.heading,
          options: this.supplyOptions(b, `op:${piece.id}`, piece, player, runs, skip), supply, timeout,
        });
        continue;
      }
      const run = runs[0];
      const pv = runPreview(piece, player);
      // Should "run" be offered while the output is full (the building cannot run), the engine
      // refuses it. Say so.
      const outFull = (piece.output?.slots ?? []).some(x => x !== null);
      const detail = outFull ? W.promptCannotRun
        : pv && pv.product ? W.runDetail(pv.power, materialList(pv.consumed), pv.product)
          : W.promptRunUnknown;
      out.push({ id: `op:${piece.id}`, anchor, title, detail, options: this.opOptions(b, piece.id, run, skip, detail), supply: null, timeout });
    }
    return out;
  }

  /** The supply chooser's picture: what the building holds and needs, my materials, and why nothing can be supplied. */
  private supplyView(piece: BoardPiece, player: Player, runs: readonly Of<'OPERATE_BUILDING'>[], roundEnd: boolean): SupplyView {
    const name = pieceName(piece.type);
    const sets = neededSets(piece);
    const heading = piece.type === 'powerPlant' ? W.supplyPlantAsk
      : sets.length === 0 ? W.badRecipe
        : sets.length === 1 ? W.supplyNeeds(name, supplyWords(sets[0]!))
          : W.supplyNeedsOneOf(name, sets.map(s => supplyWords(s)));
    let missing: string | null = null;
    if (!runs.some(a => (a.supply?.length ?? 0) > 0)) {
      if (roundEnd && player.meepleOperatedThisRound) missing = W.alreadyRan;
      else if (piece.type === 'powerPlant') missing = player.powerTokens >= POWER_TOKEN_CAP ? W.supplyPlantFull : W.supplyPlantNothing;
      else if ((piece.output?.slots ?? []).some(x => x !== null)) missing = W.promptCannotRun;
      else if (inputWaitsForFeed(piece, player.id)) missing = W.supplyWaitsForFeed;
      else if (player.powerTokens < factoryRunCost(piece)) missing = W.supplyNoPower(factoryRunCost(piece), player.powerTokens);
      else missing = W.supplyLacking;
    }
    return { heading, slots: [...(piece.input?.slots ?? [])], have: { ...player.inventory }, missing };
  }

  /**
   * One item per listed way to run the building (ids `<prefix>:run` for the plain run and
   * `<prefix>:run:<materials>` for a supplied one), then the skip when it is listed. Each item
   * sends exactly its own listed move.
   */
  private supplyOptions(b: Builder, prefix: string, piece: BoardPiece, player: Player,
    runs: readonly Of<'OPERATE_BUILDING'>[], skip: Action | undefined): Item[] {
    const plant = piece.type === 'powerPlant';
    const items: Item[] = [];
    const plain = runs.find(a => (a.supply?.length ?? 0) === 0);
    if (plain) {
      const pv = runPreview(piece, player);
      const detail = !pv ? undefined : plant ? W.runPowerPlant(pv.gain, materialList(pv.consumed))
        : pv.product ? W.runDetail(pv.power, materialList(pv.consumed), pv.product) : undefined;
      items.push(b.item({
        id: `${prefix}:run`, label: plant ? W.runPlantAsIs(pv?.gain ?? 0) : W.runAsIs, ...(detail ? { detail } : {}), enabled: true, materials: [],
      }, () => this.send(plain)));
    }
    for (const a of runs) {
      const sup = a.supply ?? [];
      if (sup.length === 0) continue;
      const pv = runPreview(piece, player, sup);
      const detail = !pv ? undefined : plant ? W.plantGain(pv.gain, pv.nominal)
        : pv.product ? W.runDetail(pv.power, materialList(pv.consumed), pv.product) : undefined;
      items.push(b.item({
        id: `${prefix}:run:${sup.join(',')}`, label: W.provide(supplyWords(sup)), ...(detail ? { detail } : {}), enabled: true, materials: [...sup],
      }, () => this.send(a)));
    }
    if (skip) items.push(b.item({ id: `${prefix}:skip`, label: W.promptSkip, detail: W.promptSkipDetail, enabled: true }, () => this.send(skip)));
    return items;
  }

  private opOptions(b: Builder, pieceId: string, run: Action | undefined, skip: Action | undefined, detail: string): Item[] {
    return [
      b.item({ id: `op:${pieceId}:run`, label: W.promptRun, detail, enabled: !!run }, run ? (): void => this.send(run) : undefined),
      b.item({ id: `op:${pieceId}:skip`, label: W.promptSkip, detail: W.promptSkipDetail, enabled: !!skip }, skip ? (): void => this.send(skip) : undefined),
    ];
  }

  private buildPending(b: Builder, g: GameState, myTurn: boolean, n: number): boolean {
    const v = b.view;
    v.step = myTurn ? 'actions' : 'waiting';
    v.instruction = n > 1 ? W.pendingMineMany(n) : W.pendingMine;
    if (myTurn) v.primary = { label: W.actionsDone, enabled: false, hint: W.decideFirst, ends: true };
    for (const p of v.prompts) {
      if (!p.options.some(o => o.enabled)) continue;
      const pieceId = (p.anchor as { pieceId: string }).pieceId;
      b.lit(p.anchor, () => this.setMode({ k: 'opMenu', pieceId }));
    }
    if (this.mode.k === 'opMenu') {
      const pieceId = this.mode.pieceId;
      const p = v.prompts.find(x => x.id === `op:${pieceId}`);
      if (!p) return false;
      const piece = pieceById(g, pieceId)!;
      v.menu = { anchor: p.anchor, title: pieceName(piece.type), subtitle: p.title, items: [...p.options, ...this.aboutItem(b, g, p.anchor)], supply: p.supply };
      v.selection = { kind: 'building', label: selectionLabel.building(pieceName(piece.type)) };
      v.confirmBar = { confirm: false, rotate: false, cancel: true };
      return true;
    }
    return this.mode.k === 'idle';
  }

  // ── A hand over the limit (#62) ─────────────────────────────────────────────

  /**
   * Someone holds more Leverage cards than the limit: nothing else happens until they have
   * discarded. When it is me, the discard prompt (view.discard): tap a card, then its Discard
   * button; the cards are the discards legalActions lists. Otherwise I wait, told who is choosing.
   * Operate-or-skip decisions wait too (the engine lists nothing else), so none is shown meanwhile.
   */
  private buildDiscard(b: Builder, g: GameState, me: PlayerId, player: Player, legal: readonly Action[], over: readonly PlayerId[]): boolean {
    const v = b.view;
    v.prompts = [];
    v.step = 'waiting';
    const others = over.filter(id => id !== me).map(id => this.nameOf(id));
    const discards = ofType(legal, 'DISCARD_CARD');
    if (!over.includes(me) || discards.length === 0) {
      v.instruction = W.waitingDiscard(over.map(id => this.nameOf(id)));
      // Whatever I had started waits (nothing of it is shown or tappable meanwhile) and comes back
      // afterwards when it is still possible.
      if (this.mode.k === 'discard') this.mode = IDLE;
      return true;
    }
    if (this.mode.k !== 'discard') this.mode = { k: 'discard', card: null };
    const mode = this.mode;
    if (mode.card !== null && !discards.some(a => a.cardType === mode.card)) mode.card = null;
    const newest = player.hand[player.hand.length - 1];
    const counts = new Map<CardType, number>();
    for (const c of player.hand) counts.set(c, (counts.get(c) ?? 0) + 1);
    const cards = discards.map(a => {
      const id = `discard:${a.cardType}`;
      const it = b.item({ id, label: CARD_NAME[a.cardType], enabled: true, count: counts.get(a.cardType) ?? 1 }, () => {
        this.mode = { k: 'discard', card: a.cardType };
      });
      return { ...it, card: a.cardType, text: CARD_TEXT[a.cardType], isNew: a.cardType === newest, selected: mode.card === a.cardType };
    });
    const chosen = mode.card === null ? undefined : discards.find(a => a.cardType === mode.card);
    const confirm = chosen
      ? b.item({ id: 'discard:confirm', label: W.discardConfirm(CARD_NAME[chosen.cardType]), enabled: true, danger: true }, () => this.send(chosen))
      : b.item({ id: 'discard:confirm', label: W.discardPick, enabled: false, reason: W.discardPickFirst });
    const text = W.discardAsk(player.hand.length, LEVERAGE_HAND.limit);
    v.discard = { title: W.discardTitle, text, cards, confirm, also: others.length > 0 ? W.alsoDiscarding(others) : null };
    v.instruction = text;
    return true;
  }

  // ── Not my turn ─────────────────────────────────────────────────────────────

  private buildWaiting(b: Builder, g: GameState, active: PlayerId | null): boolean {
    const v = b.view;
    v.step = 'waiting';
    const name = active === null ? '' : this.nameOf(active);
    switch (g.phase) {
      case 'setupClaimPF': case 'setupClaimPP': v.instruction = W.waitingSetup(name); break;
      case 'placePiece': {
        // Choosing a pile, or the drawn piece (face-up for everyone) waiting to be placed.
        const drawn = g.drawnStackIndex ?? null;
        const top = drawn !== null ? g.stacks[drawn].pieces[0] : undefined;
        if (top) v.instruction = W.waitingDrew(name, pieceName(top.type));
        else if (active !== null && legalFor(g, active).some(a => a.type === 'DRAW_PIECE')) v.instruction = W.waitingDraw(name);
        else v.instruction = W.waitingPlace(name);
        break;
      }
      case 'roll': v.instruction = W.waitingRoll(name); break;
      case 'actions': v.instruction = W.waitingActions(name); break;
      case 'placeMeeple': v.instruction = W.waitingMeeple(name); break;
      case 'roundEnd': {
        // Taken together: I have finished (or I am watching); name everyone still busy.
        const me = this.me;
        const f = roundEndFacts(g, me);
        if (f) {
          const line = waitingLine(g, me, this.nameOf) ?? '';
          v.instruction = f.mine ? `${W.roundEndFinished}${line ? ` ${line}` : ''}` : line;
          v.notes = roundEndNotes(g, me, this.nameOf);
        } else v.instruction = W.waitingRoundEnd(name);
        break;
      }
      // Between the rounds (#63): someone places the pieces of their free Overstock Supplies.
      case 'cardDeal': v.instruction = W.waitingFreeOverstock(name, g.overstockPieces.length, cardDealFacts(g)?.mine); break;
    }
    return this.mode.k === 'idle';
  }

  // ── Between the rounds: a free Overstock Supplies (#63) ─────────────────────

  /** My free Overstock Supplies at the end of a round: its pieces are placed as in the actions step. */
  private buildCardDeal(b: Builder, g: GameState, legal: readonly Action[]): boolean {
    const v = b.view;
    v.step = 'place';
    const mines = ofType(legal, 'PLACE_MINE');
    if (mines.length > 0) return this.mineFirst(b, g, mines);
    const cands = ofType(legal, 'PLACE_OVERSTOCK_PIECE');
    const next = g.overstockPieces[0];
    if (!next || cands.length === 0) { v.instruction = W.waitingFreeOverstock('', 0); return this.mode.k === 'idle'; }
    const m = this.mode;
    if (m.k !== 'place' || m.src.kind !== 'overstock') return false;
    const what = pieceName(next.type);
    v.instruction = W.freeOverstockPlace(g.overstockPieces.length, what);
    return this.placement(b, m, cands, next.type, selectionLabel.overstock(what), 'overstock', W.placeTurnConfirm(what), next.id);
  }

  /** The dropped Mine that goes before my Overstock Supplies pieces (#70), bought or free: what they are is not said before it is placed. */
  private mineFirst(b: Builder, g: GameState, mines: readonly PlaceLike[]): boolean {
    const m = this.mode;
    b.view.instruction = W.mineBeforeOverstock(waitingMineLabel(g), g.overstockPieces.length);
    if (m.k !== 'place' || m.src.kind !== 'mine') return false;
    return this.placement(b, m, mines, 'mine', selectionLabel.mine, 'mine', W.minePlaceConfirm);
  }

  // ── Setup claims ────────────────────────────────────────────────────────────

  private buildSetup(b: Builder, g: GameState, legal: readonly Action[]): boolean {
    const v = b.view;
    v.step = 'setup';
    const pf = g.phase === 'setupClaimPF';
    v.instruction = pf ? W.setupPF : W.setupPP;
    const claims = ofType(legal, 'SETUP_CLAIM');
    for (const c of claims) {
      b.lit({ kind: 'piece', pieceId: c.pieceId }, () => this.setMode({ k: 'setupClaim', pieceId: c.pieceId }));
    }
    const m = this.mode;
    if (m.k === 'idle') return true;
    if (m.k !== 'setupClaim') return false;
    const c = claims.find(x => x.pieceId === m.pieceId);
    const piece = pieceById(g, m.pieceId);
    if (!c || !piece) return false;
    const module = pf ? 3 : 2;
    v.instruction = W.setupConfirm(pieceName(piece.type), module);
    v.selection = { kind: 'building', label: selectionLabel.building(pieceName(piece.type)) };
    v.confirmBar = { confirm: true, rotate: false, cancel: true };
    v.tray = v.tray.map(t => (t.module === module ? { module, state: 'lit', cost: W.free, upgradeCost: 0 } : t));
    b.onConfirm = (): void => this.send(c);
    return true;
  }

  // ── Step 1: place a piece (or a dropped mine) ───────────────────────────────

  private buildPlace(b: Builder, g: GameState, me: PlayerId, player: Player, legal: readonly Action[]): boolean {
    const v = b.view;
    v.step = 'place';
    const mines = ofType(legal, 'PLACE_MINE');
    const m = this.mode;
    // A Leverage card (or a Production Increase being spent) before the piece: the card's flow.
    if (isExtraMode(m)) {
      v.instruction = mines.length > 0 ? W.mineDropped : W.placePickStack;
      return this.buildExtra(b, g, me, player, legal);
    }
    if (mines.length > 0) {
      v.instruction = W.mineDropped;
      if (m.k !== 'place' || m.src.kind !== 'mine') return false;
      return this.placement(b, m, mines, 'mine', selectionLabel.mine, 'mine', W.minePlaceConfirm);
    }
    // Several piles open: first choose one to draw from (the drawn piece must then be placed).
    const draws = ofType(legal, 'DRAW_PIECE');
    if (draws.length > 0) {
      v.instruction = W.drawPick;
      for (const a of draws) b.lit({ kind: 'stack', index: a.stackIndex }, () => this.send(a));
      return m.k === 'idle';
    }
    const pieces = ofType(legal, 'PLACE_PIECE');
    const stacks = [...new Set(pieces.map(a => a.stackIndex))].sort();
    v.instruction = W.placePickStack;
    // One pile: its top piece is already face-up and the spaces are lit at once (default mode), so
    // the pile is not a step of its own and does not glow.
    for (const s of stacks.length > 1 ? stacks : []) {
      b.lit({ kind: 'stack', index: s }, () => this.setMode({
        k: 'place', src: { kind: 'stack', stack: s }, coord: null,
        rotation: this.mode.k === 'place' ? this.mode.rotation : 0, auto: false,
      }));
    }
    if (m.k === 'idle') return true;
    if (m.k !== 'place' || m.src.kind !== 'stack') return false;
    const si = m.src.stack;
    const top = g.stacks[si].pieces[0];
    if (!top) return false;
    const what = pieceName(top.type);
    v.instruction = W.placePickCell(what);
    return this.placement(b, m, pieces.filter(a => a.stackIndex === si), top.type,
      selectionLabel.tile(what, si), 'tile', W.placeTurnConfirm(what), top.id);
  }

  /**
   * Generic "put a tile down" flow: lit cells → ghost on a cell with only the rotations that
   * are legal there → confirm sends the matching legal action.
   */
  private placement(
    b: Builder,
    m: Extract<Mode, { k: 'place' }>,
    cands: readonly PlaceLike[],
    pieceType: PieceType,
    label: string,
    kind: Selection['kind'],
    confirmText: string,
    pieceId?: string,
  ): boolean {
    if (cands.length === 0) return false;
    const v = b.view;
    const seen = new Set<string>();
    for (const a of cands) {
      const c = coordOf(a);
      if (!c) continue;
      const k = `${c.q},${c.r}`;
      if (seen.has(k)) continue;
      seen.add(k);
      b.lit({ kind: 'cell', q: c.q, r: c.r }, () => this.pickCell(m, c, cands, pieceType));
    }
    v.selection = { kind, label };
    const which = pieceId === undefined ? {} : { pieceId };
    v.placing = { pieceType, rotation: m.rotation, ...which };
    if (!m.coord) {
      v.confirmBar = m.auto ? null : { confirm: false, rotate: false, cancel: true };
      return true;
    }
    const at = m.coord;
    const order = pieceType === 'mine' ? MINE_ROT_ORDER : TILE_ROT_ORDER;
    const here = cands.filter(a => { const c = coordOf(a); return c !== null && sameCoord(c, at); });
    const rots: number[] = order.filter(r => here.some(a => (a.rotation ?? 0) === r));
    if (rots.length === 0) return false;
    const rotation = rots.includes(m.rotation) ? m.rotation : rots[0]!;
    const chosen = here.find(a => (a.rotation ?? 0) === rotation)!;
    const ghost: Ghost = { pieceType, q: at.q, r: at.r, rotation, valid: true, ...which };
    v.ghost = ghost;
    v.placing = { pieceType, rotation, ...which };
    v.instruction = confirmText;
    v.confirmBar = { confirm: true, rotate: rots.length > 1, cancel: true };
    b.onConfirm = (): void => this.send(chosen);
    b.onRotate = (steps: number): void => {
      const i = rots.indexOf(rotation);
      const n = rots.length;
      const j = (((i + Math.trunc(steps)) % n) + n) % n;
      this.mode = { ...m, rotation: rots[j]! };
    };
    return true;
  }

  private pickCell(m: Extract<Mode, { k: 'place' }>, c: HexCoord, cands: readonly PlaceLike[], pieceType: PieceType): void {
    const order = pieceType === 'mine' ? MINE_ROT_ORDER : TILE_ROT_ORDER;
    const rots: number[] = order.filter(r => cands.some(a => { const ac = coordOf(a); return ac !== null && sameCoord(ac, c) && (a.rotation ?? 0) === r; }));
    const rotation = rots.includes(m.rotation) ? m.rotation : (rots[0] ?? 0);
    this.mode = { ...m, coord: { q: c.q, r: c.r }, rotation, auto: false };
  }

  // ── Step 2: roll ────────────────────────────────────────────────────────────

  private buildRoll(b: Builder, g: GameState, me: PlayerId, player: Player, legal: readonly Action[]): boolean {
    const v = b.view;
    v.step = 'roll';
    // With the pieces gone the turn starts here (there is nothing to place).
    v.instruction = piecesExhausted(g) ? W.rollNoPieces : W.rollNow;
    v.primary = { label: W.rollLabel(g.mineCount), enabled: true };
    b.onPrimary = (): void => this.send({ type: 'ROLL_DICE', rolls: [] });
    // Taking the piece just placed back, to place it again (#69): offered only when the engine lists it.
    const back = legal.find(a => a.type === 'UNDO_PLACE_PIECE');
    const last = g.board[g.board.length - 1];
    if (back && last) {
      const mine = last.type === 'mine';
      v.back = b.item({ id: 'back:place', label: mine ? W.moveMine : W.movePiece, detail: mine ? W.moveMineDetail : W.movePieceDetail, enabled: true },
        () => {
          this.queue = [];
          this.replacing = { pieceId: last.id, coord: last.coord, rotation: last.rotation ?? 0 };
          this.send(back);
        });
    }
    if (isExtraMode(this.mode)) return this.buildExtra(b, g, me, player, legal);
    // Nothing picked up: rolling is what is left, so the device may roll by itself (autoContinue.ts).
    if (this.mode.k === 'idle') this.markAuto(v, g, me, legal);
    return this.mode.k === 'idle';
  }

  /** The step whose big button the device may press by itself (autoStep.ts), when it is one. */
  private markAuto(v: PlayView, g: GameState, me: PlayerId, legal: readonly Action[]): void {
    const mark = autoStepOf(g, me, legal);
    if (mark) v.autoStep = mark;
  }

  // ── Step 3: actions ─────────────────────────────────────────────────────────

  private buildActions(b: Builder, g: GameState, me: PlayerId, player: Player, legal: readonly Action[]): boolean {
    const v = b.view;
    v.step = 'actions';
    v.instruction = W.actionsIdle;
    const end = legal.find(a => a.type === 'END_ACTIONS');
    let hint: string | undefined;
    if (!end) {
      if (g.overstockPieces.length > 0) hint = mineBeforeOverstock(g) ? W.overstockMineFirst(waitingMineLabel(g)) : W.overstockFirst;
      else if (g.pendingFactoryOps.length > 0) {
        const names = [...new Set(g.pendingFactoryOps.map(e => e.ownerId))].map(id => this.nameOf(id)).join(', ');
        hint = W.othersDeciding(names);
      }
    } else if (g.productionIncreaseBudget > 0) {
      hint = W.unspentPI(g.productionIncreaseBudget);
    }
    v.primary = { label: W.actionsDone, enabled: !!end, ...(hint ? { hint } : {}), ends: true };
    if (end) b.onPrimary = (): void => this.send(end);

    this.actionsIdleTargets(b, g, player, legal);
    if (!this.buildActionsMode(b, g, me, player, legal)) return false;
    // The Leverage deck answers a tap while nothing waits for a particular pick: idle, and while a
    // tool is in use (laying or removing belts, a planned route, Production Increase, a menu).
    const buy = legal.find(a => a.type === 'BUY_CARD');
    if (buy && DECK_MODES.has(this.mode.k)) b.lit({ kind: 'deck' }, () => this.send(buy, this.modeAfterBuy()));
    return true;
  }

  /** Buying a card keeps a tool the player is using (Lay a belt, Remove a belt, a planned route). */
  private modeAfterBuy(): Mode {
    const m = this.mode;
    return m.k === 'belt' || m.k === 'route' || m.k === 'removeBelt' || m.k === 'pi' ? m : IDLE;
  }

  /** The current mode's part of the Actions step; false if the mode is no longer possible. */
  private buildActionsMode(b: Builder, g: GameState, me: PlayerId, player: Player, legal: readonly Action[]): boolean {
    const v = b.view;
    const m = this.mode;
    switch (m.k) {
      case 'idle': return true;
      case 'place': {
        if (m.src.kind === 'mine') return this.mineFirst(b, g, ofType(legal, 'PLACE_MINE'));
        if (m.src.kind === 'overstock') {
          const cands = ofType(legal, 'PLACE_OVERSTOCK_PIECE');
          const next = g.overstockPieces[0];
          if (!next || cands.length === 0) return false;
          const what = pieceName(next.type);
          const total = g.overstockPieces.length;
          v.instruction = W.overstockPlace(1, total, what);
          return this.placement(b, m, cands, next.type, selectionLabel.overstock(what), 'overstock', W.placeTurnConfirm(what), next.id);
        }
        b.clearTargets();
        if (m.src.kind === 'buyMine') {
          v.instruction = W.minePick;
          return this.placement(b, m, ofType(legal, 'BUY_MINE'), 'mine', selectionLabel.mine, 'mine', W.minePlaceConfirm);
        }
        if (m.src.kind === 'drone') return this.buildExtra(b, g, me, player, legal);
        return false;
      }
      case 'menu': case 'claim': case 'upgradeOld': case 'upgrade': case 'card': case 'drone': case 'pi':
        return this.buildExtra(b, g, me, player, legal);
      case 'belt': return this.buildBelt(b, g, me, legal, m);
      case 'route': return this.buildRoute(b, g, me, legal);
      case 'removeBelt': return this.buildRemove(b, legal, m);
      case 'teleporter': return this.buildTeleporter(b, g, legal, m);
      case 'exchange': {
        const items = this.exchangeItems(b, player, legal);
        if (!items.some(i => i.enabled)) return false;
        v.choices = { title: W.exchangeTitle, items };
        v.confirmBar = { confirm: false, rotate: false, cancel: true };
        return true;
      }
      case 'exchangeOne': return this.buildExchangeOne(b, g, me, legal, m);
      default: return false;
    }
  }

  /**
   * A Leverage card being played, or a Production Increase being spent: the same flows in every
   * step of my own turn (RULES_CHANGES.md #50). Outside the actions step the step's own targets
   * are put away while the card waits for its choices; it comes back once the card is played or
   * cancelled. False if the mode is no longer possible.
   */
  private buildExtra(b: Builder, g: GameState, me: PlayerId, player: Player, legal: readonly Action[]): boolean {
    const v = b.view;
    const m = this.mode;
    if (g.phase !== 'actions') b.clearTargets();
    switch (m.k) {
      case 'place': {
        if (m.src.kind !== 'drone') return false;
        b.clearTargets();
        const src = m.src;
        const piece = g.stacks[src.stack].pieces[src.index];
        if (!piece) return false;
        const what = pieceName(piece.type);
        const cands = ofType(legal, 'PLAY_CARD').filter(a => a.cardType === 'scoutingDrone'
          && a.stackIndex === src.stack && a.pieceIndex === src.index);
        v.instruction = W.placePickCell(what);
        return this.placement(b, m, cands, piece.type, selectionLabel.drone(what), 'drone', W.placeTurnConfirm(what), piece.id) && this.cardFirst(b, 'scoutingDrone');
      }
      case 'menu': return this.buildMenu(b, g, me, player, legal, m.pieceId);
      case 'claim': return this.buildClaim(b, g, legal, m);
      case 'upgradeOld': return this.buildUpgradeOld(b, g, legal, m);
      case 'upgrade': return this.buildUpgrade(b, g, legal, m);
      case 'card': return this.buildCard(b, g, player, legal, m) && this.cardFirst(b, m.card);
      case 'drone': {
        const plays = ofType(legal, 'PLAY_CARD').filter(a => a.cardType === 'scoutingDrone');
        if (plays.length === 0) return false;
        b.clearTargets();
        // One choice per piece the list offers (whatever its position in the stack), named by stack
        // and piece type; only when one stack offers the same type twice does the position show.
        const seen = new Set<string>();
        const offers: { si: 0 | 1 | 2; pi: number; type: PieceType }[] = [];
        for (const a of plays) {
          const si = a.stackIndex, pi = a.pieceIndex;
          if (si === undefined || pi === undefined) continue;
          const k = `${si}:${pi}`;
          if (seen.has(k)) continue;
          seen.add(k);
          const piece = g.stacks[si].pieces[pi];
          if (piece) offers.push({ si, pi, type: piece.type });
        }
        offers.sort((x, y) => x.si - y.si || x.pi - y.pi);
        const items: Item[] = offers.map(({ si, pi, type }) => {
          const twin = offers.some(o => o.si === si && o.type === type && o.pi !== pi);
          const label = twin ? W.droneItemAt(si + 1, pi + 1, pieceName(type)) : W.droneItem(si + 1, pieceName(type));
          return b.item({ id: `drone:${si}:${pi}`, label, enabled: true },
            () => this.setMode({ k: 'place', src: { kind: 'drone', stack: si, index: pi }, coord: null, rotation: 0, auto: false }));
        });
        v.instruction = W.droneInstruction;
        v.choices = { title: W.dronePile, items };
        v.selection = { kind: 'card', label: selectionLabel.card(CARD_NAME.scoutingDrone) };
        v.confirmBar = { confirm: false, rotate: false, cancel: true };
        return this.cardFirst(b, 'scoutingDrone');
      }
      case 'pi': {
        b.clearTargets();
        const pis = this.piActions(g, me);
        this.lightMenus(b, g, player, legal, new Set(pis.map(a => a.pieceId)));
        if (pis.length === 0) return false;
        v.instruction = W.piInstruction(g.productionIncreaseBudget);
        v.choices = {
          title: CARD_NAME.productionIncrease,
          items: [b.item({ id: 'pi:done', label: g.phase === 'actions' ? W.piDone : W.piDoneStep, detail: W.piDoneDetail, enabled: true }, () => {
            this.piActive = false;
            this.mode = IDLE;
          })],
        };
        v.selection = { kind: 'card', label: selectionLabel.card(CARD_NAME.productionIncrease) };
        return true;
      }
      default: return false;
    }
  }

  /**
   * While a Leverage card waits for its choice, the big button does not do the step's own thing
   * ("Done with actions", "Roll", "End turn"): a press there would drop the card and end the step.
   * It says what comes first; the ✕ puts the card away.
   */
  private cardFirst(b: Builder, card: CardType): true {
    if (b.view.primary) b.view.primary = { label: W.cardFirst(CARD_NAME[card]), enabled: false, hint: W.cardFirstWhy };
    b.onPrimary = null;
    return true;
  }

  private piActions(g: GameState, me: PlayerId): (ClaimBuildingAction | UpgradeBuildingAction)[] {
    const legal = legalFor(g, me);
    return [
      ...ofType(legal, 'CLAIM_BUILDING').filter(a => a.fromProductionIncrease),
      ...ofType(legal, 'UPGRADE_BUILDING').filter(a => a.fromProductionIncrease),
    ];
  }

  /** In the actions step: my buildings with something to do, my belts, belt start points, the deck. */
  private actionsIdleTargets(b: Builder, g: GameState, player: Player, legal: readonly Action[]): void {
    const pieces = new Set<string>();
    for (const a of legal) {
      if (a.type === 'PLACE_TELEPORTER' || a.type === 'CLAIM_BUILDING' || a.type === 'UPGRADE_BUILDING') pieces.add(a.pieceId);
    }
    this.lightMenus(b, g, player, legal, pieces);
    // Belt points and placed belts are not lit here: laying and removing belts are their own modes
    // (Lay a belt, Remove a belt), so the board stays calm until the player picks one. The deck is
    // lit by buildActions (see DECK_MODES).
  }

  // ── Building menu ───────────────────────────────────────────────────────────

  /**
   * Light the pieces whose menu would offer at least one move that can be made now; a piece whose
   * every entry is greyed out (for example "Run" after the building already ran this round) stays
   * dark, and a tap on it says why (whyNot).
   */
  private lightMenus(b: Builder, g: GameState, player: Player, legal: readonly Action[], ids: Iterable<string>): void {
    for (const id of ids) {
      const piece = pieceById(g, id);
      if (!piece || !this.menuItems(new Builder(emptyView()), g, player, legal, piece).some(i => i.enabled)) continue;
      b.lit({ kind: 'piece', pieceId: id }, () => this.setMode({ k: 'menu', pieceId: id }));
    }
  }

  /** Why a piece's menu has nothing to do now: the reason of its first greyed-out entry, if any. */
  private menuReason(g: GameState, me: PlayerId, pieceId: string): string | null {
    const piece = pieceById(g, pieceId);
    const player = g.players[me];
    if (!piece || !player) return null;
    const items = this.menuItems(new Builder(emptyView()), g, player, legalFor(g, me), piece);
    if (items.some(i => i.enabled)) return null;
    return items.find(i => i.reason)?.reason ?? null;
  }

  /**
   * The menu's last entry, "About the …": opens the part's information card (src/play/about.ts).
   * Never a move; only when the game screen shows cards (the `about` option).
   */
  private aboutItem(b: Builder, g: GameState, anchor: Target): Item[] {
    const about = this.aboutFn;
    if (!about) return [];
    // The card takes the menu's place beside the part: the menu closes (nothing was chosen in it).
    return [b.item({ id: `${ABOUT_ITEM}:${targetKey(anchor)}`, label: aboutLabel(g, anchor), enabled: true }, () => { this.mode = IDLE; about(anchor); })];
  }

  private buildMenu(b: Builder, g: GameState, me: PlayerId, player: Player, legal: readonly Action[], pieceId: string): boolean {
    const piece = pieceById(g, pieceId);
    if (!piece) return false;
    const items = this.menuItems(b, g, player, legal, piece);
    if (items.length === 0) return false;
    const v = b.view;
    // The building my meeple stands on at round end, with my teleporter on its input: the supply chooser.
    const supply = g.phase === 'roundEnd' && player.meepleOnPieceId === pieceId && player.meepleSlotIndex === null
      && isBuilding(piece) && canSupply(piece, me)
      ? this.supplyView(piece, player, ofType(legal, 'OPERATE_BUILDING').filter(a => a.pieceId === pieceId && a.ownerId === undefined), true)
      : null;
    const note = skippedNote(g, me, piece, legal, this.canAct(g, me));
    const anchor: Target = { kind: 'piece', pieceId };
    v.menu = { anchor, title: pieceName(piece.type), subtitle: this.pieceSummary(g, piece), items: [...items, ...this.aboutItem(b, g, anchor)], supply, ...(note ? { note } : {}) };
    v.selection = { kind: 'building', label: selectionLabel.building(pieceName(piece.type)) };
    v.confirmBar = { confirm: false, rotate: false, cancel: true };
    return true;
  }

  private menuItems(b: Builder, g: GameState, player: Player, legal: readonly Action[], piece: BoardPiece): Item[] {
    const items: Item[] = [];
    const id = piece.id;
    const claims = ofType(legal, 'CLAIM_BUILDING').filter(a => a.pieceId === id);
    const ups = ofType(legal, 'UPGRADE_BUILDING').filter(a => a.pieceId === id);

    // Round end: the meeple building first.
    if (g.phase === 'roundEnd' && player.meepleOnPieceId === id && player.meepleSlotIndex === null && isBuilding(piece)) {
      for (const mat of MATERIALS) {
        const load = ofType(legal, 'LOAD_BUILDING_INPUT').find(a => a.pieceId === id && a.material === mat);
        if (load) {
          items.push(b.item({ id: `menu:load:${mat}`, label: W.menuLoad(mat), enabled: true },
            () => { if (needlessOreLoad(g, player.id, load)) this.setMode({ k: 'loadAsk', load }); else this.send(load); }));
        }
      }
      const runs = ofType(legal, 'OPERATE_BUILDING').filter(a => a.pieceId === id && a.ownerId === undefined);
      const run = runs[0];
      const pv = runPreview(piece, player);
      const detail = pv ? (pv.product ? W.runDetail(pv.power, materialList(pv.consumed), pv.product)
        : W.runPowerPlant(pv.gain, materialList(pv.consumed))) : undefined;
      // Run and collect (owner's item 13), first: offered when a listed run is followed by a
      // listed collect (the engine's answer, tileSymbols.ts collectAfterRun). With several ways to
      // run (the supply chooser) the way is chosen first.
      const rc = runs.filter(a => collectAfterRun(g, player.id, a) !== null);
      if (rc.length > 0) {
        const only = rc.length === 1 ? rc[0]! : null;
        items.unshift(b.item({
          id: 'menu:runCollect', label: W.menuRunCollect, symbol: 'runCollect', enabled: true,
          ...(detail && only && (only.supply?.length ?? 0) === 0 ? { detail: W.runCollectDetail(detail) } : {}),
        }, () => (only ? this.runAndCollect(only) : this.setMode({ k: 'runCollect', pieceId: id }))));
      }
      if (canSupply(piece, player.id)) {
        // My teleporter is on its input: one item per listed way to run it (the supply chooser).
        const opts = this.supplyOptions(b, 'menu', piece, player, runs, undefined);
        if (opts.length > 0) items.push(...opts);
        else items.push(b.item({ id: 'menu:run', label: W.menuRun, enabled: false, reason: this.supplyView(piece, player, runs, true).missing ?? W.nothingHere }));
      } else if (run) {
        items.push(b.item({ id: 'menu:run', label: W.menuRun, ...(detail ? { detail } : {}), enabled: true }, () => this.send(run)));
      } else {
        const blk = runBlock(piece, player);
        const reason = blk ? runBlockText(blk.why, blk.need ?? 0, player.powerTokens) : W.nothingHere;
        items.push(b.item({ id: 'menu:run', label: W.menuRun, enabled: false, reason }));
      }
      const collect = legal.find(a => a.type === 'COLLECT_OUTPUT' && a.pieceId === id);
      const inOut = (piece.output?.slots ?? []).filter((s): s is Material => s !== null);
      if (collect) {
        items.push(b.item({ id: 'menu:collect', label: W.menuCollect, detail: W.collectDetail(materialList(collectable(piece, player))), enabled: true }, () => this.send(collect)));
      } else if (inOut.length > 0) {
        items.push(b.item({ id: 'menu:collect', label: W.menuCollect, enabled: false, reason: W.inventoryFull(materialList([...new Set(inOut)])) }));
      }
    }

    // Claims, one item per currency. At a round end taken together a free claim that waits for an
    // earlier player is shown, not choosable, with the reason; it becomes choosable by itself.
    const me = player.id;
    const waitFor = g.phase === 'roundEnd' ? claimWaitingFor(g, me) : null;
    if (waitFor !== null && waitingMoves(g, me).claims.some(a => a.pieceId === id)) {
      items.push(b.item({
        id: 'menu:claim:free', label: W.menuClaimFree, detail: W.payFreeClaim(claimBudget(player)),
        enabled: false, reason: W.claimWaits(this.nameOf(waitFor)),
      }));
    }
    for (const src of ['pi', 'free'] as const) {
      if (!claims.some(a => claimSrc(a) === src)) continue;
      items.push(b.item({
        id: `menu:claim:${src}`,
        label: src === 'pi' ? W.menuClaim : W.menuClaimFree,
        detail: src === 'pi' ? W.payPI(g.productionIncreaseBudget) : W.payFreeClaim(claimBudget(player)),
        enabled: true,
      }, () => this.setMode({ k: 'claim', src, pieceId: id })));
    }
    // Upgrades, one item per currency.
    for (const src of ['pi', 'endOfRound', 'mineCredit'] as const) {
      const mine = ups.filter(a => upSrc(a) === src);
      if (mine.length === 0) continue;
      const olds = [...new Set(mine.map(a => a.oldModule))];
      items.push(b.item({
        id: `menu:upgrade:${src}`,
        label: src === 'pi' ? W.menuUpgrade : src === 'endOfRound' ? W.menuUpgradeEndOfRound : W.menuUpgradeMineCredit,
        detail: src === 'pi' ? W.payPI(g.productionIncreaseBudget)
          : src === 'endOfRound' ? W.payEndOfRound(player.freeUpgradesRemaining) : W.payMineCredit(player.freeActionCredits),
        enabled: true,
      }, () => this.setMode(olds.length === 1
        ? { k: 'upgrade', src, pieceId: id, old: olds[0]! }
        : { k: 'upgradeOld', src, pieceId: id })));
    }
    // Teleporters: one item per free input (#55) and the output. On a building with several inputs
    // the item opens the teleporter step with that input lit, so the player sees which input it is
    // before confirming.
    for (const tp of ofType(legal, 'PLACE_TELEPORTER').filter(a => a.pieceId === id)) {
      const spot = tpSpotOf(id, tp.bufferType, tp.inputIndex);
      const price = teleporterCost(g.globalTeleporterCount);
      const several = severalInputs(piece, spot);
      items.push(b.item({
        id: `menu:teleporter:${tp.bufferType}${spot.input === null ? '' : `:${spot.input}`}`,
        label: W.teleporterOn(spotWords(piece, spot)),
        detail: (several ? `${W.inputHolds(holds(piece, spot.input ?? 0))} · ` : '') + W.teleporterDetail(price) + keepText(player, [price]),
        enabled: true, danger: true,
      }, () => (several ? this.setMode({ k: 'teleporter', pick: spot, whichOn: null }) : this.send(tp))));
    }
    // At the end of the round each entry carries the symbol its tile shows (owner's item 13).
    if (g.phase === 'roundEnd') {
      const needless = ofType(legal, 'LOAD_BUILDING_INPUT').some(a => a.pieceId === id && needlessOreLoad(g, me, a));
      for (const it of items) { const s = it.symbol ?? menuSymbol(it.id); if (s && !(needless && it.id === 'menu:load:ore')) it.symbol = s; }
    }
    return items;
  }

  private pieceSummary(g: GameState, piece: BoardPiece): string {
    const parts: string[] = [];
    if (piece.claims.length === 0) parts.push(W.menuSubtitleNone);
    else {
      const byOwner = new Map<PlayerId, number[]>();
      for (const c of piece.claims) byOwner.set(c.ownerId, [...(byOwner.get(c.ownerId) ?? []), c.controlModule]);
      parts.push(W.menuSubtitleModules([...byOwner].map(([o, ms]) => W.modulesOf(this.nameOf(o), W.moduleNumbers(ms, g.mineCount))).join('; ')));
    }
    const buf = (slots: ReadonlyArray<Material | null>): string => slots.map(s => (s ? MATERIAL_NAME[s] : W.empty)).join(', ');
    if (piece.input) {
      // On a building with several inputs, say which carry a teleporter (#55).
      const on = teleportersOf(piece.input).map(t => t.slot);
      const mark = on.length === 0 ? '' : piece.input.slots.length > 1 ? W.teleporterMarkInputs(on) : W.teleporterMark;
      parts.push(W.menuInput(buf(piece.input.slots)) + mark);
    }
    if (piece.output) parts.push(W.menuOutput(buf(piece.output.slots)) + (hasTeleporter(piece.output) ? W.teleporterMark : ''));
    return parts.join(' · ');
  }

  // ── Claim / upgrade with the module tray ────────────────────────────────────

  private claimCands(legal: readonly Action[], src: ClaimSrc, pieceId: string): ClaimBuildingAction[] {
    return ofType(legal, 'CLAIM_BUILDING').filter(a => a.pieceId === pieceId && claimSrc(a) === src);
  }

  private upCands(legal: readonly Action[], src: UpSrc, pieceId: string): UpgradeBuildingAction[] {
    return ofType(legal, 'UPGRADE_BUILDING').filter(a => a.pieceId === pieceId && upSrc(a) === src);
  }

  private buildClaim(b: Builder, g: GameState, legal: readonly Action[], m: Extract<Mode, { k: 'claim' }>): boolean {
    const cands = this.claimCands(legal, m.src, m.pieceId);
    const piece = pieceById(g, m.pieceId);
    if (cands.length === 0 || !piece) return false;
    const v = b.view;
    v.instruction = W.claimOn(pieceName(piece.type));
    v.selection = { kind: 'building', label: selectionLabel.building(pieceName(piece.type)) };
    v.confirmBar = { confirm: false, rotate: false, cancel: true };
    v.trayChooser = true;
    const back = this.backMode();
    v.tray = v.tray.map(t => {
      const a = cands.find(c => c.controlModule === t.module);
      if (!a) return t;
      b.item({ id: `module:${t.module}`, label: '', enabled: true }, () => this.send(a, back));
      return { module: t.module, state: 'lit', cost: W.moduleCost(t.module - g.mineCount + 1), upgradeCost: t.module - g.mineCount + 1 };
    });
    return true;
  }

  private buildUpgradeOld(b: Builder, g: GameState, legal: readonly Action[], m: Extract<Mode, { k: 'upgradeOld' }>): boolean {
    const cands = this.upCands(legal, m.src, m.pieceId);
    const piece = pieceById(g, m.pieceId);
    if (cands.length === 0 || !piece) return false;
    const olds = [...new Set(cands.map(a => a.oldModule))].sort((x, y) => x - y);
    const v = b.view;
    v.instruction = W.pickOld;
    v.selection = { kind: 'building', label: selectionLabel.building(pieceName(piece.type)) };
    v.confirmBar = { confirm: false, rotate: false, cancel: true };
    v.choices = {
      title: W.pickOld,
      items: olds.map(o => b.item({ id: `old:${o}`, label: W.oldModule(o, g.mineCount), enabled: true },
        () => this.setMode({ k: 'upgrade', src: m.src, pieceId: m.pieceId, old: o }))),
    };
    return true;
  }

  private buildUpgrade(b: Builder, g: GameState, legal: readonly Action[], m: Extract<Mode, { k: 'upgrade' }>): boolean {
    const cands = this.upCands(legal, m.src, m.pieceId).filter(a => a.oldModule === m.old);
    const piece = pieceById(g, m.pieceId);
    if (cands.length === 0 || !piece) return false;
    const v = b.view;
    v.instruction = W.upgradeOn(pieceName(piece.type), m.old);
    v.selection = { kind: 'building', label: selectionLabel.building(pieceName(piece.type)) };
    v.confirmBar = { confirm: false, rotate: false, cancel: true };
    v.trayChooser = true;
    const back = this.backMode();
    v.tray = v.tray.map(t => {
      const a = cands.find(c => c.newModule === t.module);
      if (!a) return t;
      b.item({ id: `module:${t.module}`, label: '', enabled: true }, () => this.send(a, back));
      return { module: t.module, state: 'lit', cost: W.moduleCost(t.module - m.old), upgradeCost: t.module - m.old };
    });
    return true;
  }

  /** Where a claim/upgrade returns to: the Production Increase mode while it is running. */
  private backMode(): Mode {
    return this.piActive ? { k: 'pi' } : IDLE;
  }

  // ── Belts ───────────────────────────────────────────────────────────────────

  /**
   * Lay a belt: tap where the belts start, then where they end (any point a belt of mine could
   * end at, on any piece). The shortest route between them is planned whatever it costs.
   */
  private buildBelt(b: Builder, g: GameState, me: PlayerId, _legal: readonly Action[], m: Extract<Mode, { k: 'belt' }>): boolean {
    const ends = routeEnds(g, me);
    if (ends.length === 0) return false;
    const v = b.view;
    b.clearTargets();
    v.selection = { kind: 'belt', label: selectionLabel.belt };
    v.confirmBar = { confirm: false, rotate: false, cancel: true };
    if (!m.start) {
      v.instruction = W.beltPickStart;
      for (const p of ends) b.lit({ kind: 'point', pieceId: p.pieceId, point: p.position }, () => this.setMode({ k: 'belt', start: p }));
      // A route planned earlier on this device that can still be laid.
      const left = this.plan ? remaining(g, me, this.plan) : [];
      if (left.length > 0 && stillPossible(g, me, left)) {
        v.choices = {
          title: W.beltPickStart,
          items: [b.item({ id: 'route:continue', label: W.routeContinue(left.length), detail: W.routeContinueDetail, enabled: true }, () => this.setMode({ k: 'route' }))],
        };
      }
      return true;
    }
    const start = m.start;
    if (!ends.some(p => p.pieceId === start.pieceId && p.position === start.position)) return false;
    v.instruction = W.beltPickEnd;
    v.selection = { kind: 'belt', label: W.beltStart };
    v.beltStart = { pieceId: start.pieceId, point: start.position };
    v.hoverRoute = this.hoverRouteFor(g, me, start);
    b.lit({ kind: 'point', pieceId: start.pieceId, point: start.position }, () => this.setMode({ k: 'belt', start: null }));
    // Only ends a route can reach from this start are lit.
    for (const p of reachableEnds(g, me, start)) {
      b.lit({ kind: 'point', pieceId: p.pieceId, point: p.position }, () => this.planBetween(start, p));
    }
    return true;
  }

  /**
   * The route to the hovered end point, drawn as a planned route would be (drawnTiers); null when
   * the pointer is not over an end point a route from `start` can reach. Cached per state, player,
   * start and end, so moving the pointer never searches again.
   */
  private hoverRouteFor(g: GameState, me: PlayerId, start: RoutePoint): RouteSeg[] | null {
    const t = this.hovered;
    if (!t || t.kind !== 'point') return null;
    const end = reachableEnds(g, me, start).find(p => p.pieceId === t.pieceId && p.position === t.point);
    if (!end) return null;
    let m = hoverRoutes.get(g);
    if (!m) { m = new Map(); hoverRoutes.set(g, m); }
    const k = `${me}|${start.pieceId}:${start.position}|${end.pieceId}:${end.position}`;
    let r = m.get(k);
    if (r === undefined) {
      const segs = planRoute(g, me, start, end);
      r = segs ? drawnTiers(g, me, segs) : null;
      m.set(k, r);
    }
    return r;
  }

  /** The second point of a route was tapped: plan the shortest route, whatever it costs. */
  private planBetween(start: RoutePoint, end: RoutePoint): void {
    const g = this.game, me = this.me;
    if (!g || me === null) return;
    const segs = planRoute(g, me, start, end);
    if (!segs) { this.hintText = W.noRoute; return; }
    this.plan = segs;
    this.planBase = new Set(g.belts.map(x => x.id));
    this.mode = { k: 'route' };
  }

  /** Forget the planned route (its unlaid part); belts already on the board stay. */
  private dropPlan(): void {
    this.plan = null;
    this.planBase = new Set();
  }

  /**
   * The belts of the planned route laid this turn, which can be picked up again, last laid first.
   * Never a belt of an earlier route (it was on the board when the plan was made) and never one
   * laid on an earlier turn (only this turn's belts count).
   */
  private routeLaidThisTurn(g: GameState, me: PlayerId, legal: readonly Action[]): string[] {
    const plan = this.plan;
    if (!plan) return [];
    const removable = new Set(ofType(legal, 'REMOVE_BELT').map(a => a.beltId));
    const byId = new Map(g.belts.map(x => [x.id, x]));
    return [...g.beltsPlacedThisTurn].reverse().filter(id => {
      const belt = byId.get(id);
      return !!belt && belt.ownerId === me && removable.has(id) && !this.planBase.has(id)
        && plan.some(s => s.pieceId === belt.pieceId
          && ((s.from === belt.fromPoint && s.to === belt.toPoint) || (s.from === belt.toPoint && s.to === belt.fromPoint)));
    });
  }

  /**
   * The planned route: its totals, and placing from the supply, buying first, keeping it for later,
   * or cancelling. When the engine refuses its next belt now (for example the one Mine belt of the
   * turn is already down), the reason stays in the instruction, no Place button is offered, and
   * keeping the plan for a later turn is the big button. Cancelling is always the ✕ (confirmBar).
   */
  private buildRoute(b: Builder, g: GameState, me: PlayerId, legal: readonly Action[]): boolean {
    const v = b.view;
    const left = this.plan ? remaining(g, me, this.plan) : [];
    if (left.length === 0) {
      // All laid: back to choosing where the next belts go.
      if (this.plan) this.hintText = W.routeDone;
      this.dropPlan();
      this.mode = { k: 'belt', start: null };
      return this.buildBelt(b, g, me, [], this.mode);
    }
    if (!stillPossible(g, me, left)) {
      this.dropPlan();
      this.hintText = W.planGone;
      return false;
    }
    b.clearTargets();
    const t = tiers(g, me, left);
    v.route = t.map(x => ({ pieceId: x.pieceId, from: x.from, to: x.to, tier: x.tier }));
    const own = t.filter(x => x.tier === 'own').length;
    const buy = t.filter(x => x.tier === 'buy').length;
    const short = t.length - own - buy;
    const have = g.players[me]?.beltsRemaining ?? 0;
    const totals = have === 0 ? W.routeNoSupply(t.length, buy) : W.routeTotals(t.length, have, buy, short);
    v.instruction = totals;
    v.selection = { kind: 'belt', label: selectionLabel.belt };
    // Tapping another start point plans a new route.
    for (const p of routeEnds(g, me)) b.lit({ kind: 'point', pieceId: p.pieceId, point: p.position }, () => this.setMode({ k: 'belt', start: p }));
    const items: Item[] = [];
    const placeOwn = (): void => this.layPlan(false);
    const placeBuy = (): void => this.layPlan(true);
    const later = (): void => { this.mode = IDLE; };

    // Cancelling: what was laid of this route this turn can be picked up again; belts laid on an
    // earlier turn stay (they are no longer this turn's to take back).
    const laidNow = this.routeLaidThisTurn(g, me, legal);
    const laidBefore = (this.plan?.length ?? 0) - left.length - laidNow.length;
    const drop = (): void => { this.dropPlan(); this.mode = { k: 'belt', start: null }; };
    const takeBack = (): void => {
      this.dropPlan();
      this.mode = { k: 'belt', start: null };
      this.startQueue(laidNow.map((beltId): Action => ({ type: 'REMOVE_BELT', beltId })));
    };
    const partly = laidNow.length > 0 || laidBefore > 0;
    // The ✕ (and Escape) drops the plan like the cancel item; its name says which, and with part
    // of the route laid, one short line beside it says those belts stay.
    v.confirmBar = {
      confirm: false, rotate: false, cancel: true,
      cancelLabel: partly ? W.routeDropRest : W.routeCancel, ...(partly ? { note: W.routeDropRestNote } : {}),
    };
    const cancelItem = b.item(partly
      ? { id: 'route:cancel', label: W.routeDropRest, detail: W.routeDropRestDetail, enabled: true }
      : { id: 'route:cancel', label: W.routeCancel, detail: W.routeCancelDetail, enabled: true }, drop);
    const takeBackItem = laidNow.length > 0
      ? b.item({ id: 'route:takeBack', label: W.routeTakeBack, detail: W.routeTakeBackDetail(laidNow.length), enabled: true }, takeBack)
      : null;

    // Belts are at hand (in the supply or to buy) but the engine refuses the next one now: say
    // why for as long as the route is shown, and offer no Place button that would only fail.
    const refusal = refusalNow(g, me, left, t);
    if (refusal) {
      // Nothing of it can be laid now: every belt is drawn and counted as one for a later turn,
      // not as "from your supply" or "to buy now".
      v.route = t.map(x => ({ pieceId: x.pieceId, from: x.from, to: x.to, tier: 'cant' as const }));
      v.instruction = `${totals} ${partly ? W.routeRestRefused : W.routeRefused} ${refusalText(refusal)}`;
      items.push(cancelItem);
      if (takeBackItem) items.push(takeBackItem);
      items.push(b.item({ id: 'route:later', label: W.routeLater, detail: W.routeLaterDetail, enabled: true }, later));
      // The big button keeps the plan for a later turn; cancelling is the ✕ (and the list's item).
      v.primary = { label: W.routeLater, enabled: true };
      b.onPrimary = later;
      v.choices = { title: v.instruction, items };
      return true;
    }

    if (own === t.length) {
      v.primary = { label: W.routePlaceAll(own), enabled: true };
      b.onPrimary = placeOwn;
    } else {
      if (own > 0) items.push(b.item({ id: 'route:own', label: W.routePlaceOwn(own), detail: W.routeOwnDetail, enabled: true }, placeOwn));
      if (buy > 0) items.push(b.item({ id: 'route:buy', label: W.routeBuyPlace(buy, own + buy), detail: W.routeBuyDetail(buy * BELT_COST) + (g.players[me] ? keepText(g.players[me], new Array<number>(buy).fill(BELT_COST)) : ''), enabled: true }, placeBuy));
      const first = items[0];
      if (first) {
        v.primary = { label: first.label, enabled: true };
        b.onPrimary = first.id === 'route:own' ? placeOwn : placeBuy;
      } else {
        // Nothing can be laid now (no button with a zero count): the plan waits for a later turn.
        items.push(b.item({ id: 'route:later', label: W.routeLater, detail: W.routeLaterDetail, enabled: true }, later));
        v.instruction = `${totals} ${W.routeNothingNow}`;
        v.primary = { label: W.routeLater, enabled: true };
        b.onPrimary = later;
      }
    }
    items.push(cancelItem);
    if (takeBackItem) items.push(takeBackItem);
    v.choices = { title: totals, items };
    return true;
  }

  /** Lay the planned route from its start (buying first when asked); a refused belt stops it there. */
  private layPlan(withBuy: boolean): void {
    const g = this.game, me = this.me;
    if (!g || me === null || !this.plan) return;
    const left = remaining(g, me, this.plan);
    const r = placement(g, me, left, withBuy);
    if (r.placed === 0) {
      this.hintText = r.refusal ? refusalText(r.refusal) : W.routeBlocked;
      return;
    }
    this.mode = { k: 'route' };
    // Belts bought for the route: what paying for them leaves.
    const bought = r.actions.filter(x => x.type === 'BUY_BELT').length;
    const player = g.players[me];
    const k = bought > 0 && player ? keptAfter(player, new Array<number>(bought).fill(BELT_COST)) : null;
    if (k) this.hintText = W.paidKeep(bought * BELT_COST, k.kept, k.lost);
    this.startQueue(r.actions);
    if (r.refusal) this.hintText = refusalText(r.refusal);
  }

  /** Remove a belt: my belts that can be taken back are lit; one tap selects, the big button removes. */
  private buildRemove(b: Builder, legal: readonly Action[], m: Extract<Mode, { k: 'removeBelt' }>): boolean {
    const rms = ofType(legal, 'REMOVE_BELT');
    if (rms.length === 0) return false;
    const v = b.view;
    b.clearTargets();
    const sel = m.beltId ? rms.find(a => a.beltId === m.beltId) ?? null : null;
    // Once one is chosen only that belt glows, so it can be told apart from a belt beside or across
    // it on the same tile; the others still answer a tap (choosing them instead).
    for (const a of rms) {
      const t: Target = { kind: 'belt', beltId: a.beltId };
      const fn = (): void => this.setMode({ k: 'removeBelt', beltId: a.beltId === m.beltId ? null : a.beltId });
      if (sel && a.beltId !== sel.beltId) b.quiet(t, fn);
      else b.lit(t, fn);
    }
    // Say before the confirm which way the belt goes (RULES_CHANGES.md #54): laid this turn, back
    // to the player's own belts; laid earlier, back to the bank, to be bought again.
    const ownBack = !!sel && !!this.game && beltLaidThisTurn(this.game, sel.beltId);
    v.instruction = sel ? (ownBack ? W.removeConfirm : W.removeConfirmBank) : W.removePick;
    v.selection = { kind: 'belt', label: W.removeSelection };
    v.confirmBar = { confirm: !!sel, rotate: false, cancel: true, ...(sel ? { label: ownBack ? W.removeBelt : W.removeBeltToBank } : {}) };
    if (sel) b.onConfirm = (): void => this.send(sel, { k: 'removeBelt', beltId: null });
    return true;
  }

  // ── Teleporter (bank) ───────────────────────────────────────────────────────

  private buildTeleporter(b: Builder, g: GameState, legal: readonly Action[], m: Extract<Mode, { k: 'teleporter' }>): boolean {
    const tps = ofType(legal, 'PLACE_TELEPORTER');
    if (tps.length === 0) return false;
    const v = b.view;
    b.clearTargets();
    v.instruction = W.teleporterPick;
    v.selection = { kind: 'teleporter', label: selectionLabel.teleporter };
    v.confirmBar = { confirm: false, rotate: false, cancel: true };
    const spots = tps.map(a => tpSpotOf(a.pieceId, a.bufferType, a.inputIndex));
    this.teleporterTargets(b, g, spots, m.whichOn,
      pick => this.setMode({ ...m, pick, whichOn: null }),
      pieceId => this.setMode({ ...m, pick: null, whichOn: pieceId }));
    if (m.whichOn && !spots.some(s => s.pieceId === m.whichOn)) return false;
    if (m.pick) {
      const pick = m.pick;
      const tp = tps.find(a => sameSpot(tpSpotOf(a.pieceId, a.bufferType, a.inputIndex), pick));
      const piece = pieceById(g, pick.pieceId);
      if (!tp || !piece) return false;
      v.instruction = W.teleporterConfirm(spotWords(piece, pick), pieceName(piece.type), severalInputs(piece, pick));
      v.confirmBar = { confirm: true, rotate: false, cancel: true };
      b.onConfirm = (): void => this.send(tp);
    }
    return true;
  }

  /**
   * Light every spot a teleporter may go: each input on its own (#55) and the output. Tapping a
   * spot picks it; tapping the building picks its only spot or lists them (`whichOn`).
   */
  private teleporterTargets(
    b: Builder, g: GameState, spots: readonly TpSpot[], whichOn: string | null,
    pick: (p: TpSpot) => void,
    ask: (pieceId: string) => void,
  ): void {
    for (const o of spots) b.lit(spotTarget(o), () => pick(o));
    for (const id of new Set(spots.map(o => o.pieceId))) {
      const mine = spots.filter(o => o.pieceId === id);
      b.lit({ kind: 'piece', pieceId: id }, () => (mine.length === 1 ? pick(mine[0]!) : ask(id)));
    }
    const piece = whichOn ? pieceById(g, whichOn) : null;
    const here = spots.filter(o => o.pieceId === whichOn);
    if (!piece || here.length === 0) return;
    b.view.choices = {
      title: W.teleporterWhich,
      items: here.map(o => b.item({
        id: `buffer:${o.buffer}${o.input === null ? '' : `:${o.input}`}`, label: W.teleporterOn(spotWords(piece, o)),
        ...(o.buffer === 'input' && (piece.input?.slots.length ?? 0) > 1 ? { detail: W.inputHolds(holds(piece, o.input ?? 0)) } : {}),
        enabled: true,
      }, () => pick(o))),
    };
  }

  // ── Exchange ────────────────────────────────────────────────────────────────

  /** At a round end taken together: why breaking down a Tesseract waits (the engine would list it once the players before me have finished), or null. */
  private tesseractWait(g: GameState, player: Player): string | null {
    if (g.phase !== 'roundEnd' || player.inventory.tesseract <= 0) return null;
    return waitingMoves(g, player.id).tesseract ? tesseractWaitText(g, player.id, this.nameOf) : null;
  }

  private exchangeItems(b: Builder, player: Player, legal: readonly Action[]): Item[] {
    const g = this.game;
    const tWait = g ? this.tesseractWait(g, player) : null;
    return (['plate', 'sphere', 'tesseract'] as const).map(give => {
      const a = legal.find(x => x.type === 'EXCHANGE_MATERIALS' && x.give === give);
      const gets = EXCHANGE_GETS[give];
      const getsText = (Object.entries(gets) as [Material, number][]).map(([m, n]) => `${n} ${MATERIAL_NAME[m]}`).join(' + ');
      const over = (Object.entries(gets) as [Material, number][]).filter(([m, n]) => player.inventory[m] + n > INVENTORY_CAP).map(([m]) => m);
      const it: Item = {
        id: `exchange:${give}`,
        label: W.exchangeLabel(give, getsText),
        enabled: !!a,
        ...(over.length && a ? { detail: W.exchangeOverflow(materialList(over)), danger: true } : {}),
        ...(a ? {} : { reason: give === 'tesseract' && tWait ? tWait : W.exchangeNone(give) }),
      };
      return b.item(it, a ? (): void => this.send(a) : undefined);
    });
  }

  /** One material pressed in my inventory: what it breaks down into (and what the limit cuts), then confirm. */
  private buildExchangeOne(b: Builder, g: GameState, me: PlayerId, legal: readonly Action[], m: Extract<Mode, { k: 'exchangeOne' }>): boolean {
    const a = ofType(legal, 'EXCHANGE_MATERIALS').find(x => x.give === m.give);
    const out = a ? exchangeOutcome(g, me, m.give) : null;
    if (!a || !out) return false;
    const v = b.view;
    b.clearTargets();
    v.instruction = W.exchangeAsk(m.give, out.gets) + out.cut.map(([mat, n, got]) => W.exchangeCut(mat, n, got)).join('');
    v.selection = { kind: 'exchange', label: W.exchangeSelection(m.give) };
    v.confirmBar = { confirm: true, rotate: false, cancel: true, label: W.exchangeConfirm };
    b.onConfirm = (): void => this.send(a);
    return true;
  }

  // ── Leverage cards ──────────────────────────────────────────────────────────

  private buildCard(b: Builder, g: GameState, player: Player, legal: readonly Action[], m: Extract<Mode, { k: 'card' }>): boolean {
    const plays = ofType(legal, 'PLAY_CARD').filter(a => a.cardType === m.card);
    if (plays.length === 0) return false;
    const v = b.view;
    const name = CARD_NAME[m.card];
    b.clearTargets();
    v.selection = { kind: 'card', label: selectionLabel.card(name) };
    v.confirmBar = { confirm: false, rotate: false, cancel: true };
    const ready = (a: PlayCardAction, text: string): void => {
      v.instruction = text;
      v.confirmBar = { confirm: true, rotate: false, cancel: true };
      b.onConfirm = (): void => {
        if (a.cardType === 'productionIncrease') { this.piActive = true; this.send(a, { k: 'pi' }); }
        else this.send(a);
      };
    };

    if (NO_TARGET_CARDS.has(m.card)) {
      ready(plays[0]!, `${W.playCard(name)} ${CARD_TEXT[m.card]}`);
      return true;
    }

    switch (m.card) {
      case 'shortSale':
      case 'sinkHole': {
        for (const a of plays) {
          if (a.pieceId) { const id = a.pieceId; b.lit({ kind: 'piece', pieceId: id }, () => this.setMode({ ...m, a: id })); }
        }
        const module = [...player.controlModules].filter(x => x >= g.mineCount).sort((x, y) => x - y)[0] ?? 0;
        v.instruction = m.card === 'shortSale' ? W.shortSalePick(module) : W.sinkHolePick;
        if (m.a) {
          const a = plays.find(x => x.pieceId === m.a);
          const piece = pieceById(g, m.a);
          if (!a || !piece) return false;
          ready(a, m.card === 'shortSale' ? W.shortSaleConfirm(pieceName(piece.type), module) : W.sinkHoleConfirm(pieceName(piece.type), g.belts.filter(x => x.pieceId === piece.id).length));
        }
        return true;
      }
      case 'rdTaxWriteOff': {
        v.instruction = W.rdPick;
        const spots = plays.filter(a => a.pieceId && a.bufferType).map(a => tpSpotOf(a.pieceId!, a.bufferType!, a.inputIndex));
        this.teleporterTargets(b, g, spots, m.whichOn,
          p => this.setMode({ ...m, a: p.pieceId, spot: p, whichOn: null }),
          id => this.setMode({ ...m, a: null, spot: null, whichOn: id }));
        if (m.whichOn && !spots.some(s => s.pieceId === m.whichOn)) return false;
        if (m.spot) {
          const spot = m.spot;
          const a = plays.find(x => x.pieceId && x.bufferType && sameSpot(tpSpotOf(x.pieceId, x.bufferType, x.inputIndex), spot));
          const piece = pieceById(g, spot.pieceId);
          if (!a || !piece) return false;
          ready(a, W.rdConfirm(spotWords(piece, spot), pieceName(piece.type), severalInputs(piece, spot)));
        }
        return true;
      }
      case 'changingPriorities': {
        if (!m.a) {
          v.instruction = W.cpPickFrom;
          for (const id of new Set(plays.map(a => a.pieceId!))) {
            b.lit({ kind: 'piece', pieceId: id }, () => this.setMode({ ...m, a: id, b: null, module: null }));
          }
          return true;
        }
        const from = m.a;
        const fromPlays = plays.filter(a => a.pieceId === from);
        if (fromPlays.length === 0) return false;
        b.lit({ kind: 'piece', pieceId: from }, () => this.setMode({ ...m, a: null, b: null, module: null }));
        if (!m.b) {
          v.instruction = W.cpPickTo;
          for (const id of new Set(fromPlays.map(a => a.toPieceId!))) {
            b.lit({ kind: 'piece', pieceId: id }, () => {
              const mods = [...new Set(fromPlays.filter(a => a.toPieceId === id).map(a => a.controlModule!))];
              this.setMode({ ...m, b: id, module: mods.length === 1 ? mods[0]! : null });
            });
          }
          return true;
        }
        const to = m.b;
        const pairPlays = fromPlays.filter(a => a.toPieceId === to);
        if (pairPlays.length === 0) return false;
        b.lit({ kind: 'piece', pieceId: to }, () => this.setMode({ ...m, b: null, module: null }));
        const mods = [...new Set(pairPlays.map(a => a.controlModule!))].sort((x, y) => x - y);
        if (m.module === null) {
          v.instruction = W.cpPickModule;
          v.choices = {
            title: W.cpPickModule,
            items: mods.map(n => b.item({ id: `cpModule:${n}`, label: W.oldModule(n), enabled: true }, () => this.setMode({ ...m, module: n }))),
          };
          return true;
        }
        const a = pairPlays.find(x => x.controlModule === m.module);
        const fp = pieceById(g, from), tp = pieceById(g, to);
        if (!a || !fp || !tp) return false;
        // Moving their last Control Module off it: say what goes to the bank and what comes back (#58).
        ready(a, W.cpConfirm(m.module, pieceName(fp.type), pieceName(tp.type), lossIfModuleLeaves(fp, player.id)));
        return true;
      }
      default:
        return false;
    }
  }

  // ── Step 4: meeple ──────────────────────────────────────────────────────────

  private buildMeeple(b: Builder, g: GameState, me: PlayerId, player: Player, legal: readonly Action[]): boolean {
    const v = b.view;
    v.step = 'meeple';
    // Back to the actions step, right after Done with actions (#59): offered only when the engine
    // lists it; a meeple spot being chosen is dropped.
    const back = legal.find(a => a.type === 'UNDO_END_ACTIONS');
    if (back) {
      v.back = b.item({ id: 'back:actions', label: W.backToActions, detail: W.backToActionsDetail, enabled: true },
        () => { this.queue = []; this.send(back); });
    }
    const end = legal.find(a => a.type === 'END_TURN');
    const places = ofType(legal, 'PLACE_MEEPLE');
    // Leverage cards (or a Production Increase) are still playable here, before and after the meeple is down.
    const cardsLeft = legal.some(a => a.type === 'PLAY_CARD') || this.piActions(g, me).length > 0;
    if (places.length === 0) {
      // Nothing to choose: one explicit button ends the turn.
      const placed = !!player.meepleOnPieceId;
      v.instruction = placed ? (cardsLeft ? W.meepleDoneCards : W.meepleDone) : W.noMeepleSpot;
      v.primary = { label: placed ? W.endTurn : W.noMeepleSpotEnd, enabled: !!end, ends: true };
      if (end) b.onPrimary = (): void => this.send(end);
      if (isExtraMode(this.mode)) return this.buildExtra(b, g, me, player, legal);
      // Nothing picked up: ending the turn is what is left, so the device may end it by itself.
      if (this.mode.k === 'idle') this.markAuto(v, g, me, legal);
      return this.mode.k === 'idle';
    }
    v.primary = { label: W.meepleChoose, enabled: false, hint: W.meepleChooseWhy };
    v.instruction = W.meeplePlace;
    if (isExtraMode(this.mode)) return this.buildExtra(b, g, me, player, legal);
    // A building is lit as a whole; on a Mine only the points the engine lists (its resource and
    // upgrade point, each its own target): the Mine itself is not lit, so a tap on the point
    // chooses it at once and a tap elsewhere on the Mine chooses nothing.
    for (const a of places) {
      if (a.slotIndex === undefined) {
        b.lit({ kind: 'piece', pieceId: a.pieceId }, () => this.setMode({ k: 'meeple', pieceId: a.pieceId, slot: null }));
      } else {
        const slot = a.slotIndex;
        b.lit({ kind: 'mineSlot', pieceId: a.pieceId, slot }, () => this.setMode({ k: 'meeple', pieceId: a.pieceId, slot }));
      }
    }
    const m = this.mode;
    if (m.k === 'idle') return true;
    v.selection = { kind: 'meeple', label: selectionLabel.meeple };
    v.confirmBar = { confirm: false, rotate: false, cancel: true };
    if (m.k !== 'meeple') return false;
    const a = places.find((x: PlaceMeepleAction) => x.pieceId === m.pieceId && (m.slot === null ? x.slotIndex === undefined : x.slotIndex === m.slot));
    const piece = pieceById(g, m.pieceId);
    if (!a || !piece) return false;
    const where = piece.type === 'mine' ? (m.slot === 1 ? W.upgradePoint : W.resourcePoint) : pieceName(piece.type);
    const gain = piece.type === 'mine' && m.slot !== null ? this.mineGain(g, piece.id, m.slot) : null;
    v.instruction = gain ? W.meepleConfirmGain(where, gain.what) + gain.cut : W.meepleConfirm(where);
    v.meeplePick = { pieceId: m.pieceId, slot: m.slot };
    v.confirmBar = { confirm: true, rotate: false, cancel: true };
    // Placing the meeple is the last thing a turn needs: the turn then ends by itself.
    b.onConfirm = (): void => { this.mode = IDLE; this.startQueue([a, { type: 'END_TURN' }]); };
    return true;
  }

  /**
   * What my meeple on this Mine point would gain at the end of the round, as things stand (the
   * engine's own reward table), and a note when the limit of 6 would cut it.
   */
  private mineGain(g: GameState, mineId: string, slot: number): { what: string; cut: string } | null {
    const r = mineSlotReward(g, mineId, slot);
    const player = this.me !== null ? g.players[this.me] : undefined;
    if (!r || !player) return null;
    if (r.kind === 'credits') return { what: W.meepleGainUpgrades(r.amount), cut: '' };
    const fits = cappedAmount(player.inventory, r.material, r.amount);
    return {
      what: W.meepleGainMaterial(r.amount, r.material),
      cut: fits < r.amount ? W.meepleGainCut(r.material, player.inventory[r.material], fits) : '',
    };
  }

  // ── Round end ───────────────────────────────────────────────────────────────

  private buildRoundEnd(b: Builder, g: GameState, me: PlayerId, player: Player, legal: readonly Action[]): boolean {
    const v = b.view;
    v.step = 'roundEnd';
    const together = roundEndFacts(g, me) !== null;
    v.instruction = this.roundEndIntro(g, player, together);
    v.notes = [...roundEndNotes(g, me, this.nameOf), ...this.upgradableSkipped(g, me, legal)];
    // Done is listed plain (the free Leverage card) and, when the engine offers it to me, with Ore
    // instead (#68): then the big button finishes taking the card and a second button takes the Ore.
    const end = legal.find(a => a.type === 'END_ACTIONS' && a.take === undefined) ?? legal.find(a => a.type === 'END_ACTIONS' && a.take !== 'ore');
    const oreEnd = legal.find(a => a.type === 'END_ACTIONS' && a.take === 'ore');
    const ore = oreEnd ? oreChoiceFor(g, me) : 0;
    // The big button names the card only when finishing leads to one (a hand-out is coming and a
    // card can be drawn); at the last round end, or with no card left, it is the plain Finish.
    const card = oreEnd !== undefined && freeCardComing(g);
    v.primary = { label: card ? W.roundEndDoneCard : together ? W.roundEndDoneTogether : W.roundEndDone, enabled: !!end, ends: true };
    if (card && ore > 0) v.notes = [...v.notes, W.roundEndChoiceNote(ore, oreInsteadAmount(g))];
    // Finishing while the free claim still waits for an earlier player, or with free upgrades left
    // that the engine lets me use now, gives them up: ask first (finishQuestion.ts).
    const finish = (a: Action): void => { if (finishQuestion(g, me, legal, a)) this.setMode({ k: 'finishAsk', take: a }); else this.send(a); };
    if (end) b.onPrimary = (): void => finish(end);
    if (oreEnd && ore > 0) {
      v.oreInstead = { ...b.item({ id: 'roundEnd:ore', label: W.roundEndDoneOreLabel(ore), enabled: true }, () => finish(oreEnd)), ore };
    }
    const pieces = new Set<string>();
    // Where only an Ore could be loaded that a Mine brings by itself (needlessLoad.ts): not lit, but a
    // tap still opens the menu.
    const unlit = new Set<string>();
    for (const a of legal) {
      if (a.type === 'LOAD_BUILDING_INPUT' && needlessOreLoad(g, me, a)) { unlit.add(a.pieceId); continue; }
      if (a.type === 'LOAD_BUILDING_INPUT' || a.type === 'OPERATE_BUILDING' || a.type === 'COLLECT_OUTPUT'
        || a.type === 'CLAIM_BUILDING' || a.type === 'UPGRADE_BUILDING') pieces.add(a.pieceId);
    }
    // While "Run and collect" is on its way (two moves), its building takes no other choice.
    const chaining = this.queue.length > 0 || this.queueSent !== null
      ? new Set([...this.queue, ...(this.queueSent ? [this.queueSent] : [])].flatMap(a => ('pieceId' in a && typeof a.pieceId === 'string' ? [a.pieceId] : [])))
      : null;
    for (const id of chaining ?? []) pieces.delete(id);
    // The meeple's building is lit only when something can be done there; a tap on it otherwise
    // says why it cannot run (whyNot).
    this.lightMenus(b, g, player, legal, pieces);
    for (const id of unlit) {
      if (!pieces.has(id) && !chaining?.has(id)) b.quiet({ kind: 'piece', pieceId: id }, () => this.setMode({ k: 'menu', pieceId: id }));
    }
    // What can be done at each lit tile, as symbols (owner's item 13); none on a building in a chain.
    v.tileSymbols = tileSymbols(g, me, legal).filter(r => !chaining?.has(r.pieceId));
    const m = this.mode;
    if (chaining && (m.k === 'menu' || m.k === 'runCollect') && chaining.has(m.pieceId)) this.mode = IDLE;
    const cur = this.mode;
    switch (cur.k) {
      case 'idle': return true;
      case 'runCollect': {
        // Several ways to run the meeple's building: choose one; each is followed by the collect.
        const pieceId = cur.pieceId;
        const piece = pieceById(g, pieceId);
        const runs = ofType(legal, 'OPERATE_BUILDING').filter(a => a.pieceId === pieceId && a.ownerId === undefined && collectAfterRun(g, me, a) !== null);
        if (!piece || runs.length === 0) return false;
        const plant = piece.type === 'powerPlant';
        v.choices = {
          title: W.runCollectPick,
          items: runs.map(a => {
            const sup = a.supply ?? [];
            return b.item({
              id: `runCollect:${sup.join(',') || 'plain'}`, symbol: 'runCollect', enabled: true, materials: [...sup],
              label: sup.length === 0 ? (plant ? W.runPlantAsIs(runPreview(piece, player)?.gain ?? 0) : W.runAsIs) : W.provide(supplyWords(sup)),
            }, () => this.runAndCollect(a));
          }),
        };
        v.selection = { kind: 'building', label: selectionLabel.building(pieceName(piece.type)) };
        v.confirmBar = { confirm: false, rotate: false, cancel: true };
        return true;
      }
      case 'menu': return this.buildMenu(b, g, me, player, legal, cur.pieceId);
      case 'claim': return this.buildClaim(b, g, legal, cur);
      case 'upgradeOld': return this.buildUpgradeOld(b, g, legal, cur);
      case 'upgrade': return this.buildUpgrade(b, g, legal, cur);
      case 'exchange': {
        const items = this.exchangeItems(b, player, legal);
        if (!items.some(i => i.enabled)) return false;
        v.choices = { title: W.exchangeTitle, items };
        v.confirmBar = { confirm: false, rotate: false, cancel: true };
        return true;
      }
      case 'exchangeOne': return this.buildExchangeOne(b, g, me, legal, cur);
      case 'finishAsk': {
        // The Done chosen (the card, or the Ore), if the engine still lists it.
        const take = cur.take && legal.some(a => sameMove(a, cur.take!)) ? cur.take : end;
        // The question goes once nothing would be given up any more.
        const q = take ? finishQuestion(g, me, legal, take) : null;
        if (!take || !q) return false;
        // The answer that finishes keeps the choice made with the button pressed: the card or the Ore.
        v.choices = {
          title: q.title,
          items: [
            b.item({ id: 'finish:yes', label: q.yes, detail: q.yesDetail, enabled: true, danger: true }, () => this.send(take)),
            b.item({ id: 'finish:no', label: q.no, detail: q.noDetail, enabled: true }, () => { this.mode = IDLE; }),
          ],
        };
        v.confirmBar = { confirm: false, rotate: false, cancel: true };
        return true;
      }
      case 'loadAsk': {
        const load = ofType(legal, 'LOAD_BUILDING_INPUT').find(a => sameMove(a, cur.load));
        const q = load ? loadQuestion(g, me, load) : null;
        if (!load || !q) return false;
        v.choices = {
          title: q.title,
          items: [
            b.item({ id: 'load:yes', label: q.yes, detail: q.yesDetail, enabled: true }, () => this.send(load)),
            b.item({ id: 'load:no', label: q.no, detail: q.noDetail, enabled: true }, () => this.setMode({ k: 'menu', pieceId: load.pieceId })),
          ],
        };
        v.confirmBar = { confirm: false, rotate: false, cancel: true };
        return true;
      }
      default: return false;
    }
  }

  /**
   * The round-end instruction from the state (what is left to use): the free upgrades left and,
   * once one is used, the building the rest are tied to; Mine credits; the meeple's building.
   */
  private roundEndIntro(g: GameState, player: Player, together: boolean): string {
    const parts: string[] = [];
    const n = player.freeUpgradesRemaining;
    if (n > 0) {
      const tied = player.freeUpgradePieceId === null ? undefined : pieceById(g, player.freeUpgradePieceId);
      parts.push(tied ? W.freeUpgradesTiedPart(n, pieceName(tied.type)) : W.freeUpgradesPart(n));
    }
    if (player.freeActionCredits > 0) parts.push(W.mineCreditsPart(player.freeActionCredits));
    const meeple = player.meepleOnPieceId === null || player.meepleSlotIndex !== null ? undefined : pieceById(g, player.meepleOnPieceId);
    if (meeple && isBuilding(meeple) && meeple.claims.some(c => c.ownerId === player.id)) parts.push(W.meepleBuildingPart);
    return W.roundEndIntro(together, parts);
  }

  /** My buildings whose Control Module cannot be rolled but can be upgraded now: one line each. */
  private upgradableSkipped(g: GameState, me: PlayerId, legal: readonly Action[]): string[] {
    const out: string[] = [];
    for (const piece of g.board) {
      if (!piece.claims.some(c => c.ownerId === me)) continue;
      const ups = skippedUpgrades(g, me, piece, legal);
      if (ups.length === 0) continue;
      const m = skippedOn(g, me, piece).find(x => ups.some(a => a.oldModule === x));
      if (m !== undefined) out.push(W.skippedUpgradable(m, pieceName(piece.type), g.mineCount));
    }
    return out;
  }

  // ── Bank and hand (always shown while seated) ───────────────────────────────

  private gate(g: GameState, myTurn: boolean, pending: boolean, roundEndToo: boolean): string | null {
    if (pending) return W.decideFirst;
    if (!myTurn) return this.me === null ? W.notYourTurn : this.offTurn(g, this.me);
    if (g.phase === 'actions') return null;
    if (roundEndToo && g.phase === 'roundEnd') return null;
    return roundEndToo ? W.onlyActionsOrRoundEnd : W.onlyActions;
  }

  private bankItems(b: Builder, g: GameState, player: Player, legal: readonly Action[], myTurn: boolean, pending: boolean): Item[] {
    const gate = this.gate(g, myTurn, pending, false);
    const worth = inventoryValue(player);
    const has = (t: Action['type']): boolean => legal.some(a => a.type === t);
    const items: Item[] = [];
    const add = (it: Omit<Item, 'enabled' | 'reason'>, enabled: boolean, reason: () => string, fn: () => void): void => {
      items.push(b.item(enabled ? { ...it, enabled } : { ...it, enabled, reason: gate ?? reason() }, enabled ? fn : undefined));
    };

    const canPlan = gate === null && this.me !== null && routeEnds(g, this.me).length > 0;
    add({ id: 'bank:placeBelt', label: W.bankPlaceBelt, detail: W.bankPlaceBeltDetail(player.beltsRemaining) }, canPlan,
      () => W.noBeltPoint, () => this.setMode({ k: 'belt', start: null }));
    add({ id: 'bank:removeBelt', label: W.bankRemoveBelt, detail: W.bankRemoveBeltDetail }, has('REMOVE_BELT'),
      () => W.noBeltToRemove, () => this.setMode({ k: 'removeBelt', beltId: null }));
    const keep = (price: number): string => keepText(player, [price]);
    add({ id: 'bank:buyBelt', label: W.bankBuyBelt, detail: W.price(BELT_COST) + keep(BELT_COST), price: BELT_COST }, has('BUY_BELT'),
      () => W.cantAfford(BELT_COST, worth), () => this.send({ type: 'BUY_BELT' }));
    add({ id: 'bank:undoBelts', label: W.bankUndoBelts, detail: W.bankUndoDetail(g.beltsPlacedThisTurn.length) }, has('UNDO_BELTS'),
      () => W.noBeltsThisTurn, () => this.send({ type: 'UNDO_BELTS' }));
    const cc = cardCost(g.mineCount);
    // The deck runs out only when the discard pile is empty too: it is shuffled into a new deck (RULES_CHANGES.md #48).
    add({ id: 'bank:buyCard', label: W.bankBuyCard, detail: W.cardPriceDetail(cc, g.cardDeck.length, g.cardDiscard.length) + keep(cc), price: cc }, has('BUY_CARD'),
      () => (cardsLeftToDraw(g) === 0 ? W.deckEmpty : W.cantAfford(cc, worth)), () => this.send({ type: 'BUY_CARD' }, this.modeAfterBuy()));
    const mp = nextMinePrice(g, MINE_COSTS);
    add({ id: 'bank:buyMine', label: W.bankBuyMine, detail: mp === null ? W.allMinesIn : W.price(mp) + keep(mp), ...(mp === null ? {} : { price: mp }) }, has('BUY_MINE'),
      () => (mp === null ? W.allMinesIn : g.pendingMineIds.length > 0 ? W.mineDropPending : W.cantAfford(mp, worth)),
      () => this.setMode({ k: 'place', src: { kind: 'buyMine' }, coord: null, rotation: 0, auto: false }));
    const tpPrice = teleporterCost(g.globalTeleporterCount);
    add({ id: 'bank:teleporter', label: W.bankTeleporter, detail: W.teleporterPrice(tpPrice) + keep(tpPrice), price: tpPrice }, has('PLACE_TELEPORTER'),
      () => this.teleporterReason(g, player, tpPrice, worth),
      () => this.setMode({ k: 'teleporter', pick: null, whichOn: null }));
    const exGate = this.gate(g, myTurn, pending, true);
    const exOk = has('EXCHANGE_MATERIALS');
    items.push(b.item(exOk
      ? { id: 'bank:exchange', label: W.bankExchange, detail: W.bankExchangeDetail, enabled: true }
      : { id: 'bank:exchange', label: W.bankExchange, detail: W.bankExchangeDetail, enabled: false, reason: exGate ?? (myTurn ? this.tesseractWait(g, player) : null) ?? W.nothingToExchange },
    exOk ? (): void => this.setMode({ k: 'exchange' }) : undefined));
    // A Production Increase played this turn with upgrades left: spend them now, in any step of the turn.
    const me = this.me;
    if (me !== null && myTurn && !pending && g.productionIncreaseBudget > 0 && this.piActions(g, me).length > 0) {
      const inPi = this.mode.k === 'pi' || (this.mode.k === 'idle' && this.piActive);
      items.push(b.item(inPi
        ? { id: 'bank:pi', label: W.piSpend, detail: W.piSpendDetail(g.productionIncreaseBudget), enabled: false, reason: W.piSpending }
        : { id: 'bank:pi', label: W.piSpend, detail: W.piSpendDetail(g.productionIncreaseBudget), enabled: true },
      inPi ? undefined : (): void => { this.piActive = true; this.mode = { k: 'pi' }; }));
    }
    return items;
  }

  /**
   * Why no teleporter can be placed now (in my Actions step), asked of the engine: none left, or
   * the price (the engine lists teleporters once the same state with plenty of materials does),
   * or no buffer of mine is free.
   */
  private teleporterReason(g: GameState, player: Player, price: number, worth: number): string {
    if (player.teleportersRemaining <= 0) return W.noTeleporters;
    if (!teleporterSpotFree(g, player.id)) return W.noFreeBuffer;
    // Otherwise the materials are the problem: paid with change, only their total value counts.
    return W.cantAfford(price, worth);
  }

  /** Plate, Sphere, Tesseract in my materials: pressing one offers to break it down, when the engine allows it. */
  private inventoryItems(b: Builder, g: GameState, player: Player, legal: readonly Action[], myTurn: boolean, pending: boolean): Item[] {
    const gate = this.gate(g, myTurn, pending, true);
    const tWait = myTurn ? this.tesseractWait(g, player) : null;
    return (['plate', 'sphere', 'tesseract'] as const).map(give => {
      const a = ofType(legal, 'EXCHANGE_MATERIALS').find(x => x.give === give);
      const gets = (Object.entries(EXCHANGE_GETS[give]) as [Material, number][]).map(([m, n]) => amountOf(n, m)).join(' and ');
      const it: Item = a
        ? { id: `inv:${give}`, label: MATERIAL_NAME[give], detail: W.exchangeInvDetail(give, gets), enabled: true }
        : {
          id: `inv:${give}`, label: MATERIAL_NAME[give], enabled: false,
          reason: player.inventory[give] <= 0 ? W.exchangeNone(give) : gate ?? (give === 'tesseract' && tWait ? tWait : W.nothingHere),
        };
      return b.item(it, a ? (): void => this.setMode({ k: 'exchangeOne', give }) : undefined);
    });
  }

  private handItems(b: Builder, g: GameState, player: Player, legal: readonly Action[], myTurn: boolean, pending: boolean): PlayView['hand'] {
    const counts = new Map<CardType, number>();
    for (const c of player.hand) counts.set(c, (counts.get(c) ?? 0) + 1);
    const out: PlayView['hand'] = [];
    for (const [card, n] of counts) {
      const plays = ofType(legal, 'PLAY_CARD').filter(a => a.cardType === card);
      const enabled = plays.length > 0;
      let reason: string | undefined;
      if (!enabled) {
        const over = playersOverHandLimit(g);
        if (pending) reason = W.decideFirst;
        // Between the rounds (#63) nobody plays a card, the player placing a free Overstock Supplies included.
        else if (g.phase === 'cardDeal') reason = W.cardOwnTurnOnly;
        else if (myTurn && over.length > 0) reason = over.includes(player.id) ? W.discardPick : W.waitingDiscard(over.map(id => this.nameOf(id)));
        else if (!myTurn) reason = this.offTurn(g, player.id);
        else if (g.phase === 'roundEnd' || g.phase === 'setupClaimPF' || g.phase === 'setupClaimPP') reason = W.cardOwnTurnOnly;
        else if (g.cardsPlayedThisTurn >= MAX_CARDS_PLAYED_PER_TURN) reason = W.cardsMaxed;
        else if (card === 'scoutingDrone' && g.phase === 'placePiece' && (g.drawnStackIndex ?? null) !== null) reason = W.droneBeforeDraw;
        // The pieces left lie under a dropped Mine that waits to be placed (#70).
        else if (card === 'scoutingDrone' && g.stacks.some((s, i) => s.pieces.length > 0 && coveredByWaitingMine(g, i))) reason = W.droneMineFirst(waitingMineLabel(g));
        else if (card === 'shortSale' && !player.controlModules.some(x => x >= g.mineCount)) reason = W.cardNoModule(g.mineCount);
        else if (card === 'rdTaxWriteOff' && player.teleportersRemaining <= 0) reason = W.cardNoTeleporters;
        else reason = W.cardNoTarget;
      }
      const it: Item = { id: `card:${card}`, label: W.cardCount(CARD_NAME[card], n), count: n, enabled, ...(reason ? { reason } : {}) };
      b.item(it, enabled ? (): void => this.setMode(card === 'scoutingDrone'
        ? { k: 'drone' }
        : { k: 'card', card, a: null, b: null, module: null, spot: null, whichOn: null }) : undefined);
      out.push({ ...it, card, text: CARD_TEXT[card] });
    }
    return out;
  }

  // ── Why not? ────────────────────────────────────────────────────────────────

  private inBeltMode(): boolean {
    const k = this.mode.k;
    return k === 'belt' || k === 'route';
  }

  /**
   * Why a belt cannot end at this point: ask the engine. With a start chosen, the belt (or route)
   * from it; otherwise a belt from this point to any other point of its piece, on the planning
   * state (so a missing belt in the supply is not the reason given).
   */
  private whyNotPoint(g: GameState, me: PlayerId, pieceId: string, point: number): string {
    if (g.phase !== 'actions') return W.nothingHere;
    const m = this.mode;
    if (m.k === 'belt' && m.start) {
      if (m.start.pieceId === pieceId) {
        const r = applyAction(planningStateOf(g, me), { type: 'PLACE_BELT', pieceId, fromPoint: m.start.position, toPoint: point });
        if (!r.ok) return refusalText(r.error);
      }
      return W.noRoute;
    }
    // Outside Lay a belt, a point where belts could start: say how to lay them.
    if (m.k !== 'belt' && m.k !== 'route' && routeEnds(g, me).some(p => p.pieceId === pieceId && p.position === point)) return W.layBeltFirst;
    const plan = planningStateOf(g, me);
    let first: string | null = null;
    for (const other of piecePoints(g, pieceId)) {
      if (other === point) continue;
      const r = applyAction(plan, { type: 'PLACE_BELT', pieceId, fromPoint: point, toPoint: other });
      if (r.ok) return W.nothingHere;
      // The reasons about this point come before ones about the other end.
      if (first === null && r.error.code !== 'POINTS_TOO_CLOSE' && r.error.code !== 'SAME_POINT') first = refusalText(r.error);
    }
    return first ?? W.noBeltEndsHere;
  }

  private whyNot(t: Target): string | null {
    const g = this.game, me = this.me;
    if (!g || me === null || g.gameOver) return null;
    if (g.pendingFactoryOps.some(e => e.ownerId === me)) return W.promptHint;
    if (!this.canAct(g, me)) return this.offTurn(g, me);
    // Several piles open: anything but a pile waits for the draw.
    if (t.kind !== 'stack' && g.phase === 'placePiece' && legalFor(g, me).some(a => a.type === 'DRAW_PIECE')) return W.drawFirst;
    switch (t.kind) {
      case 'cell':
        if (g.phase === 'placePiece' && legalFor(g, me).some(a => a.type === 'DRAW_PIECE')) return W.drawFirst;
        if (g.phase === 'placeMeeple' && legalFor(g, me).some(a => a.type === 'PLACE_MEEPLE')) return W.meepleOffTarget;
        return this.mode.k === 'place' || g.phase === 'placePiece' ? W.notAdjacent : W.nothingHere;
      case 'stack': {
        const s = g.stacks[t.index as 0 | 1 | 2];
        if (!s) return W.nothingHere;
        if (!s.available || (s.pieces.length > 0 && coveredByWaitingMine(g, t.index))) return W.stackLocked;
        if (s.pieces.length === 0) return W.stackEmpty;
        const drawn = g.drawnStackIndex ?? null;
        if (g.phase === 'placePiece' && drawn !== null && drawn !== t.index) return W.notDrawnPile(drawn + 1);
        if (g.phase !== 'placePiece') return W.pileNotNow;
        // The face-up piece of the pile in play: say what it is and where it goes.
        const top = s.pieces[0];
        if (top && revealedStackOf(g) === t.index && legalFor(g, me).some(a => a.type === 'PLACE_PIECE')) return W.pileTopPlace(pieceName(top.type));
        return W.nothingHere;
      }
      case 'piece': case 'buffer': case 'mineSlot': {
        // In a belt mode a tap there was meant for a connection point: explain the point.
        if (this.inBeltMode()) return t.kind === 'buffer' ? W.bufferNoBelt : W.noBeltEndsHere;
        // Step 4: on a Mine only its glowing points take the meeple.
        if (g.phase === 'placeMeeple' && pieceById(g, t.pieceId)?.type === 'mine'
          && legalFor(g, me).some(a => a.type === 'PLACE_MEEPLE')) return W.meepleOffTarget;
        // A building with only greyed-out entries (the meeple's building that already ran): say why.
        const greyed = this.menuReason(g, me, t.pieceId);
        if (greyed) return greyed;
        const piece = pieceById(g, t.pieceId);
        if (piece && piece.claims.length > 0 && !piece.claims.some(c => c.ownerId === me)) return W.notYourBuilding;
        // My building with a Control Module that cannot be rolled: say so.
        const skipped = piece ? skippedNote(g, me, piece, legalFor(g, me), true) : null;
        if (skipped) return skipped;
        return W.nothingHere;
      }
      case 'belt': {
        const belt = g.belts.find(x => x.id === t.beltId);
        return belt && belt.ownerId !== me ? W.notYourBelt : W.nothingHere;
      }
      case 'point': return this.whyNotPoint(g, me, t.pieceId, t.point);
      // The deck: the same reason the bank's Leverage card gives (empty deck, price, not now).
      case 'deck': return this.current.reasons.get('bank:buyCard')
        ?? (legalFor(g, me).some(a => a.type === 'BUY_CARD') ? W.deckFinishFirst : W.nothingHere);
      case 'discard': return null;
    }
  }
}

// ── Module-level helpers ──────────────────────────────────────────────────────

/** The round-end symbol of a building menu entry, by its id (tileSymbols.ts), or null. */
function menuSymbol(id: string): TileSymbol | null {
  if (id === 'menu:runCollect') return 'runCollect';
  if (id === 'menu:run' || id.startsWith('menu:run:')) return 'run';
  if (id === 'menu:collect') return 'collect';
  if (id.startsWith('menu:load:')) return 'load';
  if (id.startsWith('menu:claim:')) return 'claim';
  if (id.startsWith('menu:upgrade:')) return 'upgrade';
  return null;
}

/** The belt points of a piece's template (config data), to ask the engine about a tapped point. */
function piecePoints(g: GameState, pieceId: string): number[] {
  const piece = g.board.find(p => p.id === pieceId);
  if (!piece) return [];
  return pieceTemplate(piece).points.filter(d => d.enabled && d.role === 'belt').map(d => d.position);
}

function stepIndexOf(g: GameState): 1 | 2 | 3 | 4 | null {
  switch (g.phase) {
    case 'placePiece': return 1;
    case 'roll': return 2;
    case 'actions': return 3;
    case 'placeMeeple': return 4;
    default: return null;
  }
}

/**
 * My 18 Control Modules: on the board, in the tray, or in the tray but skipped (below the number
 * of Mines in play, moduleBelowFloor). A skipped module's tap says why (its reason in `b`).
 */
function baseTray(b: Builder, player: Player, mineCount: number): TrayEntry[] {
  const inTray = new Set(player.controlModules);
  return Array.from({ length: CONTROL_MODULE_MAX }, (_, i): TrayEntry => {
    const module = i + 1;
    if (!inTray.has(module)) return { module, state: 'onBoard' };
    if (!moduleBelowFloor(module, mineCount)) return { module, state: 'inTray' };
    b.item({ id: `module:${module}`, label: '', enabled: false, reason: W.moduleSkipped(module, mineCount) });
    return { module, state: 'skipped', label: W.moduleSkippedLabel(module, mineCount) };
  });
}

/**
 * " · You keep 1 Plate and 2 Ore" when paying `prices` (one purchase each, with change) gives
 * change back; empty when it is paid with exactly what is handed in, or cannot be paid.
 */
export function keepText(player: Player, prices: readonly number[]): string {
  const k = keptAfter(player, prices);
  return k ? W.payKeep(k.kept, k.lost) : '';
}

/** What paying `prices` with change leaves, in words ("1 Plate and 2 Ore"); null when no change comes back. */
function keptAfter(player: Player, prices: readonly number[]): { kept: string; lost: number } | null {
  const pay = paymentWithChange(player.inventory, prices);
  if (!pay) return null;
  const held = [...MATERIALS].reverse().filter(m => pay.kept[m] > 0).map(m => amountOf(pay.kept[m], m));
  const kept = held.length === 0 ? 'nothing'
    : held.length === 1 ? held[0]! : `${held.slice(0, -1).join(', ')} and ${held[held.length - 1]!}`;
  return { kept, lost: pay.lost };
}

function runBlockText(why: string, need: number, have: number): string {
  switch (why) {
    case 'alreadyRan': return W.alreadyRan;
    case 'powerFull': return W.powerFull;
    case 'outputFull': return W.outputFull;
    case 'loadFirst': return W.loadFirst;
    case 'badRecipe': return W.badRecipe;
    case 'needPower': return W.needPower(need, have);
    default: return W.nothingHere;
  }
}
