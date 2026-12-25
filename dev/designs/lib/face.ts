// Flat designs: painting a face, the chit-board tile that carries it, and the numeric seam check.

import * as THREE from 'three';
import { hexPath, outlinePoints } from './flat';
import { hashString, makeRng } from './noise';
import { pieceInfo } from './pieceInfo';
import { PIECE_KINDS, type FlatDesign, type PieceInfo, type PieceKind } from './types';

export const BLEED = 3;
/** Pixels per mm of the face textures on the table. */
export const FACE_PX = 14;
/** Radius of the cut corners. */
const ROUND = 1.6;

export const variantsOf = (d: { variants: Partial<Record<PieceKind, number>> }, k: PieceKind): number => Math.max(1, Math.floor(d.variants[k] ?? 1));
/** The random stream of a (kind, variant): the same every time. */
export const pieceRng = (kind: PieceKind, variant: number): (() => number) => makeRng(hashString(`${kind}#${variant}`));

/** The face with its bleed, on a canvas of `pxPerMm`. */
export function paintFace(d: FlatDesign, kind: PieceKind, variant: number, pxPerMm = FACE_PX): HTMLCanvasElement {
  const info = pieceInfo(kind), { hx, hz } = extent(info);
  const c = document.createElement('canvas');
  c.width = Math.round(hx * 2 * pxPerMm); c.height = Math.round(hz * 2 * pxPerMm);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.setTransform(pxPerMm, 0, 0, pxPerMm, c.width / 2, c.height / 2);
  hexPath(ctx, info, BLEED);
  ctx.clip();
  ctx.beginPath();
  ctx.save();
  d.draw(ctx, info, variant, pieceRng(kind, variant));
  ctx.restore();
  return c;
}

/** Half width and height of the picture of a face, bleed included. */
export function extent(info: PieceInfo): { hx: number; hz: number } {
  const p = outlinePoints(info, BLEED);
  return { hx: Math.max(...p.map(q => q.x)), hz: Math.max(...p.map(q => q.z)) };
}

/** The outline with rounded corners as points, for the tile's shape. */
function roundedOutline(info: PieceInfo): THREE.Vector2[] {
  const p = info.outline, n = p.length, out: THREE.Vector2[] = [];
  p.forEach((q, i) => {
    const a = p[(i + n - 1) % n]!, b = p[(i + 1) % n]!;
    const u = { x: (a.x - q.x), z: (a.z - q.z) }, v = { x: (b.x - q.x), z: (b.z - q.z) }, lu = Math.hypot(u.x, u.z), lv = Math.hypot(v.x, v.z);
    // Every corner turns by 60 degrees, so the arc begins r * tan(30) from it.
    const k = ROUND * Math.tan(Math.PI / 6), s = { x: q.x + (u.x / lu) * k, z: q.z + (u.z / lu) * k }, e = { x: q.x + (v.x / lv) * k, z: q.z + (v.z / lv) * k };
    for (let j = 0; j <= 5; j++) {
      const t = j / 5, w = 1 - t; // a quadratic is within 0.02 mm of the arc here
      out.push(new THREE.Vector2(w * w * s.x + 2 * w * t * q.x + t * t * e.x, w * w * s.z + 2 * w * t * q.z + t * t * e.z));
    }
  });
  return out;
}

const shapes = new Map<PieceKind, { top: THREE.BufferGeometry; side: THREE.BufferGeometry }>();
function tileShape(info: PieceInfo): { top: THREE.BufferGeometry; side: THREE.BufferGeometry } {
  let g = shapes.get(info.kind);
  if (g) return g;
  const pts = roundedOutline(info), { hx, hz } = extent(info), n = pts.length;
  const pos = pts.flatMap(p => [p.x, 3, p.y]), uv = pts.flatMap(p => [(p.x + hx) / (2 * hx), 1 - (p.y + hz) / (2 * hz)]);
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  top.setAttribute('normal', new THREE.Float32BufferAttribute(pts.flatMap(() => [0, 1, 0]), 3));
  top.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  // Triangles facing up: in x, z (z down) that is anticlockwise in x, -z.
  top.setIndex(THREE.ShapeUtils.triangulateShape(pts, []).flatMap(([a, b, c]) => {
    const A = pts[a!]!, B = pts[b!]!, C = pts[c!]!;
    return (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) < 0 ? [a!, b!, c!] : [a!, c!, b!];
  }));
  const sp: number[] = [], sn: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i]!, b = pts[(i + 1) % n]!, l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l < 1e-6) continue;
    const nx = (b.y - a.y) / l, nz = -(b.x - a.x) / l;
    for (const [p, y] of [[a, 0], [a, 3], [b, 3], [a, 0], [b, 3], [b, 0]] as const) { sp.push(p.x, y, p.y); sn.push(nx, 0, nz); }
  }
  const side = new THREE.BufferGeometry();
  side.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  side.setAttribute('normal', new THREE.Float32BufferAttribute(sn, 3));
  g = { top, side };
  shapes.set(info.kind, g);
  return g;
}

