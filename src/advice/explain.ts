// Why the suggested move is a good one, in one to three sentences built from facts: the state
// before the move, the state after it (applyAction is pure), the dice table, and the bots'
// read-only board analysis. The tutor never claims what it has not checked; where a choice rests on
// the bot's own weighing, the sentence says so ("by the tutor's reckoning").

import type { Action, PlayCardAction } from '../engine/actions';
import type { BoardPiece, GameState, Material, PieceType, Player, PlayerId } from '../engine/state';
import { BELT_COST, BONUS_THRESHOLDS, FACTORY_POWER_COST, LEVERAGE_HAND, MINE_COSTS, POWER_TOKEN_CAP, bonusInPlay, cardCost, teleporterCost, tesseractsToWin } from '../engine/config';
import { applyAction, legalActions } from '../engine/reducer';
import { freeCardComing, oreChoiceFor } from '../engine/rules/cardDeal';
import { beltEndpointFacesOreExit } from '../engine/rules/flow';
import { findInputCompletion } from '../engine/rules/production';
import { mineSlotReward, cappedAmount } from '../engine/rules/mineRewards';
import { claimBudget } from '../engine/rules/roundEndUpgrades';
import { mayAddClaim } from '../engine/rules/ownership';
import { mineBeforeOverstock } from '../engine/rules/pieces';
import { factoryProduct } from '../engine/rules/recipes';
import { teleporterOn } from '../engine/rules/teleporters';
import { chooseAction as smartBot } from '../bots/greedyBot';
import { longRoute, thisTurnChainEnd } from '../bots/styles/routes';
import {
  across, feedAt, hexDistance, isBuilding, outputFeedsMine, owns, unfedInputs, MATS,
} from '../bots/styles/analysis';
import { runPreview, neededSets, collectable } from '../play/info';
import { CARD_NAME } from '../session/describe';
import { supplyWords } from '../play/words';
import {
  BONUS_NAME, MATERIAL_NAME, accepts, amountOf, andList, asIfClaimed, buildingsOf, chainOf, diceWords, fedInputKeys,
  feedWords, hypotheticalPiece, inputsOf, materialPlural, mineWords, moduleOdds, nameOf, oddsWords, pieceOf, pointsOfType,
  productOf, someOf, topModule, usefulFeeds, waysToRoll, allRolls, worth, yourName, type Names,
} from './facts';
import { empireTarget, investorTarget, weaverTarget } from './plan';
import { beltLine, joinedUp, type BeltLine } from './line';

export interface Explained {
  headline: string;
  reasons: string[];
  tags: string[];
  /** A belt (or a belt to buy) that starts a line the tutor would lay this turn: the line (line.ts). */
  line?: BeltLine;
}

interface X {
  readonly s: GameState;
  readonly me: PlayerId;
  readonly p: Player;
  readonly names: Names;
  /** The state the move leads to; null for the roll (the dice are not known yet). */
  readonly after: GameState | null;
}

const out = (headline: string, reasons: string[] = [], tags: string[] = []): Explained => ({ headline, reasons, tags });

/** The explanation of `a` for player `me` in `s` (`after`: applyAction(s, a), or null for the roll). */
export function explain(s: GameState, me: PlayerId, a: Action, after: GameState | null, names: Names): Explained {
  const p = s.players[me]!;
  const x: X = { s, me, p, names, after };
  switch (a.type) {
    case 'SETUP_CLAIM': return setupClaim(x, a.pieceId);
    case 'DRAW_PIECE': return draw(x, a.stackIndex);
    case 'PLACE_PIECE': {
      const top = s.stacks[a.stackIndex].pieces[0];
      return top ? placePiece(x, top.type, a.coord, a.rotation ?? 0, 'piece') : out('Place your piece');
    }
    case 'PLACE_OVERSTOCK_PIECE': {
      const next = s.overstockPieces[0];
      return next ? placePiece(x, next.type, a.coord, a.rotation ?? 0, 'overstock') : out('Place the Overstock Supplies piece');
    }
    case 'PLACE_MINE': return mine(x, false);
    case 'BUY_MINE': return mine(x, true);
    case 'ROLL_DICE': return roll(x);
    case 'OPERATE_BUILDING': return operate(x, a.pieceId, a.supply ?? [], a.ownerId !== undefined);
    case 'SKIP_FACTORY_ROLL': return skip(x, a.pieceId);
    case 'END_ACTIONS': return s.phase === 'roundEnd' ? endRoundEnd(x, a.take === 'ore') : endActions(x);
    case 'END_TURN': return endTurn(x);
    case 'PLACE_MEEPLE': return meeple(x, a.pieceId, a.slotIndex);
    case 'CLAIM_BUILDING': return claim(x, a.pieceId, a.controlModule, a.fromFreeClaim ? 'free' : a.fromProductionIncrease ? 'pi' : null);
    case 'UPGRADE_BUILDING': return upgrade(x, a.pieceId, a.oldModule, a.newModule, a.fromMineCredit ? 'mine' : a.fromProductionIncrease ? 'pi' : 'round');
    case 'LOAD_BUILDING_INPUT': return load(x, a.pieceId, a.material);
    case 'COLLECT_OUTPUT': return collect(x, a.pieceId);
    case 'PLACE_BELT': return belt(x, a);
    case 'BUY_BELT': return buyBelt(x);
    case 'REMOVE_BELT': return out('Pick up the marked belt', [
      'By the tutor\'s reckoning its points are better used by another belt.',
      s.beltsPlacedThisTurn.includes(a.beltId) ? 'Laid this turn, it comes back to your own belts.'
        : 'Laid on an earlier turn, it goes back to the bank: laying another means buying one.',
    ], ['belt:remove']);
    case 'UNDO_BELTS': return out('Take back this turn\'s belts', ['By the tutor\'s reckoning they are better laid another way; this turn\'s belts come back to your own belts.'], ['belt:undo']);
    case 'PLACE_TELEPORTER': return teleporter(x, a.pieceId, a.bufferType, a.inputIndex ?? 0, false);
    case 'BUY_CARD': return buyCard(x);
    case 'PLAY_CARD': return playCard(x, a);
    // Digital-game allowances the tutor never suggests (advise.ts); described only for completeness.
    case 'UNDO_END_ACTIONS': return out('Go back to your actions', ['Your actions step comes back exactly as it was before you ended it.'], ['undo']);
    case 'UNDO_PLACE_PIECE': return out('Take the piece back', ['The piece you just placed is yours to place again.'], ['undo']);
    case 'UNDO_PLACE_MEEPLE': return out('Take the meeple back', ['Your meeple is yours to place again.'], ['undo']);
    case 'EXCHANGE_MATERIALS': return exchange(x, a.give);
    // A hand over the limit (#62): the card the tutor would keep least.
    case 'DISCARD_CARD': return out(`Discard ${CARD_NAME[a.cardType]}`, [
      `You may keep ${LEVERAGE_HAND.limit} Leverage cards. By the tutor's reckoning this is the one you need least.`,
    ], ['card:discard']);
  }
}

// ── Setup ─────────────────────────────────────────────────────────────────────

function setupClaim(x: X, pieceId: string): Explained {
  const { s, me } = x;
  const piece = pieceOf(s, pieceId);
  if (!piece) return out('Claim the marked building');
  const module = s.phase === 'setupClaimPF' ? 3 : 2;
  const name = nameOf(piece.type);
  const reasons: string[] = [];
  const tags: string[] = [];
  const feeds = usefulFeeds(asIfClaimed(s, pieceId, me), piece, me);
  if (feeds.some(f => f.material === 'ore' && f.viaBelts === 0)) {
    reasons.push(`Its input faces a Mine's ore exit, so Ore flows in by itself, ready for when ${module} is rolled.`);
    tags.push('feed:mine');
  } else if (feeds.length > 0) {
    reasons.push(`${capital(feedWords(s, feeds[0]!, me))} already ${feeds[0]!.material === 'ore' ? 'reaches' : 'reach'} its input.`);
    tags.push('feed:building');
  } else if (piece.type === 'plateFact') {
    const others = s.board.filter(b => b.type === piece.type && b.claims.length === 0 && b.id !== pieceId);
    const anyFed = others.some(b => usefulFeeds(asIfClaimed(s, b.id, me), b, me).length > 0);
    reasons.push(anyFed
      ? `Nothing reaches its input yet; a belt from a Mine's ore exit can bring it Ore.`
      : `None of the free Plate Factories touches a Mine's ore exit, so any of them needs a belt for its Ore.`);
    tags.push(anyFed ? 'feed:none' : 'nothing-special');
  }
  if (piece.type === 'powerPlant') {
    reasons.push(`A Power Plant makes the Power Tokens your factories pay to run (a Plate costs ${FACTORY_POWER_COST.plate}, a Sphere ${FACTORY_POWER_COST.sphere}, a Tesseract ${FACTORY_POWER_COST.tesseract}).`);
    tags.push('power');
  }
  reasons.push(`${moduleOdds(module, s.mineCount)} while there is ${mineWords(s.mineCount)} (${diceWords(s.mineCount)}).`);
  tags.push('odds');
  return out(`Claim this ${name} with your Control Module ${module}`, reasons, tags);
}

