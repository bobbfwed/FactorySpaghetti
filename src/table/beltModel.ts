// The belt model (public/models/belt.glb) bent along each belt's curve and arched over the belts it
// crosses: one merged geometry for any number of belts.

import * as THREE from 'three';
import type { BoardPiece, GameState, PlayerId } from '../engine/state';
import { arrowEnds, beltHeadMap } from './beltArrows';
import { beltLifts, liftAt, orientLift, slopeAt, type LiftProfile } from './beltLift';
import { BELT_SPILL, BELT_TUCK, POINT_INSET, TILE_TOP, beltCurve, curveFrameAt, pointNormal, pointWorld, sampleCurve } from './layout';

/**
 * What the belt model looks like along its length (model space: length along Z, +Y up as printed).
 * The chain is a flat strip (y 0 .. chainTop) with a D-shaped peg standing up from each end
 * (chainTop .. pegTop): the pegs that clip into the tile holes. Measured from the geometry itself.
 */
export interface BeltShape {
  readonly zMin: number;
  readonly zMax: number;
  readonly chainTop: number;
  readonly pegTop: number;
  /** Peg centre and half-length along Z, at the zMin end and at the zMax end. */
  readonly pegs: readonly [{ readonly c: number; readonly half: number }, { readonly c: number; readonly half: number }];
}

const shapeCache = new WeakMap<THREE.BufferGeometry, BeltShape>();

export function beltShape(g: THREE.BufferGeometry): BeltShape {
  const hit = shapeCache.get(g);
  if (hit) return hit;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  let zMin = Infinity, zMax = -Infinity, yMax = -Infinity;
  for (let i = 0; i < pos.count; i++) { zMin = Math.min(zMin, pos.getZ(i)); zMax = Math.max(zMax, pos.getZ(i)); yMax = Math.max(yMax, pos.getY(i)); }
  const mid = (zMin + zMax) / 2, len = zMax - zMin;
  let chainTop = 0;
  for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getZ(i) - mid) < len * 0.3) chainTop = Math.max(chainTop, pos.getY(i));
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < chainTop + 0.2) continue;
    const z = pos.getZ(i), e = z < mid ? 0 : 1;
    lo[e] = Math.min(lo[e]!, z); hi[e] = Math.max(hi[e]!, z);
  }
  const peg = (e: 0 | 1): { c: number; half: number } => Number.isFinite(lo[e]!)
    ? { c: (lo[e]! + hi[e]!) / 2, half: (hi[e]! - lo[e]!) / 2 }
    : { c: e === 0 ? zMin + 5.1 : zMax - 5.1, half: 2.3 }; // no pegs: where the print has them
  const shape: BeltShape = { zMin, zMax, chainTop: chainTop > 0 ? chainTop : yMax, pegTop: yMax, pegs: [peg(0), peg(1)] };
  shapeCache.set(g, shape);
  return shape;
}

/**
 * One belt to draw: on `piece`, between connection points `from` and `to`, in `color`.
 * The model's chain links are chevrons whose tips point at its zMin end (read from belt.glb, see
 * belts.test.ts), and bendBeltItems lays the zMin end at `from`: so `from` is where the arrow
 * points, the belt's head (use arrowEnds).
 */
export interface BeltItem {
  readonly piece: Pick<BoardPiece, 'type' | 'coord' | 'rotation'>;
  readonly from: number;
  readonly to: number;
  readonly color: THREE.Color;
  /** How the belt arches over earlier belts it crosses, read from `from` to `to` (beltLift.ts); none: flat. */
  readonly lift?: LiftProfile;
}

/** Deform the belt model (length along Z) along every belt's curve; one merged geometry. */
export function bendBelts(
  base: THREE.BufferGeometry,
  game: Pick<GameState, 'belts' | 'board'>,
  colorOf: (owner: PlayerId) => THREE.Color,
  /** The belts to draw (default all); which way each points is decided by the whole of `game`. */
  draw: Pick<GameState, 'belts'>['belts'] = game.belts,
  heads: ReadonlyMap<string, number> = beltHeadMap(game),
  // Arches come from all of `game` (laying order), so a belt drawn alone is arched as on the board.
  lifts: ReadonlyMap<string, LiftProfile> = beltLifts(game),
): THREE.BufferGeometry {
  const items: BeltItem[] = [];
  for (const b of draw) {
    const piece = game.board.find(p => p.id === b.pieceId);
    if (!piece) continue;
    const ends = arrowEnds(b, heads.get(b.id));
    const lift = lifts.get(b.id);
    items.push({ piece, ...ends, color: colorOf(b.ownerId), ...(lift && lift.max > 0 ? { lift: orientLift(lift, b, ends.from) } : {}) });
  }
  return bendBeltItems(base, items);
}

/**
 * Lay the belt model on a tile as the printed belt lies: turned over so its pegs point down into
 * the two holes and the chain face is up. Each end (the peg and the tab past it) stays rigid, its
 * peg centred on the hole and pointing straight out across the edge; the tab reaches BELT_SPILL mm
 * past the edge and dips a little there, so two belts meeting at a shared edge overlap without
 * flicker. Only the chain between the pegs bends (and stretches) along the curve.
 */
