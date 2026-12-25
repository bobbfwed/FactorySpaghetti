// Resolving taps into Targets, and finding where a Target is on the table. Pure maths on the
// layout (no Three.js), so it can be tested without WebGL.

import type { BoardPiece, GameState } from '../engine/state';
import type { Target } from './types';
import {
  BELT_THICKNESS, CARD, HEX_RADIUS, APOTHEM, TELEPORTER_HEIGHT, TELEPORTER_SCALE, TILE_TOP, beltCurve, bezierAt,
  distanceToCurve, pieceCells, piecePlacement, pointCount, pointRole,
  pointWorld, worldToAxial, axialToWorld, type SideLayout,
} from './layout';
import { teleporterOn } from '../engine/rules/teleporters';
import { onModule } from './modulePlace';
import { LIFT_LEVEL, closestOnBelt, liftAt, liftAtFraction } from './beltLift';
import { PRINTED_PLACES, liftOf, type Places } from './places';

export interface V3 { readonly x: number; readonly y: number; readonly z: number }

/** Height at which belts are hit-tested and anchored (the chain lies 1.5 mm thick on the tile; its pegs are in the holes). */
export const BELT_PICK_Y = TILE_TOP + BELT_THICKNESS;
/** Height at which teleporters are hit-tested: half-way up the model as drawn. */
export const TELEPORTER_PICK_Y = TILE_TOP + (TELEPORTER_HEIGHT * TELEPORTER_SCALE) / 2;