// ── Draw and place ────────────────────────────────────────────────────────────

const KIND_ORDER: readonly PieceType[] = ['tesseractFact', 'sphereFact', 'plateFact', 'powerPlant', 'blank'];

function plural(type: PieceType, n: number): string {
  const name = nameOf(type);
  if (n === 1) return `1 ${name}`;
  return type === 'tesseractFact' || type === 'sphereFact' || type === 'plateFact' ? `${n} ${name.replace('Factory', 'Factories')}`
    : type === 'blank' ? `${n} blank tiles` : `${n} ${name}s`;
}

function kindsIn(s: GameState, i: 0 | 1 | 2): Map<PieceType, number> {
  const m = new Map<PieceType, number>();
  for (const pc of s.stacks[i].pieces) m.set(pc.type, (m.get(pc.type) ?? 0) + 1);
  return m;
}

function draw(x: X, stackIndex: 0 | 1 | 2): Explained {
  const { s, me, p } = x;
  const open = ([0, 1, 2] as const).filter(i => s.stacks[i].available && s.stacks[i].pieces.length > 0);
  const mine = buildingsOf(s, me);
  const has = (t: PieceType): boolean => mine.some(b => b.type === t);
  const focus: PieceType = !has('tesseractFact') ? 'tesseractFact' : !has('sphereFact') ? 'sphereFact' : p.powerTokens < 3 ? 'powerPlant' : 'tesseractFact';
  const share = (i: 0 | 1 | 2): number => (kindsIn(s, i).get(focus) ?? 0) / s.stacks[i].pieces.length;
  const chosen = kindsIn(s, stackIndex);
  const n = s.stacks[stackIndex].pieces.length;
  const reasons: string[] = [];
  const tags: string[] = [];
  const best = open.every(i => share(stackIndex) >= share(i));
  const k = chosen.get(focus) ?? 0;
  if (k > 0 && best) {
    const why = focus === 'tesseractFact' && !has('tesseractFact') ? ', and you have none yet'
      : focus === 'sphereFact' ? ', and you have none yet' : focus === 'powerPlant' ? ` and you have only ${p.powerTokens} Power Tokens` : '';
    reasons.push(`Stack ${stackIndex + 1} still holds ${plural(focus, k)} among its ${n} pieces${why}.`);
    const others = open.filter(i => i !== stackIndex).map(i => `stack ${i + 1} holds ${kindsIn(s, i).get(focus) ?? 0} among its ${s.stacks[i].pieces.length}`);
    if (others.length) reasons.push(`For comparison, ${others.join('; ')}.`);
    tags.push(`draw:${focus}`);
  } else {
    const parts = KIND_ORDER.filter(t => chosen.has(t)).map(t => plural(t, chosen.get(t)!));
    reasons.push(`Stack ${stackIndex + 1} holds ${andList(parts)}: the mix the tutor likes best for your factory now.`);
    tags.push('draw:mix');
  }
  reasons.push('The stacks are face down: you see the piece after drawing, and must then place it.');
  return out(`Draw from stack ${stackIndex + 1}`, reasons, tags);
}

interface SpotFacts { sentences: string[]; tags: string[] }

/**
 * What a piece of `type` at a space would do for `me`: inputs facing a Mine's ore exit or a fitting
 * output of their buildings, an output reaching one of their inputs, a blank giving belts a way to an
 * input nothing feeds. Judged as if they had claimed it (a placed building starts unclaimed).
 */
export function spotFacts(s: GameState, me: PlayerId, type: PieceType, coord: { q: number; r: number }, rot: number, unfedKeys?: Set<string>): SpotFacts {
  const hyp = hypotheticalPiece(type, coord, rot, me);
  const fake: GameState = { ...s, board: [...s.board, hyp] };
  const sentences: string[] = [];
  const tags: string[] = [];
  const claimNote = isBuilding(hyp) ? ' once you claim it' : '';
  for (const { feed } of inputsOf(fake, hyp, me)) {
    if (!feed || !accepts(type, feed.material)) continue;
    const src = pieceOf(fake, feed.fromPieceId);
    if (src?.type === 'mine') {
      if (feed.viaBelts === 0) { sentences.push(`Its input faces a Mine's ore exit, so Ore flows in by itself${claimNote}.`); tags.push('feed:mine'); } else { sentences.push(`Your belts bring Ore from a Mine to its input.`); tags.push('feed:belt'); }
    } else if (src) {
      if (feed.viaBelts === 0) { sentences.push(`Its input touches the output of ${yourName(src, me)}, so ${materialPlural(feed.material)} move in without a belt${claimNote}.`); tags.push('feed:building'); } else { sentences.push(`Your belts bring ${materialPlural(feed.material)} from ${yourName(src, me)} to its input.`); tags.push('feed:belt'); }
    }
  }
  const product = productOf(type);
  if (product) {
    for (const b of buildingsOf(fake, me)) {
      if (b.id === hyp.id) continue;
      for (const { feed } of inputsOf(fake, b, me)) {
        if (feed && feed.fromPieceId === hyp.id && accepts(b.type, product)) {
          sentences.push(feed.viaBelts === 0
            ? `Its output touches the input of ${yourName(b, me)}, so its ${materialPlural(product)} move straight in.`
            : `Your belts carry its ${materialPlural(product)} to ${yourName(b, me)}.`);
          tags.push('feed:out');
        }
      }
    }
  }
  if (type === 'blank') {
    const unfed = unfedKeys ?? unfedInputKeys(s, me);
    const named = new Set<string>();
    let oreExit = false;
    for (const pos of pointsOfType('blank', 'belt')) {
      const n = across(s.board, coord, rot, pos);
      if (!n) continue;
      if (n.role === 'ore_output') oreExit = true;
      if (n.role === 'input_buffer' && owns(n.piece, me) && unfed.has(`${n.piece.id}:${n.pos}`) && !named.has(n.piece.id)) {
        named.add(n.piece.id);
        sentences.push(`It gives your belts a way to the input of ${yourName(n.piece, me)}, which nothing feeds yet.`);
        tags.push('path');
      }
    }
    if (oreExit && sentences.length > 0) { sentences.push('It also touches a Mine\'s ore exit, where a belt can start.'); tags.push('path:mine'); }
  }
  return { sentences: dedupe(sentences), tags };
}

function unfedInputKeys(s: GameState, me: PlayerId): Set<string> {
  const out = new Set<string>();
  for (const b of buildingsOf(s, me)) for (const u of unfedInputs(s, b, me)) out.add(`${b.id}:${u.pos}`);
  return out;
}

function nearestOwn(s: GameState, me: PlayerId, coord: { q: number; r: number }): number | null {
  let near: number | null = null;
  for (const b of buildingsOf(s, me)) {
    const d = hexDistance(b.coord, coord);
    if (near === null || d < near) near = d;
  }
  return near;
}

const anywhereCache = new WeakMap<GameState, Map<string, boolean>>();

