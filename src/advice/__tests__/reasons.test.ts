// One test per kind of reason the tutor gives, each checking the stated fact against the state in
// front of the player, worked out independently (counting rolls, reading the board through the
// engine's own geometry, applying the move). The states come from seeded games of random legal
// moves (the engine only, so a change to the bots does not move them) and from edits to those.

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { BoardPiece, GameState, Material, PlayerId } from '../../engine/state';
import { applyAction, legalActions } from '../../engine';
import { BELT_COST, BONUS_THRESHOLDS, FACTORY_POWER_COST, MATERIAL_VALUES, POWER_TOKEN_CAP } from '../../engine/config';
import { chooseAction as hardBot } from '../../bots/greedyBot';
import { adjAt, getRole, inputIndexAt } from '../../engine/rules/flow';
import { teleporterOn } from '../../engine/rules/teleporters';
import { cappedAmount, mineSlotReward } from '../../engine/rules/mineRewards';
import { canLoadMaterial } from '../../engine/rules/recipes';
import { findInputCompletion } from '../../engine/rules/production';
import { recomputeBonuses } from '../../engine/rules/scoring';
import { feedAt, pointsWithRole } from '../../bots/styles/analysis';
import { adviceFor } from '..';
import { moduleOdds, oddsWords, waysToRoll } from '../facts';
import { planLines } from '../plan';
import { active, findState, offered, playRandom } from '../../play/__tests__/helpers';
import { checkBonus, checkDice, countRolls } from './truth';

const isBuilding = (p: BoardPiece): boolean => p.type !== 'mine' && p.type !== 'blank';
const owns = (p: BoardPiece, me: PlayerId): boolean => p.claims.some(c => c.ownerId === me);
const PRODUCT: Partial<Record<string, Material>> = { plateFact: 'plate', sphereFact: 'sphere', tesseractFact: 'tesseract' };
const accepts = (type: BoardPiece['type'], m: Material): boolean => (type === 'powerPlant' ? m !== 'tesseract'
  : canLoadMaterial(type, new Array<Material | null>(type === 'sphereFact' ? 2 : type === 'tesseractFact' ? 3 : 1).fill(null), m));
const text = (a: { reasons: readonly string[]; plan: string | null }): string => [...a.reasons, a.plan ?? ''].join(' ');

/** Every input of one of `p`'s buildings that something reaches with a material it can use. */
function fedKeys(st: GameState, p: PlayerId): Set<string> {
  const out = new Set<string>();
  for (const b of st.board) {
    if (!isBuilding(b) || !owns(b, p)) continue;
    for (const pos of pointsWithRole(b, 'input_buffer')) { const f = feedAt(st, b, pos, p); if (f && accepts(b.type, f.material)) out.add(`${b.id}:${pos}`); }
  }
  return out;
}

/** Visit seeded random games; `visit` returns true to stop that game. */
function sweep(games: ReadonlyArray<readonly [number, 2 | 3 | 4]>, steps: number, visit: (s: GameState, p: PlayerId) => void): void {
  for (const [seed, n] of games) playRandom(seed, n, steps, visit);
}

const GAMES = [[1, 3], [2, 4], [3, 2], [4, 3]] as const;