/** Heights of things beside the board (they change with the state). */
export interface SideHeights {
  stackTop(i: number): number;
  pile(which: 'deck' | 'discard'): number;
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

export function pieceAt(board: ReadonlyArray<BoardPiece>, q: number, r: number): BoardPiece | null {
  return board.find(p => pieceCells(p).some(c => c.q === q && c.r === r)) ?? null;
}

interface Candidate { target: Target; score: number }

// Pick radii (mm). A score is distance / radius; the lowest wins, the piece itself scores 1.
const R_POINT = 4.5;
const R_BELT = 3.5;
const R_BUFFER = 7.5;
/** A tap this close to a teleporter (where the ray crosses its mid-height) is on the teleporter itself. */
const R_TELEPORTER = 4;
/**
 * A Mine's meeple point is a finger-sized target: SLOT_PX CSS pixels round it on screen (44 px
 * across) when the table can say how far the tap is on screen, else R_SLOT mm (about the same at a
 * phone's starting view, where a tile of 68.8 mm is drawn at least 64 px wide); never less than its
 * printed icon (R_SLOT_ICON) nor more than R_SLOT_MAX. The two points are about 31 mm apart: where
 * their circles overlap, the nearer point wins.
 */
export const SLOT_PX = 22;
export const R_SLOT = 24;
/** The printed icon of a Mine's meeple point (its glow is 13 mm). */
const R_SLOT_ICON = 12;
const R_SLOT_MAX = 40;

/**
 * Everything on the board that a tap at table point (x, z) could mean, most specific first.
 * `beltAt` is where the same tap ray crosses belt mid-height (belts stand ~5 mm proud of the tile,
 * so in a tilted view that is a few millimetres from (x, z)); defaults to (x, z). `teleporterAt`
 * is where it crosses TELEPORTER_PICK_Y, half-way up a teleporter; defaults to (x, z).
 * `screenDist`: how far a table point (at tile height) is from the tap on screen, in CSS pixels,
 * when the camera is known (a Mine's meeple points are measured on screen then). `az`: the
 * camera's azimuth, when known (the Control Modules face the viewer): a tap on a module that lies
 * away from the middle of its tile, out of the belts' way or on top of them, means its building.
 * `places`: where the look shown has these things (places.ts).
 */
export function boardCandidates(
  game: Pick<GameState, 'board' | 'belts'>, x: number, z: number, beltAt: { x: number; z: number } = { x, z },
  teleporterAt: { x: number; z: number } = { x, z }, screenDist?: (x: number, z: number) => number, az?: number,
  places: Places = PRINTED_PLACES,
): Candidate[] {
  const cell = worldToAxial(x, z);
  const piece = pieceAt(game.board, cell.q, cell.r);
  if (!piece) return [{ target: { kind: 'cell', q: cell.q, r: cell.r }, score: 1 }];
  const out: Candidate[] = [];
  for (let pos = 0; pos < pointCount(piece); pos++) {
    const role = pointRole(piece, pos);
    if (role === 'disabled') continue;
    const p = pointWorld(piece, pos);
    const d = Math.hypot(p.x - x, p.z - z);
    // Input/output points sit right next to their buffer's material; the buffer wins unless the
    // tap is on the hole itself.
    const bias = role === 'input_buffer' || role === 'output_buffer' ? 0.2 : 0;
    if (d < R_POINT) out.push({ target: { kind: 'point', pieceId: piece.id, point: pos }, score: d / R_POINT + bias });
  }
  const lifts = places.lifts(game), reach = Math.max(R_BELT, places.beltWidth / 2 + 0.2);
  for (const b of game.belts) {
    if (b.pieceId !== piece.id) continue;
    const lift = lifts.get(b.id);
    if (!lift || lift.max <= 0) {
      const d = distanceToCurve(beltCurve(piece, b.fromPoint, b.toPoint), beltAt.x, beltAt.z);
      if (d < reach) out.push({ target: { kind: 'belt', beltId: b.id }, score: d / reach + 0.05 });
      continue;
    }
    // A belt arching over others (beltLift.ts) is hit where the tap ray crosses its raised top:
    // along the ray through (x, z) at the tile top and beltAt at BELT_PICK_Y, a little higher.
    const line = { piece, from: b.fromPoint, to: b.toPoint };
    let hit = closestOnBelt(line, beltAt.x, beltAt.z);
    let up = 0;
    for (let pass = 0; pass < 2; pass++) {
      up = liftAt(lift, (hit.s / hit.len) * lift.len);
      const k = (BELT_THICKNESS + up) / BELT_THICKNESS;
      hit = closestOnBelt(line, x + (beltAt.x - x) * k, z + (beltAt.z - z) * k);
    }
    up = liftAt(lift, (hit.s / hit.len) * lift.len);
    if (hit.d >= reach) continue;
    // Where it lies over another belt, a tap on it means this belt, not the one underneath (the
    // higher of two raised belts wins).
    const score = hit.d / reach + 0.05;
    out.push({ target: { kind: 'belt', beltId: b.id }, score: up >= LIFT_LEVEL / 2 ? Math.min(score, 0.05) - up * 0.01 : score });
  }
  for (const which of ['input', 'output'] as const) {
    const buf = which === 'input' ? piece.input : piece.output;
    if (!buf || piece.type === 'mine') continue;
    // The buffer's own anchor (between its slots, used for popovers) counts too.
    const spots = buf.slots.map((_, i) => places.material(piece, which, i)), n = Math.max(1, spots.length);
    const anchor = { x: spots.reduce((a, p) => a + p.x, 0) / n, z: spots.reduce((a, p) => a + p.z, 0) / n };
    let best = Math.hypot(anchor.x - x, anchor.z - z);
    for (let i = 0; i < buf.slots.length; i++) {
      const s = spots[i]!;
      // A teleporter stands on the stub of its own input (or of the output), its material beside
      // it; a tap on either means that input. It is hit-tested where the tap ray crosses its mid-height.
      const t = teleporterOn(buf, i) !== null ? places.teleporter(piece, which, i) : null;
      const d = Math.min(Math.hypot(s.x - x, s.z - z), t ? Math.hypot(t.x - teleporterAt.x, t.z - teleporterAt.z) : Infinity);
      best = Math.min(best, d);
      // Each input is also a target of its own (where a teleporter goes, #55). It ranks just after
      // the whole buffer, so it is picked where it is lit (a current target wins) and the buffer
      // otherwise, as before.
      if (which === 'input' && d < R_BUFFER) {
        // A tap on the teleporter itself means that input: it ranks just before the whole buffer
        // (where nothing is lit, the tap is about that teleporter: its information card).
        const onTeleporter = t !== null && Math.hypot(t.x - teleporterAt.x, t.z - teleporterAt.z) < R_TELEPORTER;
        out.push({ target: { kind: 'buffer', pieceId: piece.id, buffer: which, slot: i }, score: d / R_BUFFER + (onTeleporter ? 0.09 : 0.11) });
      }
    }
    if (best < R_BUFFER) out.push({ target: { kind: 'buffer', pieceId: piece.id, buffer: which }, score: best / R_BUFFER + 0.1 });
  }
  if (piece.type === 'mine') {
    // The two meeple points are closer together than two finger-sized circles: each takes the
    // part of the Mine nearer to it (on screen when known), so neither swallows the other.
    const at = [0, 1].map(slot => places.meeple(piece, slot));
    const mm = at.map(s => Math.hypot(s.x - x, s.z - z));
    const px = screenDist ? at.map(s => screenDist(s.x, s.z)) : null;
    const slot = (px ? px[1]! < px[0]! : mm[1]! < mm[0]!) ? 1 : 0;
    const ds = mm[slot]!;
    const reach = ds < R_SLOT_ICON || (ds < R_SLOT_MAX && (px ? px[slot]! < SLOT_PX : ds < R_SLOT));
    // Off its icon it ranks after the Mine itself: the wider circle is for a lit point (a lit
    // target wins wherever it ranks); with nothing lit, the Mine is the hit there, as before.
    if (reach) {
      out.push({ target: { kind: 'mineSlot', pieceId: piece.id, slot }, score: ds < R_SLOT_ICON ? ds / R_SLOT_ICON + 0.1 : 1 + ds / R_SLOT_MAX });
    }
  }
  // Before the belt under the module or the buffer beside it (a lit target still wins, see choose).
  const at = (h: number): { x: number; z: number } => ({ x: x + ((beltAt.x - x) * h) / BELT_THICKNESS, z: z + ((beltAt.z - z) * h) / BELT_THICKNESS });
  const module = az !== undefined && !places.seated && onModule(game, piece, az, at);
  out.push({ target: { kind: 'piece', pieceId: piece.id }, score: module ? -1 : 1 });
  return out.sort((a, b) => a.score - b.score);
}

/**
 * Pick one: the nearest candidate that is a current target (glowing) or answers a tap without
 * glowing (`quiet`: another belt beside the chosen one) wins; otherwise the most specific one.
 */
export function choose(cands: readonly Candidate[], targets: ReadonlySet<string>, quiet: ReadonlySet<string> = new Set()): Target | null {
  if (cands.length === 0) return null;
  if (targets.size > 0 || quiet.size > 0) {
    const hit = cands.find(c => { const k = targetKey(c.target); return targets.has(k) || quiet.has(k); });
    if (hit) return hit.target;
  }
  return cands[0]!.target;
}

/**
 * While a belt's points are chosen (Table.setTapSnap), a tap that misses every lit target goes to
 * the nearest lit connection point within this many CSS pixels on screen: a finger's width for a
 * touch, less for a mouse or pen. Lit points are 8-12 px apart at a phone's usual zoom.
 */
export const BELT_SNAP_TOUCH_PX = 40;
export const BELT_SNAP_MOUSE_PX = 28;

/**
 * What a tap at screen point `at` means while snapping is on: a direct hit on a lit target
 * (`lit` has its key) stays; otherwise the nearest of `points` (lit connection points, with their
 * screen positions) no farther than `radius` CSS pixels; otherwise the original hit, which the
 * caller treats as a miss (it is not lit). `middle`: the screen position of the middle of the
 * piece under the tap, if any. A tap nearer to it than to that nearest point is in the middle of
 * the piece, well away from its edge, and stays a miss: at a phone's usual zoom every spot of a
 * tile is within about 21 px of one of its points, so the radius alone would never leave one.
 */
export function snapToPoint(
  hit: Target | null, lit: ReadonlySet<string>, points: ReadonlyArray<{ target: Target; x: number; y: number }>,
  at: { x: number; y: number }, radius: number, middle: { x: number; y: number } | null = null,
): Target | null {
  if (hit && lit.has(targetKey(hit))) return hit;
  let best: Target | null = null;
  let bestD = radius;
  for (const p of points) {
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    if (d <= bestD) { best = p.target; bestD = d; }
  }
  if (best && middle && Math.hypot(middle.x - at.x, middle.y - at.y) < bestD) return hit;
  return best ?? hit;
}

/**
 * Axis-aligned boxes of the things beside the board, for ray picking. The discard pile has one
 * while a card lies on it (a tap there shows the Leverage cards played).
 */
export function sideBoxes(side: SideLayout, h: SideHeights, game: Pick<GameState, 'stacks'> & Partial<Pick<GameState, 'cardDiscard'>>): Array<{ target: Target; min: V3; max: V3 }> {
  const boxes: Array<{ target: Target; min: V3; max: V3 }> = [];
  side.stacks.forEach((s, i) => {
    if (!game.stacks[i]) return;
    const top = Math.max(h.stackTop(i), TILE_TOP);
    boxes.push({ target: { kind: 'stack', index: i }, min: { x: s.x - APOTHEM, y: 0, z: s.z - HEX_RADIUS }, max: { x: s.x + APOTHEM, y: top, z: s.z + HEX_RADIUS } });
  });
  const d = side.deck;
  boxes.push({ target: { kind: 'deck' }, min: { x: d.x - CARD.w / 2, y: 0, z: d.z - CARD.d / 2 }, max: { x: d.x + CARD.w / 2, y: h.pile('deck'), z: d.z + CARD.d / 2 } });
  if ((game.cardDiscard?.length ?? 0) > 0) {
    const x = side.discard;
    boxes.push({ target: { kind: 'discard' }, min: { x: x.x - CARD.w / 2, y: 0, z: x.z - CARD.d / 2 }, max: { x: x.x + CARD.w / 2, y: h.pile('discard'), z: x.z + CARD.d / 2 } });
  }
  return boxes;
}

/**
 * What a tap means, from the things beside the board its ray hits (`hits`, with their distance) and
 * what it would mean on the board (`board`, worked out only when needed): the nearest thing beside
 * the board, else the board. The discard pile is only looked at, so when it is the nearest, a lit
 * target under the same tap (beside the board or on it) is taken instead: the pile never takes a
 * tap meant for a move.
 */
export function resolvePick(hits: ReadonlyArray<{ t: number; target: Target }>, board: () => Target | null, lit: ReadonlySet<string>): Target | null {
  let best: { t: number; target: Target } | null = null;
  for (const x of hits) if (!best || x.t < best.t) best = x;
  if (!best) return board();
  if (best.target.kind !== 'discard') return best.target;
  const litSide = hits.find(x => lit.has(targetKey(x.target)));
  if (litSide) return litSide.target;
  const b = board();
  return b && lit.has(targetKey(b)) ? b : best.target;
}

/** Distance along the ray to an axis-aligned box, or null when it misses. */
export function rayBox(o: V3, dir: V3, min: V3, max: V3): number | null {
  let t0 = -Infinity, t1 = Infinity;
  for (const k of ['x', 'y', 'z'] as const) {
    if (Math.abs(dir[k]) < 1e-12) {
      if (o[k] < min[k] || o[k] > max[k]) return null;
      continue;
    }
    let a = (min[k] - o[k]) / dir[k], b = (max[k] - o[k]) / dir[k];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return t1 < 0 ? null : Math.max(0, t0);
}

/** Where a target is on the table (for popovers and glow), or null if it does not exist. */
export function targetAnchor(game: GameState | null, side: SideLayout, h: SideHeights, t: Target, places: Places = PRINTED_PLACES): V3 | null {
  if (t.kind === 'cell') {
    const c = axialToWorld({ q: t.q, r: t.r });
    return { x: c.x, y: 0, z: c.z };
  }
  if (t.kind === 'stack') {
    const s = side.stacks[t.index];
    return s ? { x: s.x, y: h.stackTop(t.index), z: s.z } : null;
  }
  if (t.kind === 'deck') return { x: side.deck.x, y: h.pile('deck'), z: side.deck.z };
  if (t.kind === 'discard') return { x: side.discard.x, y: h.pile('discard'), z: side.discard.z };
  if (!game) return null;
  if (t.kind === 'belt') {
    const b = game.belts.find(x => x.id === t.beltId);
    const piece = b && game.board.find(p => p.id === b.pieceId);
    if (!b || !piece) return null;
    const m = bezierAt(beltCurve(piece, b.fromPoint, b.toPoint), 0.5);
    return { x: m.x, y: TILE_TOP + places.beltTop + liftAtFraction(liftOf(places, game, b.id), 0.5), z: m.z };
  }
  const piece = game.board.find(p => p.id === t.pieceId);
  if (!piece) return null;
  switch (t.kind) {
    case 'piece': {
      const pl = piecePlacement(piece);
      return { x: pl.x, y: places.top(piece), z: pl.z };
    }
    case 'point': {
      if (t.point < 0 || t.point >= pointCount(piece)) return null;
      const p = pointWorld(piece, t.point);
      return { x: p.x, y: TILE_TOP, z: p.z };
    }
    case 'buffer': {
      const buf = t.buffer === 'input' ? piece.input : piece.output;
      if (!buf) return null;
      if (t.slot !== undefined && (t.slot < 0 || t.slot >= buf.slots.length)) return null;
      if (t.portal) return places.portal(piece, t.buffer, t.slot ?? 0);
      const all = (t.slot === undefined ? Array.from({ length: Math.max(1, buf.slots.length) }, (_, i) => i) : [t.slot]).map(i => places.material(piece, t.buffer, i));
      const mean = (k: 'x' | 'y' | 'z'): number => all.reduce((a, p) => a + p[k], 0) / all.length;
      return { x: mean('x'), y: mean('y') + 2.95, z: mean('z') };
    }
    case 'mineSlot': {
      if (piece.type !== 'mine') return null;
      const p = places.meeple(piece, t.slot);
      return { x: p.x, y: p.y - 0.05, z: p.z };
    }
  }
}