/** Whether any listed space would let a piece of `type` do something (spotFacts), once per state. */
function anySpotHelps(s: GameState, me: PlayerId, type: PieceType, src: 'piece' | 'overstock' | 'drone', unfed: Set<string>): boolean {
  let m = anywhereCache.get(s);
  if (!m) { m = new Map(); anywhereCache.set(s, m); }
  const key = `${me}|${type}|${src}`;
  const hit = m.get(key);
  if (hit !== undefined) return hit;
  const seen = new Set<string>();
  let found = false;
  for (const a of legalActions(s, me)) {
    const ok = (src === 'piece' && a.type === 'PLACE_PIECE') || (src === 'overstock' && a.type === 'PLACE_OVERSTOCK_PIECE')
      || (src === 'drone' && a.type === 'PLAY_CARD' && a.cardType === 'scoutingDrone');
    const c = ok ? (a as { coord?: { q: number; r: number } }).coord : undefined;
    if (!c) continue;
    const r = (a as { rotation?: number }).rotation ?? 0;
    const k = `${c.q},${c.r},${r}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (spotFacts(s, me, type, c, r, unfed).sentences.length > 0) { found = true; break; }
  }
  m.set(key, found);
  return found;
}

function placePiece(x: X, type: PieceType, coord: { q: number; r: number }, rot: number, src: 'piece' | 'overstock' | 'drone'): Explained {
  const { s, me } = x;
  const name = nameOf(type);
  const headline = `Place the ${name} on the marked space`;
  const unfed = unfedInputKeys(s, me);
  const f = spotFacts(s, me, type, coord, rot, unfed);
  const reasons = [...f.sentences];
  const tags = [...f.tags];
  if (reasons.length === 0) {
    // Is there any space where this piece would do something? Asked of every listed placement.
    const anywhere = anySpotHelps(s, me, type, src, unfed);
    const d = nearestOwn(s, me, coord);
    if (!anywhere) {
      reasons.push(type === 'blank'
        ? 'On no space would this blank tile open a way for your belts to an input nothing feeds, so where it goes matters little.'
        : `On no space would this ${name} take in material from a Mine's ore exit, your belts or your buildings, or pass what it makes to one of yours, so where it goes matters little.`);
      tags.push('nothing-special');
    } else {
      reasons.push(`Nothing reaches it here yet; the tutor weighs where your belts can still go.`);
      tags.push('nothing-here');
    }
    if (d !== null) reasons.push(d <= 1 ? 'It stands right next to one of your buildings.' : `It stands ${d} spaces from your nearest building.`);
  }
  if (isBuilding(hypotheticalPiece(type, coord, rot, me)) && reasons.length < 3) {
    reasons.push('It starts unclaimed: a claim makes it yours (paid with the Mine credits of a Mine\'s upgrade point or with Production Increase, or free with Short Sale).');
    tags.push('claim-later');
  }
  return out(headline, reasons, tags);
}

function mine(x: X, buying: boolean): Explained {
  const { s, me, after, names } = x;
  const reasons: string[] = [];
  const tags: string[] = [];
  if (!buying && mineBeforeOverstock(s)) {
    reasons.push('It lies on the stack your Overstock Supplies pieces come from, so it is placed before them.');
    tags.push('mine:first');
  }
  if (after) {
    const newMineId = after.board.find(b => b.type === 'mine' && !s.board.some(o => o.id === b.id))?.id;
    const before = fedInputKeys(s, me);
    const fedNow = [...fedInputKeys(after, me)].filter(([k, f]) => !before.has(k) && f.fromPieceId === newMineId);
    const fedPieces = [...new Set(fedNow.map(([k]) => k.split(':')[0]!))].map(id => pieceOf(after, id)).filter((b): b is BoardPiece => !!b);
    if (fedPieces.length > 0) {
      reasons.push(`Its ore exits reach ${andList(fedPieces.map(b => `the input of ${yourName(b, me)}`))}, which nothing fed before.`);
      tags.push('feed:mine');
    }
    const others: string[] = [];
    for (const o of s.players) {
      if (o.id === me) continue;
      const ob = fedInputKeys(s, o.id);
      if ([...fedInputKeys(after, o.id)].some(([k, f]) => !ob.has(k) && f.fromPieceId === newMineId)) others.push(names(o.id));
    }
    reasons.push(others.length === 0 ? 'It feeds none of the other players\' buildings.' : `It also feeds a building of ${andList(others)}.`);
    const dice = after.mineCount;
    const peak = dice === 2 ? 7 : 10;
    reasons.push(`From now on everyone rolls ${diceWords(dice)}: ${peak} comes up most (${waysToRoll(peak, dice)} of ${allRolls(dice)} rolls), and Control Modules below ${dice} can never be rolled.`);
    tags.push('odds');
    if (buying) {
      const opened = ([1, 2] as const).find(i => !s.stacks[i].available && after.stacks[i].available);
      if (opened !== undefined) {
        const t = kindsIn(after, opened).get('tesseractFact') ?? 0;
        reasons.unshift(`Buying it opens stack ${opened + 1}${t > 0 ? `, which holds ${plural('tesseractFact', t)}` : ''}.`);
        tags.push('mine:opens');
      }
    }
  }
  const price = MINE_COSTS[2 - s.unplacedMines.length];
  return out(buying ? `Buy the next Mine${price !== undefined ? ` (${price})` : ''} and place it on the marked space` : 'Place the Mine on the marked space', reasons, tags);
}

// ── Roll ──────────────────────────────────────────────────────────────────────

function roll(x: X): Explained {
  const { s, me } = x;
  const mods = new Map<number, string[]>();
  for (const b of buildingsOf(s, me)) {
    for (const c of b.claims) if (c.ownerId === me) mods.set(c.controlModule, [...(mods.get(c.controlModule) ?? []), nameOf(b.type)]);
  }
  const reasons: string[] = [];
  const tags: string[] = ['odds'];
  const live = [...mods.keys()].filter(m => waysToRoll(m, s.mineCount) > 0).sort((a, b) => waysToRoll(b, s.mineCount) - waysToRoll(a, s.mineCount) || a - b);
  if (live.length > 0) {
    const ways = live.reduce((n, m) => n + waysToRoll(m, s.mineCount), 0);
    const total = allRolls(s.mineCount);
    reasons.push(`One of your buildings runs on ${ways === total ? 'every roll' : `${ways} of ${total} rolls`}: ${andList(live.slice(0, 3).map(m => `${m} (${andList(mods.get(m)!.map(n => `your ${n}`))})`))}${live.length > 3 ? ' and more' : ''}.`);
  } else {
    reasons.push('None of your Control Modules can come up on this roll; the roll can still run other players\' buildings.');
  }
  const dead = [...mods.keys()].filter(m => waysToRoll(m, s.mineCount) === 0);
  if (dead.length > 0) {
    reasons.push(`Your ${andList(dead.map(String))} can never be rolled with ${mineWords(s.mineCount)}: worth upgrading at the round end.`);
    tags.push('odds:dead');
  }
  reasons.push('Every building whose Control Module matches the roll runs, whoever\'s turn it is.');
  return out(`Roll the dice (${diceWords(s.mineCount)})`, reasons, tags);
}

// ── Running an activated factory ──────────────────────────────────────────────

function operate(x: X, pieceId: string, supply: readonly Material[], pending: boolean): Explained {
  const { s, me, p, after } = x;
  const piece = pieceOf(s, pieceId);
  if (!piece) return out('Run the building');
  const name = nameOf(piece.type);
  const reasons: string[] = [];
  const tags: string[] = ['run'];
  if (piece.type === 'powerPlant') {
    const gain = after ? after.players[me]!.powerTokens - p.powerTokens : 0;
    const mat = piece.input?.slots[0] ?? supply[0] ?? null;
    reasons.push(`It gives ${gain} Power Token${gain === 1 ? '' : 's'}${mat ? ` for the ${MATERIAL_NAME[mat]} ${supply.length ? 'you hand over' : 'in its input'}` : ''} (you have ${p.powerTokens}, at most ${POWER_TOKEN_CAP}).`);
    if (supply.length) { reasons.push(`Your teleporter on its input lets you hand over ${someOf(1, supply[0]!)} from your materials.`); tags.push('supply'); }
    return out(`Run your Power Plant${supply.length ? ` with ${someOf(1, supply[0]!)}` : ''}`, reasons, tags);
  }
  const pv = runPreview(piece, p, supply);
  if (pv && pv.product) {
    const used = pv.consumed.reduce((n, m) => n + worth(m), 0);
    reasons.push(`It turns ${supplyWords(pv.consumed)} (worth ${used}) into ${someOf(1, pv.product)} (worth ${worth(pv.product)}) for ${pv.power} Power Token${pv.power === 1 ? '' : 's'}; you have ${p.powerTokens}.`);
    if (supply.length) { reasons.push(`You hand over ${supplyWords(supply)} from your materials through your teleporter.`); tags.push('supply'); }
    if (after) {
      const gotInv = after.players[me]!.inventory[pv.product] > p.inventory[pv.product];
      const after1 = pieceOf(after, pieceId);
      const stays = (after1?.output?.slots ?? []).some(m => m === pv.product);
      if (gotInv) reasons.push(`Your teleporter on its output sends it straight to your materials.`);
      else if (stays) reasons.push(`It waits in the output until your meeple collects it at the round end.`);
      else reasons.push(`It moves on into your next building.`);
      if (pv.product === 'tesseract') {
        reasons.push(gotInv ? `That makes ${after.players[me]!.inventory.tesseract} real Tesseract${after.players[me]!.inventory.tesseract === 1 ? '' : 's'} of the ${tesseractsToWin(after.playerCount)} you need (Bonus Tesseracts count too).`
          : 'A Tesseract counts toward the win once it is in your materials.');
        tags.push('tesseract');
      }
    }
  }
  const what = pv?.product ? ` (makes ${someOf(1, pv.product)})` : '';
  return out(pending ? `Run your ${name}${what}` : `Run the ${name}${what}`, reasons, tags);
}