describe('the dice odds the tutor states', () => {
  it('match counting every roll, for every Control Module and number of Mines', () => {
    for (let dice = 1; dice <= 3; dice++) {
      for (let m = 1; m <= 18; m++) {
        const n = countRolls(m, dice);
        expect(waysToRoll(m, dice)).toBe(n);
        const words = moduleOdds(m, dice);
        if (n === 0) expect(words).toMatch(/can never be rolled/);
        else if (dice === 1) expect(words).toBe(`Control Module ${m} runs on 1 roll in 6`);
        else expect(words).toBe(`Control Module ${m} runs on ${n} of ${6 ** dice} rolls`);
        if (n > 0) expect(oddsWords(m, dice)).not.toBe('no roll');
      }
    }
  });

  it('in claims, upgrades and the roll: every figure is the dice table\'s, and the roll counts each of the player\'s numbers once', () => {
    let checked = 0;
    let rolls = 0;
    sweep(GAMES, 1500, (s, p) => {
      for (const a of offered(s, p)) {
        if (a.type !== 'CLAIM_BUILDING' && a.type !== 'UPGRADE_BUILDING' && a.type !== 'ROLL_DICE' && a.type !== 'SETUP_CLAIM') continue;
        const adv = adviceFor(s, p, a);
        if (!adv) continue;
        checked += checkDice(text(adv), s.mineCount);
        if (a.type === 'ROLL_DICE') {
          const live = new Set<number>();
          for (const b of s.board) for (const c of b.claims) if (c.ownerId === p && isBuilding(b) && countRolls(c.controlModule, s.mineCount) > 0) live.add(c.controlModule);
          const ways = [...live].reduce((n, m) => n + countRolls(m, s.mineCount), 0);
          const m = /One of your buildings runs on (?:(\d+) of (\d+) rolls|every roll)/.exec(adv.reasons[0]!);
          if (live.size > 0) {
            expect(m, adv.reasons[0]).not.toBeNull();
            if (m![1]) { expect(Number(m![1])).toBe(ways); expect(Number(m![2])).toBe(6 ** s.mineCount); }
            rolls++;
          }
        }
      }
    });
    expect(checked).toBeGreaterThan(200);
    expect(rolls).toBeGreaterThan(20);
  }, 120_000);
});

/** A round-end turn with a claim to make, from a seeded random game. */
function roundEndClaim(): { state: GameState; me: PlayerId } {
  const f = findState((s, p) => s.phase === 'roundEnd' && active(s) === p && s.mineCount === 1
    && s.board.filter(b => isBuilding(b) && b.claims.length === 0).length >= 8
    && s.board.filter(b => isBuilding(b) && owns(b, p)).length <= 3
    && legalActions(s, p).some(a => a.type === 'CLAIM_BUILDING' && a.fromFreeClaim === true), { seeds: [5, 6, 7, 8, 9], players: [3] });
  return { state: f.state, me: f.player };
}

/** `state` with `me` holding exactly `n` buildings (claims added on unclaimed ones, modules from the tray), keeping `keep` free. */
function withBuildings(state: GameState, me: PlayerId, n: number, keep: string): GameState {
  let board = state.board.map(b => b);
  let tray = [...state.players[me]!.controlModules].sort((x, y) => y - x);
  const mine = board.filter(b => isBuilding(b) && owns(b, me));
  if (mine.length > n) throw new Error('too many buildings already');
  for (const b of board.filter(b => isBuilding(b) && b.claims.length === 0 && b.id !== keep)) {
    if (board.filter(x => isBuilding(x) && owns(x, me)).length >= n) break;
    const m = tray.find(x => x >= 12)!; // a high module from the tray (none of them matters here)
    tray = tray.filter(x => x !== m);
    board = board.map(x => (x.id === b.id ? { ...x, claims: [{ ownerId: me, controlModule: m }] } : x));
  }
  const players = state.players.map(p => (p.id === me ? { ...p, controlModules: tray } : p));
  return recomputeBonuses({ ...state, board, players });
}

