// Where the interface marks the suggested move: the NEXT thing to tap for it, at whatever step of
// the gesture the player is in. A suggestion is one engine action; the interface makes it with one
// gesture of one or more taps (choose a stack, a space, a rotation; a building, a menu entry, a
// Control Module; two connection points). This reads what the play controller offers now (its
// view, and which gesture step it is in) and picks, among the things it already offers, the one
// that leads to the suggested action (or, for a line of belts, to the whole line: line.ts). It never decides what is legal: a mark only ever lands on a
// lit target, an enabled item, the primary button, confirm or rotate that the view offers.

import type { Action, PlayCardAction } from '../engine/actions';
import type { Material } from '../engine/state';
import type { PlayGesture, PlayView } from '../play';
import { targetKey } from '../play';
import type { Target } from '../table/types';
import type { BeltLine } from './line';

export interface Marks {
  /** Things on the table to mark (each one lit by the play controller). */
  readonly targets: readonly Target[];
  /** Item ids to mark: bank, building menu, choices, prompt options, `card:<type>`, `inv:<material>`. */
  readonly items: readonly string[];
  /** Control Modules to mark in the tray. */
  readonly modules: readonly number[];
  readonly primary: boolean;
  readonly confirm: boolean;
  readonly rotate: boolean;
  /** The player has started a different gesture: the text stays, nothing is marked (their choice is not fought). */
  readonly offPath: boolean;
  /** What to tap next, in words ("Tap the marked space."), or null when nothing is marked. */
  readonly next: string | null;
}

const NONE: Marks = { targets: [], items: [], modules: [], primary: false, confirm: false, rotate: false, offPath: false, next: null };
const OFF: Marks = { ...NONE, offPath: true, next: 'You are in the middle of another move: finish it, or cancel it (✕) to follow the tip.' };

/** Cards played with no choice on the table: a tap on the card, then Confirm. */
const NO_TARGET_CARDS: ReadonlySet<string> = new Set(['embezzlement', 'netSurplusSellOff', 'productionIncrease', 'personalJetPack', 'assetForfeiture']);

type Item = { id: string; label: string; enabled: boolean; materials?: Material[] };

function allItems(v: PlayView): Item[] {
  return [
    ...v.bank, ...v.inventory, ...v.hand, ...(v.menu?.items ?? []), ...(v.choices?.items ?? []),
    ...v.prompts.flatMap(p => p.options),
    ...(v.discard ? [...v.discard.cards, v.discard.confirm] : []),
    // Finishing the round-end steps with Ore instead of the free card (#68).
    ...(v.oreInstead ? [v.oreInstead] : []),
  ];
}

const isLit = (v: PlayView, t: Target): boolean => {
  const k = targetKey(t);
  return v.targets.some(x => targetKey(x) === k);
};

const TARGET_WORDS: Record<Target['kind'], string> = {
  cell: 'Tap the marked space.',
  piece: 'Tap the marked piece.',
  point: 'Tap the marked connection point.',
  buffer: 'Tap the marked input or output.',
  mineSlot: 'Tap the marked point on the Mine.',
  belt: 'Tap the marked belt.',
  stack: 'Tap the marked stack.',
  deck: 'Tap the Leverage deck.',
  discard: 'Tap the discard pile.',
};

function target(v: PlayView, t: Target): Marks {
  if (isLit(v, t)) return { ...NONE, targets: [t], next: TARGET_WORDS[t.kind] };
  // A Mine point or one input stands for its piece where only the piece is lit.
  if (t.kind === 'mineSlot' || t.kind === 'buffer' || t.kind === 'point') {
    const p: Target = { kind: 'piece', pieceId: t.pieceId };
    if (isLit(v, p)) return { ...NONE, targets: [p], next: TARGET_WORDS.piece };
  }
  return NONE;
}

function item(v: PlayView, id: string, extra: Target[] = []): Marks {
  const it = allItems(v).find(i => i.id === id && i.enabled);
  if (!it) return NONE;
  return { ...NONE, items: [id], targets: extra.filter(t => isLit(v, t)), next: `Press “${it.label}”.` };
}