function skip(x: X, pieceId: string): Explained {
  const { s, me, p } = x;
  const piece = pieceOf(s, pieceId);
  if (!piece) return out('Skip it this time');
  const name = nameOf(piece.type);
  const runs = legalActions(s, me).filter(a => a.type === 'OPERATE_BUILDING' && a.pieceId === pieceId);
  const reasons: string[] = [];
  const tags: string[] = ['skip'];
  if (runs.length === 0) {
    const outFull = (piece.output?.slots ?? []).some(m => m !== null);
    reasons.push(outFull ? 'Its output is still full, so it cannot make anything now.'
      : piece.type === 'powerPlant' ? `You already have ${POWER_TOKEN_CAP} Power Tokens, the most you may hold.`
        : 'It cannot run now: its inputs or your Power Tokens fall short.');
    tags.push('skip:cannot');
    return out(`Skip your ${name}`, reasons, tags);
  }
  const plain = runs.find(a => a.type === 'OPERATE_BUILDING' && (a.supply?.length ?? 0) === 0);
  const sup = runs.find(a => a.type === 'OPERATE_BUILDING' && (a.supply?.length ?? 0) > 0);
  const pv = plain ? runPreview(piece, p) : sup && sup.type === 'OPERATE_BUILDING' ? runPreview(piece, p, sup.supply ?? []) : null;
  if (pv?.product) {
    reasons.push(`Running it would use ${supplyWords(pv.consumed)} and ${pv.power} of your ${p.powerTokens} Power Tokens to make ${someOf(1, pv.product)}.`);
    if (!plain && sup && sup.type === 'OPERATE_BUILDING') reasons.push(`It could only run with ${supplyWords(sup.supply ?? [])} from your materials.`);
  }
  const tess = buildingsOf(s, me).find(b => b.type === 'tesseractFact' && b.id !== pieceId);
  if (pv && tess && p.powerTokens - pv.power < 3) {
    reasons.push('Skipping keeps your Power Tokens for your Tesseract Factory, which needs 3 to run.');
    tags.push('skip:power');
  } else if (pv?.product && p.inventory[pv.product] >= 6 && !teleporterOn(piece.output)) {
    reasons.push(`You already hold 6 ${materialPlural(pv.product)}, the most you may.`);
    tags.push('skip:cap');
  } else {
    reasons.push('By the tutor\'s reckoning, what it uses is worth more to you now than what it makes.');
    tags.push('skip:worth');
  }
  return out(`Skip your ${name} this time`, reasons, tags);
}

// ── Ending a step ─────────────────────────────────────────────────────────────

/** What the player's materials are kept for: a recipe of theirs they can (nearly) complete. */
function savingFor(x: X): string | null {
  const { s, me, p } = x;
  const order: PieceType[] = ['tesseractFact', 'sphereFact'];
  for (const t of order) {
    for (const b of buildingsOf(s, me).filter(b => b.type === t)) {
      if (!b.input) continue;
      const comp = findInputCompletion(b.type, b.input.slots, p.inventory);
      if (comp) {
        const product = factoryProduct(b.type, comp.newSlots);
        if (product) return `Keep your materials: they can complete your ${nameOf(b.type)}'s recipe (with your meeple there at the round end, or a teleporter on its input).`;
      }
      const sets = neededSets(b);
      let bestMissing: Material[] | null = null;
      for (const set of sets) {
        const inv = { ...p.inventory };
        const missing: Material[] = [];
        for (const m of set) { if (inv[m] > 0) inv[m]--; else missing.push(m); }
        if (bestMissing === null || missing.length < bestMissing.length) bestMissing = missing;
      }
      if (bestMissing && bestMissing.length === 1) {
        return `Keep your materials: with one more ${MATERIAL_NAME[bestMissing[0]!]}, your ${nameOf(b.type)} can run.`;
      }
    }
  }
  return null;
}

function endActions(x: X): Explained {
  const { s, me, p } = x;
  const reasons: string[] = [];
  const tags: string[] = ['end'];
  const keep = savingFor(x);
  if (keep) { reasons.push(keep); tags.push('end:saving'); }
  const legal = legalActions(s, me);
  const can = (t: Action['type']): boolean => legal.some(a => a.type === t);
  const options: string[] = [];
  if (can('BUY_CARD')) options.push(`a Leverage card (${cardCost(s.mineCount)})`);
  if (can('BUY_MINE')) options.push(`the next Mine (${MINE_COSTS[2 - s.unplacedMines.length]})`);
  if (can('PLACE_TELEPORTER')) options.push(`a teleporter (${teleporterCost(s.globalTeleporterCount)})`);
  if (options.length > 0) reasons.push(`You could still buy ${andList(options)}, but by the tutor's reckoning none is worth its price to you now.`);
  else reasons.push('By the tutor\'s reckoning nothing else this step is worth doing.');
  if (p.beltsRemaining > 0 && !keep) {
    const n = p.beltsRemaining;
    const yours = `your ${n === 1 ? 'belt' : `${n} belts`}`;
    reasons.push(oneBeltFeeds(s, me, legal)
      ? `By the tutor's reckoning ${yours} ${n === 1 ? 'is' : 'are'} better kept for now.`
      : `No single belt you can lay now brings material to an input of yours that nothing feeds yet, so keep ${yours}.`);
  }
  return out('End your actions', reasons, tags);
}

/** Whether one listed belt, laid now, would bring material to an input of `me`'s that nothing feeds yet. */
function oneBeltFeeds(s: GameState, me: PlayerId, legal: readonly Action[]): boolean {
  const before = fedInputKeys(s, me);
  for (const a of legal) {
    if (a.type !== 'PLACE_BELT') continue;
    const r = applyAction(s, a);
    if (r.ok && [...fedInputKeys(r.state, me).keys()].some(k => !before.has(k))) return true;
  }
  return false;
}

function endRoundEnd(x: X, takeOre: boolean): Explained {
  const { s, me, p } = x;
  const legal = legalActions(s, me);
  const reasons: string[] = [];
  const tags: string[] = ['end'];
  const spend = legal.some(a => a.type === 'CLAIM_BUILDING' || a.type === 'UPGRADE_BUILDING');
  const credits = p.freeActionCredits + p.freeUpgradesRemaining;
  if (spend) reasons.push(`You still have upgrades to spend (${credits}), but the tutor sees no claim or upgrade that helps you now.`);
  else if (credits > 0) reasons.push('Nothing you could claim or upgrade is left for your upgrades.');
  else reasons.push('You have nothing left to claim, upgrade or run this round.');
  // Ore instead of the free Leverage card (#68): the Hard Bot's own choice, in words.
  // Said only when finishing leads to a card (freeCardComing) or the Ore was chosen.
  const ore = oreChoiceFor(s, me);
  const choice = ore > 0 && (takeOre || freeCardComing(s));
  if (choice) {
    reasons.push(takeOre
      ? `${ore} Ore now is worth more to you than a Leverage card drawn without seeing it.`
      : `A Leverage card drawn without seeing it is likely worth more to you than ${ore} Ore.`);
    tags.push(takeOre ? 'end:ore' : 'end:card');
  }
  const keep = savingFor(x);
  if (keep) { reasons.push(keep); tags.push('end:saving'); }
  if (!choice) return out('Finish your round-end steps', reasons, tags);
  return out(takeOre ? `Finish and take ${ore} Ore instead of the free Leverage card` : 'Finish and take the free Leverage card', reasons, tags);
}

