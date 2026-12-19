// Belts that cross arch over each other, the later belt on top, as a printed chain laid across
// another would. Display only: the engine's order of `state.belts` (the order the belts were laid,
// the same for every player and in every save) decides which belt is on top, so no new data is
// needed. Pure maths on the layout (no Three.js), so it can be tested without WebGL.
//
// For the belts on one piece, in laying order, each gets a lift profile: extra height above the
// normal belt height as a function of arc length along its centre line (the hole-to-hole curve
// beltCurve(piece, from, to) draws). Everything that sits on or points at a belt (the chain
// itself, material travelling along it, its glow, picking, a planned belt) reads the same profile
// through beltLifts / plannedLifts, so they cannot drift apart.

import type { Belt, BoardPiece, GameState } from '../engine/state';
import { BELT_THICKNESS, beltCurve, sampleCurve, type XZ } from './layout';

/** Width of the belt chain (measured from belt.glb: 6.6 mm across). */
export const BELT_WIDTH = 6.6;
/** Gap left between a belt and the belt it arches over (mm). */
export const BELT_CLEARANCE = 0.15;
/** One level of arching: a belt lying flat on the tile is cleared by this much (mm). */
export const LIFT_LEVEL = BELT_THICKNESS + BELT_CLEARANCE;
/** Each end of a belt stays flat this far in from its hole (the rigid peg end of belt.glb is ~2.9 mm). */
export const LIFT_END = 3.5;
/** Ramp length on each side of an arch: this many times the arch's height ... */
export const RAMP_PER_HEIGHT = 3;
/** ... and never shorter than this (mm), so the chain never kinks. */
export const RAMP_MIN = 5.5;
/** A ramp squeezed by a belt end is never shorter than this (mm; the arch's top is moved off the end instead). */
export const RAMP_SHORTEST = 1.5;
/** The flat top of an arch covers the belt below plus this margin on each side (mm). */
export const TOP_MARGIN = 0.4;
/** The flat top reaches at most this far either side of a crossing (mm): about three belt widths long in all. */
export const TOP_MAX_HALF = 1.5 * BELT_WIDTH;
/** Spacing of a profile's stored samples along the belt (mm). */
const PROFILE_STEP = 0.5;
/** Segments of a centre line used to find crossings. */
const LINE_SEGMENTS = 32;
/** Step used to read how high the lower belt is under a crossing (mm). */
const FOOT_STEP = 0.25;
/** Two crossings closer than this along a belt are the same crossing (mm). */
const SAME_CROSSING = 1;

/** Extra height of a belt along its length; read it with liftAt / slopeAt. */
export interface LiftProfile {
  /** Length of the belt's centre line (mm). */
  readonly len: number;
  /** The highest lift anywhere along the belt (0: the belt lies flat). */
  readonly max: number;
  /** Lift and slope at n + 1 even steps of len / n (empty when flat). */
  readonly lift: readonly number[];
  readonly slope: readonly number[];
}

/** A belt's centre line on one piece, from point `from` to point `to`. */
export interface BeltLine {
  readonly piece: Pick<BoardPiece, 'type' | 'coord' | 'rotation'>;
  readonly from: number;
  readonly to: number;
}

const flat = (len: number): LiftProfile => ({ len, max: 0, lift: [], slope: [] });

function sampled(p: LiftProfile, arr: readonly number[], s: number): number {
  if (p.max <= 0 || arr.length < 2) return 0;
  const n = arr.length - 1;
  const f = Math.min(Math.max(s / p.len, 0), 1) * n;
  const i = Math.min(n - 1, Math.floor(f));
  const k = f - i;
  return arr[i]! * (1 - k) + arr[i + 1]! * k;
}

/** Lift (mm above the normal belt height) at arc length `s` from the belt's `from` end. */
export function liftAt(p: LiftProfile, s: number): number { return sampled(p, p.lift, s); }
/** Rise per millimetre along the belt at arc length `s` (towards the `to` end). */
export function slopeAt(p: LiftProfile, s: number): number { return sampled(p, p.slope, s); }
/** Lift at fraction `u` (0..1) of the belt's length. */
export function liftAtFraction(p: LiftProfile, u: number): number { return liftAt(p, u * p.len); }
/** Slope at fraction `u` (0..1) of the belt's length. */
export function slopeAtFraction(p: LiftProfile, u: number): number { return slopeAt(p, u * p.len); }