describe('Bonus Tesseracts', () => {
  it('Factory Empire: said when the claim makes six buildings and really hands it over; the plan line one claim before', () => {
    const { state, me } = roundEndClaim();
    const target = legalActions(state, me).find((a): a is Extract<Action, { type: 'CLAIM_BUILDING' }> =>
      a.type === 'CLAIM_BUILDING' && a.fromFreeClaim === true && state.board.find(b => b.id === a.pieceId)!.claims.length === 0)!;
    const five = withBuildings(state, me, 5, target.pieceId);
    expect(five.board.filter(b => isBuilding(b) && owns(b, me)).length).toBe(5);
    for (const o of five.players) if (o.id !== me) expect(five.board.filter(b => isBuilding(b) && owns(b, o.id)).length).toBeLessThan(6);
    const claim = legalActions(five, me).find(a => a.type === 'CLAIM_BUILDING' && a.pieceId === target.pieceId && a.fromFreeClaim === true)!;
    expect(claim).toBeTruthy();
    const adv = adviceFor(five, me, claim)!;
    const after = applyAction(five, claim);
    expect(after.ok && after.state.players[me]!.bonusTesseracts.factoryEmpire).toBe(true);
    expect(after.ok && after.state.board.filter(b => isBuilding(b) && owns(b, me)).length).toBe(BONUS_THRESHOLDS.factoryEmpire);
    expect(adv.reasons[0]).toBe('This makes 6 buildings: you take Factory Empire, a Bonus Tesseract.');
    expect(adv.tags).toContain('bonus:factoryEmpire');
    checkBonus(five, me, adv);
    // One claim before: the look-ahead, with the true count.
    const lines = planLines(five, me, () => 'X').map(l => l.text);
    expect(lines).toContain('You have 5 buildings; one more gives you Factory Empire.');
    // With three buildings the same claim gives no Bonus Tesseract, and the tutor does not say it does.
    const three = withBuildings(state, me, 3, target.pieceId);
    const claim3 = legalActions(three, me).find(a => a.type === 'CLAIM_BUILDING' && a.pieceId === target.pieceId && a.fromFreeClaim === true)!;
    const adv3 = adviceFor(three, me, claim3)!;
    expect(text(adv3)).not.toMatch(/you take Factory Empire/);
    expect(planLines(three, me, () => 'X').map(l => l.text)).not.toContain('You have 3 buildings; one more gives you Factory Empire.');
  });

  it('The Investor: said when the upgrade makes the highest Control Module on the table, at least 10, from whoever held it', () => {
    const { state, me } = roundEndClaim();
    let otherMax = 0;
    for (const b of state.board) for (const c of b.claims) if (c.ownerId !== me) otherMax = Math.max(otherMax, c.controlModule);
    const myTop = Math.max(...state.board.flatMap(b => b.claims.filter(c => c.ownerId === me).map(c => c.controlModule)));
    const want = Math.max(10, otherMax + 1);
    const rich = recomputeBonuses({ ...state, players: state.players.map(p => (p.id === me ? { ...p, freeUpgradesRemaining: 18 } : p)) });
    const up = legalActions(rich, me).find(a => a.type === 'UPGRADE_BUILDING' && a.freeCredits !== undefined && a.oldModule === myTop && a.newModule === want)!;
    expect(up).toBeTruthy();
    const adv = adviceFor(rich, me, up)!;
    const after = applyAction(rich, up);
    expect(after.ok && after.state.players[me]!.bonusTesseracts.investor).toBe(true);
    expect(adv.reasons[0]).toBe(`Control Module ${want} is then the highest on the table: you take The Investor, a Bonus Tesseract.`);
    checkDice(text(adv), rich.mineCount);
    // One step short of 10 (when that is still above everyone else): no such sentence.
    if (otherMax < 9 && myTop < 9) {
      const nine = legalActions(rich, me).find(a => a.type === 'UPGRADE_BUILDING' && a.freeCredits !== undefined && a.oldModule === myTop && a.newModule === 9)!;
      expect(text(adviceFor(rich, me, nine)!)).not.toMatch(/you take The Investor/);
    }
  });
});