function endTurn(x: X): Explained {
  const placed = x.p.meepleOnPieceId !== null;
  return out('End your turn', [placed ? 'Your meeple is down: the turn is done.' : 'There is nowhere your meeple may go this turn.'], ['end']);
}

// ── Meeple ────────────────────────────────────────────────────────────────────

function meeple(x: X, pieceId: string, slot: 0 | 1 | undefined): Explained {
  const { s, me, p, names } = x;
  const piece = pieceOf(s, pieceId);
  if (!piece) return out('Place your meeple on the marked spot');
  const reasons: string[] = [];
  const tags: string[] = ['meeple'];
  if (piece.type === 'mine' && slot !== undefined) {
    const r = mineSlotReward(s, pieceId, slot);
    if (r?.kind === 'credits') {
      const floor = s.mineCount;
      const usable = [...p.controlModules].filter(m => m >= floor && m - floor + 1 <= r.amount).sort((a, b) => a - b);
      const free = s.board.filter(b => isBuilding(b) && b.claims.length === 0);
      const with_ = usable.length === 0 ? '' : usable.length === 1 ? `your Control Module ${usable[0]}` : usable.length <= 4 ? `your Control Module ${andList(usable.map(String)).replace(/ and /, ' or ')}` : `a Control Module up to ${usable[usable.length - 1]}`;
      reasons.push(`At the round end it gives ${r.amount} Mine credits: ${with_ ? `enough to claim a building with ${with_}, ` : ''}or to raise your Control Modules by ${r.amount} in all.`);
      if (free.length > 0) {
        const kinds = KIND_ORDER.filter(t => free.some(b => b.type === t)).map(t => plural(t, free.filter(b => b.type === t).length));
        reasons.push(`Unclaimed buildings on the table: ${andList(kinds)}.`);
      }
      tags.push('meeple:upgrade');
      const empire = empireTarget(s, me);
      if (empire !== null && empire - buildingsOf(s, me).length === 1 && free.some(b => mayAddClaim(b, me))) {
        reasons.unshift(`One more claim gives you ${BONUS_NAME.factoryEmpire} (${empire} buildings), and this spot pays for it.`);
        tags.push('bonus:factoryEmpire:reach');
      }
      const inv = investorTarget(s, me);
      const top = topModule(s, me);
      if (inv !== null && top > 0 && inv - top <= r.amount && p.controlModules.some(m => m >= inv)) {
        const holder = (s.players.find(o => o.bonusTesseracts.investor)?.id ?? null);
        reasons.push(`It can also raise your ${top} to ${inv}, which takes ${BONUS_NAME.investor}${holder !== null && holder !== me ? ` from ${names(holder)}` : ''}.`);
        tags.push('bonus:investor:reach');
      }
      return out('Put your meeple on the Mine\'s upgrade point', reasons, tags);
    }
    if (r?.kind === 'material') {
      const fits = cappedAmount(p.inventory, r.material, r.amount);
      reasons.push(`At the round end it gives you ${amountOf(fits, r.material)}${fits < r.amount ? ` (only ${fits} fit under the limit of 6)` : ''}.`);
      const keep = savingFor(x);
      if (keep && r.material !== 'ore') reasons.push(keep);
      tags.push('meeple:resource');
      return out('Put your meeple on the Mine\'s resource point', reasons, tags);
    }
  }
  // One of my buildings: collect its output and run it once at the round end.
  const got = collectable(piece, p);
  if (got.length > 0) reasons.push(`At the round end you can collect the ${andList(got.map(m => MATERIAL_NAME[m]))} waiting in its output.`);
  if (piece.type === 'powerPlant') {
    const room = POWER_TOKEN_CAP - p.powerTokens;
    reasons.push(`You can ${got.length > 0 ? 'also ' : ''}run it once for Power Tokens, loading an Ore, Plate or Sphere for more (you have ${p.powerTokens}, room for ${room}).`);
  } else if (piece.input) {
    const comp = findInputCompletion(piece.type, piece.input.slots, p.inventory);
    const product = comp ? factoryProduct(piece.type, comp.newSlots) : null;
    if (product) reasons.push(`You can run it once, completing its recipe from your materials if needed: ${someOf(1, product)}.`);
  }
  if (reasons.length === 0) reasons.push('It is the spot the tutor rates best for this round end.');
  tags.push('meeple:building');
  return out(`Put your meeple on your ${nameOf(piece.type)}`, reasons, tags);
}

// ── Claims and upgrades ───────────────────────────────────────────────────────

function recipeReach(x: X, piece: BoardPiece): string {
  const { s, me } = x;
  const fake = asIfClaimed(s, piece.id, me);
  const ins = inputsOf(fake, piece, me);
  const fed = ins.filter(i => i.feed && accepts(piece.type, i.feed.material));
  const name = nameOf(piece.type);
  if (piece.type === 'powerPlant') {
    return fed.length > 0 ? `${capital(feedWords(s, fed[0]!.feed!, me))} reach${fed[0]!.feed!.material === 'ore' ? 'es' : ''} its input, which gives more Power Tokens per run.`
      : 'It makes Power Tokens even with nothing in its input.';
  }
  if (ins.length > 0 && fed.length === ins.length) return `Everything its recipe needs already reaches it: ${andList(fed.map(f => feedWords(s, f.feed!, me)))}.`;
  if (fed.length > 0) return `${capital(andList(fed.map(f => feedWords(s, f.feed!, me))))} already reach${fed.length === 1 && fed[0]!.feed!.material === 'ore' ? 'es' : ''} it; its other input${ins.length - fed.length === 1 ? '' : 's'} still need${ins.length - fed.length === 1 ? 's' : ''} a belt or your meeple.`;
  return `Nothing reaches the ${name}'s input${ins.length === 1 ? '' : 's'} yet: belts, a teleporter or your meeple can supply it.`;
}

function claim(x: X, pieceId: string, module: number, src: 'free' | 'pi' | null): Explained {
  const { s, me, p } = x;
  const piece = pieceOf(s, pieceId);
  if (!piece) return out('Claim the marked building');
  const name = nameOf(piece.type);
  const reasons: string[] = [];
  const tags: string[] = ['claim', 'odds'];
  const cost = module - s.mineCount + 1;
  const pay = src === 'free' ? ` (${uses(cost, claimBudget(p), 'upgrade', 'upgrades')})` : src === 'pi' ? ` (${uses(cost, s.productionIncreaseBudget, 'Production Increase upgrade', 'Production Increase upgrades')})` : '';
  reasons.push(`${moduleOdds(module, s.mineCount)}${pay}.`);
  if (piece.type === 'tesseractFact' && !buildingsOf(s, me).some(b => b.type === 'tesseractFact')) {
    reasons.push('It is your first Tesseract Factory: the only way to make real Tesseracts.');
    tags.push('first-tesseract');
  }
  reasons.push(recipeReach(x, piece));
  const already = owns(piece, me);
  return out(already ? `Add Control Module ${module} to your ${name}` : `Claim the ${name} with Control Module ${module}`, reasons, tags);
}