/** The same profile read from the other end (a belt drawn from `to` to `from`). */
export function reversedLift(p: LiftProfile): LiftProfile {
  if (p.max <= 0) return p;
  return { len: p.len, max: p.max, lift: [...p.lift].reverse(), slope: [...p.slope].reverse().map(v => -v) };
}

/** The profile oriented for a belt drawn from `from` to `to`, given the profile of the stored belt. */
export function orientLift(p: LiftProfile, belt: Pick<Belt, 'fromPoint' | 'toPoint'>, from: number): LiftProfile {
  return from === belt.fromPoint ? p : reversedLift(p);
}

// ── Centre lines ───────────────────────────────────────────────────────────────────────────────

interface Line {
  readonly pts: readonly XZ[];
  /** Cumulative arc length at each point. */
  readonly len: readonly number[];
  readonly total: number;
}

function lineOf(b: BeltLine): Line {
  const s = sampleCurve(beltCurve(b.piece, b.from, b.to), LINE_SEGMENTS);
  return { pts: s.pts, len: s.len, total: s.len[s.len.length - 1]! };
}

/** Point and unit tangent at arc length s. */
function frameAt(l: Line, s: number): { p: XZ; t: XZ } {
  const target = Math.min(Math.max(s, 0), l.total);
  let i = 1;
  while (i < l.len.length - 1 && l.len[i]! < target) i++;
  const l0 = l.len[i - 1]!, l1 = l.len[i]!;
  const f = l1 > l0 ? (target - l0) / (l1 - l0) : 0;
  const a = l.pts[i - 1]!, b = l.pts[i]!;
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
  return { p: { x: a.x + dx * f, z: a.z + dz * f }, t: { x: dx / d, z: dz / d } };
}

const cross = (ax: number, az: number, bx: number, bz: number): number => ax * bz - az * bx;

/** Where two centre lines cross: arc length along each. */
function crossings(k: Line, j: Line): Array<{ sk: number; sj: number }> {
  const out: Array<{ sk: number; sj: number }> = [];
  for (let a = 1; a < k.pts.length; a++) {
    const p = k.pts[a - 1]!, p2 = k.pts[a]!;
    const rx = p2.x - p.x, rz = p2.z - p.z;
    const minX = Math.min(p.x, p2.x), maxX = Math.max(p.x, p2.x), minZ = Math.min(p.z, p2.z), maxZ = Math.max(p.z, p2.z);
    for (let b = 1; b < j.pts.length; b++) {
      const q = j.pts[b - 1]!, q2 = j.pts[b]!;
      if ((q.x < minX && q2.x < minX) || (q.x > maxX && q2.x > maxX) || (q.z < minZ && q2.z < minZ) || (q.z > maxZ && q2.z > maxZ)) continue;
      const sx = q2.x - q.x, sz = q2.z - q.z;
      const den = cross(rx, rz, sx, sz);
      if (Math.abs(den) < 1e-12) continue;
      const t = cross(q.x - p.x, q.z - p.z, sx, sz) / den;
      const u = cross(q.x - p.x, q.z - p.z, rx, rz) / den;
      if (t < 0 || t >= 1 || u < 0 || u >= 1) continue;
      const sk = k.len[a - 1]! + t * (k.len[a]! - k.len[a - 1]!);
      if (out.some(c => Math.abs(c.sk - sk) < SAME_CROSSING)) continue;
      out.push({ sk, sj: j.len[b - 1]! + u * (j.len[b]! - j.len[b - 1]!) });
    }
  }
  return out;
}

/**
 * How far either side of a crossing one belt's chain lies over the other's (mm along either belt):
 * two strips BELT_WIDTH wide crossing at angle a overlap for (w/2)(1 + |cos a|) / sin a either
 * side of the crossing; at most TOP_MAX_HALF (a shallow crossing would otherwise arch a long way).
 */
function overlapHalf(k: Line, sk: number, j: Line, sj: number): number {
  const tk = frameAt(k, sk).t, tj = frameAt(j, sj).t;
  const cos = Math.abs(tk.x * tj.x + tk.z * tj.z);
  const sin = Math.abs(cross(tk.x, tk.z, tj.x, tj.z));
  const half = (BELT_WIDTH / 2) * (1 + cos);
  return sin * TOP_MAX_HALF > half ? half / sin : TOP_MAX_HALF;
}

/** Distance from a point to a centre line. */
function distToLine(l: Line, p: XZ): number {
  let best = Infinity;
  for (let i = 1; i < l.pts.length; i++) {
    const a = l.pts[i - 1]!, b = l.pts[i]!;
    const dx = b.x - a.x, dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t)));
  }
  return best;
}

