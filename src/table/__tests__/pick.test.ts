// Picking without WebGL: a tap where a target is drawn must resolve to that target.

import { describe, it, expect, beforeAll } from 'vitest';
import type { Belt, BoardPiece, GameState, PlayerId } from '../../engine/state';
import { createBotGame, playUntil } from '../botGame';
import { boardCandidates, choose, rayBox, resolvePick, sideBoxes, targetAnchor, targetKey, BELT_PICK_Y, R_SLOT, TELEPORTER_PICK_Y, type SideHeights } from '../pick';
import { ACROSS_FLATS, BELT_THICKNESS, axialToWorld, boardBounds, mineSlotWorld, sideLayout, pointCount, pointRole, pointWorld, teleporterPlacement, TILE_TOP } from '../layout';
import { LIFT_LEVEL } from '../beltLift';
import type { Target } from '../types';

let game: GameState;
beforeAll(() => {
  // Random bots also pick belts up, and since RULES_CHANGES.md #54 an older belt picked up goes
  // back to the bank, so belts thin out: play on until enough are on the board.
  game = playUntil(createBotGame(31, 4, 'random'), s => s.round >= 10 && s.belts.length > 5, 8000);
}, 60_000);

const heights: SideHeights = { stackTop: () => 30, pile: () => 4 };
const tap = (t: Target, targets: ReadonlySet<string> = new Set()): Target | null => {
  const side = sideLayout(boardBounds(game.board), game.mineCount);
  const a = targetAnchor(game, side, heights, t)!;
  return choose(boardCandidates(game, a.x, a.z), targets);
};

describe('choosing between a glowing target and one that answers a tap without glowing', () => {
  // Remove-belt mode once a belt is chosen: only it glows (A), my other belt on the tile still answers a tap (B).
  const A: Target = { kind: 'belt', beltId: 'A' }, B: Target = { kind: 'belt', beltId: 'B' }, P: Target = { kind: 'piece', pieceId: 'p' };
  const cands = [{ target: B, score: 0.3 }, { target: A, score: 0.6 }, { target: P, score: 1 }];
  it('a tap nearer the quiet one picks it', () => {
    expect(choose(cands, new Set([targetKey(A)]), new Set([targetKey(B)]))).toEqual(B);
  });
  it('a tap nearer the glowing one picks that one', () => {
    expect(choose([cands[1]!, cands[0]!, cands[2]!], new Set([targetKey(A)]), new Set([targetKey(B)]))).toEqual(A);
  });
  it('a candidate that neither glows nor answers is passed over for the glowing one, as before', () => {
    expect(choose(cands, new Set([targetKey(A)]))).toEqual(A);
    expect(choose(cands, new Set([targetKey(A)]), new Set())).toEqual(A);
  });
});

