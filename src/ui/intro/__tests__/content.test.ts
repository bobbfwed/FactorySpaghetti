// The introduction's content against the engine: every move of every board step is accepted by
// applyAction (buildIntro replays them through the guide's buildTimeline), what is shown as not
// allowed is refused by the engine with the expected reason, and the facts the captions state come
// from the engine's config and rules.

import { describe, expect, it } from 'vitest';
import {
  FACTORY_POWER_COST, MATERIAL_VALUES, MAX_CARDS_PLAYED_PER_TURN, MAX_CLAIMS_PER_BUILDING, TELEPORTER_COUNT, cardCost, pieceTemplate, teleporterCost,
} from '../../../engine/config';
import { applyAction } from '../../../engine/reducer';
import { adjAt, getRole } from '../../../engine/rules/flow';
import { MINE_RESOURCE_REWARDS, MINE_UPGRADE_REWARDS } from '../../../engine/rules/mineRewards';
import type { GameState } from '../../../engine/state';
import { passTurn, startState } from '../../guide/figures/play';
import { legalActions } from '../../../engine/rules/legalActions';
import { mayStillClaim, onUpgradePoint } from '../../../engine/rules/roundEndUpgrades';
import turnBarSource from '../../game/turnBar.ts?raw';
import { diceOdds, likeliest } from '../../guide/content/facts';
import { shown } from '../pauses';
import { buildIntro, introExamples, type BuiltIntro } from '../build';
import { TURN_STEPS } from '../flat';
import { CARD_EXAMPLES, CLAIM_MODULE, FIRST_MINE_UPGRADES, INTRO, MORE_MODULES, OWN_BUILDING_CAPTION as OWN_BUILDING_SAID, RIVAL_TRIAL, RIVAL_UNCLAIMED, TIGHT, mineExitOrder } from '../content';

const OWN_BUILDING_CAPTION = shown(OWN_BUILDING_SAID);
const intro: BuiltIntro = buildIntro(INTRO);
/** The pages that need more than two sentences (the owner's words, 2026-12-28 and 29). */
const LONGER: readonly (readonly [string, number])[] = [
  ['You build a factory', 3], ['The side of the board piece', 3], ['A Sphere Factory needs', 4], [OWN_BUILDING_CAPTION, 3], ['The Investor needs', 3],
  ['A Tesseract is worth', 3], ['The upgrade point adds', 3], ['In your actions step, you can buy a Teleporter', 3],
];

/** The state a step rests on (board steps only). */
function after(sceneId: string, n = -1): GameState {
  const steps = intro.steps.filter(s => s.sceneId === sceneId);
  const step = steps[n < 0 ? steps.length + n : n]!;
  if (step.picture.kind !== 'board') throw new Error(`${sceneId}: not a board step`);
  return intro.boards[step.picture.board]!.timeline.steps[step.picture.last]!.after;
}
/** The state a step starts from. */
function before(sceneId: string, n = 0): GameState {
  const step = intro.steps.filter(s => s.sceneId === sceneId)[n]!;
  if (step.picture.kind !== 'board') throw new Error(`${sceneId}: not a board step`);
  return intro.boards[step.picture.board]!.timeline.steps[step.picture.first]!.from;
}
const piece = (s: GameState, id: string): GameState['board'][number] => s.board.find(p => p.id === id)!;