/** Does belt k's chain overlap belt j's all the way from arc length s0 to s1 of k? */
function overlapsBetween(k: Line, s0: number, s1: number, j: Line): boolean {
  for (let s = s0; s <= s1; s += 1) if (distToLine(j, frameAt(k, s).p) >= BELT_WIDTH) return false;
  return true;
}

interface Arch { readonly a: number; readonly b: number; readonly rl: number; readonly rr: number; readonly h: number }

/** Height (0..1) and slope (per mm) of one arch at s: flat top a..b, cosine ramps rl / rr either side. */
function archAt(x: Arch, s: number): { v: number; d: number } {
  if (s >= x.a && s <= x.b) return { v: 1, d: 0 };
  if (s < x.a && s > x.a - x.rl) {
    const u = (s - (x.a - x.rl)) / x.rl;
    return { v: (1 - Math.cos(Math.PI * u)) / 2, d: (Math.PI / 2) * Math.sin(Math.PI * u) / x.rl };
  }
  if (s > x.b && s < x.b + x.rr) {
    const u = (s - x.b) / x.rr;
    return { v: (1 + Math.cos(Math.PI * u)) / 2, d: -(Math.PI / 2) * Math.sin(Math.PI * u) / x.rr };
  }
  return { v: 0, d: 0 };
}

/**
 * The lift profiles of the belts on one piece, given in the order they were laid (the first lies
 * flat; each later one arches over every earlier one it crosses). Deterministic: the same belts in
 * the same order give the same profiles.
 */
export function liftProfiles(belts: readonly BeltLine[]): LiftProfile[] {
  const lines = belts.map(lineOf);
  const out: LiftProfile[] = [];
  lines.forEach((k, ki) => {
    // The flat tops: one over each crossing, as high as the belt below there plus one level.
    const tops: Array<{ a: number; b: number; h: number }> = [];
    for (let ji = 0; ji < ki; ji++) {
      const j = lines[ji]!, pj = out[ji]!;
      // How high the lower belt already is between two of its arc lengths.
      const below = (s0: number, s1: number): number => {
        let m = 0;
        if (pj.max > 0) for (let s = s0; s <= s1; s += FOOT_STEP) m = Math.max(m, liftAt(pj, s));
        return m;
      };
      const cs = crossings(k, j).sort((x, y) => x.sk - y.sk);
      cs.forEach((c, i) => {
        const half = overlapHalf(k, c.sk, j, c.sj) + TOP_MARGIN;
        tops.push({ a: c.sk - half, b: c.sk + half, h: below(c.sj - half, c.sj + half) + LIFT_LEVEL });
        // Two crossings of the same belts with the chains overlapping all the way between them
        // (two curves that meet twice): this belt lies over the other the whole way.
        const next = cs[i + 1];
        if (next && overlapsBetween(k, c.sk, next.sk, j)) {
          tops.push({ a: c.sk, b: next.sk, h: below(Math.min(c.sj, next.sj) - TOP_MARGIN, Math.max(c.sj, next.sj) + TOP_MARGIN) + LIFT_LEVEL });
        }
      });
    }
    if (tops.length === 0) { out.push(flat(k.total)); return; }
    // Two tops whose ramps would meet are one arch at the higher height (a chain does not dip
    // into a notch between two crossings close together).
    const ramp = (h: number): number => Math.max(RAMP_MIN, RAMP_PER_HEIGHT * h);
    tops.sort((x, y) => x.a - y.a);
    const merged = [tops[0]!];
    for (const t of tops.slice(1)) {
      const cur = merged[merged.length - 1]!;
      if (t.a - ramp(t.h) < cur.b + ramp(cur.h)) merged[merged.length - 1] = { a: cur.a, b: Math.max(cur.b, t.b), h: Math.max(cur.h, t.h) };
      else merged.push(t);
    }
    const arches: Arch[] = merged.map(t => {
      // A ramp running into a rigid end is made shorter (steeper); never the end lifted.
      let a = Math.max(t.a, LIFT_END + RAMP_SHORTEST);
      let b = Math.min(t.b, k.total - LIFT_END - RAMP_SHORTEST);
      if (b < a) { const m = (a + b) / 2; a = m; b = m; }
      const rl = Math.max(RAMP_SHORTEST, Math.min(ramp(t.h), a - LIFT_END));
      const rr = Math.max(RAMP_SHORTEST, Math.min(ramp(t.h), k.total - LIFT_END - b));
      return { a, b, rl, rr, h: t.h };
    });
    const n = Math.max(2, Math.ceil(k.total / PROFILE_STEP));
    const lift: number[] = [], slope: number[] = [];
    let max = 0;
    for (let i = 0; i <= n; i++) {
      const s = (i / n) * k.total;
      let v = 0, d = 0;
      for (const x of arches) {
        const r = archAt(x, s);
        if (r.v * x.h > v) { v = r.v * x.h; d = r.d * x.h; }
      }
      lift.push(v); slope.push(d);
      max = Math.max(max, v);
    }
    out.push(max > 0 ? { len: k.total, max, lift, slope } : flat(k.total));
  });
  return out;
}