/** An item that hands over exactly `supply` (a run through the input teleporter), or the plain run. */
function runItem(v: PlayView, prefix: string, supply: readonly Material[], extra: Target[] = []): Marks {
  const want = [...supply].sort().join(',');
  const it = allItems(v).find(i => i.enabled && (i.id === `${prefix}:run` || i.id.startsWith(`${prefix}:run:`))
    && [...(i.materials ?? [])].sort().join(',') === want);
  return it ? item(v, it.id, extra) : NONE;
}

const primary = (v: PlayView): Marks => (v.primary?.enabled ? { ...NONE, primary: true, next: `Press “${v.primary.label}”.` } : NONE);
const confirm = (v: PlayView): Marks => (v.confirmBar?.confirm ? { ...NONE, confirm: true, next: 'Press Confirm (✓).' } : NONE);
const module = (v: PlayView, n: number): Marks => (v.tray.some(t => t.module === n && t.state === 'lit')
  ? { ...NONE, modules: [n], next: `Choose Control Module ${n} in your tray.` } : NONE);

/** Put a piece down: the space, then the rotation, then Confirm. */
function placement(v: PlayView, coord: { q: number; r: number }, rotation: number): Marks {
  const g = v.ghost;
  if (g && g.q === coord.q && g.r === coord.r) {
    if (((g.rotation % 6) + 6) % 6 === rotation) return confirm(v);
    return v.confirmBar?.rotate ? { ...NONE, rotate: true, next: 'Turn it with the rotate button (↻) until the tip moves to Confirm.' } : NONE;
  }
  return target(v, { kind: 'cell', q: coord.q, r: coord.r });
}

const sameSpot = (s: { pieceId: string; buffer: string; input: number | null } | null, pieceId: string, buffer: string, input: number): boolean =>
  !!s && s.pieceId === pieceId && s.buffer === buffer && (buffer === 'output' || s.input === input);

function spotTarget(pieceId: string, buffer: 'input' | 'output', input: number): Target {
  return buffer === 'output' ? { kind: 'buffer', pieceId, buffer } : { kind: 'buffer', pieceId, buffer, slot: input };
}

/** The first non-empty marks of a list (several ways to show the same next step). */
function first(...ms: Marks[]): Marks {
  return ms.find(m => m.targets.length || m.items.length || m.modules.length || m.primary || m.confirm || m.rotate) ?? NONE;
}

const sameBelt = (x: { pieceId: string; from: number; to: number }, a: { pieceId: string; fromPoint: number; toPoint: number }): boolean =>
  x.pieceId === a.pieceId && ((x.from === a.fromPoint && x.to === a.toPoint) || (x.from === a.toPoint && x.to === a.fromPoint));

/** What to tap for a line of belts: its start, then its far end (the route between them follows). */
const LINE_WORDS = {
  start: 'Tap the marked connection point where the line starts.',
  end: 'Tap the marked connection point where the line ends.',
} as const;

/** The route the play controller shows is exactly the line (same belts, same order and direction). */
function isLine(route: PlayView['route'], line: BeltLine): boolean {
  return !!route && route.length === line.belts.length
    && route.every((x, i) => { const b = line.belts[i]!; return x.pieceId === b.pieceId && x.from === b.from && x.to === b.to; });
}

/**
 * A line of belts (advice.line): "Lay a belt", its start point, its far end, then the route's
 * button that lays all of it (Place, or Buy and place when belts are bought for it). A start the
 * player has chosen elsewhere is not fought; a different route shown leads back to the line's start.
 */
function lineMarks(line: BeltLine, g: Readonly<PlayGesture>, v: PlayView): Marks {
  if (g.k === 'idle' || (g.k === 'place' && g.auto)) return item(v, 'bank:placeBelt');
  if (g.k === 'belt' && g.start === null) {
    const m = target(v, { kind: 'point', pieceId: line.start.pieceId, point: line.start.point });
    return hasMarks(m) ? { ...m, next: LINE_WORDS.start } : m;
  }
  if (g.k === 'belt' && g.start) {
    if (g.start.pieceId !== line.start.pieceId || g.start.position !== line.start.point) return OFF;
    const m = target(v, { kind: 'point', pieceId: line.end.pieceId, point: line.end.point });
    return hasMarks(m) ? { ...m, next: LINE_WORDS.end } : m;
  }
  if (g.k === 'route') {
    if (isLine(v.route, line)) return v.route!.every(x => x.tier === 'own') ? primary(v) : item(v, 'route:buy');
    // Another route is shown (one planned earlier, or the rest of a line the tip now sees going
    // further): a tap on the line's start plans the line instead, as the route's own points offer.
    const m = target(v, { kind: 'point', pieceId: line.start.pieceId, point: line.start.point });
    return hasMarks(m) ? { ...m, next: LINE_WORDS.start } : OFF;
  }
  return OFF;
}

