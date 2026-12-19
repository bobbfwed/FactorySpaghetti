// Tutorial mode and lines of belts: a belt (or a belt to buy) that starts a line the tutor would lay
// this turn is advised as the whole line. One advice names the line's length, marks its start and
// then its far end, and the two taps make the interface plan exactly the line shown; the line holds
// only what the interface plans the same way and can lay now; a single belt is advised as before;
// after part of a line is laid, the next advice is the rest of it. The states come from seeded games
// of Hard Bots (the same games the tutor's property test plays).

import { describe, expect, it } from 'vitest';
import type { Action, PlaceBeltAction } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { applyAction, createGame, legalActions, sameMove } from '../../engine';
import { adjAt, getRole } from '../../engine/rules/flow';
import { feedAt } from '../../bots/styles/analysis';
import { playersOverHandLimit } from '../../engine/rules/handLimit';
import { chooseAction as hardBot } from '../../bots/greedyBot';
import { longRoute } from '../../bots/styles/routes';
import { diceRngFromSeed, rollDice } from '../../session/dice';
import { PlayController, targetKey } from '../../play';
import { planRoute } from '../../play/route';
import { advise, hasMarks, lineMoves, marksFor, type Advice, type BeltLine } from '..';
import { beltLine, joinedUp } from '../line';
import { asTheBotReadsIt } from '../advise';

interface Moment { s: GameState; p: PlayerId; adv: Advice }

const MATERIAL_WORD = { ore: 'Ore', plate: 'Plates', sphere: 'Spheres', tesseract: 'Tesseracts' } as const;