export function bendBeltItems(base: THREE.BufferGeometry, items: readonly BeltItem[]): THREE.BufferGeometry {
  const pos = base.getAttribute('position') as THREE.BufferAttribute;
  const nor = base.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const idx = base.getIndex();
  const vCount = pos.count;
  const indices = idx ? Array.from(idx.array as ArrayLike<number>) : Array.from({ length: vCount }, (_, i) => i);
  const shape = beltShape(base);
  const [pa, pb] = shape.pegs;
  // Rigid length on each side of a peg centre, towards the middle of the belt.
  const rigid = Math.max(pa.half, pb.half) + 0.6;
  // The outer tabs are stretched so their tips land BELT_SPILL past the edge.
  const reach = POINT_INSET + BELT_SPILL;
  const kA = (reach - pa.half) / Math.max(0.1, pa.c - pa.half - shape.zMin);
  const kB = (reach - pb.half) / Math.max(0.1, shape.zMax - (pb.c + pb.half));
  const pegScale = TILE_TOP / Math.max(0.1, shape.pegTop - shape.chainTop);
  const P = new Float32Array(items.length * vCount * 3);
  const N = new Float32Array(items.length * vCount * 3);
  const C = new Float32Array(items.length * vCount * 3);
  const I = new Uint32Array(items.length * indices.length);
  items.forEach((b, k) => {
    const h0 = pointWorld(b.piece, b.from), h1 = pointWorld(b.piece, b.to);
    const n0 = pointNormal(b.piece, b.from), n1 = pointNormal(b.piece, b.to);
    const h = Math.min(rigid, Math.hypot(h1.x - h0.x, h1.z - h0.z) * 0.3);
    const sample = sampleCurve(beltCurve(b.piece, b.from, b.to, h), 48);
    const zA = pa.c + h, zB = pb.c - h;
    const col = b.color;
    const o = k * vCount;
    // An arch over earlier belts (beltLift.ts): its profile runs along the hole-to-hole centre line;
    // the drawn line is the rigid end (h), the curve, the other rigid end, mapped onto it in proportion.
    const lift = b.lift && b.lift.max > 0 ? b.lift : null;
    const curveLen = sample.len[sample.len.length - 1]!;
    const toProfile = lift ? lift.len / (2 * h + curveLen) : 0;
    for (let i = 0; i < vCount; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      // Centre line point (cx, cz) and unit direction of model +Z there (tx, tz).
      let cx: number, cz: number, tx: number, tz: number, past = 0;
      // Lift above the tile and the pitch of the chain's cross-section there (cos, sin).
      let up = 0, cos = 1, sin = 0;
      if (z <= zA || z >= zB) {
        const atA = z <= zA;
        const peg = atA ? pa : pb;
        // Outward distance from the peg centre (the hole centre), the outer tab stretched.
        let e = atA ? peg.c - z : z - peg.c;
        if (e > peg.half) e = peg.half + (e - peg.half) * (atA ? kA : kB);
        const hc = atA ? h0 : h1, n = atA ? n0 : n1;
        cx = hc.x + n.x * e; cz = hc.z + n.z * e;
        // Model +Z runs inwards at the zMin end and outwards at the zMax end.
        tx = atA ? -n.x : n.x; tz = atA ? -n.z : n.z;
        past = e - POINT_INSET;
      } else {
        const u = (z - zA) / (zB - zA);
        const f = curveFrameAt(sample, u);
        cx = f.p.x; cz = f.p.z; tx = f.t.x; tz = f.t.z;
        if (lift) {
          const s = (h + Math.min(Math.max(u, 0), 1) * curveLen) * toProfile;
          up = liftAt(lift, s);
          const m = slopeAt(lift, s) * toProfile;
          cos = 1 / Math.sqrt(1 + m * m); sin = m * cos;
        }
      }
      // Turned over about the length axis (a rotation, not a mirror): model X -> -lateral,
      // model Y -> down. Lateral is (t.z, -t.x).
      const lx = tz, lz = -tx;
      const j = (o + i) * 3;
      // Chain on the tile top (raised by `up` and tilted up or down the arch about its bottom, so
      // links follow the ramp instead of shearing); pegs squeezed into the tile's thickness.
      const v = y <= shape.chainTop ? shape.chainTop - y : 0;
      P[j] = cx - lx * x - tx * v * sin;
      P[j + 2] = cz - lz * x - tz * v * sin;
      let wy = y <= shape.chainTop ? TILE_TOP + up + v * cos : TILE_TOP - (y - shape.chainTop) * pegScale + 0.02;
      if (past > 0) wy -= BELT_TUCK * Math.min(1, past / BELT_SPILL);
      P[j + 1] = wy;
      if (nor) {
        const nx = -nor.getX(i), ny = -nor.getY(i), nz = nor.getZ(i);
        // Along the belt and up, tilted by the arch's pitch.
        const na = nz * cos - ny * sin, nu = nz * sin + ny * cos;
        N[j] = lx * nx + tx * na;
        N[j + 1] = nu;
        N[j + 2] = lz * nx + tz * na;
      }
      C[j] = col.r; C[j + 1] = col.g; C[j + 2] = col.b;
    }
    for (let i = 0; i < indices.length; i++) I[k * indices.length + i] = indices[i]! + o;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.setIndex(new THREE.BufferAttribute(I, 1));
  if (!nor) g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