/**
 * The marks for suggested action `a`, given the controller's gesture `g` and view `v`. Nothing is
 * marked when the view offers no step towards `a` (for example while the picture is catching up).
 * With `line` (the advice's line of belts, when `a` starts one), the marks lead to the whole line.
 */
export function marksFor(a: Action, g: Readonly<PlayGesture>, v: PlayView, line?: BeltLine | null): Marks {
  if (line && line.belts.length > 1 && (a.type === 'PLACE_BELT' || a.type === 'BUY_BELT')) return lineMarks(line, g, v);
  // A placement the step itself starts (the only pile's piece, an Overstock piece) is no choice of
  // the player's: anything else may still be done from it.
  const idle = g.k === 'idle' || (g.k === 'place' && g.auto);
  switch (a.type) {
    case 'SETUP_CLAIM':
      if (g.k === 'setupClaim' && g.pieceId === a.pieceId) return confirm(v);
      return target(v, { kind: 'piece', pieceId: a.pieceId });

    case 'DRAW_PIECE':
      return idle ? target(v, { kind: 'stack', index: a.stackIndex }) : OFF;

    case 'PLACE_PIECE':
      if (g.k === 'place' && g.src.kind === 'stack' && g.src.stack === a.stackIndex) return placement(v, a.coord, a.rotation ?? 0);
      return idle ? first(target(v, { kind: 'stack', index: a.stackIndex }), target(v, { kind: 'cell', ...a.coord })) : OFF;

    case 'PLACE_MINE':
      if (g.k === 'place' && g.src.kind === 'mine') return placement(v, a.coord, a.rotation ?? 0);
      return idle ? target(v, { kind: 'cell', ...a.coord }) : OFF;

    case 'PLACE_OVERSTOCK_PIECE':
      if (g.k === 'place' && g.src.kind === 'overstock') return placement(v, a.coord, a.rotation ?? 0);
      return OFF;

    case 'BUY_MINE':
      if (g.k === 'place' && g.src.kind === 'buyMine') return placement(v, a.coord, a.rotation ?? 0);
      return idle ? item(v, 'bank:buyMine') : OFF;

    case 'ROLL_DICE':
    case 'END_TURN':
      return idle ? primary(v) : OFF;

    case 'END_ACTIONS':
      // Finish at the round end may ask first (a free upgrade left, a claim that waits): finish
      // when the button pressed takes what the advice takes (the card or the Ore), else go back.
      if (g.k === 'finishAsk') {
        const ore = g.take?.type === 'END_ACTIONS' && g.take.take === 'ore';
        return item(v, ore === (a.take === 'ore') ? 'finish:yes' : 'finish:no');
      }
      // The round-end Done taking Ore instead of the free card (#68) is its own button.
      if (a.take === 'ore') return idle ? item(v, 'roundEnd:ore') : OFF;
      return idle ? primary(v) : OFF;

    case 'PLACE_MEEPLE': {
      const slot = a.slotIndex;
      if (g.k === 'meeple' && g.pieceId === a.pieceId && (slot === undefined ? g.slot === null : g.slot === slot)) return confirm(v);
      if (!idle && g.k !== 'meeple') return OFF;
      return slot === undefined ? target(v, { kind: 'piece', pieceId: a.pieceId }) : target(v, { kind: 'mineSlot', pieceId: a.pieceId, slot });
    }

    case 'OPERATE_BUILDING': {
      const piece: Target = { kind: 'piece', pieceId: a.pieceId };
      if (a.ownerId !== undefined) return runItem(v, `op:${a.pieceId}`, a.supply ?? [], [piece]);
      if (g.k === 'menu' && g.pieceId === a.pieceId) return runItem(v, 'menu', a.supply ?? []);
      return idle ? target(v, piece) : OFF;
    }

    case 'SKIP_FACTORY_ROLL':
      return item(v, `op:${a.pieceId}:skip`, [{ kind: 'piece', pieceId: a.pieceId }]);

    case 'LOAD_BUILDING_INPUT':
      if (g.k === 'menu' && g.pieceId === a.pieceId) return item(v, `menu:load:${a.material}`);
      return idle ? target(v, { kind: 'piece', pieceId: a.pieceId }) : OFF;

    case 'COLLECT_OUTPUT':
      if (g.k === 'menu' && g.pieceId === a.pieceId) return item(v, 'menu:collect');
      return idle ? target(v, { kind: 'piece', pieceId: a.pieceId }) : OFF;

    case 'CLAIM_BUILDING': {
      const src = a.fromProductionIncrease ? 'pi' : 'free';
      if (g.k === 'claim' && g.pieceId === a.pieceId && g.src === src) return module(v, a.controlModule);
      if (g.k === 'menu' && g.pieceId === a.pieceId) return item(v, `menu:claim:${src}`);
      if (!idle && g.k !== 'pi') return OFF;
      return spendPi(v, g, src === 'pi', a.pieceId);
    }

    case 'UPGRADE_BUILDING': {
      const src = a.fromProductionIncrease ? 'pi' : a.fromMineCredit ? 'mineCredit' : 'endOfRound';
      if (g.k === 'upgrade' && g.pieceId === a.pieceId && g.src === src && g.old === a.oldModule) return module(v, a.newModule);
      if (g.k === 'upgradeOld' && g.pieceId === a.pieceId && g.src === src) return item(v, `old:${a.oldModule}`);
      if (g.k === 'menu' && g.pieceId === a.pieceId) return item(v, `menu:upgrade:${src}`);
      if (!idle && g.k !== 'pi') return OFF;
      return spendPi(v, g, src === 'pi', a.pieceId);
    }

    case 'PLACE_TELEPORTER': {
      const input = a.inputIndex ?? 0;
      const spotId = `${a.bufferType}${a.bufferType === 'input' ? `:${input}` : ''}`;
      if (g.k === 'teleporter') {
        if (sameSpot(g.pick, a.pieceId, a.bufferType, input)) return confirm(v);
        if (g.whichOn === a.pieceId) return item(v, `buffer:${spotId}`);
        return first(target(v, spotTarget(a.pieceId, a.bufferType, input)), target(v, { kind: 'piece', pieceId: a.pieceId }));
      }
      if (g.k === 'menu' && g.pieceId === a.pieceId) return item(v, `menu:teleporter:${spotId}`);
      return idle ? target(v, { kind: 'piece', pieceId: a.pieceId }) : OFF;
    }

    case 'BUY_BELT':
      return idle || (g.k === 'belt' && g.start === null) ? item(v, 'bank:buyBelt') : OFF;

    case 'PLACE_BELT': {
      if (idle) return item(v, 'bank:placeBelt');
      if (g.k === 'belt' && g.start === null) {
        return first(target(v, { kind: 'point', pieceId: a.pieceId, point: a.fromPoint }), target(v, { kind: 'point', pieceId: a.pieceId, point: a.toPoint }));
      }
      if (g.k === 'belt' && g.start) {
        if (g.start.pieceId === a.pieceId && g.start.position === a.fromPoint) return target(v, { kind: 'point', pieceId: a.pieceId, point: a.toPoint });
        if (g.start.pieceId === a.pieceId && g.start.position === a.toPoint) return target(v, { kind: 'point', pieceId: a.pieceId, point: a.fromPoint });
        return OFF;
      }
      if (g.k === 'route' && v.route && v.route.length === 1 && sameBelt(v.route[0]!, a)) return first(primary(v), item(v, 'route:own'));
      return OFF;
    }

    case 'REMOVE_BELT':
      if (g.k === 'removeBelt') return g.beltId === a.beltId ? confirm(v) : target(v, { kind: 'belt', beltId: a.beltId });
      return idle ? item(v, 'bank:removeBelt') : OFF;

    case 'UNDO_BELTS':
      return idle ? item(v, 'bank:undoBelts') : OFF;

    case 'BUY_CARD':
      return idle ? item(v, 'bank:buyCard', [{ kind: 'deck' }]) : OFF;

    case 'EXCHANGE_MATERIALS':
      if (g.k === 'exchangeOne' && g.give === a.give) return confirm(v);
      if (g.k === 'exchange') return item(v, `exchange:${a.give}`);
      return idle ? first(item(v, `inv:${a.give}`), item(v, 'bank:exchange')) : OFF;

    // Never suggested (advise.ts): nothing to mark.
    case 'UNDO_END_ACTIONS':
    case 'UNDO_PLACE_PIECE':
    case 'UNDO_PLACE_MEEPLE':
      return NONE;

    case 'PLAY_CARD':
      return cardMarks(a, g, v);

    // A hand over the limit (#62): the card in the discard prompt, then its Discard button.
    case 'DISCARD_CARD':
      if (g.k === 'discard' && g.card === a.cardType) return item(v, 'discard:confirm');
      return item(v, `discard:${a.cardType}`);
  }
}

