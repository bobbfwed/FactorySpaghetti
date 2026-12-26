// The belts of a board as the designs see them (PieceBelt): where they run, how they arch over each
// other, what each end joins, which chain they belong to and what rides on them.
//
// The arches follow src/table/beltLift.ts (which is written for today's 6.6 x 1.5 mm belt lying on
// a flat tile), copied and widened here in two ways: they scale with the design's belt size, and
// they start from the design's own beltLift, so a belt on a bridge is not lifted again, and one on
// the ground may pass under it.

import type { Belt, BoardPiece, PlayerId } from '../../engine/state';
import type { Material } from '../../engine/config';
import { FACTORY_RECIPES } from '../../engine/config';
import { adjAt, isReservedPoint } from '../../engine/rules/flow';
import { beltDirections } from '../../engine/rules/beltDirection';
import { PLAYER_COLOR_HEX, PLAYER_COLOR_IDS, type PlayerColor } from '../../session/playerColors';
import { POINT_INSET, TILE_TOP, beltCurve, curveFrameAt, pointRole, sampleCurve, type BeltCurve, type XZ } from '../../table/layout';
import { hashString, smoothstep } from './noise';
import { SLOT, buries, dip } from './underground';
import { kindOf, localPiece, pieceInfo } from './pieceInfo';
import type { BeltEnd, BeltFrame, BeltSize, PieceBelt, PieceInfo, SolidDesign } from './types';

export const DEFAULT_BELT_SIZE: BeltSize = { width: 6.6, height: 1.5 };
const STEP = 0.5;
/** Today's belts are flat this far in from each hole (beltLift.ts LIFT_END: the rigid end with its peg). A design's own belt has no peg, so its ramps may begin almost at the tile's edge. */
const FLAT_END = 3.5;
const OWN_FLAT_END = -4;
const CLEARANCE = 0.15;

interface Line { readonly pts: XZ[]; readonly len: number[]; readonly total: number }
const lineOf = (c: BeltCurve): Line => { const s = sampleCurve(c, 48); return { ...s, total: s.len[s.len.length - 1]! }; };
const cross = (ax: number, az: number, bx: number, bz: number): number => ax * bz - az * bx;

function crossings(k: Line, j: Line): { sk: number; sj: number }[] {
  const out: { sk: number; sj: number }[] = [];
  for (let a = 1; a < k.pts.length; a++) for (let b = 1; b < j.pts.length; b++) {
    const p = k.pts[a - 1]!, p2 = k.pts[a]!, q = j.pts[b - 1]!, q2 = j.pts[b]!;
    const rx = p2.x - p.x, rz = p2.z - p.z, sx = q2.x - q.x, sz = q2.z - q.z, den = cross(rx, rz, sx, sz);
    if (Math.abs(den) < 1e-12) continue;
    const t = cross(q.x - p.x, q.z - p.z, sx, sz) / den, u = cross(q.x - p.x, q.z - p.z, rx, rz) / den;
    if (t < 0 || t >= 1 || u < 0 || u >= 1) continue;
    const sk = k.len[a - 1]! + t * (k.len[a]! - k.len[a - 1]!);
    if (!out.some(c => Math.abs(c.sk - sk) < 1)) out.push({ sk, sj: j.len[b - 1]! + u * (j.len[b]! - j.len[b - 1]!) });
  }
  return out;
}

function overlap(k: Line, s0: number, s1: number, j: Line, width: number): boolean {
  for (let s = s0; s <= s1; s += 1) {
    const p = curveFrameAt(k, s / k.total).p;
    if (!j.pts.some(q => Math.hypot(q.x - p.x, q.z - p.z) < width)) return false;
  }
  return true;
}