describe('picking', () => {
  it('the board has belts, claims and buffers to test against', () => {
    expect(game.belts.length).toBeGreaterThan(5);
    expect(game.board.some(p => p.claims.length > 0)).toBe(true);
  });

  it('every non-disabled connection point resolves to itself', () => {
    let n = 0;
    for (const piece of game.board) {
      for (let pos = 0; pos < pointCount(piece); pos++) {
        if (pointRole(piece, pos) === 'disabled') continue;
        const t: Target = { kind: 'point', pieceId: piece.id, point: pos };
        expect(tap(t)).toEqual(t);
        n++;
      }
    }
    expect(n).toBeGreaterThan(200);
  });

  it('buffers, mine slots and pieces resolve to themselves', () => {
    for (const piece of game.board) {
      const pt: Target = { kind: 'piece', pieceId: piece.id };
      // At the centre, a belt crossing the tile is the more specific hit, unless the piece is a target.
      const free = tap(pt);
      if (free?.kind === 'belt') expect(game.belts.find(b => b.id === free.beltId)?.pieceId).toBe(piece.id);
      else expect(free).toEqual(pt);
      expect(tap(pt, new Set([targetKey(pt)]))).toEqual(pt);
      if (piece.type === 'mine') {
        for (const slot of [0, 1]) { const t: Target = { kind: 'mineSlot', pieceId: piece.id, slot }; expect(tap(t)).toEqual(t); }
        continue;
      }
      for (const buffer of ['input', 'output'] as const) {
        if (!(buffer === 'input' ? piece.input : piece.output)) continue;
        const t: Target = { kind: 'buffer', pieceId: piece.id, buffer };
        expect(tap(t)).toEqual(t);
      }
    }
  });

  it('belts resolve to themselves at their middle (hit-tested at belt height)', () => {
    for (const b of game.belts) {
      const t: Target = { kind: 'belt', beltId: b.id };
      const side = sideLayout(boardBounds(game.board), game.mineCount);
      const a = targetAnchor(game, side, heights, t)!;
      expect(a.y).toBe(BELT_PICK_Y);
      const hit = choose(boardCandidates(game, a.x, a.z), new Set([targetKey(t)]));
      expect(hit).toEqual(t);
    }
  });

  it('a tap on a teleporter picks its input or the output (hit-tested half-way up the model), and buffers, points and pieces still resolve', () => {
    // A teleporter on every input (each input of a Sphere or Tesseract Factory has its own, #55)
    // and on the output of every claimed building.
    const all = (buf: NonNullable<BoardPiece['input']>, owner: PlayerId): NonNullable<BoardPiece['input']> =>
      ({ ...buf, teleporters: buf.slots.map(() => owner) });
    const withTeleporters: GameState = {
      ...game,
      board: game.board.map(p => (p.claims.length === 0 || p.type === 'mine' ? p : {
        ...p,
        input: p.input ? all(p.input, p.claims[0]!.ownerId) : null,
        output: p.output ? all(p.output, p.claims[0]!.ownerId) : null,
      })),
    };
    expect(withTeleporters.board.some(p => (p.input?.teleporters.length ?? 0) > 1)).toBe(true);
    const side = sideLayout(boardBounds(withTeleporters.board), withTeleporters.mineCount);
    // The isometric camera looks down at 45 degrees: a ray through the teleporter's middle meets the
    // tile top a few millimetres behind it. Try it from four directions.
    const drop = TELEPORTER_PICK_Y - TILE_TOP;
    expect(drop).toBeGreaterThan(2);
    let n = 0;
    for (const piece of withTeleporters.board) {
      for (const buffer of ['input', 'output'] as const) {
        const buf = buffer === 'input' ? piece.input : piece.output;
        if (!buf || buf.teleporters.length === 0 || piece.type === 'mine') continue;
        const whole: Target = { kind: 'buffer', pieceId: piece.id, buffer };
        for (let slot = 0; slot < buf.slots.length; slot++) {
          // Each input is its own target when lit (placing a teleporter); the output is the buffer.
          const own: Target = buffer === 'input' ? { kind: 'buffer', pieceId: piece.id, buffer, slot } : whole;
          const lit = new Set(buf.slots.map((_, i) => targetKey(buffer === 'input' ? { kind: 'buffer', pieceId: piece.id, buffer, slot: i } : whole)));
          const at = teleporterPlacement(piece, buffer, slot);
          for (const [dx, dz] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
            const cands = boardCandidates(withTeleporters, at.x + dx * drop, at.z + dz * drop, undefined, at);
            const label = `${piece.id} ${buffer} ${slot}`;
            // Nothing lit: the teleporter's own input (its information card), the output's buffer.
            expect(choose(cands, new Set()), label).toEqual(own);
            expect(choose(cands, lit), `${label} lit`).toEqual(own);
          }
          // Its material picks it too.
          const m = targetAnchor(withTeleporters, side, heights, own)!;
          expect(choose(boardCandidates(withTeleporters, m.x, m.z), lit), `${piece.id} ${buffer} ${slot} material`).toEqual(own);
          n++;
        }
        // Still picked at its anchor, as before.
        const a = targetAnchor(withTeleporters, side, heights, whole)!;
        expect(choose(boardCandidates(withTeleporters, a.x, a.z), new Set())).toEqual(whole);
      }
      for (let pos = 0; pos < pointCount(piece); pos++) {
        if (pointRole(piece, pos) === 'disabled') continue;
        const pt: Target = { kind: 'point', pieceId: piece.id, point: pos };
        const a = targetAnchor(withTeleporters, side, heights, pt)!;
        expect(choose(boardCandidates(withTeleporters, a.x, a.z), new Set())).toEqual(pt);
      }
    }
    expect(n).toBeGreaterThan(10);
  });

  it('a Mine\'s meeple points: finger-sized when lit, split evenly between the two, never the rest of the Mine', () => {
    // About 44 CSS pixels across at a phone's starting view (a tile at least 64 px wide).
    expect(2 * R_SLOT * (64 / ACROSS_FLATS)).toBeGreaterThanOrEqual(44);
    const mines = game.board.filter(p => p.type === 'mine');
    expect(mines.length).toBeGreaterThan(0);
    for (const mine of mines) {
      const s0 = mineSlotWorld(mine, 0), s1 = mineSlotWorld(mine, 1);
      const T0: Target = { kind: 'mineSlot', pieceId: mine.id, slot: 0 }, T1: Target = { kind: 'mineSlot', pieceId: mine.id, slot: 1 };
      const both = new Set([targetKey(T0), targetKey(T1)]);
      const pick = (x: number, z: number, lit: ReadonlySet<string>): Target | null => choose(boardCandidates(game, x, z), lit);
      const gap = Math.hypot(s1.x - s0.x, s1.z - s0.z);
      expect(gap).toBeLessThan(2 * R_SLOT); // the circles would overlap: the split matters
      const u = { x: (s1.x - s0.x) / gap, z: (s1.z - s0.z) / gap };
      // Along the line between them: each side of the middle goes to the nearer point.
      for (const f of [0, 0.2, 0.45]) {
        expect(pick(s0.x + u.x * gap * f, s0.z + u.z * gap * f, both), `${mine.id} ${f}`).toEqual(T0);
        expect(pick(s1.x - u.x * gap * f, s1.z - u.z * gap * f, both), `${mine.id} ${1 - f}`).toEqual(T1);
      }
      // Across the line, well off the icon but within reach of a finger.
      const n = { x: -u.z, z: u.x };
      for (const [s, t] of [[s0, T0], [s1, T1]] as const) {
        for (const side of [1, -1]) {
          const x = s.x + n.x * 18 * side, z = s.z + n.z * 18 * side;
          const hit = pick(x, z, both);
          // Only where that spot is still on the Mine (a tap on a neighbouring tile is that tile's).
          if (boardCandidates(game, x, z).some(c => targetKey(c.target) === targetKey({ kind: 'piece', pieceId: mine.id }))) expect(hit).toEqual(t);
        }
      }
      // Only one point lit (the other taken): a tap on the taken one does not pick the lit one.
      expect(pick(s0.x, s0.z, new Set([targetKey(T1)]))).toEqual(T0);
      expect(pick(s1.x, s1.z, new Set([targetKey(T0)]))).toEqual(T1);
      // With nothing lit, a tap off the icons is the Mine itself, as before.
      expect(pick(s0.x + n.x * 18, s0.z + n.z * 18, new Set())?.kind === 'mineSlot').toBe(false);
    }
  });

  it('measured on screen (the real table), a Mine\'s meeple point reaches 22 px round it in the tilted view', () => {
    // A phone's starting view: a tile 64 px wide, the table seen from 45 degrees up (screen-up
    // squashed by sin 45), from each side of the table.
    const k = 64 / ACROSS_FLATS, squash = Math.SQRT1_2;
    let n = 0;
    for (const az of [0, Math.PI / 6, Math.PI / 2, Math.PI]) {
      const c = Math.cos(az), s = Math.sin(az);
      const toScreen = (x: number, z: number): { x: number; y: number } => ({ x: (x * c - z * s) * k, y: (x * s + z * c) * k * squash });
      const toTable = (sx: number, sy: number): { x: number; z: number } => {
        const u = sx / k, v = sy / (k * squash);
        return { x: u * c + v * s, z: -u * s + v * c };
      };
      for (const mine of game.board.filter(p => p.type === 'mine')) {
        const T = [0, 1].map(slot => ({ kind: 'mineSlot', pieceId: mine.id, slot }) as Target);
        const both = new Set(T.map(targetKey));
        const sp = [0, 1].map(slot => { const w = mineSlotWorld(mine, slot); return toScreen(w.x, w.z); });
        for (const slot of [0, 1]) {
          const o = sp[slot]!, other = sp[1 - slot]!;
          for (const [dx, dy] of [[0, 20], [0, -20], [20, 0], [-20, 0], [14, 14], [-14, -14]] as const) {
            const tx = o.x + dx, ty = o.y + dy;
            // Only where the tap is still nearer this point on screen, and still on the Mine.
            if (Math.hypot(tx - other.x, ty - other.y) <= Math.hypot(dx, dy)) continue;
            const w = toTable(tx, ty);
            const cands = boardCandidates(game, w.x, w.z, undefined, undefined, (x, z) => { const p = toScreen(x, z); return Math.hypot(p.x - tx, p.y - ty); });
            if (!cands.some(x => targetKey(x.target) === `piece:${mine.id}`)) continue;
            expect(choose(cands, both), `${mine.id} ${slot} ${az} ${dx},${dy}`).toEqual(T[slot]);
            n++;
          }
          // 30 px away (outside a fingertip) on the side away from the other point: not a point.
          const ax = o.x - other.x, ay = o.y - other.y, al = Math.hypot(ax, ay);
          const tx = o.x + (ax / al) * 30, ty = o.y + (ay / al) * 30;
          const w = toTable(tx, ty);
          const far = choose(boardCandidates(game, w.x, w.z, undefined, undefined, (x, z) => { const p = toScreen(x, z); return Math.hypot(p.x - tx, p.y - ty); }), both);
          expect(far?.kind, `${mine.id} ${slot} ${az} far`).not.toBe('mineSlot');
        }
      }
    }
    expect(n).toBeGreaterThan(20);
  });

  it('empty cells resolve to cells, and a current target wins over a more specific hit', () => {
    expect(tap({ kind: 'cell', q: 40, r: 40 })).toEqual({ kind: 'cell', q: 40, r: 40 });
    const piece = game.board.find(p => p.type === 'blank')!;
    const pointTarget: Target = { kind: 'point', pieceId: piece.id, point: 0 };
    // Tapping right on a point while the whole piece is the target gives the piece.
    expect(tap(pointTarget, new Set([targetKey({ kind: 'piece', pieceId: piece.id })]))).toEqual({ kind: 'piece', pieceId: piece.id });
  });

  it('stacks, the deck and the discard pile are hit by rays from above', () => {
    const side = sideLayout(boardBounds(game.board), game.mineCount);
    // The discard pile is a target only while a card lies on it (a tap shows the cards played).
    expect(sideBoxes(side, heights, { ...game, cardDiscard: [] }).map(b => targetKey(b.target))).toEqual(['stack:0', 'stack:1', 'stack:2', 'deck']);
    const boxes = sideBoxes(side, heights, { ...game, cardDiscard: ['sinkHole'] });
    expect(boxes.map(b => targetKey(b.target))).toEqual(['stack:0', 'stack:1', 'stack:2', 'deck', 'discard']);
    expect(targetAnchor(game, side, heights, { kind: 'discard' })).toMatchObject({ x: side.discard.x, z: side.discard.z });
    for (const b of boxes) {
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      const down = { x: 0, y: -1, z: 0 };
      expect(rayBox({ x: cx, y: 500, z: cz }, down, b.min, b.max)).toBeCloseTo(500 - b.max.y, 6);
      expect(rayBox({ x: cx + 500, y: 500, z: cz }, down, b.min, b.max)).toBeNull();
    }
    expect(TILE_TOP).toBe(3);
  });

  it('the discard pile never takes a tap meant for a lit target', () => {
    const discard: Target = { kind: 'discard' };
    const deck: Target = { kind: 'deck' };
    const cell: Target = { kind: 'cell', q: 3, r: 0 };
    const none = new Set<string>();
    // Nothing lit: the pile (nearest) is what was tapped.
    expect(resolvePick([{ t: 5, target: discard }], () => cell, none)).toEqual(discard);
    // A lit board space or a lit deck under the same tap wins over the pile.
    expect(resolvePick([{ t: 5, target: discard }], () => cell, new Set(['cell:3,0']))).toEqual(cell);
    expect(resolvePick([{ t: 5, target: discard }, { t: 9, target: deck }], () => null, new Set(['deck']))).toEqual(deck);
    // Anything else beside the board keeps its place; no hit at all is the board.
    expect(resolvePick([{ t: 2, target: deck }, { t: 5, target: discard }], () => cell, none)).toEqual(deck);
    expect(resolvePick([], () => cell, none)).toEqual(cell);
  });
});