function upgrade(x: X, pieceId: string, oldM: number, newM: number, src: 'mine' | 'pi' | 'round'): Explained {
  const { s, p, me, names } = x;
  const piece = pieceOf(s, pieceId);
  if (!piece) return out('Upgrade the Control Module');
  const reasons: string[] = [];
  const tags: string[] = ['upgrade', 'odds'];
  const oldWays = waysToRoll(oldM, s.mineCount);
  if (oldWays === 0 && waysToRoll(newM, s.mineCount) === 0) reasons.push(`Neither ${oldM} nor ${newM} can be rolled with ${mineWords(s.mineCount)} (${diceWords(s.mineCount)}).`);
  else reasons.push(`${moduleOdds(newM, s.mineCount)}; your ${oldM} ${oldWays === 0 ? `can never be rolled with ${mineWords(s.mineCount)}` : `runs on ${oddsWords(oldM, s.mineCount)}`}.`);
  if (oldWays === 0) tags.push('odds:dead');
  const m = s.mineCount;
  const newWays = waysToRoll(newM, m);
  // A Mine still to come: bought or dropped ones count (a dropped Mine waits to be placed).
  const mineToCome = m < 3 && (s.unplacedMines.length > 0 || s.pendingMineIds.length > 0);
  if (newWays <= oldWays && mineToCome && waysToRoll(newM, m + 1) > waysToRoll(oldM, m + 1)) {
    reasons.push(`With the next Mine everyone rolls ${diceWords(m + 1)}: then ${newM} comes up on ${oddsWords(newM, m + 1)} and ${oldM} on ${oddsWords(oldM, m + 1)}.`);
    tags.push('odds:nextMine');
  } else if (newWays <= oldWays) {
    // Not better odds now: say what it is good for, and only what is true.
    const inv = investorTarget(s, me);
    const holder = s.players.find(o => o.bonusTesseracts.investor)?.id ?? null;
    const raisesTop = newM > topModule(s, me);
    if (inv !== null && newM < inv && raisesTop) { reasons.push(`It climbs toward ${BONUS_NAME.investor}: a ${inv} or higher on a building takes it${holder !== null && holder !== me ? ` from ${names(holder)}` : ''}.`); tags.push('bonus:investor:reach'); }
    else if (holder === me && raisesTop) { reasons.push(`It keeps your highest Control Module ahead for ${BONUS_NAME.investor}.`); tags.push('bonus:investor:keep'); }
    else {
      const lost = src === 'mine' ? 'Mine credits not spent now are lost' : src === 'pi' ? 'Production Increase upgrades not spent this turn are lost'
        : 'end-of-round upgrades not spent now are lost';
      reasons.push(`It costs nothing: ${lost}.`);
      tags.push('upgrade:free');
    }
  }
  const budget = src === 'mine' ? p.freeActionCredits : src === 'pi' ? s.productionIncreaseBudget : p.freeUpgradesRemaining;
  const what: [string, string] = src === 'mine' ? ['Mine credit', 'Mine credits'] : src === 'pi' ? ['Production Increase upgrade', 'Production Increase upgrades'] : ['end-of-round upgrade', 'end-of-round upgrades'];
  reasons.push(`It ${uses(newM - oldM, budget, what[0], what[1])}.`);
  return out(`Raise Control Module ${oldM} to ${newM} on your ${nameOf(piece.type)}`, reasons, tags);
}

// ── The meeple's building at the round end ────────────────────────────────────

function load(x: X, pieceId: string, material: Material): Explained {
  const { after } = x;
  const piece = pieceOf(x.s, pieceId);
  if (!piece) return out(`Load ${someOf(1, material)}`);
  const reasons: string[] = [];
  const a = after ? pieceOf(after, pieceId) : undefined;
  if (a?.input) {
    const filled = a.input.slots.filter((m): m is Material => m !== null);
    const full = a.input.slots.every(m => m !== null);
    const product = full ? factoryProduct(a.type, a.input.slots) : null;
    if (product) reasons.push(`Then its input holds ${supplyWords(filled)}, a full recipe: run it to make ${someOf(1, product)}.`);
    else if (a.type === 'powerPlant') reasons.push(`A run then burns it for more Power Tokens.`);
    else {
      const need = neededSets(a)[0];
      reasons.push(`Its input then holds ${supplyWords(filled)}; it still needs ${need ? supplyWords(need) : 'more'} before it can run.`);
    }
  }
  return out(`Load ${someOf(1, material)} into your ${nameOf(piece.type)}`, reasons, ['load']);
}

function collect(x: X, pieceId: string): Explained {
  const { p } = x;
  const piece = pieceOf(x.s, pieceId);
  if (!piece) return out('Collect the output');
  const got = collectable(piece, p);
  const value = got.reduce((n, m) => n + worth(m), 0);
  const reasons = [
    `Material left in an output counts for nothing at the end, and a full output stops the building from making more.`,
    `In your materials ${got.length === 1 ? 'it counts' : 'they count'} ${value} point${value === 1 ? '' : 's'}${got.includes('tesseract') ? ' and the Tesseract counts toward the win' : ''}.`,
  ];
  return out(`Collect the ${andList(got.map(m => MATERIAL_NAME[m]))} from your ${nameOf(piece.type)}`, reasons, ['collect']);
}

// ── Belts ─────────────────────────────────────────────────────────────────────

/** One move of the belt plan: the move, the state after it, and the belts laid and bought so far (this move included). */
interface PlanStep { readonly action: Action; readonly state: GameState; readonly belts: number; readonly buys: number }

/** Moves the belt plan looks ahead at most: a line of 8 belts, each one bought first. */
const BELT_PLAN_MOVES = 16;

/**
 * The moves the tutor would suggest next from `s`, this turn, while they buy and lay belts (at most
 * `max`), starting with `first`: each step, the state it reaches (`state` and `belts`: the last).
 */
function beltPlan(s: GameState, me: PlayerId, first: Action, max = BELT_PLAN_MOVES): { state: GameState; belts: number; steps: PlanStep[] } {
  let state = s;
  let belts = 0;
  let buys = 0;
  const steps: PlanStep[] = [];
  let a: Action | null = first;
  for (let i = 0; i < max && a; i++) {
    if (a.type !== 'PLACE_BELT' && a.type !== 'BUY_BELT') break;
    const r = applyAction(state, a);
    if (!r.ok) break;
    state = r.state;
    if (a.type === 'PLACE_BELT') belts++; else buys++;
    steps.push({ action: a, state, belts, buys });
    if (i + 1 >= max || state.phase !== 'actions' || state.turnOrder[state.activePlayerIndex] !== me) break;
    try { a = smartBot(state, me); } catch { a = null; }
  }
  return { state, belts, steps };
}

/**
 * The line the tutor's next belts make (line.ts): the belts of `steps` that join up end to end
 * from the first one laid, as far as the interface plans and lays the same line now.
 */
function lineOf(s: GameState, me: PlayerId, steps: readonly PlanStep[]): BeltLine | null {
  const laid = steps.flatMap(st => (st.action.type === 'PLACE_BELT' ? [st.action] : []));
  return laid.length < 2 ? null : beltLine(s, me, joinedUp(s, laid));
}

/** "this line of 3 belts", "this line of 3 belts and 2 more": a line of `n` belts among `total` laid this turn. */
function lineWords(n: number, total: number): string {
  return total > n ? `this line of ${n} belts and ${total - n} more` : `this line of ${n} belts`;
}

/**
 * "This line carries Ore from a Mine to the input of your Plate Factory." or "... across 3 pieces.":
 * what reaches the start of `line` (feedAt: a Mine's ore exit, an output, the end of a belt chain)
 * and what its far end faces. Null when nothing reaches its start.
 */
function lineCarries(s: GameState, me: PlayerId, line: BeltLine): string | null {
  const first = pieceOf(s, line.start.pieceId);
  const last = pieceOf(s, line.end.pieceId);
  const f = first ? feedAt(s, first, line.start.point, me) : null;
  if (!f || !last) return null;
  const end = across(s.board, last.coord, last.rotation ?? 0, line.end.point);
  if (end && end.role === 'input_buffer') return `This line carries ${feedWords(s, f, me)} to the input of ${yourName(end.piece, me)}.`;
  const pieces = new Set(line.belts.map(b => b.pieceId)).size;
  return `This line carries ${feedWords(s, f, me)} across ${countOf(pieces, 'piece')}.`;
}

/** What laying a line takes from the player's belts: their own, or how many to buy (layThisTurn). */
function lineSupply(own: number, line: BeltLine): string {
  return line.buys === 0 ? `They come from your own belts (you have ${own}).` : layThisTurn(own, line.belts.length);
}

function newFeeds(before: GameState, after: GameState, me: PlayerId): Array<{ piece: BoardPiece; feedText: string; material: Material }> {
  const was = fedInputKeys(before, me);
  const outList: Array<{ piece: BoardPiece; feedText: string; material: Material }> = [];
  for (const [k, f] of fedInputKeys(after, me)) {
    if (was.has(k)) continue;
    const piece = pieceOf(after, k.split(':')[0]);
    if (piece) outList.push({ piece, feedText: feedWords(after, f, me), material: f.material });
  }
  return outList;
}

/** "You have 2 belts of your own; the other 6 cost 1 Ore each.", or null when the player has enough for the chain. */
function weaveSupply(own: number, toLay: number): string | null {
  if (toLay <= own) return null;
  if (own === 0) return `You have no belts of your own; ${toLay === 1 ? `it costs ${BELT_COST} Ore` : `they cost ${BELT_COST} Ore each`}.`;
  return `You have ${countOf(own, 'belt')} of your own; ${priced(toLay - own, 'other')}.`;
}

/** "this belt and 2 more", "the belt you buy": the belts the player lays, starting with the suggested move. */
function beltsWords(lay: boolean, n: number): string {
  const it = lay ? 'this belt' : 'the belt you buy';
  return n > 1 ? `${it} and ${n - 1} more` : it;
}