type Height = (s: number) => number;
/** Heights above the normal belt place for belts in laying order. `base`: the design's own lift; `end`: flat up to there from each hole. */
function heights(lines: readonly Line[], size: BeltSize, base: readonly Height[], end: number): Height[] {
  const level = size.height + CLEARANCE;
  const out: Height[] = [];
  const owns = lines.map((l, i): Height => s => (s <= 0 || s >= l.total ? 0 : Math.max(0, base[i]!(s))));
  lines.forEach((k, ki) => {
    const own = owns[ki]!;
    const range = (f: Height, a: number, b: number): [number, number] => {
      let lo = Infinity, hi = -Infinity;
      for (let s = a; s <= b + 1e-6; s += Math.max(0.05, (b - a) / 40)) { const v = f(s); lo = Math.min(lo, v); hi = Math.max(hi, v); }
      return [lo, hi];
    };
    const tops: { a: number; b: number; h: number }[] = [];
    for (let ji = 0; ji < ki; ji++) {
      const j = lines[ji]!;
      const met = crossings(k, j).sort((x, y) => x.sk - y.sk);
      met.forEach((c, m) => {
        const tk = curveFrameAt(k, c.sk / k.total).t, tj = curveFrameAt(j, c.sj / j.total).t;
        const sin = Math.abs(cross(tk.x, tk.z, tj.x, tj.z)), cos = Math.abs(tk.x * tj.x + tk.z * tj.z);
        const most = 1.5 * size.width, half = Math.min(most, ((size.width / 2) * (1 + cos)) / Math.max(sin, 1e-3)) + 0.4;
        const jHi = range(out[ji]!, c.sj - half, c.sj + half)[1], jLo = range(owns[ji]!, c.sj - half, c.sj + half)[0];
        const [kLo, kHi] = range(own, c.sk - half, c.sk + half);
        // Under a bridge the design built (not a mere arch), with room for material and one more belt.
        if (kHi + 2 * level + 4 <= jLo) return;
        const need = jHi + level - kLo;
        if (need > 0.01) tops.push({ a: c.sk - half, b: c.sk + half, h: need });
        // Two curves that meet twice and overlap all the way between: this one lies on the other there.
        const next = met[m + 1];
        if (next && overlap(k, c.sk, next.sk, j, size.width)) {
          const h = range(out[ji]!, Math.min(c.sj, next.sj) - 0.4, Math.max(c.sj, next.sj) + 0.4)[1] + level - range(own, c.sk, next.sk)[0];
          if (h > 0.01) tops.push({ a: c.sk, b: next.sk, h });
        }
      });
    }
    // Arches whose ramps would meet become one (as in beltLift.ts).
    const rampOf = (h: number): number => Math.max(5.5, 3 * h);
    tops.sort((x, y) => x.a - y.a);
    const merged: { a: number; b: number; h: number }[] = [];
    for (const t of tops) {
      const cur = merged[merged.length - 1];
      if (cur && t.a - rampOf(t.h) < cur.b + rampOf(cur.h)) { cur.b = Math.max(cur.b, t.b); cur.h = Math.max(cur.h, t.h); } else merged.push({ ...t });
    }
    const arches = merged.map(t => {
      let a = Math.max(t.a, end + 1.5), b = Math.min(t.b, k.total - end - 1.5);
      if (b < a) a = b = (a + b) / 2;
      return { a, b, h: t.h, rl: Math.max(1.5, Math.min(rampOf(t.h), a - end)), rr: Math.max(1.5, Math.min(rampOf(t.h), k.total - end - b)) };
    });
    out.push(s => {
      let up = 0;
      for (const x of arches) {
        const e = s < x.a ? (x.a - s) / x.rl : s > x.b ? (s - x.b) / x.rr : 0;
        if (e < 1) up = Math.max(up, (x.h * (1 + Math.cos(Math.PI * e))) / 2);
      }
      return own(s) + up;
    });
  });
  return out;
}

export interface BoardBelt extends PieceBelt {
  readonly pieceId: string;
  readonly chain: number;
  /** Lift above the normal place, evenly sampled from hole to hole, from `from` to `to`; negative where the belt goes under the ground, but never lower than its path on the ground. */
  readonly lift: readonly number[];
}
export interface BeltChain { readonly id: number; readonly belts: readonly BoardBelt[]; readonly length: number; readonly loop: boolean; readonly cargo: readonly { readonly material: Material; readonly at: number }[] }
export interface BoardBelts { readonly byPiece: ReadonlyMap<string, readonly BoardBelt[]>; readonly all: readonly BoardBelt[]; readonly chains: readonly BeltChain[] }