describe('the introduction builds', () => {
  it('every scene builds and every move is accepted by the engine', () => {
    expect(() => buildIntro(INTRO)).not.toThrow();
    for (const b of intro.boards) {
      for (const step of b.timeline.steps) for (const m of step.moves) expect(applyAction(m.before, m.action).ok).toBe(true);
    }
  });

  it('has about 25 to 49 steps, each with a picture, a caption of at most two sentences (more on the pages that need them) and a description', () => {
    expect(intro.steps.length).toBeGreaterThanOrEqual(25);
    expect(intro.steps.length).toBeLessThanOrEqual(49);
    for (const s of intro.steps) {
      expect(s.caption.length).toBeGreaterThan(10);
      expect(s.alt.length).toBeGreaterThan(10);
      const sentences = s.caption.split(/(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean);
      expect(sentences.length, s.caption).toBeLessThanOrEqual(LONGER.find(([start]) => s.caption.startsWith(start))?.[1] ?? 2);
    }
    const ids = INTRO.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  // ("inventory" is the owner's word for what a player holds, 2026-12-28.)
  it('uses the rulebook\'s words, never internal names', () => {
    const bad = /placePiece|plateFact|sphereFact|PLACE_|OPERATE|meeple point slot|controlModule|number tile/i;
    for (const s of intro.steps) {
      expect(s.caption).not.toMatch(bad);
      expect(s.sceneTitle).not.toMatch(bad);
    }
  });

  it('speaks of one amount of upgrades (rules v0.72), never of Mine credits or free upgrades', () => {
    for (const g of ['any', 'few', 'many'] as const) for (const s of buildIntro(INTRO, g).steps) expect(`${s.caption} ${s.alt}`).not.toMatch(/credit|free (Control Module )?upgrade|free claim(?!s)|end-of-round/i);
  });

  it('a step that changes nothing on the board still changes the picture (moves, a glow, markers, a jump or a board that grows)', () => {
    const { examples } = introExamples(INTRO);
    for (const ex of examples) for (const st of ex.steps) expect(!!(st.moves?.length || st.glow || st.callouts?.length || st.jump || st.grow), `${ex.id}: ${st.caption}`).toBe(true);
  });

  it('the learner is always Blue, player 0', () => {
    for (const b of intro.boards) expect(b.example.colors ?? ['blue']).toContain('blue');
    for (const b of intro.boards) expect((b.example.colors ?? ['blue'])[0]).toBe('blue');
  });
});

describe('what the captions say is what the engine does', () => {
  it('the first Mine has 13 ore exits, and all of them light up', () => {
    const mine = pieceTemplate({ type: 'mine', id: 'mine-1' });
    const exits = mine.points.filter(p => p.role === 'ore_output' && p.enabled).length;
    expect(exits).toBe(13);
    expect(mineExitOrder()).toHaveLength(exits);
    expect(intro.steps.find(s => s.sceneId === 'mine')!.caption).toContain(`at ${exits} different places`);
  });

  it('scene 2: the Plate Factory is placed with its input facing an exit, and once claimed its input holds Ore', () => {
    const placed = after('input', 0);
    expect(piece(placed, 'st-plateFact-a').input!.slots).toEqual([null]);
    const s = after('input');
    const pf = piece(s, 'st-plateFact-a');
    expect(pf.claims).toEqual([{ ownerId: 0, controlModule: 3 }]);
    expect(pf.input!.slots).toEqual(['ore']);
  });

  it('scene 3: the output holds a Plate and the learner has paid the Plate Factory\'s Power Tokens', () => {
    const s0 = before('run');
    const s = after('run');
    expect(piece(s, 'pf').output!.slots).toEqual(['plate']);
    expect(piece(s, 'pf').input!.slots).toEqual(['ore']);
    expect(s0.players[0]!.powerTokens - s.players[0]!.powerTokens).toBe(FACTORY_POWER_COST.plate);
    expect(intro.steps.filter(s1 => s1.sceneId === 'run')[1]!.caption).toContain(`${FACTORY_POWER_COST.plate} Power Token`);
    // The roll was another player's: "on anyone's turn".
    const runStep = intro.steps.find(x => x.sceneId === 'run')!.picture as { board: number; first: number };
    const roll = intro.boards[runStep.board]!.timeline.steps[runStep.first]!.moves[0]!;
    expect(roll.action.type).toBe('ROLL_DICE');
    expect(roll.seat).toBe(1);
  });

  it('scene 4: the Plate passes in directly, Ore arrives by the belt, and the Sphere costs the Sphere Factory\'s Power Tokens', () => {
    const a = after('sphere', 0);
    expect(piece(a, 'st-sphereFact-a').input!.slots).toEqual([null, 'plate']);
    const b = after('sphere', 1);
    expect(piece(b, 'st-sphereFact-a').input!.slots).toEqual(['ore', 'plate']);
    expect(b.belts).toHaveLength(1);
    const c0 = before('sphere', 2);
    const c = after('sphere', 2);
    expect(piece(c, 'st-sphereFact-a').output!.slots).toEqual(['sphere']);
    expect(c0.players[0]!.powerTokens - c.players[0]!.powerTokens).toBe(FACTORY_POWER_COST.sphere);
    expect(intro.steps.filter(s => s.sceneId === 'sphere')[2]!.caption).toContain(`${FACTORY_POWER_COST.sphere} Power Tokens`);
  });

  it('page 10: the Sphere stays on the output of a building connected to nothing, however often material moves', () => {
    const s = after('one-way');
    expect(piece(s, 'st-sphereFact-a').output!.slots).toEqual(['sphere']);
    const moved = applyAction(startState({ scene: { pieces: [{ id: 'mine-1', type: 'mine', q: 0, r: 0 }, { id: 'sf', type: 'sphereFact', q: 3, r: 0, claims: [[0, 4]], output: ['sphere'] }] }, turn: { seat: 0, phase: 'actions' } }), { type: 'END_ACTIONS' });
    expect(moved.ok && piece(moved.state, 'sf').output!.slots).toEqual(['sphere']);
  });

  it('scene 5: a Mine exit against a side without an input puts nothing into the building', () => {
    const s = after('one-way-side');
    expect(piece(s, 'pf').claims.length).toBe(1);
    expect(piece(s, 'pf').input!.slots).toEqual([null]);
    // The staging itself: the side with belt points faces Mine exits, the input faces nothing.
    const pf = piece(s, 'pf');
    const facing = [4, 5].map(pos => adjAt(pf.coord, pf.rotation ?? 0, pos, s.board));
    for (const [i, pos] of [4, 5].entries()) {
      expect(getRole(pf, pos)).toBe('belt');
      expect(facing[i]!.piece.type).toBe('mine');
      expect(getRole(facing[i]!.piece, facing[i]!.pos)).toBe('ore_output');
    }
    // Both are crossed out (the owner, 2026-12-29).
    const pic = intro.steps.find(x => x.sceneId === 'one-way-side')!.picture as { board: number; first: number };
    expect(intro.boards[pic.board]!.example.steps[pic.first]!.callouts!.map(c => c.at)).toEqual([{ piece: 'pf', point: 4 }, { piece: 'pf', point: 5 }]);
    expect(getRole(pf, 0)).toBe('input_buffer');
    expect(adjAt(pf.coord, pf.rotation ?? 0, 0, s.board)).toBeNull();
  });

  it('scenes 14 and 15: the belt being tried visits exactly the ends the engine accepts; each crossed-out point is refused with its reason', () => {
    const belts = intro.steps.filter(s => s.sceneId === 'belt-rules');
    const board = intro.boards[(belts[0]!.picture as { board: number }).board]!;
    const check = (step: (typeof belts)[number], from: number, refusedCodes: Record<number, string>): void => {
      const pic = step.picture as { first: number; last: number };
      const runs = board.timeline.steps.slice(pic.first, pic.last + 1);
      const state = runs[runs.length - 1]!.after;
      // The belt's other end, part by part: every end the engine accepts from that start, in order round the piece.
      const visited = runs.map(r => { expect(r.route).toHaveLength(1); expect(r.route[0]!.from).toBe(from); return r.route[0]!.to; });
      const accepted: number[] = [];
      for (let k = 1; k < 12; k++) {
        const to = (from + k) % 12;
        if (applyAction(state, { type: 'PLACE_BELT', pieceId: 'b1', fromPoint: from, toPoint: to }).ok) accepted.push(to);
      }
      expect(visited).toEqual(accepted);
      // The lit points are the same ends (the game's own glow from the start point).
      const lit = runs[0]!.glow.filter(t => t.kind === 'point').map(t => (t as { point: number }).point);
      expect([...lit].sort((a, b) => a - b)).toEqual([...accepted].sort((a, b) => a - b));
      // Every crossed-out (or locked) point is refused by the engine for the reason it shows, and is never visited.
      // The start has its own plain mark; the others are the refused points.
      const startMarks = runs[0]!.marks.filter(m => m.mark === '●');
      expect(startMarks.map(m => (m.at as { point: number }).point)).toEqual([from]);
      const marks = runs[0]!.marks.filter(m => m.mark !== '●');
      for (const m of marks) {
        const at = m.at as { piece: string; point: number };
        const r = applyAction(state, { type: 'PLACE_BELT', pieceId: 'b1', fromPoint: from, toPoint: at.point });
        expect(r.ok ? 'ok' : r.error.code, `point ${at.point}`).toBe(refusedCodes[at.point]);
        expect(m.mark).toBe(refusedCodes[at.point] === 'POINT_RESERVED' ? '🔒' : '✗');
        expect(visited).not.toContain(at.point);
      }
      expect(marks.map(m => (m.at as { point: number }).point).sort((a, b) => a - b)).toEqual(Object.keys(refusedCodes).map(Number).sort((a, b) => a - b));
      // The start is neither lit nor crossed out.
      expect(lit).not.toContain(from);
      expect(marks.some(m => (m.at as { point: number }).point === from)).toBe(false);
    };
    check(belts[0]!, TIGHT.from, { 5: 'POINTS_TOO_CLOSE', 6: 'POINTS_TOO_CLOSE', 8: 'POINTS_TOO_CLOSE', 9: 'POINTS_TOO_CLOSE' });
    check(belts[1]!, RIVAL_TRIAL.from, { 1: 'POINT_RESERVED', 2: 'POINTS_TOO_CLOSE', 3: 'POINTS_TOO_CLOSE', 5: 'POINTS_TOO_CLOSE', 6: 'POINTS_TOO_CLOSE' });
    // The point facing Red's input is refused only because the factory is Red's: unclaimed, it is accepted.
    const unclaimed = startState(RIVAL_UNCLAIMED);
    expect(applyAction(unclaimed, { type: 'PLACE_BELT', pieceId: 'b1', fromPoint: RIVAL_TRIAL.from, toPoint: 1 }).ok).toBe(true);
    expect(belts[1]!.caption).toBe('A belt end may not face the input or output of another player\'s building. Here the point next to Red\'s input is refused.');
  });

  it('scene 7: the values come from the config, and the bank\'s exchange keeps the value', () => {
    expect(MATERIAL_VALUES).toEqual({ ore: 1, plate: 3, sphere: 7, tesseract: 23 });
    const caps = intro.steps.filter(s => s.sceneId === 'values').map(s => s.caption);
    expect(caps[0]).toContain(`worth ${MATERIAL_VALUES.ore}`);
    expect(caps[0]).toContain('their value buys belts, Teleporters, Mines, and Leverage cards');
    expect(caps[1]).toContain(`worth ${MATERIAL_VALUES.plate}`);
    expect(caps[2]).toContain(`worth ${MATERIAL_VALUES.sphere}`);
    expect(caps[3]).toContain(`worth ${MATERIAL_VALUES.tesseract}`);
    // "the bank breaks a Plate, Sphere or Tesseract down into smaller materials of the same value"
    expect(caps[3]).toContain('The bank can break a material down into lower-value ones of the same total value, but it cannot exchange materials for a higher-value one.');
    for (const give of ['plate', 'sphere', 'tesseract'] as const) {
      const s0 = startState({ scene: { pieces: [{ id: 'mine-1', type: 'mine', q: 0, r: 0 }] }, players: [{ materials: { ore: 0, [give]: 1 } }] });
      const r = applyAction(s0, { type: 'EXCHANGE_MATERIALS', give });
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      const inv = r.state.players[0]!.inventory;
      const worth = (Object.keys(inv) as (keyof typeof inv)[]).reduce((t, m) => t + inv[m] * MATERIAL_VALUES[m], 0);
      expect(worth).toBe(MATERIAL_VALUES[give]);
      expect(inv[give]).toBe(0);
    }
    // Ore cannot be broken down.
    const s1 = startState({ scene: { pieces: [{ id: 'mine-1', type: 'mine', q: 0, r: 0 }] }, players: [{ materials: { ore: 2 } }] });
    expect(applyAction(s1, { type: 'EXCHANGE_MATERIALS', give: 'ore' }).ok).toBe(false);
  });

  it('the steps of a turn: three pages right before the end of a round, with the turn bar\'s names', () => {
    const ids = INTRO.map(s => s.id);
    expect(ids.slice(ids.indexOf('round-end') - 2, ids.indexOf('round-end'))).toEqual(['turn-steps', 'turn-claim']);
    const pages = intro.steps.filter(s => s.sceneTitle === 'The steps of a turn');
    expect(pages.map(s => s.caption)).toEqual([
      'Every turn has four steps. First you place a piece, then you roll the dice, then you take your actions, and last you place your meeple.',
      'Placing a building does not make it yours. Until someone\'s Control Module is on it, it belongs to nobody, and any player may claim it.',
      'To claim it, place your meeple on a Mine\'s upgrade point and use your upgrades at the end of the round, or play a Leverage card that lets you claim a building.',
    ]);
    expect(turnBarSource).toContain(`const STEPS = [${TURN_STEPS.map(s => `'${s.name}'`).join(', ')}]`);
  });

  it('a building just placed belongs to nobody and any player may claim it; Blue claims it from the upgrade point, with the one amount of upgrades', () => {
    const placed = after('turn-claim', 0);
    expect(piece(placed, 'st-plateFact-a').claims).toEqual([]);
    expect(piece(placed, 'pf').claims).toEqual([{ ownerId: 0, controlModule: 3 }]);
    const claim = { type: 'CLAIM_BUILDING', pieceId: 'st-plateFact-a', controlModule: CLAIM_MODULE, fromFreeClaim: true } as const;
    // Any player, Red as well as Blue, whose meeple stood on an upgrade point; nobody else, whatever upgrades they have.
    for (const seat of [0, 1]) {
      const s = passTurn(placed, seat, 'roundEnd', [seat, 1 - seat]);
      const having = (freeClaimUsed: boolean): GameState => ({ ...s, players: s.players.map(p => (p.id === seat ? { ...p, freeUpgradesRemaining: FIRST_MINE_UPGRADES, freeClaimUsed } : p)) });
      const none = applyAction(having(true), claim);
      expect(none.ok ? 'ok' : none.error.code).toBe('NO_CLAIM_THIS_ROUND');
      const paid = applyAction(having(false), claim);
      expect(paid.ok && piece(paid.state, 'st-plateFact-a').claims).toEqual([{ ownerId: seat, controlModule: CLAIM_MODULE }]);
    }
    const pic = intro.steps.filter(s => s.sceneId === 'turn-claim')[1]!.picture as { board: number; first: number; last: number };
    const [round, claimed] = intro.boards[pic.board]!.timeline.steps.slice(pic.first, pic.last + 1);
    expect(round!.moves.map(m => m.action.type)).toEqual(['PLACE_MEEPLE', 'END_TURN']);
    expect(round!.after.phase).toBe('roundEnd');
    expect(round!.after.players[0]!.freeUpgradesRemaining).toBe(FIRST_MINE_UPGRADES);
    expect(mayStillClaim(round!.after, 0)).toBe(true);
    expect(piece(claimed!.after, 'st-plateFact-a').claims).toEqual([{ ownerId: 0, controlModule: CLAIM_MODULE }]);
    expect(claimed!.after.players[0]!.freeUpgradesRemaining).toBe(FIRST_MINE_UPGRADES - CLAIM_MODULE);
    expect(mayStillClaim(claimed!.after, 0)).toBe(false);
  });

  it('a Leverage card can claim a building: Short Sale puts a Control Module on it without upgrades', () => {
    const s0 = passTurn(after('turn-claim', 0), 0, 'actions');
    const s = { ...s0, players: s0.players.map(p => (p.id === 0 ? { ...p, hand: ['shortSale' as const] } : p)) };
    const plays = legalActions(s, 0).filter(a => a.type === 'PLAY_CARD' && JSON.stringify(a).includes('st-plateFact-a'));
    expect(plays.length).toBeGreaterThan(0);
    const r = applyAction(s, plays[0]!);
    expect(r.ok && piece(r.state, 'st-plateFact-a').claims.map(c => c.ownerId)).toEqual([0]);
  });

  it('scene 8: the round end gives one upgrade per Mine, for any building; the upgrade swaps the module for a higher one from the tray', () => {
    const a = after('round-end', 0);
    expect(a.phase).toBe('roundEnd');
    expect(a.players[0]!.freeUpgradesRemaining).toBe(a.mineCount);
    // Blue's meeple is on Blue's building: upgrades, but no claim.
    expect(mayStillClaim(a, 0)).toBe(false);
    const b = after('round-end', 1);
    expect(piece(b, 'pf').claims).toEqual([{ ownerId: 0, controlModule: 4 }]);
    expect(b.players[0]!.controlModules).toContain(3);
    expect(b.players[0]!.controlModules).not.toContain(4);
    expect(intro.steps.filter(x => x.sceneId === 'round-end')[0]!.caption).toBe('At the end of every round each player gets Control Module upgrades: one for each Mine on the board, for any of their buildings.');
    // "for any of their buildings": with two Mines, one upgrade on each of two buildings, or both on one.
    const two = startState({
      scene: { pieces: [
        { id: 'mine-1', type: 'mine', q: 0, r: 0 }, { id: 'mine-2', type: 'mine', q: 2, r: -1, rot: 3 },
        { id: 'p1', type: 'plateFact', q: -1, r: 0, rot: 3, claims: [[0, 3]] }, { id: 'p2', type: 'plateFact', q: 0, r: 1, rot: 1, claims: [[0, 7]] },
      ] },
      turn: { seat: 0, phase: 'roundEnd', order: [0, 1] },
      players: [{ freeUpgrades: 2 }],
    });
    const up1 = applyAction(two, { type: 'UPGRADE_BUILDING', pieceId: 'p1', oldModule: 3, newModule: 4, freeCredits: 1 });
    expect(up1.ok).toBe(true);
    if (!up1.ok) throw new Error(up1.error.code);
    const up2 = applyAction(up1.state, { type: 'UPGRADE_BUILDING', pieceId: 'p2', oldModule: 7, newModule: 8, freeCredits: 1 });
    expect(up2.ok ? 'ok' : up2.error.code).toBe('ok');
    // The same building may take the second one.
    expect(applyAction(up1.state, { type: 'UPGRADE_BUILDING', pieceId: 'p1', oldModule: 4, newModule: 5, freeCredits: 1 }).ok).toBe(true);
  });

  it('scene 9: the resource point gives the first Mine\'s material, the upgrade point its upgrades on top of the one per Mine, and a claim', () => {
    // Step 1 lights the two meeple points; step 2 puts the meeple on the resource point.
    expect(intro.steps.filter(x => x.sceneId === 'meeple')[0]!.caption).toBe('Your turn ends by placing your meeple. Every Mine has two meeple points.');
    const s0 = before('meeple', 1);
    const a = after('meeple', 1);
    const r = MINE_RESOURCE_REWARDS[0]!;
    expect(a.players[0]!.inventory[r.material] - s0.players[0]!.inventory[r.material]).toBe(r.amount);
    const b = after('meeple', 2);
    expect(b.players[0]!.freeUpgradesRemaining).toBe(b.mineCount + MINE_UPGRADE_REWARDS[0]!);
    expect(b.players[0]!.freeActionCredits).toBe(0);
    expect(mayStillClaim(b, 0)).toBe(true);
    expect(a.players[0]!.freeUpgradesRemaining).toBe(a.mineCount);
    expect(mayStillClaim(a, 0)).toBe(false);
    const caps = intro.steps.filter(s => s.sceneId === 'meeple').map(s => s.caption);
    expect(MINE_RESOURCE_REWARDS.map(x => x.amount)).toEqual([2, 1, 1]);
    expect(caps[1]).toBe('The resource point gives material at the end of the round: 2 Ore on the first Mine, 1 Plate on the second, and 1 Sphere on the third Mine.');
    expect(MINE_UPGRADE_REWARDS).toEqual([2, 3, 4]);
    expect(caps[2]).toBe('The upgrade point adds upgrades at the end of the round: 2 on the first Mine, 3 on the second, and 4 on the third Mine. It also lets you claim one building. Apart from Leverage cards, this is the only way to claim another building.');
  });

  it('up to 3 Control Modules on one building, right after the upgrade point: each is the claim of a round, any of the numbers runs it, a fourth is refused', () => {
    const ids = INTRO.map(s => s.id);
    expect(ids.slice(ids.indexOf('meeple'), ids.indexOf('meeple') + 3)).toEqual(['meeple', 'more-modules', 'meeple-own']);
    const step = intro.steps.find(s => s.sceneId === 'more-modules')!;
    expect(step.caption).toBe('Your claim can also add a Control Module to a building that is already yours, up to 3 on one building. The building may run when any of its numbers is rolled, so it runs more often.');
    expect(MORE_MODULES).toHaveLength(MAX_CLAIMS_PER_BUILDING);
    const pic = step.picture as { board: number; first: number; last: number };
    const runs = intro.boards[pic.board]!.timeline.steps.slice(pic.first, pic.last + 1);
    expect(runs.map(r => piece(r.after, 'pf').claims.map(c => c.controlModule))).toEqual([[3, 2], [3, 2, 1], [3, 2, 1], [3, 2, 1]]);
    // Blue's meeple is on the first Mine's upgrade point; each claim takes its price from the upgrades and is the round's only one.
    for (const [i, m] of [2, 1].entries()) {
      expect(onUpgradePoint(runs[i]!.from.players[0]!)).toBe(true);
      expect(runs[i]!.from.players[0]!.freeUpgradesRemaining).toBe(FIRST_MINE_UPGRADES);
      expect(runs[i]!.after.players[0]!.freeUpgradesRemaining).toBe(FIRST_MINE_UPGRADES - m);
      expect(mayStillClaim(runs[i]!.after, 0)).toBe(false);
    }
    expect(piece(runs[3]!.after, 'pf').output!.slots).toEqual(['plate']);
    for (const m of MORE_MODULES) {
      const rolled = applyAction(runs[2]!.from, { type: 'ROLL_DICE', rolls: [m] });
      expect(rolled.ok && rolled.state.pendingFactoryOps.length).toBe(1);
    }
    const more = { ...runs[1]!.after, players: runs[1]!.after.players.map(p => ({ ...p, freeUpgradesRemaining: 9, freeClaimUsed: false })) };
    const fourth = applyAction(more, { type: 'CLAIM_BUILDING', pieceId: 'pf', controlModule: 5, fromFreeClaim: true });
    expect(fourth.ok ? 'ok' : fourth.error.code).toBe('TOO_MANY_CLAIMS');
  });

  it('the meeple on your own building: placed there, then at the round end the output is collected and the building run without a roll', () => {
    const own = intro.steps.find(s => s.sceneId === 'meeple-own')!;
    expect(own.caption).toBe(OWN_BUILDING_CAPTION);
    const pic = own.picture as { board: number; first: number; last: number };
    const runs = intro.boards[pic.board]!.timeline.steps.slice(pic.first, pic.last + 1);
    expect(runs.map(r => r.moves.map(m => m.action.type))).toEqual([['PLACE_MEEPLE', 'END_TURN'], ['COLLECT_OUTPUT'], ['OPERATE_BUILDING']]);
    const s0 = runs[0]!.from;
    const placed = runs[0]!.after;
    expect(piece(s0, 'pf').output!.slots).toEqual(['plate']);
    expect(placed.players[0]!.meepleOnPieceId).toBe('pf');
    expect(placed.phase).toBe('roundEnd');
    expect(placed.lastRoll).toBeNull(); // no roll: the meeple lets the owner run it
    const collected = runs[1]!.after;
    expect(collected.players[0]!.inventory.plate - placed.players[0]!.inventory.plate).toBe(1);
    expect(piece(collected, 'pf').output!.slots).toEqual([null]);
    const ran = runs[2]!.after;
    expect(piece(ran, 'pf').output!.slots).toEqual(['plate']);
    expect(collected.players[0]!.powerTokens - ran.players[0]!.powerTokens).toBe(FACTORY_POWER_COST.plate);
    // Without the meeple there, the round end allows neither.
    const away = { ...collected, players: collected.players.map((p, i) => (i === 0 ? { ...p, meepleOnPieceId: null } : p)) };
    expect(applyAction(away, { type: 'OPERATE_BUILDING', pieceId: 'pf' }).ok).toBe(false);
  });

  it('the Teleporters are bought and placed first: for the Teleporters on the board plus 1, on the output and on an input', () => {
    const s0 = before('teleporters', 0), s = after('teleporters', 0);
    expect(s0.players[0]!.inventory.ore - s.players[0]!.inventory.ore).toBe(teleporterCost(0) + teleporterCost(1));
    expect(s0.players[0]!.teleportersRemaining - s.players[0]!.teleportersRemaining).toBe(2);
    expect(piece(s, 'tout').output!.teleporters).toEqual([0]);
    expect(piece(s, 'tin').input!.teleporters).toEqual([0]);
    const cap = intro.steps.find(x => x.sceneId === 'teleporters')!.caption;
    expect(cap).toContain('the number of Teleporters on the board plus 1: 1 for the first, 2 for the next, and so on');
    expect(cap).toContain(`Each player has ${TELEPORTER_COUNT},`);
  });

  it('scenes 10 and 11: the output Teleporter sends the Plate to the inventory; the input Teleporter takes Ore from them', () => {
    const s0 = before('teleporters', 1);
    const a = after('teleporters', 1);
    expect(a.players[0]!.inventory.plate - s0.players[0]!.inventory.plate).toBe(1);
    expect(piece(a, 'tout').output!.slots).toEqual([null]);
    const b = after('teleporters', 2);
    expect(b.players[0]!.inventory.ore).toBe(a.players[0]!.inventory.ore - 1);
    expect(piece(b, 'tin').output!.slots).toEqual(['plate']);
    for (const st of intro.steps.filter(x => x.sceneId === 'teleporters').slice(1)) { expect(st.caption).toContain('your inventory'); expect(`${st.caption} ${st.alt}`).not.toContain('materials'); }
  });

  it('scene 12: the dice odds are computed, and the captions name the likeliest totals', () => {
    expect(new Set(diceOdds(1).slice(1, 7).map(p => p.toFixed(6))).size).toBe(1);
    expect(likeliest(2)).toEqual([7]);
    expect(diceOdds(2)[1] ?? 0).toBe(0);
    expect(likeliest(3)).toEqual([10, 11]);
    const caps = intro.steps.filter(s => s.sceneId === 'dice').map(s => s.caption);
    expect(caps[1]).toContain('7 comes up most often and 1 never');
    expect(caps[2]).toContain('10 and 11');
  });

  it('scene 13: the card price and the play limit come from the config', () => {
    const cap = intro.steps.find(s => s.sceneId === 'cards')!.caption;
    for (const n of [1, 2, 3]) expect(cardCost(n)).toBe(n + 1);
    expect(cap).toContain('number of Mines + 1');
    expect(cap).toContain(`up to ${MAX_CARDS_PLAYED_PER_TURN} a turn`);
    expect(CARD_EXAMPLES.length).toBeGreaterThanOrEqual(3);
  });

  it('the goal names the Tesseracts needed to win', () => {
    // Outside a game the introduction says both numbers (RULES_CHANGES.md #66).
    expect(intro.steps[0]!.caption).toContain('show 4 Tesseracts on their own turn wins. With 5 or more players, 3 Tesseracts are needed to win.');
  });
});