/**
 * A claim or upgrade: its building (whose menu offers it). Paid by a Production Increase outside the
 * actions step, "Spend Production Increase" comes first (the step's own targets answer a tap there).
 */
function spendPi(v: PlayView, g: Readonly<PlayGesture>, pi: boolean, pieceId: string): Marks {
  if (pi && g.k !== 'pi' && v.step !== 'actions') return first(item(v, 'bank:pi'), target(v, { kind: 'piece', pieceId }));
  return target(v, { kind: 'piece', pieceId });
}

function cardMarks(a: PlayCardAction, g: Readonly<PlayGesture>, v: PlayView): Marks {
  const idle = g.k === 'idle' || (g.k === 'place' && g.auto);
  if (a.cardType === 'scoutingDrone') {
    if (g.k === 'drone') return item(v, `drone:${a.stackIndex}:${a.pieceIndex}`);
    if (g.k === 'place' && g.src.kind === 'drone') {
      return g.src.stack === a.stackIndex && g.src.index === a.pieceIndex && a.coord ? placement(v, a.coord, a.rotation ?? 0) : OFF;
    }
    return idle ? item(v, 'card:scoutingDrone') : OFF;
  }
  if (g.k !== 'card') return idle ? item(v, `card:${a.cardType}`) : OFF;
  if (g.card !== a.cardType) return OFF;
  if (NO_TARGET_CARDS.has(a.cardType)) return confirm(v);
  switch (a.cardType) {
    case 'shortSale':
    case 'sinkHole':
      if (!a.pieceId) return NONE;
      return g.a === a.pieceId ? confirm(v) : target(v, { kind: 'piece', pieceId: a.pieceId });
    case 'rdTaxWriteOff': {
      if (!a.pieceId || !a.bufferType) return NONE;
      const input = a.inputIndex ?? 0;
      if (sameSpot(g.spot, a.pieceId, a.bufferType, input)) return confirm(v);
      if (g.whichOn === a.pieceId) return item(v, `buffer:${a.bufferType}${a.bufferType === 'input' ? `:${input}` : ''}`);
      return first(target(v, spotTarget(a.pieceId, a.bufferType, input)), target(v, { kind: 'piece', pieceId: a.pieceId }));
    }
    case 'changingPriorities': {
      if (!a.pieceId || !a.toPieceId || a.controlModule === undefined) return NONE;
      if (!g.a) return target(v, { kind: 'piece', pieceId: a.pieceId });
      if (g.a !== a.pieceId) return OFF;
      if (!g.b) return target(v, { kind: 'piece', pieceId: a.toPieceId });
      if (g.b !== a.toPieceId) return OFF;
      if (g.module === null) return item(v, `cpModule:${a.controlModule}`);
      return g.module === a.controlModule ? confirm(v) : OFF;
    }
    default:
      return NONE;
  }
}

export function hasMarks(m: Marks): boolean {
  return m.targets.length > 0 || m.items.length > 0 || m.modules.length > 0 || m.primary || m.confirm || m.rotate;
}