/** Seeded Hard Bot games: every state where the player on turn gets a belt advice. */
function beltMoments(games: ReadonlyArray<readonly [number, 2 | 3 | 4]>, maxActions: number): Moment[] {
  const out: Moment[] = [];
  for (const [seed, players] of games) {
    let s = createGame(seed, players);
    let rng = diceRngFromSeed(seed);
    for (let n = 0; n < maxActions && !s.gameOver; n++) {
      const who = (playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? s.turnOrder[s.activePlayerIndex]!;
      if (s.phase === 'actions' && s.pendingFactoryOps.length === 0 && who === s.turnOrder[s.activePlayerIndex]) {
        const adv = advise(s, who);
        if (adv && (adv.action.type === 'PLACE_BELT' || adv.action.type === 'BUY_BELT')) out.push({ s, p: who, adv });
      }
      let a: Action = hardBot(s, who);
      if (a.type === 'ROLL_DICE') { const [d, next] = rollDice(rng, s.mineCount); rng = next; a = { type: 'ROLL_DICE', rolls: d }; }
      const r = applyAction(s, a);
      if (!r.ok) throw new Error(`bot move refused: ${r.error.code}`);
      s = r.state;
    }
  }
  return out;
}

let cached: Moment[] | null = null;
const moments = (): Moment[] => (cached ??= beltMoments([[202, 3], [303, 4], [404, 2]], 900));
const lines = (): Array<Moment & { line: BeltLine }> => moments().flatMap(m => (m.adv.line ? [{ ...m, line: m.adv.line }] : []));

const point = (x: { pieceId: string; point: number }): { kind: 'point'; pieceId: string; point: number } => ({ kind: 'point', pieceId: x.pieceId, point: x.point });
const segsOf = (xs: ReadonlyArray<{ pieceId: string; from: number; to: number }>): string[] => xs.map(x => `${x.pieceId}:${x.from}-${x.to}`);
const asAction = (b: { pieceId: string; from: number; to: number }): PlaceBeltAction => ({ type: 'PLACE_BELT', pieceId: b.pieceId, fromPoint: b.from, toPoint: b.to });

/** `a` as legalActions lists it (the form the interface sends: a belt may name its points the other way round). */
function listed(s: GameState, p: PlayerId, a: Action): Action {
  if (a.type !== 'PLACE_BELT') return a;
  return legalActions(s, p).find(x => x.type === 'PLACE_BELT' && x.pieceId === a.pieceId
    && ((x.fromPoint === a.fromPoint && x.toPoint === a.toPoint) || (x.fromPoint === a.toPoint && x.toPoint === a.fromPoint))) ?? a;
}

/** The Hard Bot's belts this turn from `s`, in the order it lays them (its buys skipped). */
function botBelts(s: GameState, me: PlayerId): PlaceBeltAction[] {
  const out: PlaceBeltAction[] = [];
  let st = s;
  for (let i = 0; i < 16; i++) {
    const a = hardBot(st, me);
    if (a.type !== 'PLACE_BELT' && a.type !== 'BUY_BELT') break;
    const r = applyAction(st, a);
    if (!r.ok) break;
    st = r.state;
    if (a.type === 'PLACE_BELT') out.push(a);
    if (st.phase !== 'actions' || st.turnOrder[st.activePlayerIndex] !== me) break;
  }
  return out;
}

/** Follows the marks of `adv` with a play controller up to the planned route (start and end tapped). */
function tapToRoute(s: GameState, p: PlayerId, adv: Advice, line: BeltLine): { c: PlayController; sent: Action[] } {
  const sent: Action[] = [];
  const c = new PlayController({ send: (x): void => { sent.push(x); } });
  c.update(s, p);
  const m0 = marksFor(adv.action, c.gesture, c.view, line);
  expect(m0.items).toEqual(['bank:placeBelt']);
  c.choose('bank:placeBelt');
  // First tap: the start of the line (only that point is marked).
  const m1 = marksFor(adv.action, c.gesture, c.view, line);
  expect(m1.targets).toEqual([point(line.start)]);
  expect(c.view.targets.some(t => targetKey(t) === targetKey(point(line.start)))).toBe(true);
  expect(m1.next).toMatch(/where the line starts/);
  c.tap(m1.targets[0]!);
  // Second tap: its far end.
  const m2 = marksFor(adv.action, c.gesture, c.view, line);
  expect(m2.targets).toEqual([point(line.end)]);
  expect(m2.next).toMatch(/where the line ends/);
  c.tap(m2.targets[0]!);
  return { c, sent };
}

describe('a line of belts', () => {
  it('one advice for the whole line: the headline names N, its start and far end are marked in turn, and the two taps plan exactly the line shown', () => {
    const all = lines();
    let bought = 0, long = 0, fromBuy = 0;
    for (const { s, p, adv, line } of all) {
      const n = line.belts.length;
      expect(n).toBeGreaterThanOrEqual(2);
      expect(adv.headline).toBe(`Lay a line of ${n} belts between the marked points`);
      expect(adv.tags).toContain('belt:line');
      // Its two ends are the first belt's start and the last belt's far end, and the belts join up.
      expect(line.start).toEqual({ pieceId: line.belts[0]!.pieceId, point: line.belts[0]!.from });
      expect(line.end).toEqual({ pieceId: line.belts[n - 1]!.pieceId, point: line.belts[n - 1]!.to });
      for (let i = 1; i < n; i++) {
        const prev = line.belts[i - 1]!, piece = s.board.find(x => x.id === prev.pieceId)!;
        const across = adjAt(piece.coord, piece.rotation ?? 0, prev.to, s.board);
        expect(across && `${across.piece.id}:${across.pos}`).toBe(`${line.belts[i]!.pieceId}:${line.belts[i]!.from}`);
      }
      // It is the line the interface plans between those two points...
      expect(segsOf(planRoute(s, p, { pieceId: line.start.pieceId, position: line.start.point }, { pieceId: line.end.pieceId, position: line.end.point }) ?? [])).toEqual(segsOf(line.belts));
      // ...it starts with the tutor's own next belt, and is no longer than the tutor's belts this turn.
      const bot = botBelts(s, p);
      expect(segsOf([line.belts[0]!])).toEqual(segsOf([{ pieceId: bot[0]!.pieceId, from: bot[0]!.fromPoint, to: bot[0]!.toPoint }]));
      expect(n).toBeLessThanOrEqual(bot.length);
      if (adv.action.type === 'PLACE_BELT') expect(sameMove(asAction(line.belts[0]!), adv.action)).toBe(true);
      // The player's own belts first, then the ones the route buys.
      const own = s.players[p]!.beltsRemaining;
      expect(line.buys).toBe(Math.max(0, n - own));
      expect(line.belts.map(b => b.tier)).toEqual(line.belts.map((_, i) => (i < n - line.buys ? 'own' : 'buy')));
      // Two taps, and the route shown is the line, belt for belt and tier for tier.
      const { c, sent } = tapToRoute(s, p, adv, line);
      expect(c.gesture.k).toBe('route');
      expect(segsOf(c.view.route ?? [])).toEqual(segsOf(line.belts));
      expect(c.view.route!.map(x => x.tier)).toEqual(line.belts.map(b => b.tier));
      // Then the button that lays all of it: Place (all from the supply) or Buy and place.
      const m3 = marksFor(adv.action, c.gesture, c.view, line);
      if (line.buys === 0) { expect(m3.primary).toBe(true); c.primary(); } else { expect(m3.items).toEqual(['route:buy']); c.choose('route:buy'); }
      expect(sent).toHaveLength(1);
      const moves = lineMoves(s, p, line);
      expect(moves.filter(a => a.type === 'PLACE_BELT')).toHaveLength(n);
      expect(sameMove(sent[0]!, moves[0]!)).toBe(true);
      // The rest is on its way: the interface is still laying belts.
      expect(c.layingBelts).toBe(true);
      if (line.buys > 0) bought++;
      if (n >= 3) long++;
      if (adv.action.type === 'BUY_BELT') fromBuy++;
    }
    // eslint-disable-next-line no-console
    console.log(`lines: ${all.length} (3 belts or more: ${long}, with belts to buy: ${bought}, starting with a belt to buy: ${fromBuy}); belt advice in all: ${moments().length}`);
    expect(all.length).toBeGreaterThan(10);
    expect(long).toBeGreaterThan(0);
  }, 240_000);

  it('laying all of it from the advice: every move is legal, in order, and the whole line is on the board', () => {
    for (const { s, p, line } of lines()) {
      let st = s;
      for (const a of lineMoves(s, p, line)) {
        const r = applyAction(st, a);
        expect(r.ok, JSON.stringify(a)).toBe(true);
        if (r.ok) st = r.state;
      }
      for (const b of line.belts) {
        expect(st.belts.some(x => x.ownerId === p && x.pieceId === b.pieceId && x.fromPoint === b.from && x.toPoint === b.to)).toBe(true);
      }
    }
  }, 240_000);

  it('what the tip says about a line is true: what it carries and to where, its length in a chain, the belts it takes', () => {
    let carries = 0, toInput = 0, chain = 0, supply = 0;
    for (const { s, p, adv, line } of lines()) {
      const n = line.belts.length;
      let st = s;
      for (const a of lineMoves(s, p, line)) { const r = applyAction(st, a); if (r.ok) st = r.state; }
      const t = adv.reasons.join(' ');
      // "This line carries Ore from a Mine to the input of your Plate Factory." / "... across 3 pieces."
      const c = /This line carries (Ore|Plates|Spheres|Tesseracts) from (?:a Mine|your [A-Za-z ]+?) (?:to the input of (your|the) ([A-Za-z ]+)|across (\d+) pieces?)\./.exec(t);
      if (c) {
        const first = s.board.find(x => x.id === line.start.pieceId)!;
        const f = feedAt(s, first, line.start.point, p);
        expect(f && MATERIAL_WORD[f.material], t).toBe(c[1]);
        if (c[3]) {
          // Laid, the line brings that material to that input.
          const last = s.board.find(x => x.id === line.end.pieceId)!;
          const end = adjAt(last.coord, last.rotation ?? 0, line.end.point, s.board)!;
          expect(getRole(end.piece, end.pos), t).toBe('input_buffer');
          expect(feedAt(st, end.piece, end.pos, p)?.material, t).toBe(f!.material);
          toInput++;
        } else expect(Number(c[4]), t).toBe(new Set(line.belts.map(b => b.pieceId)).size);
        carries++;
      }
      // "This line of 3 belts is one chain / the first 3 of 7 in one chain to ..."
      const w = /This line of (\d+) belts is (?:one chain|the first (\d+) of (\d+) in one chain)/.exec(t);
      if (w) {
        expect(Number(w[1]), t).toBe(n);
        if (w[2]) { expect(Number(w[2]), t).toBe(n); expect(Number(w[3]), t).toBeGreaterThan(n); }
        chain++;
      }
      // "They come from your own belts (you have 4)." only when the player has them all.
      const own = /They come from your own belts \(you have (\d+)\)\./.exec(t);
      if (own) { expect(Number(own[1])).toBe(s.players[p]!.beltsRemaining); expect(line.buys).toBe(0); expect(n).toBeLessThanOrEqual(s.players[p]!.beltsRemaining); supply++; }
      expect(t).not.toMatch(/It comes from your own belts|This belt is the first of/);
    }
    // eslint-disable-next-line no-console
    console.log(`lines saying what they carry: ${carries} (to an input: ${toInput}), as part of a chain: ${chain}, from the player's own belts: ${supply}`);
    expect(carries + chain).toBeGreaterThan(0);
  }, 240_000);

  it('a single belt keeps today\'s advice and marks', () => {
    const singles = moments().filter(m => m.adv.action.type === 'PLACE_BELT' && !m.adv.line);
    for (const { adv } of singles) {
      expect(adv.headline).toBe('Lay a belt between the marked points');
      expect(adv.tags).not.toContain('belt:line');
    }
    const buys = moments().filter(m => m.adv.action.type === 'BUY_BELT' && !m.adv.line);
    for (const { adv } of buys) expect(adv.headline).toMatch(/^Buy a belt \(\d+\)$/);
    expect(singles.length).toBeGreaterThan(0);
  }, 240_000);

  it('after part of a line is laid, the next advice is the rest of it, and the route on screen goes on with the button that lays it', () => {
    let checked = 0, same = 0, further = 0;
    for (const { s, p, adv, line } of lines()) {
      if (line.belts.length < 3) continue;
      // The player follows the advice, then stops after the first belt (with what it needed bought).
      // Each move goes out as the interface sends it: as the engine lists it.
      const moves = lineMoves(s, p, line);
      const upTo = moves.findIndex(a => a.type === 'PLACE_BELT');
      let st = s, planned = s;
      for (const a of moves.slice(0, upTo + 1)) {
        const r = applyAction(st, listed(st, p, a)); if (r.ok) st = r.state;
        const q = applyAction(planned, a); if (q.ok) planned = q.state;
      }
      // The tutor reads the belt laid as the bot would have laid it: the same way round as planned.
      // (A belt laid as planned is read as it is.)
      expect(asTheBotReadsIt(planned, p)).toBe(planned);
      const lastId = st.beltsPlacedThisTurn[st.beltsPlacedThisTurn.length - 1]!;
      const seen = asTheBotReadsIt(st, p).belts.find(b => b.id === lastId)!;
      expect(`${seen.fromPoint}-${seen.toPoint}`).toBe(`${line.belts[0]!.from}-${line.belts[0]!.to}`);
      const next = advise(st, p);
      checked++;
      // The rest of the line, in one advice; it may now reach further (with the first belt down, the
      // interface plans more of the tutor's belts the same way).
      const rest = segsOf(line.belts.slice(1));
      expect(next?.line, next?.headline).toBeTruthy();
      expect(segsOf(next!.line!.belts).slice(0, rest.length)).toEqual(rest);
      expect(next!.headline).toBe(`Lay a line of ${next!.line!.belts.length} belts between the marked points`);
      // On screen: the route planned from the first advice, now one belt shorter. When the tip is
      // that very route, its button is marked; when the tip goes further, the line's start (which
      // plans the longer line).
      const { c } = tapToRoute(s, p, adv, line);
      c.update(st, p);
      expect(c.gesture.k).toBe('route');
      expect(segsOf(c.view.route ?? [])).toEqual(rest);
      const m = marksFor(next!.action, c.gesture, c.view, next!.line);
      expect(hasMarks(m) && !m.offPath).toBe(true);
      if (next!.line!.belts.length === rest.length) {
        expect(m.primary || m.items.includes('route:buy')).toBe(true);
        same++;
      } else {
        expect(m.targets).toEqual([point(next!.line!.start)]);
        further++;
      }
    }
    // eslint-disable-next-line no-console
    console.log(`partly laid lines: ${checked}, the rest advised as the route on screen: ${same}, as a longer line: ${further}`);
    expect(checked).toBeGreaterThan(0);
    expect(same).toBeGreaterThan(further);
  }, 240_000);
});

describe('what the line holds back', () => {
  it('only what can be laid now: with fewer belts and nothing to buy them with, the line is shorter, and a single belt at worst', () => {
    let checked = 0;
    for (const { s, p, line } of lines()) {
      if (line.belts.length < 3) continue;
      const belts = line.belts.map(asAction);
      const poor = (have: number): GameState => ({
        ...s,
        players: s.players.map(x => (x.id === p ? { ...x, beltsRemaining: have, inventory: { ...x.inventory, ore: 0, plate: 0, sphere: 0, tesseract: 0 } } : x)),
      });
      const two = beltLine(poor(2), p, belts);
      expect(two && segsOf(two.belts)).toEqual(segsOf(line.belts.slice(0, 2)));
      expect(two!.buys).toBe(0);
      expect(beltLine(poor(1), p, belts)).toBeNull();
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  }, 240_000);

  it('a longer way round than the interface would plan: only as far as it plans the same belts', () => {
    let longer = 0, cut = 0;
    for (const { s, p } of lines().slice(0, 40)) {
      // A deliberately long chain (the Belt Weaver search), which wanders where a shortest route would not.
      const path = longRoute(s, p, 5, 8, 3000);
      if (!path || path.length < 3) continue;
      const belts = joinedUp(s, path.map(b => ({ type: 'PLACE_BELT' as const, ...b })));
      expect(belts).toHaveLength(path.length);
      const first = belts[0]!, last = belts[belts.length - 1]!;
      const direct = planRoute(s, p, { pieceId: first.pieceId, position: first.fromPoint }, { pieceId: last.pieceId, position: last.toPoint });
      const got = beltLine(s, p, belts);
      if (got) {
        // Whatever is kept is what the interface plans between its ends, starting with the same belt.
        expect(segsOf(planRoute(s, p, { pieceId: got.start.pieceId, position: got.start.point }, { pieceId: got.end.pieceId, position: got.end.point }) ?? [])).toEqual(segsOf(got.belts));
        expect(got.start).toEqual({ pieceId: first.pieceId, point: first.fromPoint });
      }
      if (direct && direct.length < belts.length) {
        longer++;
        expect(got?.belts.length ?? 1).toBeLessThan(belts.length);
        if ((got?.belts.length ?? 1) < belts.length) cut++;
      }
    }
    // eslint-disable-next-line no-console
    console.log(`long ways round: ${longer}, cut short: ${cut}`);
    expect(longer).toBeGreaterThan(0);
  }, 240_000);

  it('one belt is no line', () => {
    const { s, p, line } = lines()[0]!;
    expect(beltLine(s, p, [asAction(line.belts[0]!)])).toBeNull();
    expect(beltLine(s, p, [])).toBeNull();
  }, 240_000);
});