/** Works out every belt of a board. `colors[ownerId]` are the players' colours. */
export function boardBelts(board: readonly BoardPiece[], belts: readonly Belt[], colors: readonly PlayerColor[] = PLAYER_COLOR_IDS, design?: SolidDesign, cargoEvery = 62): BoardBelts {
  const size = design?.beltSize ?? DEFAULT_BELT_SIZE;
  const dirs = beltDirections({ board, belts });
  const at = new Map<string, number>();
  belts.forEach((b, i) => { at.set(`${b.pieceId}:${b.fromPoint}`, i); at.set(`${b.pieceId}:${b.toPoint}`, i); });
  const pieces = new Map(board.map(p => [p.id, p]));
  /** What the end of `owner`'s belt at `pos` of `piece` is joined to: belts of one player join, and a building's input or output is closed to a player who has no part in it while others do (flow.ts). */
  const joined = (piece: BoardPiece, pos: number, owner: PlayerId): { end: BeltEnd; belt: number | null; piece: BoardPiece | null } => {
    const none = { end: { pos, joins: 'none' }, belt: null, piece: null } as const, n = adjAt(piece.coord, piece.rotation ?? 0, pos, board);
    if (!n || isReservedPoint(n.piece, n.pos, owner)) return none;
    const i = at.get(`${n.piece.id}:${n.pos}`);
    if (i !== undefined) return belts[i]!.ownerId === owner ? { end: { pos, joins: 'belt' }, belt: i, piece: n.piece } : none;
    const role = pointRole(n.piece, n.pos);
    return { end: { pos, joins: role === 'input_buffer' ? 'input' : role === 'output_buffer' ? 'output' : role === 'ore_output' ? 'ore' : 'none' }, belt: null, piece: n.piece };
  };

  // Along each piece: curves and heights.
  const ends = belts.map((b, i) => ({ prev: joined(pieces.get(b.pieceId)!, dirs[i]!.tail, b.ownerId), next: joined(pieces.get(b.pieceId)!, dirs[i]!.head, b.ownerId) }));
  const lines = belts.map((b, i) => { const p = localPiece(kindOf(pieces.get(b.pieceId)!)); const curve = beltCurve(p, dirs[i]!.tail, dirs[i]!.head); return { curve, line: lineOf(curve) }; });
  const onPiece = new Map<string, number[]>();
  belts.forEach((b, i) => { const l = onPiece.get(b.pieceId); if (l) l.push(i); else onPiece.set(b.pieceId, [i]); });

  // Chains: walk back to the first belt, then forward.
  const chainOf = new Array<number>(belts.length).fill(-1), start = new Array<number>(belts.length).fill(0);
  const runs: { ids: number[]; loop: boolean; length: number }[] = [];
  for (let i = 0; i < belts.length; i++) {
    if (chainOf[i] !== -1) continue;
    const back = (k: number): number | null => { const p = ends[k]!.prev.belt; return p !== null && ends[p]!.next.belt === k ? p : null; };
    let first = i, loop = false;
    for (let b = back(first); b !== null; b = back(first)) { first = b; if (b === i) { loop = true; break; } }
    const ids: number[] = [];
    let len = 0;
    for (let k: number | null = first; k !== null && chainOf[k] === -1; k = ends[k]!.next.belt) {
      if (ids.length && ends[k]!.prev.belt !== ids[ids.length - 1]) break;
      chainOf[k] = runs.length; start[k] = len; ids.push(k);
      len += lines[k]!.line.total + 2 * POINT_INSET;
    }
    runs.push({ ids, loop, length: len });
  }
  // What rides on them: what the chain's start gives out, else anything that suits its end.
  const cargo = runs.map((r, c) => {
    const first = ends[r.ids[0]!]!.prev, seed = hashString(belts[r.ids[0]!]!.id);
    const makes = first.piece ? FACTORY_RECIPES[first.piece.type]?.product : undefined;
    const material: Material = first.end.joins === 'ore' ? 'ore' : first.end.joins === 'output' && makes ? makes : (['ore', 'plate', 'sphere', 'ore', 'plate'] as const)[(seed + c) % 5]!;
    const n = cargoEvery > 0 ? Math.max(1, Math.round(r.length / cargoEvery)) : 0;
    const phase = 0.25 + ((seed >>> 8) % 100) / 200;
    return Array.from({ length: n }, (_, i) => ({ material, at: ((i + phase) * r.length) / n }));
  });

  const all = new Array<BoardBelt>(belts.length);
  for (const [pieceId, ids] of onPiece) {
    const piece = pieces.get(pieceId)!, info: PieceInfo = pieceInfo(kindOf(piece));
    const down = !!design?.underground && buries(info), surface = design?.beltSurface ?? size.height;
    const make = (i: number, index: number, up: Height): BoardBelt => {
      const b = belts[i]!, { curve, line } = lines[i]!, L = line.total, owner = colors[b.ownerId]!;
      const p0 = line.pts[0]!, p1 = line.pts[line.pts.length - 1]!;
      // Beyond the holes the belt runs straight out, square to the edge.
      const n0 = info.ports.find(p => p.pos === dirs[i]!.tail)!, n1 = info.ports.find(p => p.pos === dirs[i]!.head)!;
      const level = (v: number): { y: number; slope: number } => ({ y: TILE_TOP + up(v), slope: (up(v + 0.25) - up(v - 0.25)) / 0.5 });
      const frame = (s: number): BeltFrame => {
        const v = Math.min(L + POINT_INSET, Math.max(-POINT_INSET, s));
        if (v <= 0) return { x: p0.x - n0.nx * v, z: p0.z - n0.nz * v, tx: -n0.nx, tz: -n0.nz, ...level(v) };
        if (v >= L) return { x: p1.x + n1.nx * (v - L), z: p1.z + n1.nz * (v - L), tx: n1.nx, tz: n1.nz, ...level(v) };
        // The direction is blended between the samples, so swept shapes turn smoothly.
        const f = curveFrameAt(line, v / L), a = curveFrameAt(line, Math.max(0, v - 0.6) / L).t, c = curveFrameAt(line, Math.min(L, v + 0.6) / L).t;
        const m = Math.hypot(a.x + c.x, a.z + c.z) || 1;
        return { x: f.p.x, z: f.p.z, tx: (a.x + c.x) / m, tz: (a.z + c.z) / m, ...level(v) };
      };
      const run = runs[chainOf[i]!]!, first = start[i]!, long = L + 2 * POINT_INSET;
      return {
        id: b.id, pieceId, index, from: dirs[i]!.tail, to: dirs[i]!.head, owner, color: PLAYER_COLOR_HEX[owner], curve, length: L,
        s0: -POINT_INSET, s1: L + POINT_INSET, at: frame, prev: ends[i]!.prev.end, next: ends[i]!.next.end, chain: chainOf[i]!, chainStart: first, chainLength: ends[run.ids[run.ids.length - 1]!]!.next.end.joins === 'input' ? run.length : 0, size, lift: Array.from({ length: Math.ceil(L / STEP) + 1 }, (_, q) => Math.max(-surface, up((q / Math.ceil(L / STEP)) * L))),
        buried: down ? { from: SLOT.lip - POINT_INSET, to: L + POINT_INSET - SLOT.lip } : null,
        cargo: cargo[runs.indexOf(run)]!.filter(m => m.at >= first && m.at < first + long).map(m => ({ material: m.material, s: m.at - first - POINT_INSET })),
      };
    };
    if (down) {
      ids.forEach((i, k) => { const L = lines[i]!.line.total; all[i] = make(i, k, s => -SLOT.depth * dip(Math.min(s, L - s) + POINT_INSET)); });
      continue;
    }
    const base = ids.map((i, k) => {
      if (!design?.beltLift) return () => 0;
      const flat = make(i, k, () => 0), L = flat.length;
      return (s: number): number => design.beltLift!(info, flat, s) * smoothstep(0, 1, Math.min((s - FLAT_END) / 4, (L - FLAT_END - s) / 4));
    });
    const lifts = heights(ids.map(i => lines[i]!.line), size, base, design?.parts?.belt ? OWN_FLAT_END : FLAT_END);
    ids.forEach((i, k) => { all[i] = make(i, k, lifts[k]!); });
  }
  const chains = runs.map((r, id): BeltChain => ({ id, belts: r.ids.map(i => all[i]!), length: r.length, loop: r.loop, cargo: cargo[id]! }));
  return { all, chains, byPiece: new Map([...onPiece].map(([id, ids]) => [id, ids.map(i => all[i]!)])) };
}

/** How much a pattern repeated every `period` mm is stretched along a belt, so that its chain ends at an input on a whole repeat. */
export const fitted = (b: Pick<PieceBelt, 'chainLength'>, period: number): number => (b.chainLength > 0 ? (Math.max(1, Math.round(b.chainLength / period)) * period) / b.chainLength : 1);

/** Where cargo is on its chain after it has moved: the belt, the distance s along it, and its size (it grows in and shrinks away at the chain's ends). */
export function onChain(c: BeltChain, at: number): { belt: BoardBelt; s: number; end: number } {
  const v = ((at % c.length) + c.length) % c.length;
  let k = 0;
  while (k < c.belts.length - 1 && c.belts[k + 1]!.chainStart <= v) k++;
  const belt = c.belts[k]!;
  return { belt, s: v - belt.chainStart + belt.s0, end: c.loop ? 1 : Math.max(0.001, smoothstep(1, 8, Math.min(v, c.length - v))) };
}