/**
 * "You can lay all 3 this turn." or, when laying `n` belts takes more than the player's own `own`,
 * "You have 2 belts of your own: buy 2 more at 1 Ore each to lay all 4 this turn."
 */
function layThisTurn(own: number, n: number): string {
  const which = n === 1 ? 'it' : n === 2 ? 'both' : `all ${n}`;
  if (n <= own) return `You can lay ${which} this turn.`;
  const more = n - own;
  const buy = `buy ${more}${own === 0 ? '' : ' more'} ${more === 1 ? `for ${BELT_COST} Ore` : `at ${BELT_COST} Ore each`}`;
  return `You have ${own === 0 ? 'no belts' : countOf(own, 'belt')} of your own: ${buy} to lay ${which} this turn.`;
}

/** "the other costs 1 Ore", "the other 3 cost 1 Ore each": the price of `n` bought belts (BELT_COST each). */
function priced(n: number, which: string): string {
  return n === 1 ? `the ${which} costs ${BELT_COST} Ore` : `the ${which} ${n} cost ${BELT_COST} Ore each`;
}

const countOf = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

function beltReasons(x: X, first: Action): { reasons: string[]; tags: string[]; line: BeltLine | null } {
  const { s, me, after, names } = x;
  const reasons: string[] = [];
  const tags: string[] = [];
  let line: BeltLine | null = null;
  const now = after && first.type === 'PLACE_BELT' ? newFeeds(s, after, me) : [];
  if (now.length > 0) {
    const f = now[0]!;
    reasons.push(`This belt carries ${f.feedText} to the input of ${yourName(f.piece, me)}, which nothing fed before.`);
    tags.push('belt:feeds');
  } else {
    // The belts the tutor would suggest next this turn (beltPlan): the player lays them, the tutor
    // only advises. Counted up to where they first feed a new input of the player's.
    const lay = first.type === 'PLACE_BELT';
    const own = s.players[me]!.beltsRemaining;
    const plan = beltPlan(s, me, first);
    const reach = plan.steps.find(st => newFeeds(s, st.state, me).length > 0) ?? null;
    const later = reach ? newFeeds(s, reach.state, me) : [];
    // The line: the belts that join up from this one, up to where they first feed a new input.
    line = lineOf(s, me, reach ? plan.steps.slice(0, plan.steps.indexOf(reach) + 1) : plan.steps);
    const n = line?.belts.length ?? 0;
    // "this belt and 2 more", "this line of 3 belts and 2 more": the first `total` belts laid this turn.
    const words = (total: number): string => (line ? lineWords(n, total) : beltsWords(lay, total));
    const weave = later.length === 0 ? weaverRoute(s, me, first) : null;
    if (reach && later.length > 0 && reach.belts > 0) {
      const f = later[0]!;
      const m = reach.belts;
      reasons.push(`With ${words(m)}, ${f.feedText} ${f.material === 'ore' ? 'reaches' : 'reach'} the input of ${yourName(f.piece, me)}, which nothing feeds yet.`);
      reasons.push(layThisTurn(own, m));
      tags.push('belt:route');
    } else if (weave) {
      const to = weave.dest ? yourName(weave.dest, me) : 'one of your buildings';
      const on = weave.continues ? ', after this turn\'s belts' : '';
      const earn = `${weave.target} in one chain earn ${BONUS_NAME.beltWeaver}`;
      reasons.push(line && n <= weave.toLay
        ? `This line of ${n} belts is ${n === weave.toLay ? 'one chain' : `the first ${n} of ${weave.toLay} in one chain`} to the input of ${to}${on}: ${earn}.`
        : lay
          ? `This belt is the first of ${weave.toLay} in one chain to the input of ${to}${on}: ${earn}.`
          : `The belt you buy is for a chain of ${weave.toLay} to the input of ${to}${on}: ${earn}.`);
      const supply = weaveSupply(own, weave.toLay);
      if (supply) reasons.push(supply);
      tags.push('belt:weaver');
    }
    const gains = !s.players[me]!.bonusTesseracts.beltWeaver && plan.state.players[me]!.bonusTesseracts.beltWeaver;
    const c1 = chainOf(plan.state, me);
    const laid = words(plan.belts);
    if (gains && plan.belts > 0) {
      reasons.push(`Laying ${laid} this turn makes your longest chain ${c1}: you would take ${BONUS_NAME.beltWeaver}, a Bonus Tesseract.`);
      tags.push('belt:weaver');
    } else if (!weave && plan.belts > 0 && c1 > chainOf(s, me) && c1 >= 3) {
      const target = weaverTarget(s, me);
      const holder = s.players.find(o => o.bonusTesseracts.beltWeaver)?.id ?? null;
      if (target !== null) {
        reasons.push(`With ${laid} this turn, your longest belt chain grows to ${c1} (${target} earn ${BONUS_NAME.beltWeaver}${holder !== null && holder !== me ? `; ${names(holder)} has ${chainOf(s, holder)}` : ''}).`);
        tags.push('belt:weaver');
      }
    }
  }
  const facesOre = (pieceId: string, from: number, to: number): boolean => {
    const piece = pieceOf(s, pieceId);
    return !!piece && (beltEndpointFacesOreExit(piece, from, s.board) || beltEndpointFacesOreExit(piece, to, s.board));
  };
  if (line) {
    if (line.belts.some(b => facesOre(b.pieceId, b.from, b.to))) {
      reasons.push('Only one belt facing a Mine\'s ore exit may be laid each turn: this line has it.');
      tags.push('rule:mineBelt');
    }
  } else if (first.type === 'PLACE_BELT' && facesOre(first.pieceId, first.fromPoint, first.toPoint)) {
    reasons.push('Only one belt facing a Mine\'s ore exit may be laid each turn: this is it.');
    tags.push('rule:mineBelt');
  }
  return { reasons, tags, line };
}

/**
 * The long chain the Smart Bot aims at for Belt Weaver (the play-style bots' route search, with the
 * Smart Bot's own numbers): when its next belt is the one suggested, how many belts are still to
 * lay (`toLay`, this one included), whether they continue the belts laid this turn, and whose input
 * the chain ends at. Null when the suggestion is not part of such a chain. Nothing says all of it
 * can be laid this turn.
 */
function weaverRoute(s: GameState, me: PlayerId, first: Action): { toLay: number; continues: boolean; target: number; dest: BoardPiece | null } | null {
  if (!bonusInPlay(s.playerCount, 'beltWeaver') || s.players[me]!.bonusTesseracts.beltWeaver) return null;
  let best = 0;
  for (const o of s.players) if (o.id !== me) best = Math.max(best, chainOf(s, o.id));
  const target = Math.max(BONUS_THRESHOLDS.beltWeaver, best + 1);
  const cont = thisTurnChainEnd(s, me);
  const route = longRoute(s, me, target, target + 2, WEAVE_BUDGET, cont);
  const r0 = route?.[0];
  if (!route || !r0) return null;
  if (first.type === 'PLACE_BELT' && !(r0.pieceId === first.pieceId
    && ((r0.fromPoint === first.fromPoint && r0.toPoint === first.toPoint) || (r0.fromPoint === first.toPoint && r0.toPoint === first.fromPoint)))) return null;
  const last = route[route.length - 1]!;
  const lp = pieceOf(s, last.pieceId);
  const n = lp ? across(s.board, lp.coord, lp.rotation ?? 0, last.toPoint) : null;
  const dest = n && n.role === 'input_buffer' && owns(n.piece, me) ? n.piece : null;
  return { toLay: route.length, continues: cont !== null, target, dest };
}

/** The Smart Bot's search budget for a Belt Weaver chain (its weaveBudget). */
const WEAVE_BUDGET = 1500;

/**
 * A line of belts (the suggested belt, or the belt to buy, starts it): laid with two taps and the
 * route's Place button, buying what the player's own belts do not cover.
 */
function lineAdvice(x: X, r: { reasons: string[]; tags: string[] }, line: BeltLine): Explained {
  // Without a sentence about where the line leads (a new input, a Belt Weaver chain): what it carries, and to where.
  if (!r.tags.includes('belt:route') && !r.tags.includes('belt:weaver')) {
    const says = lineCarries(x.s, x.me, line);
    if (says) r.reasons.unshift(says);
  }
  if (r.reasons.length === 0) r.reasons.push('The line feeds nothing new yet.');
  // The player's belts are counted once (a route's or a chain's sentence may already count them).
  if (!r.reasons.some(t => /^You (have|can lay)\b/.test(t))) r.reasons.push(lineSupply(x.p.beltsRemaining, line));
  return { ...out(`Lay a line of ${line.belts.length} belts between the marked points`, r.reasons, ['belt', 'belt:line', ...r.tags]), line };
}