// ── The belts of a game ────────────────────────────────────────────────────────────────────────

type Game = Pick<GameState, 'board' | 'belts'>;

const cache = new WeakMap<readonly Belt[], { board: readonly BoardPiece[]; lifts: ReadonlyMap<string, LiftProfile> }>();

/**
 * Every belt's lift profile (by belt id), along its stored fromPoint -> toPoint; worked out once
 * per state (the belts on one piece in the order they were laid). Use orientLift for a belt drawn
 * the other way round.
 */
export function beltLifts(game: Game): ReadonlyMap<string, LiftProfile> {
  const hit = cache.get(game.belts);
  if (hit && hit.board === game.board) return hit.lifts;
  const lifts = new Map<string, LiftProfile>();
  const byPiece = new Map<string, Belt[]>();
  for (const b of game.belts) {
    const list = byPiece.get(b.pieceId);
    if (list) list.push(b); else byPiece.set(b.pieceId, [b]);
  }
  for (const [pieceId, list] of byPiece) {
    const piece = game.board.find(p => p.id === pieceId);
    if (!piece) continue;
    const profiles = list.length > 1 ? liftProfiles(list.map(b => ({ piece, from: b.fromPoint, to: b.toPoint }))) : null;
    list.forEach((b, i) => lifts.set(b.id, profiles ? profiles[i]! : FLAT_ONE));
  }
  cache.set(game.belts, { board: game.board, lifts });
  return lifts;
}

/** A lone belt on its piece: flat (its length is not needed to read a flat profile). */
const FLAT_ONE: LiftProfile = flat(1);

/** The lift profile of one belt of `game` (flat when not found), along its stored fromPoint -> toPoint. */
export function beltLift(game: Game, beltId: string): LiftProfile {
  return beltLifts(game).get(beltId) ?? FLAT_ONE;
}

/**
 * Lift profiles for belts not laid yet (a planned route), each along its own from -> to: they are
 * the newest belts on their pieces, so they arch over the belts already there (and a later one of
 * them over an earlier one).
 */
export function plannedLifts(game: Game | null, segs: readonly { readonly pieceId: string; readonly from: number; readonly to: number }[]): LiftProfile[] {
  const out: LiftProfile[] = segs.map(() => FLAT_ONE);
  const pieces = new Set(segs.map(s => s.pieceId));
  for (const pieceId of pieces) {
    const piece = game?.board.find(p => p.id === pieceId);
    if (!piece) continue;
    const laid = (game?.belts ?? []).filter(b => b.pieceId === pieceId).map(b => ({ piece, from: b.fromPoint, to: b.toPoint }));
    const mine = segs.map((s, i) => ({ s, i })).filter(x => x.s.pieceId === pieceId);
    if (laid.length + mine.length < 2) continue;
    const profiles = liftProfiles([...laid, ...mine.map(x => ({ piece, from: x.s.from, to: x.s.to }))]);
    mine.forEach((x, k) => { out[x.i] = profiles[laid.length + k]!; });
  }
  return out;
}

/** Nearest point of a belt's centre line to (x, z): distance and arc length there. */
export function closestOnBelt(b: BeltLine, x: number, z: number): { d: number; s: number; len: number } {
  const l = lineOf(b);
  let best = Infinity, at = 0;
  for (let i = 1; i < l.pts.length; i++) {
    const a = l.pts[i - 1]!, c = l.pts[i]!;
    const dx = c.x - a.x, dz = c.z - a.z;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
    const d = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
    if (d < best) { best = d; at = l.len[i - 1]! + t * (l.len[i]! - l.len[i - 1]!); }
  }
  return { d: best, s: at, len: l.total };
}