describe('placing a piece', () => {
  it('"faces a Mine\'s ore exit", "touches the output of your …", "its output touches the input of your …" only when the board says so', () => {
    const seen = { mine: 0, building: 0, out: 0, nothing: 0 };
    sweep(GAMES.slice(0, 3), 900, (s, p) => {
      if (s.phase !== 'placePiece' || active(s) !== p) return;
      let k = 0;
      for (const a of offered(s, p)) {
        if (a.type !== 'PLACE_PIECE' || k++ % 3 !== 0) continue;
        const top = s.stacks[a.stackIndex].pieces[0]!;
        const adv = adviceFor(s, p, a)!;
        const r = applyAction(s, a);
        if (!r.ok) continue;
        const piece = r.state.board.find(b => b.id === top.id)!;
        const facing = (role: string): Array<{ piece: BoardPiece; pos: number; role: string }> => pointsWithRole(piece, role).flatMap(pos => {
          const n = adjAt(piece.coord, piece.rotation ?? 0, pos, r.state.board);
          return n ? [{ piece: n.piece, pos: n.pos, role: getRole(n.piece, n.pos) }] : [];
        });
        const oreIn = isBuilding(piece) && accepts(piece.type, 'ore') && facing('input_buffer').some(n => n.role === 'ore_output');
        // A teleporter on a building's output or input cuts it off from touching buildings (#53, #55).
        const fromMine = facing('input_buffer').some(n => n.role === 'output_buffer' && owns(n.piece, p) && !!PRODUCT[n.piece.type]
          && accepts(piece.type, PRODUCT[n.piece.type]!) && teleporterOn(n.piece.output) === null);
        const product = PRODUCT[piece.type];
        const toMine = !!product && facing('output_buffer').some(n => n.role === 'input_buffer' && owns(n.piece, p) && accepts(n.piece.type, product)
          && teleporterOn(n.piece.input, inputIndexAt(n.piece, n.pos)) === null);
        expect(adv.tags.includes('feed:mine'), `${adv.reasons.join(' ')}`).toBe(oreIn);
        expect(adv.tags.includes('feed:building'), `${adv.reasons.join(' ')}`).toBe(fromMine);
        expect(adv.tags.includes('feed:out'), `${adv.reasons.join(' ')}`).toBe(toMine);
        if (oreIn) { expect(adv.reasons.join(' ')).toMatch(/Its input faces a Mine's ore exit/); seen.mine++; }
        if (fromMine) seen.building++;
        if (toMine) seen.out++;
        if (adv.tags.includes('nothing-special')) {
          // "On no space would this … take in material …": then no listed space does.
          seen.nothing++;
        }
      }
    });
    expect(seen.mine).toBeGreaterThan(5);
    expect(seen.building + seen.out).toBeGreaterThan(2);
    expect(seen.nothing).toBeGreaterThan(5);
  }, 240_000);
});

describe('drawing, the meeple, running a factory, collecting', () => {
  it('stack counts are the stacks\' real contents', () => {
    let n = 0;
    // Place-a-piece steps with a second (and third) stack opened by hand: the draw step, early.
    sweep(GAMES, 900, (s0, p) => {
      if (s0.phase !== 'placePiece' || active(s0) !== p || s0.pendingMineIds.length > 0 || (s0.drawnStackIndex ?? null) !== null || s0.round % 2 !== 0) return;
      const s: GameState = { ...s0, stacks: [s0.stacks[0], { ...s0.stacks[1], available: true }, { ...s0.stacks[2], available: s0.round % 4 === 0 }] };
      for (const a of offered(s, p)) {
        if (a.type !== 'DRAW_PIECE') continue;
        const t = adviceFor(s, p, a)!.reasons.join(' ');
        const kindOf = (w: string): string => (w.startsWith('Tesseract') ? 'tesseractFact' : w.startsWith('Sphere') ? 'sphereFact'
          : w.startsWith('Plate') ? 'plateFact' : w.startsWith('Power') ? 'powerPlant' : 'blank');
        const count = (stack: number, kind: string): number => s.stacks[stack - 1]!.pieces.filter(x => x.type === kind).length;
        // "Stack 2 still holds 2 Tesseract Factories among its 11 pieces", and the others for comparison.
        const focus = /Stack (\d) still holds (\d+) ([A-Z][a-z]+ (?:Factory|Factories|Plants?)) among its (\d+) pieces/.exec(t);
        if (focus) {
          expect(s.stacks[Number(focus[1]) - 1]!.pieces.length).toBe(Number(focus[4]));
          expect(count(Number(focus[1]), kindOf(focus[3]!)), t).toBe(Number(focus[2]));
          for (const m of t.matchAll(/stack (\d) holds (\d+) among its (\d+)/g)) {
            expect(s.stacks[Number(m[1]) - 1]!.pieces.length).toBe(Number(m[3]));
            expect(count(Number(m[1]), kindOf(focus[3]!)), t).toBe(Number(m[2]));
          }
          n++;
        }
        // "Stack 1 holds 3 Plate Factories, 2 Power Plants and 4 blank tiles: …": every kind in it.
        const mix = focus ? null : /Stack (\d) holds ([^:]+):/.exec(t);
        if (mix) {
          const st = Number(mix[1]);
          let total = 0;
          for (const m of mix[2]!.matchAll(/(\d+) ([A-Z][a-z]+ (?:Factory|Factories|Plants?)|blank tiles?)/g)) {
            expect(count(st, kindOf(m[2]!)), t).toBe(Number(m[1]));
            total += Number(m[1]);
          }
          expect(total).toBe(s.stacks[st - 1]!.pieces.length);
          n++;
        }
      }
    });
    expect(n).toBeGreaterThan(5);
  }, 120_000);

  it('a Mine point gives what the reward table gives, cut to the limit of 6; the unclaimed buildings are counted right', () => {
    let n = 0;
    sweep(GAMES, 1500, (s, p) => {
      for (const a of offered(s, p)) {
        if (a.type !== 'PLACE_MEEPLE' || a.slotIndex === undefined) continue;
        const adv = adviceFor(s, p, a)!;
        const r = mineSlotReward(s, a.pieceId, a.slotIndex)!;
        const t = adv.reasons.join(' ');
        if (r.kind === 'material') {
          expect(t).toContain(`it gives you ${cappedAmount(s.players[p]!.inventory, r.material, r.amount)} `);
        } else {
          expect(t).toContain(`it adds ${r.amount} upgrades to the ${s.mineCount} everyone gets, ${r.amount + s.mineCount} in all, and lets you claim one building`);
          const m = /Unclaimed buildings on the table: ([^.]+)\./.exec(t);
          const free = s.board.filter(b => isBuilding(b) && b.claims.length === 0).length;
          if (free === 0) expect(m).toBeNull();
          else expect([...m![1]!.matchAll(/(\d+) /g)].reduce((x, y) => x + Number(y[1]), 0)).toBe(free);
        }
        n++;
      }
    });
    expect(n).toBeGreaterThan(30);
  }, 120_000);

  it('running a factory: materials, worth and Power Tokens are what the run uses and makes; skipping names the real cost', () => {
    let runs = 0;
    let skips = 0;
    sweep(GAMES, 1500, (s, p) => {
      if (!s.pendingFactoryOps.some(e => e.ownerId === p)) return;
      for (const a of legalActions(s, p)) {
        const adv = adviceFor(s, p, a)!;
        const t = adv.reasons.join(' ');
        const piece = s.board.find(b => b.id === (a as { pieceId: string }).pieceId)!;
        const power = s.players[p]!.powerTokens;
        if (a.type === 'OPERATE_BUILDING' && piece.type !== 'powerPlant') {
          const m = /It turns .+ \(worth (\d+)\) into an? (\w+) \(worth (\d+)\) for (\d+) Power Tokens?; you have (\d+)\./.exec(t)!;
          expect(m, t).not.toBeNull();
          const r = applyAction(s, a);
          expect(r.ok).toBe(true);
          const product = m[2]!.toLowerCase() as Material;
          expect(Number(m[3])).toBe(MATERIAL_VALUES[product]);
          expect(Number(m[4])).toBe(FACTORY_POWER_COST[product as Exclude<Material, 'ore'>]);
          expect(Number(m[5])).toBe(power);
          if (r.ok) expect(r.state.players[p]!.powerTokens).toBe(power - Number(m[4]));
          runs++;
        } else if (a.type === 'OPERATE_BUILDING') {
          const m = /It gives (\d+) Power Tokens?/.exec(t)!;
          const r = applyAction(s, a);
          if (r.ok) expect(r.state.players[p]!.powerTokens - power).toBe(Number(m[1]));
          expect(Number(m[1])).toBeLessThanOrEqual(POWER_TOKEN_CAP - power);
          runs++;
        } else if (a.type === 'SKIP_FACTORY_ROLL') {
          const m = /and (\d+) of your (\d+) Power Tokens/.exec(t);
          if (m) { expect(Number(m[2])).toBe(power); expect(Number(m[1])).toBe(piece.type === 'sphereFact' ? 2 : piece.type === 'tesseractFact' ? 3 : 1); }
          skips++;
        }
      }
    });
    expect(runs).toBeGreaterThan(10);
    expect(skips).toBeGreaterThan(10);
  }, 120_000);

  it('collecting: the points are what the collected materials are worth', () => {
    let n = 0;
    sweep(GAMES, 1500, (s, p) => {
      for (const a of offered(s, p)) {
        if (a.type !== 'COLLECT_OUTPUT') continue;
        const adv = adviceFor(s, p, a)!;
        const r = applyAction(s, a);
        if (!r.ok) continue;
        const inv0 = s.players[p]!.inventory, inv1 = r.state.players[p]!.inventory;
        const value = (['ore', 'plate', 'sphere', 'tesseract'] as const).reduce((x, m) => x + (inv1[m] - inv0[m]) * MATERIAL_VALUES[m], 0);
        expect(adv.reasons.join(' ')).toMatch(new RegExp(`counts? ${value} points?`));
        n++;
      }
    });
    expect(n).toBeGreaterThan(3);
  }, 120_000);
});

describe('an upgrade that does not raise the odds with the Mines in play', () => {
  it('(the same odds before and after, or worse) says what it is good for: the next Mine\'s odds, The Investor, or that the upgrade costs nothing', () => {
    let n = 0, costsNothing = 0, same = 0;
    sweep(GAMES, 2500, (s, p) => {
      for (const a of offered(s, p)) {
        if (a.type !== 'UPGRADE_BUILDING') continue;
        const m = s.mineCount;
        if (countRolls(a.newModule, m) > countRolls(a.oldModule, m)) continue; // no better odds now (the same, or worse)
        if (countRolls(a.newModule, m) === countRolls(a.oldModule, m)) same++;
        const adv = adviceFor(s, p, a)!;
        const t = adv.reasons.join(' ');
        const good = adv.reasons.slice(0, 3).some(r => /^With the next Mine everyone rolls|The Investor|^It costs nothing: /.test(r));
        expect(good, t).toBe(true);
        const next = /^With the next Mine everyone rolls .+: then (\d+) comes up on .+ and (\d+) on /.exec(adv.reasons.find(r => r.startsWith('With the next Mine')) ?? '');
        if (next) expect(countRolls(a.newModule, m + 1), t).toBeGreaterThan(countRolls(a.oldModule, m + 1));
        if (/climbs towards The Investor|keeps your highest Control Module ahead/.test(t)) {
          const top = Math.max(0, ...s.board.flatMap(b => b.claims.filter(c => c.ownerId === p).map(c => c.controlModule)));
          expect(a.newModule, t).toBeGreaterThan(top); // it really raises the player's highest
        }
        const free = adv.reasons.find(r => r.startsWith('It costs nothing: '));
        if (free) {
          expect(free, t).toMatch(a.fromProductionIncrease ? /Production Increase upgrades not spent this turn are lost/ : /: upgrades not spent this round are lost/);
          costsNothing++;
        }
        n++;
      }
    });
    expect(n).toBeGreaterThan(5);
    expect(same).toBeGreaterThan(3); // the case of equal odds before and after is among them
    expect(costsNothing).toBeGreaterThan(0);
  }, 240_000);
});

describe('belts and ending a step', () => {
  it('"This belt carries … to the input of your …, which nothing fed before" only when the belt really feeds a new input', () => {
    let yes = 0, no = 0;
    sweep(GAMES.slice(0, 3), 1000, (s, p) => {
      if (s.phase !== 'actions' || active(s) !== p) return;
      for (const a of legalActions(s, p)) {
        if (a.type !== 'PLACE_BELT' || (a.fromPoint + a.toPoint) % 3 !== 0) continue; // a third of the belts, for speed
        const r = applyAction(s, a);
        if (!r.ok) continue;
        // Independently: an input of one of my buildings that the belt's chain now reaches.
        const fed = (st: GameState): Set<string> => {
          const out = new Set<string>();
          for (const b of st.board) {
            if (!isBuilding(b) || !owns(b, p)) continue;
            for (const pos of pointsWithRole(b, 'input_buffer')) { const f = feedAt(st, b, pos, p); if (f && accepts(b.type, f.material)) out.add(`${b.id}:${pos}`); }
          }
          return out;
        };
        const before = fed(s);
        const newly = [...fed(r.state)].some(k => !before.has(k));
        if (!newly && no > 40) continue; // enough negatives (each runs the tutor's look-ahead)
        const adv = adviceFor(s, p, a)!;
        expect(adv.tags.includes('belt:feeds'), adv.reasons.join(' ')).toBe(newly);
        if (newly) { expect(adv.reasons.join(' ')).toMatch(/This belt carries .+ to the input of your .+, which nothing fed before\./); yes++; } else no++;
      }
    });
    expect(yes).toBeGreaterThan(3);
    expect(no).toBeGreaterThan(10);
  }, 240_000);

  it('a belt route: the player lays the belts; how many, and the ones to buy at the belt price, as the tutor\'s plan has them', () => {
    let routes = 0, buying = 0, lines = 0;
    sweep([...GAMES, [5, 2], [6, 3]], 2000, (s, p) => {
      if (s.phase !== 'actions' || active(s) !== p || s.pendingFactoryOps.length > 0) return;
      const pick = hardBot(s, p);
      if (pick.type !== 'PLACE_BELT' && pick.type !== 'BUY_BELT') return;
      const adv = adviceFor(s, p, pick)!;
      const t = adv.reasons.join(' ');
      expect(t).not.toMatch(/tutor (brings|is laying|lays)|tutor's next belt/);
      const said = adv.reasons.find(r => /^With (this belt|the belt you buy|this line of \d+ belts)\b.*, which nothing feeds yet\./.test(r));
      // Independently: the tutor's plan (the Hard Bot's next belts this turn, 16 moves at most) up to
      // the first input of mine newly fed; the belts laid until then, this one included.
      const before = fedKeys(s, p);
      let st = s, a: Action = pick, laid = 0, reached = false;
      for (let i = 0; i < 16; i++) {
        const r = applyAction(st, a);
        if (!r.ok) break;
        st = r.state;
        if (a.type === 'PLACE_BELT') laid++;
        if ([...fedKeys(st, p)].some(k => !before.has(k))) { reached = true; break; }
        if (st.phase !== 'actions' || active(st) !== p) break;
        a = hardBot(st, p);
        if (a.type !== 'PLACE_BELT' && a.type !== 'BUY_BELT') break;
      }
      const feedsNow = pick.type === 'PLACE_BELT' && reached && laid === 1;
      if (!said) {
        if (reached && !feedsNow) expect(adv.tags, t).not.toContain('belt:route');
        return;
      }
      expect(reached && !feedsNow, said).toBe(true);
      // A belt and how many more, or the line of belts advised (its length) and how many more.
      const m = /^With (?:this belt|the belt you buy|this line of (\d+) belts)(?: and (\d+) more)?, .+, which nothing feeds yet\.$/.exec(said);
      expect(m, said).not.toBeNull();
      expect(Number(m![1] ?? 1) + Number(m![2] ?? 0), said).toBe(laid);
      expect(m![1] === undefined ? undefined : Number(m![1]), said).toBe(adv.line?.belts.length);
      if (adv.line) lines++;
      // The next reason, one short sentence: they can all be laid this turn, buying what is missing.
      const next = adv.reasons[adv.reasons.indexOf(said) + 1];
      const which = laid === 1 ? 'it' : laid === 2 ? 'both' : `all ${laid}`;
      const own = s.players[p]!.beltsRemaining;
      if (laid > own) {
        const more = laid - own;
        const buy = `buy ${more}${own === 0 ? '' : ' more'} ${more === 1 ? `for ${BELT_COST} Ore` : `at ${BELT_COST} Ore each`}`;
        expect(next, t).toBe(`You have ${own === 0 ? 'no belts' : `${own} belt${own === 1 ? '' : 's'}`} of your own: ${buy} to lay ${which} this turn.`);
        buying++;
      } else expect(next, t).toBe(`You can lay ${which} this turn.`);
      routes++;
    });
    expect(routes).toBeGreaterThan(3);
    // eslint-disable-next-line no-console
    console.log(`belt routes checked: ${routes}, with belts to buy: ${buying}, advised as a line: ${lines}`);
  }, 240_000);

  it('"Keep your materials": the recipe really can be completed, or is one material short', () => {
    let n = 0, noBelt = 0;
    sweep(GAMES, 1500, (s, p) => {
      for (const a of offered(s, p)) {
        if (a.type !== 'END_ACTIONS') continue;
        const adv = adviceFor(s, p, a)!;
        const t = adv.reasons.join(' ');
        const inv = s.players[p]!.inventory;
        const mine = s.board.filter(b => isBuilding(b) && owns(b, p) && b.input);
        const one = /with one more (Ore|Plate|Sphere), your (Sphere|Tesseract) Factory can run/.exec(t);
        if (one) {
          const m = one[1]!.toLowerCase() as Material;
          const type = one[2] === 'Sphere' ? 'sphereFact' : 'tesseractFact';
          const more = { ...inv, [m]: inv[m] + 1 };
          expect(mine.some(b => b.type === type && findInputCompletion(b.type, b.input!.slots, more) !== null), t).toBe(true);
          n++;
        }
        const all = /they can complete your (Sphere|Tesseract) Factory's recipe/.exec(t);
        if (all) {
          const type = all[1] === 'Sphere' ? 'sphereFact' : 'tesseractFact';
          expect(mine.some(b => b.type === type && findInputCompletion(b.type, b.input!.slots, inv) !== null), t).toBe(true);
          n++;
        }
        // "No single belt you can lay now brings material …": no listed belt feeds a new input by itself.
        if (/No single belt you can lay now/.test(t)) {
          const before = fedKeys(s, p);
          for (const b of legalActions(s, p)) {
            if (b.type !== 'PLACE_BELT') continue;
            const r = applyAction(s, b);
            if (r.ok) expect([...fedKeys(r.state, p)].some(k => !before.has(k)), t).toBe(false);
          }
          noBelt++;
        }
        expect(t).not.toMatch(/tutor finds no useful route|Nothing else you can do this step would help/);
        // "You could still buy …": each is a move the engine lists now.
        const buy = /You could still buy (.+), but/.exec(t);
        if (buy) {
          const legal = legalActions(s, p);
          if (buy[1]!.includes('Leverage card')) expect(legal.some(x => x.type === 'BUY_CARD')).toBe(true);
          if (buy[1]!.includes('the next Mine')) expect(legal.some(x => x.type === 'BUY_MINE')).toBe(true);
          if (buy[1]!.includes('teleporter')) expect(legal.some(x => x.type === 'PLACE_TELEPORTER')).toBe(true);
        }
      }
    });
    expect(n).toBeGreaterThan(5);
    expect(noBelt).toBeGreaterThan(0);
  }, 120_000);
});