function belt(x: X, a: Extract<Action, { type: 'PLACE_BELT' }>): Explained {
  const r = beltReasons(x, a);
  if (r.line) return lineAdvice(x, r, r.line);
  if (r.reasons.length === 0) r.reasons.push('It feeds nothing new yet.');
  const left = x.p.beltsRemaining;
  r.reasons.push(`It comes from your own belts (you have ${left}).`);
  return out('Lay a belt between the marked points', r.reasons, ['belt', ...r.tags]);
}

function buyBelt(x: X): Explained {
  const r = beltReasons(x, { type: 'BUY_BELT' });
  // The belt to buy is for a line: the route buys it as part of laying the line.
  if (r.line) return lineAdvice(x, r, r.line);
  r.reasons.unshift(`You have ${x.p.beltsRemaining === 0 ? 'no belts' : countOf(x.p.beltsRemaining, 'belt')} of your own; one more costs ${BELT_COST} (an Ore, or change from a bigger material).`);
  return out(`Buy a belt (${BELT_COST})`, r.reasons, ['belt:buy', ...r.tags]);
}

// ── Teleporters, cards, exchange ──────────────────────────────────────────────

function teleporter(x: X, pieceId: string, buffer: 'input' | 'output', inputIndex: number, free: boolean): Explained {
  const { s, me } = x;
  const piece = pieceOf(s, pieceId);
  if (!piece) return out('Place a teleporter');
  const name = nameOf(piece.type);
  const reasons: string[] = [];
  if (buffer === 'output') {
    const product = productOf(piece.type);
    reasons.push(`A teleporter on its output sends every ${product ? MATERIAL_NAME[product] : 'material'} it makes straight to your materials, so a full output never stops it.`);
    if (!outputFeedsMine(s, piece, me)) reasons.push('Nothing carries its output away now: without it, what it makes waits for your meeple.');
  } else {
    const fed = inputsOf(s, piece, me)[inputIndex]?.feed ?? null;
    reasons.push(`With a teleporter on ${(piece.input?.slots.length ?? 0) > 1 ? `input ${inputIndex + 1}` : 'its input'} you choose what goes in from your materials whenever it runs.`);
    if (!fed) reasons.push('Nothing reaches that input now (no Mine, belt or building of yours).');
  }
  if (!free) reasons.push(`It costs ${teleporterCost(s.globalTeleporterCount)}: one more than the teleporters on the table.`);
  return out(`Place a teleporter on the ${buffer === 'output' ? 'output' : 'input'} of your ${name}`, reasons, ['teleporter']);
}

function buyCard(x: X): Explained {
  const { s } = x;
  return out(`Buy a Leverage card (${cardCost(s.mineCount)})`, [
    `A card costs ${cardCost(s.mineCount)} (one more than the Mines in play).`,
    'By the tutor\'s reckoning the cards you might draw are worth more than that to you now.',
  ], ['card:buy']);
}

function playCard(x: X, a: PlayCardAction): Explained {
  const { s, me, p, after } = x;
  const name = CARD_NAME[a.cardType];
  const headline = `Play ${name}`;
  const tags = [`card:${a.cardType}`];
  const invGain = (): string => {
    if (!after) return '';
    const got = MATS.filter(m => after.players[me]!.inventory[m] > p.inventory[m]).map(m => amountOf(after.players[me]!.inventory[m] - p.inventory[m], m));
    return got.length ? andList(got) : 'nothing';
  };
  switch (a.cardType) {
    case 'shortSale': {
      const piece = pieceOf(s, a.pieceId);
      const module = [...p.controlModules].filter(m => m >= s.mineCount).sort((q, r) => q - r)[0];
      if (!piece || module === undefined) return out(headline, [], tags);
      const r = claim(x, piece.id, module, null);
      return out(`Play Short Sale on the ${nameOf(piece.type)}`, [`It claims it for free with your lowest usable Control Module, ${module}.`, ...r.reasons], [...tags, ...r.tags]);
    }
    case 'changingPriorities': {
      const from = pieceOf(s, a.pieceId), to = pieceOf(s, a.toPieceId);
      const m = a.controlModule ?? 0;
      return out(`Play Changing Priorities: move your ${m} to the ${to ? nameOf(to.type) : 'building'}`, [
        `${from ? `Your ${m} leaves your ${nameOf(from.type)}` : 'It moves a Control Module'} for ${to ? `the ${nameOf(to.type)}` : 'another building'}, where it runs on ${oddsWords(m, s.mineCount)}.`,
        ...(to ? [recipeReach(x, to)] : []),
      ], tags);
    }
    case 'productionIncrease':
      return out(headline, ['It gives 4 upgrades to spend this turn on claims (at most one) and upgrades.'], tags);
    case 'embezzlement':
      return out(headline, [`It takes a Sphere from the bank (worth 7)${after ? `: you get ${invGain()}` : ''}.`], tags);
    case 'personalJetPack':
      return out(headline, [`It collects ${invGain()} from your buildings' outputs into your materials.`], tags);
    case 'assetForfeiture':
      return out(headline, [`It takes the Plates out of every output: you keep ${invGain()}.`], tags);
    case 'netSurplusSellOff': {
      const gain = after ? after.players[me]!.powerTokens - p.powerTokens : 0;
      return out(headline, [`The other players give you ${gain} Power Token${gain === 1 ? '' : 's'} (you have ${p.powerTokens}, at most ${POWER_TOKEN_CAP}).`], tags);
    }
    case 'rdTaxWriteOff':
      if (a.pieceId && a.bufferType) {
        const t = teleporter(x, a.pieceId, a.bufferType, a.inputIndex ?? 0, true);
        return out(`Play R&D Tax Write-Off: a free teleporter on your ${pieceOf(s, a.pieceId) ? nameOf(pieceOf(s, a.pieceId)!.type) : 'building'}`, t.reasons, tags);
      }
      return out(headline, [], tags);
    case 'sinkHole': {
      const piece = pieceOf(s, a.pieceId);
      return out(`Play Sink Hole on the ${piece ? nameOf(piece.type) : 'piece'}`, [
        'It removes an unclaimed piece from the board; belts on it go back to the bank.',
        'By the tutor\'s reckoning that space is worth more to you empty.',
      ], tags);
    }
    case 'scoutingDrone': {
      const piece = a.stackIndex !== undefined && a.pieceIndex !== undefined ? s.stacks[a.stackIndex].pieces[a.pieceIndex] : undefined;
      if (!piece || !a.coord) return out(headline, [], tags);
      const f = placePiece(x, piece.type, a.coord, a.rotation ?? 0, 'drone');
      return out(`Play Scouting Drone: take a ${nameOf(piece.type)} from stack ${(a.stackIndex ?? 0) + 1} and place it`, f.reasons, [...tags, ...f.tags]);
    }
    default:
      return out(headline, [], tags);
  }
}

function exchange(x: X, give: Material): Explained {
  const { me, p, after } = x;
  const got = after ? MATS.filter(m => after.players[me]!.inventory[m] > p.inventory[m]).map(m => amountOf(after.players[me]!.inventory[m] - p.inventory[m], m)) : [];
  return out(`Break ${someOf(1, give)} down`, [`You get ${got.length ? andList(got) : 'smaller materials'} for it from the bank.`], ['exchange']);
}

// ── Small helpers ─────────────────────────────────────────────────────────────

/** "uses 2 of your 3 Mine credits", "uses your 1 Mine credit", "uses all 4 of your ...". */
function uses(cost: number, budget: number, one: string, many: string): string {
  if (budget === 1 && cost === 1) return `uses your 1 ${one}`;
  if (budget === 2 && cost === 2) return `uses both your ${many}`;
  if (cost === budget) return `uses all ${budget} of your ${many}`;
  return `uses ${cost} of your ${budget} ${budget === 1 ? one : many}`;
}

function capital(t: string): string {
  return t.length ? t[0]!.toUpperCase() + t.slice(1) : t;
}

function dedupe(xs: string[]): string[] {
  return [...new Set(xs)];
}