describe('belts arching over each other (beltLift.ts)', () => {
  // One blank tile: belt a runs west to east (points 0 -> 6), belt b north-west to south-east
  // (3 -> 9); they cross at right angles in the middle of the tile.
  const T: BoardPiece = { id: 'T', type: 'blank', coord: { q: 0, r: 0 }, rotation: 0, claims: [], input: null, output: null };
  const a: Belt = { id: 'a', ownerId: 0, pieceId: 'T', fromPoint: 0, toPoint: 6 };
  const b: Belt = { id: 'b', ownerId: 1, pieceId: 'T', fromPoint: 3, toPoint: 9 };
  const centre = axialToWorld(T.coord);
  const pickAt = (belts: Belt[], x: number, z: number, beltAt?: { x: number; z: number }): Target | null =>
    choose(boardCandidates({ board: [T], belts }, x, z, beltAt), new Set());
  /** Unit direction of belt a at the crossing (along it, west to east). */
  const along = ((): { x: number; z: number } => { const p = pointWorld(T, 0), q = pointWorld(T, 6); const d = Math.hypot(q.x - p.x, q.z - p.z); return { x: (q.x - p.x) / d, z: (q.z - p.z) / d }; })();

  it('a tap on the crossing picks the belt on top: the one laid later', () => {
    expect(pickAt([a, b], centre.x, centre.z)).toEqual({ kind: 'belt', beltId: 'b' });
    expect(pickAt([b, a], centre.x, centre.z)).toEqual({ kind: 'belt', beltId: 'a' });
  });

  it('on the upper belt beside the crossing it still picks the upper belt; further along the lower one, the lower belt', () => {
    // 2 mm along a from the crossing: on a's centre line, but under b's chain (b is 6.6 mm wide).
    expect(pickAt([a, b], centre.x + along.x * 2, centre.z + along.z * 2)).toEqual({ kind: 'belt', beltId: 'b' });
    expect(pickAt([a, b], centre.x + along.x * 9, centre.z + along.z * 9)).toEqual({ kind: 'belt', beltId: 'a' });
  });

  it('in a tilted view the raised belt is hit where the tap ray meets its raised top', () => {
    // A ray through the top of b over the crossing, leaning along a: lower down it meets the tile
    // top and belt height further along a.
    const top = TILE_TOP + BELT_THICKNESS + LIFT_LEVEL;
    const at = (y: number): { x: number; z: number } => ({ x: centre.x + along.x * (top - y), z: centre.z + along.z * (top - y) });
    const g = at(TILE_TOP), beltAt = at(BELT_PICK_Y);
    expect(pickAt([a, b], g.x, g.z, beltAt)).toEqual({ kind: 'belt', beltId: 'b' });
  });

  it('the anchor of a raised belt (its glow, a popover) is on its raised middle', () => {
    const game = { ...createBotGame(1, 2).state, board: [T], belts: [a, b] };
    const side = sideLayout(boardBounds(game.board), game.mineCount);
    expect(targetAnchor(game, side, heights, { kind: 'belt', beltId: 'a' })!.y).toBe(BELT_PICK_Y);
    expect(targetAnchor(game, side, heights, { kind: 'belt', beltId: 'b' })!.y).toBeCloseTo(BELT_PICK_Y + LIFT_LEVEL, 6);
  });
});