/** The chit-board tile with this face. */
export function flatTile(d: FlatDesign, kind: PieceKind, variant: number, anisotropy: number): THREE.Group {
  const info = pieceInfo(kind), face = paintFace(d, kind, variant);
  // The cut: the print darkens a little right at the edge.
  const ctx = face.getContext('2d')!, cut = d.look?.cutLine ?? 0.35;
  hexPath(ctx, info, 0, ROUND);
  ctx.strokeStyle = `rgba(20,16,14,${cut})`; ctx.lineWidth = 0.5;
  ctx.stroke();
  const map = new THREE.CanvasTexture(face);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  const g = new THREE.Group(), s = tileShape(info);
  g.add(new THREE.Mesh(s.top, new THREE.MeshStandardMaterial({ map, roughness: d.look?.faceRoughness ?? 0.62, metalness: 0 })));
  g.add(new THREE.Mesh(s.side, new THREE.MeshStandardMaterial({ color: d.look?.core ?? '#cfc8ba', roughness: 0.95, side: THREE.DoubleSide })));
  return g;
}

// ── The seam check ──────────────────────────────────────────────────────────────────────────────

export interface SeamResult {
  readonly piece: string;
  /** Colour difference (0-255 per channel, root mean square of the three) between this piece's edges and the design's average edge: mean and worst place. */
  readonly mean: number; readonly worst: number;
  /** The same without the 6 mm round inputs, outputs and mine exits. */
  readonly groundMean: number; readonly groundWorst: number;
  /** How far the edges are from their own mirror image (ground only, mean). */
  readonly mirror: number;
  /** Where the worst ground place is: edge number, mm from the edge's middle. */
  readonly at: string;
}

const N = 180, INSET = 0.4, HALF = 17.6;

/** Samples every edge of every kind and variant 0.4 mm in, and compares it with the average edge (mirrored). */
export function seamCheck(d: FlatDesign): SeamResult[] {
  const rows: { piece: string; edges: { rgb: Float32Array; ground: Uint8Array }[] }[] = [];
  for (const kind of PIECE_KINDS) for (let v = 0; v < variantsOf(d, kind); v++) {
    const info = pieceInfo(kind), px = 10, c = paintFace(d, kind, v, px), { hx, hz } = extent(info);
    const img = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    const edges = info.edges.map((e, ei) => {
      const rgb = new Float32Array(N * 3), ground = new Uint8Array(N), mx = (e.a.x + e.b.x) / 2 - e.nx * INSET, mz = (e.a.z + e.b.z) / 2 - e.nz * INSET;
      for (let i = 0; i < N; i++) {
        const u = -HALF + (2 * HALF * i) / (N - 1), x = mx - e.nz * u, z = mz + e.nx * u;
        const cx = Math.round((x + hx) * px), cz = Math.round((z + hz) * px);
        let r = 0, g = 0, b = 0;
        for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const q = ((cz + j) * c.width + cx + k) * 4; r += img.data[q]!; g += img.data[q + 1]!; b += img.data[q + 2]!; }
        rgb.set([r / 9, g / 9, b / 9], i * 3);
        ground[i] = info.ports.some(p => p.edge === ei && p.role !== 'belt' && p.role !== 'disabled' && Math.hypot(p.x - x, p.z - z) < 6) ? 0 : 1;
      }
      return { rgb, ground };
    });
    rows.push({ piece: variantsOf(d, kind) > 1 ? `${kind} ${v + 1}` : kind, edges });
  }
  // The average edge and its mirror image, from the ground of every piece.
  const sum = new Float64Array(N * 3), count = new Float64Array(N);
  for (const r of rows) for (const e of r.edges) for (let i = 0; i < N; i++) if (e.ground[i]) for (const j of [i, N - 1 - i]) { count[j]!++; for (let k = 0; k < 3; k++) sum[j * 3 + k]! += e.rgb[i * 3 + k]!; }
  const ref = sum.map((s, i) => s / Math.max(1, count[Math.floor(i / 3)]!));
  const diff = (a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number): number => Math.sqrt([0, 1, 2].reduce((s, k) => s + (a[i * 3 + k]! - b[j * 3 + k]!) ** 2, 0) / 3);
  const round = (v: number): number => Math.round(v * 10) / 10;
  return rows.map(r => {
    let all = 0, n = 0, worst = 0, ga = 0, gn = 0, gw = 0, mir = 0, mn = 0, at = '';
    r.edges.forEach((e, ei) => {
      for (let i = 0; i < N; i++) {
        const v = diff(e.rgb, i, ref, i);
        all += v; n++; worst = Math.max(worst, v);
        if (!e.ground[i]) continue;
        ga += v; gn++;
        if (e.ground[N - 1 - i]) { mir += diff(e.rgb, i, e.rgb, N - 1 - i); mn++; }
        if (v > gw) { gw = v; at = `edge ${ei}, ${round(-HALF + (2 * HALF * i) / (N - 1))} mm`; }
      }
    });
    return { piece: r.piece, mean: round(all / n), worst: round(worst), groundMean: round(ga / Math.max(1, gn)), groundWorst: round(gw), mirror: round(mir / Math.max(1, mn)), at };
  });
}
