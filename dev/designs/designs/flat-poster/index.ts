// "Homeland Propaganda": the recruitment poster for the brave pioneers of asteroid A535b88R.
// Seven flat inks, no outlines, no gradients: cream paper, two sands, rust, teal-black, a teal
// half-tone and mustard. Bands of strata run from tile to tile through the middle of every edge;
// every building is a hub they run into, drawn as an emblem with faceted roofs. A print grain lies
// over everything.

import { bolt, icon, plus, polyline, stackedSquares } from '../../lib/flat';
import { edgeFrame, portDistance } from '../../lib/noise';
import type { FlatDesign, Material, P2, PieceInfo, Port } from '../../lib/types';
import { GREEN, TAU, UPGRADE_BLUE, atPort, between, edgeMid, isBuilding, isMine, layout, lineLength, printGrain, stubPath, trackPath, walk } from '../_shared-A/common';

type Ctx = CanvasRenderingContext2D;

const K = {
  cream: '#f0e3c2', sand: '#e3cfa0', sandDeep: '#d2b77f', rust: '#aa462b', rustDark: '#86341f', ink: '#15303a', inkMid: '#2b5661', sage: '#86a39c',
  mustard: '#cf9c2e', mustardDark: '#ab7c1f', bolt: '#f6c61c', paper: '#fbf2d9',
} as const;
const APO = 34.4245;

const disc = (ctx: Ctx, x: number, z: number, r: number, fill: string): void => { ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); ctx.fillStyle = fill; ctx.fill(); };
const ring = (ctx: Ctx, x: number, z: number, r: number, w: number, stroke: string): void => { ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); ctx.strokeStyle = stroke; ctx.lineWidth = w; ctx.stroke(); };
function poly(ctx: Ctx, pts: readonly (readonly [number, number])[], fill: string): void {
  ctx.beginPath(); pts.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}

// ── Strata bands ─────────────────────────────────────────────────────────────────────────────────

/** The line of a band between the middles of edges i and j of the hexagon round `c` (edges counted clockwise from the right-hand one). */
function bandLine(c: P2, i: number, j: number): P2[] {
  const n = (k: number): P2 => { const a = (k * Math.PI) / 3; return { x: Math.cos(a), z: Math.sin(a) }; };
  const d = (j - i + 6) % 6, pts: P2[] = [];
  if (d === 3) { const a = n(i); return [{ x: c.x + a.x * (APO + 4), z: c.z + a.z * (APO + 4) }, { x: c.x - a.x * (APO + 4), z: c.z - a.z * (APO + 4) }]; }
  if (d > 3) return bandLine(c, j, i);
  // d = 1: round the corner between the two edges; d = 2: a wide arc round the point where their lines meet.
  const a0 = (i * Math.PI) / 3, mid = a0 + (d * Math.PI) / 6, R = d === 1 ? APO / Math.cos(Math.PI / 6) : APO * 2, r = d === 1 ? APO * Math.tan(Math.PI / 6) : APO * Math.sqrt(3);
  const o = { x: c.x + Math.cos(mid) * R, z: c.z + Math.sin(mid) * R };
  const from = Math.atan2(c.z + n(i).z * APO - o.z, c.x + n(i).x * APO - o.x);
  let sweep = Math.atan2(c.z + n(j).z * APO - o.z, c.x + n(j).x * APO - o.x) - from;
  while (sweep > Math.PI) sweep -= TAU; while (sweep < -Math.PI) sweep += TAU;
  const ext = 4.2 / r / Math.abs(sweep);
  for (let k = 0; k <= 40; k++) { const t = -ext + ((1 + 2 * ext) * k) / 40, a = from + sweep * t; pts.push({ x: o.x + Math.cos(a) * r, z: o.z + Math.sin(a) * r }); }
  return pts;
}

function band(ctx: Ctx, pts: readonly P2[]): void {
  ctx.save();
  ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
  polyline(ctx, pts); ctx.strokeStyle = K.sand; ctx.lineWidth = 7.2; ctx.stroke();
  polyline(ctx, pts); ctx.strokeStyle = K.sandDeep; ctx.lineWidth = 1.5; ctx.stroke();
  for (const s of [-2.55, 2.55]) {
    polyline(ctx, pts.map((q, k) => {
      const a = pts[Math.max(0, k - 1)]!, b = pts[Math.min(pts.length - 1, k + 1)]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { x: q.x - ((b.z - a.z) / l) * s, z: q.z + ((b.x - a.x) / l) * s };
    }));
    ctx.strokeStyle = K.cream; ctx.lineWidth = 0.55; ctx.stroke();
  }
  ctx.restore();
}

// ── Emblem parts ─────────────────────────────────────────────────────────────────────────────────

/** A five-point star. */
function star5(ctx: Ctx, x: number, z: number, r: number, fill: string, turn = 0): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = turn - Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.42 : r; ctx.lineTo(x + Math.cos(a) * q, z + Math.sin(a) * q); }
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}

/** A four-point star with faceted arms, like a compass rose: `R` to the tips, `w` the half width at the waist. */
function star4(ctx: Ctx, R: number, Rz: number, w: number, light: string, dark: string): void {
  const tips: [number, number][] = [[R, 0], [0, Rz], [-R, 0], [0, -Rz]];
  tips.forEach(([x, z], i) => {
    const a: [number, number] = i % 2 === 0 ? [Math.sign(x) * w, -w] : [w, Math.sign(z) * w], b: [number, number] = i % 2 === 0 ? [Math.sign(x) * w, w] : [-w, Math.sign(z) * w];
    poly(ctx, [[0, 0], a, [x, z]], i < 2 ? dark : light);
    poly(ctx, [[0, 0], b, [x, z]], i === 0 || i === 3 ? light : dark);
  });
}

/** A chimney seen from above, with its long shadow and a trail of smoke. */
function chimney(ctx: Ctx, p: PieceInfo, x: number, z: number, r: number): void {
  let len = 6.5;
  while (len > 0 && edgeFrame(p, x + len * 0.707, z + len * 0.707).d < r + 3.4) len -= 0.5;
  if (len > 1.5) {
    ctx.save();
    ctx.lineCap = 'round'; ctx.strokeStyle = K.sandDeep; ctx.lineWidth = r * 2;
    ctx.beginPath(); ctx.moveTo(x, z); ctx.lineTo(x + len * 0.707, z + len * 0.707); ctx.stroke();
    ctx.restore();
  }
  // The smoke drifts round the building, so it never reaches the edge.
  const a = Math.atan2(z, x) - 1.9, puffs: [number, number, number][] = [];
  for (let i = 0; i < 3; i++) { const d = 2.4 + 3.5 * i, q: [number, number, number] = [x + Math.cos(a) * d, z + Math.sin(a) * d, r * (0.72 + 0.32 * i)]; if (edgeFrame(p, q[0], q[1]).d > q[2] + 3) puffs.push(q); }
  for (const [px, pz, pr] of puffs) disc(ctx, px, pz, pr, K.sage);
  for (const [px, pz, pr] of puffs) disc(ctx, px - pr * 0.22, pz - pr * 0.22, pr * 0.66, K.paper);
  disc(ctx, x, z, r, K.ink); disc(ctx, x, z, r * 0.72, K.rust); disc(ctx, x, z, r * 0.4, K.ink);
}

/** A stylised crater: a ring of thrown-out ground, a shadow crescent inside. */
function crater(ctx: Ctx, x: number, z: number, r: number): void {
  disc(ctx, x, z, r * 1.32, K.sand);
  disc(ctx, x, z, r, K.sandDeep);
  ctx.save();
  ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); ctx.clip();
  disc(ctx, x + r * 0.34, z + r * 0.34, r, K.sage);
  disc(ctx, x + r * 0.62, z + r * 0.62, r * 0.92, K.inkMid);
  ctx.restore();
}

/** A facet boulder with its long shadow. */
function boulder(ctx: Ctx, x: number, z: number, r: number, turn: number): void {
  const pt = (a: number, k = 1): [number, number] => [x + Math.cos(turn + a) * r * k, z + Math.sin(turn + a) * r * k];
  poly(ctx, [pt(0.4), pt(2.2), [x + r * 2.3, z + r * 2.6], [x + r * 3.1, z + r * 2.2]], K.sandDeep);
  poly(ctx, [pt(0), pt(1.3, 0.9), pt(2.5), pt(3.7, 0.85), pt(5, 0.95)], K.rust);
  poly(ctx, [pt(0), pt(1.3, 0.9), [x, z], pt(5, 0.95)], K.rustDark);
  poly(ctx, [pt(2.5), pt(3.7, 0.85), [x, z]], K.paper);
}

/** A flag planted for the homeland. */
function flag(ctx: Ctx, x: number, z: number): void {
  poly(ctx, [[x, z], [x + 9.5, z + 8.2], [x + 10.4, z + 7.3], [x + 0.7, z - 0.5]], K.sandDeep);
  poly(ctx, [[x + 5.2, z + 4.2], [x + 11, z + 4.4], [x + 9, z + 7.4]], K.sandDeep);
  poly(ctx, [[x, z], [x + 7.6, z - 2.2], [x + 5.4, z - 5.2], [x, z - 6.6]], K.rust);
  poly(ctx, [[x, z - 3.4], [x + 6.5, z - 3.8], [x + 5.4, z - 5.2], [x, z - 6.6]], K.rustDark);
  star5(ctx, x + 2.6, z - 3.6, 1.5, K.paper);
  disc(ctx, x, z, 0.8, K.ink);
}

function chevrons(ctx: Ctx, pts: readonly P2[], dir: 1 | -1, colour: string, step = 5, start = 3.6, size = 1): void {
  ctx.save();
  ctx.strokeStyle = colour; ctx.lineWidth = 1.15 * size; ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
  for (const q of walk(pts, step, start)) {
    if (q.s > lineLength(pts) - 1.5) continue;
    ctx.save(); ctx.translate(q.x, q.z); ctx.rotate(Math.atan2(q.tz * dir, q.tx * dir));
    ctx.beginPath(); ctx.moveTo(-1.3 * size, -2.1 * size); ctx.lineTo(0.9 * size, 0); ctx.lineTo(-1.3 * size, 2.1 * size); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/** An input or the output: a solid bar from the edge into the building, arrows of paper on it. */
function stub(ctx: Ctx, pts: readonly P2[], dir: 1 | -1, optional = false): void {
  ctx.save();
  ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
  polyline(ctx, pts); ctx.strokeStyle = K.ink; ctx.lineWidth = 6.6; ctx.stroke();
  // An input that may stay empty is drawn hollow.
  if (optional) { polyline(ctx, pts); ctx.strokeStyle = K.cream; ctx.lineWidth = 4.4; ctx.stroke(); }
  ctx.restore();
  chevrons(ctx, pts, dir, optional ? K.ink : K.cream, 5, 5.4, optional ? 0.8 : 1);
}

/** The belt socket: an eyelet in the ground, a short bar to the edge. */
function socket(ctx: Ctx, q: Port): void {
  atPort(ctx, q, () => {
    // A printer's register mark where a belt's end goes, and a short bar that joins it to the neighbour's.
    ctx.fillStyle = K.sand; ctx.fillRect(-4, -1.7, 6.4, 3.4);
    disc(ctx, 4.65, 0, 3.05, K.sand);
    ctx.strokeStyle = K.inkMid; ctx.lineWidth = 0.42; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.arc(4.65, 0, 1.75, 0, TAU);
    ctx.moveTo(4.65 - 3.5, 0); ctx.lineTo(4.65 + 3.5, 0); ctx.moveTo(4.65, -3.5); ctx.lineTo(4.65, 3.5);
    ctx.stroke();
  });
}

function roundel(ctx: Ctx, x: number, z: number, r: number, edge: string, w: number): void {
  disc(ctx, x, z, r, edge); disc(ctx, x, z, r - w, K.paper);
}
function symbol(ctx: Ctx, m: Material, x: number, z: number, size: number): void {
  icon(ctx, m, x, z, size, { fill: GREEN[m], stroke: K.ink, width: Math.max(0.3, size * 0.045) });
}

/** The module plaque: calm teal-black with one keyline. */
function plaque(ctx: Ctx): void {
  ctx.fillStyle = K.ink; ctx.fillRect(-15, -13, 30, 26);
  ctx.strokeStyle = K.inkMid; ctx.lineWidth = 0.5; ctx.strokeRect(-13.6, -11.6, 27.2, 23.2);
}

/** A gear: `n` teeth between radius `r0` and `r1`. */
function gear(ctx: Ctx, r0: number, r1: number, n: number, fill: string, turn = 0): void {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * TAU, s = TAU / n;
    for (const [da, r] of [[-0.3, r0], [-0.2, r1], [0.2, r1], [0.3, r0]] as const) ctx.lineTo(Math.cos(a + da * s) * r, Math.sin(a + da * s) * r);
  }
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}

/** A bolt of lightning as a ray: a zigzag from radius r0 to r1 in direction a. */
function zigzag(ctx: Ctx, a: number, r0: number, r1: number, w: number, fill: string): void {
  ctx.save(); ctx.rotate(a);
  poly(ctx, [[r0, -w], [r1, 0], [r0, w]], fill);
  ctx.restore();
}

function orderStar(ctx: Ctx, variant: number): void {
  const v = variant === 0;
  disc(ctx, 3.4, 3.4, 22.6, K.sandDeep);
  // Rays of glory between the strata bands.
  for (let i = 0; i < 48; i++) {
    if (i % 8 === 0) continue;
    const a = (i / 48) * TAU, long = i % 2 === 1, r1 = long ? 29.6 : 26.4;
    ctx.save(); ctx.rotate(a); poly(ctx, [[20, -0.75], [r1, 0], [20, 0.75]], long ? K.rust : K.mustard); ctx.restore();
  }
  // The short arms on the diagonals, then the long arms: the four-point star of the Tesseract.
  for (const [sx, sz] of [[1, -1], [1, 1], [-1, 1], [-1, -1]] as const) {
    const a = Math.atan2(sz * 17.4, sx * 20), tip: [number, number] = [Math.cos(a) * 27.2, Math.sin(a) * 27.2], w = v ? 6.2 : 7.4;
    const l: [number, number] = [Math.cos(a - Math.PI / 2) * w, Math.sin(a - Math.PI / 2) * w], r: [number, number] = [-l[0], -l[1]];
    poly(ctx, [[0, 0], l, tip], sx * sz > 0 ? K.rust : K.rustDark);
    poly(ctx, [[0, 0], r, tip], sx * sz > 0 ? K.rustDark : K.rust);
  }
  star4(ctx, 31.2, 28.4, v ? 10 : 11.5, K.inkMid, K.ink);
  ring(ctx, 0, 0, 20.6, 1.9, K.mustard);
  ctx.save(); ctx.beginPath(); ctx.moveTo(-40, 40); ctx.lineTo(40, -40); ctx.lineTo(40, 40); ctx.closePath(); ctx.clip(); ring(ctx, 0, 0, 20.6, 1.9, K.mustardDark); ctx.restore();
  if (!v) { ctx.save(); ctx.setLineDash([0.9, 1.9]); ring(ctx, 0, 0, 23.2, 0.9, K.ink); ctx.restore(); } else ring(ctx, 0, 0, 23.2, 0.5, K.ink);
  ctx.fillStyle = K.mustard; ctx.fillRect(-16.5, -14.5, 33, 29);
  ctx.fillStyle = K.rust; ctx.fillRect(-15.7, -13.7, 31.4, 27.4);
}

// ── The pieces ───────────────────────────────────────────────────────────────────────────────────

function building(ctx: Ctx, p: PieceInfo, variant: number): void {
  const L = layout(p), k = p.kind;
  for (const q of p.ports) if (q.role === 'belt') socket(ctx, q);
  for (const s of p.stubs) stub(ctx, stubPath(p, s, 3.5, 2), s.kind === 'input' ? 1 : -1, k === 'powerPlant');

  if (k === 'plateFact') {
    // One hall under a hipped roof.
    const hx = 19.2, hz = 16.6, v = variant === 0;
    chimney(ctx, p, v ? -11.4 : 12, v ? -21.2 : -21.6, 2.5);
    poly(ctx, [[-hx + 1.5, hz + 1.5], [hx + 1.5, hz + 1.5], [hx + 1.5, -hz + 1.5], [hx + 7, -hz + 7], [hx + 7, hz + 7], [-hx + 7, hz + 7]], K.sandDeep);
    poly(ctx, [[-hx, -hz], [hx, -hz], [15, -13], [-15, -13]], K.rust);
    poly(ctx, [[-hx, -hz], [-15, -13], [-15, 13], [-hx, hz]], K.rust);
    poly(ctx, [[hx, -hz], [hx, hz], [15, 13], [15, -13]], K.rustDark);
    poly(ctx, [[-hx, hz], [hx, hz], [15, 13], [-15, 13]], K.rustDark);
    if (!v) for (const x of [-9, 0, 9]) { ctx.fillStyle = K.paper; ctx.fillRect(x - 1.6, -hz + 0.9, 3.2, 1.5); ctx.fillRect(x - 1.6, hz - 2.4, 3.2, 1.5); }
  } else if (k === 'sphereFact') {
    // A round hall: one ring, lit on one half.
    const R = 21.6, v = variant === 0;
    chimney(ctx, p, 14.2, -21.4, 2.3); chimney(ctx, p, v ? 19 : -15, v ? 18.6 : 21, 2.6);
    disc(ctx, 3.6, 3.6, R, K.sandDeep);
    disc(ctx, 0, 0, R, K.rust);
    ctx.save(); ctx.beginPath(); ctx.moveTo(-40, 40); ctx.lineTo(40, -40); ctx.lineTo(40, 40); ctx.closePath(); ctx.clip(); disc(ctx, 0, 0, R, K.rustDark); ctx.restore();
    ring(ctx, 0, 0, R - 1.5, 0.6, K.paper);
    if (!v) { ctx.save(); ctx.setLineDash([1.2, 2.3]); ring(ctx, 0, 0, R - 3.4, 1.1, K.mustard); ctx.restore(); }
  } else if (k === 'tesseractFact') {
    // An order of merit: the four-point star of the Tesseract, short arms between, rays of glory, a ring.
    orderStar(ctx, variant);
  } else {
    // Power Plant: a gear with lightning for rays.
    for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; if (i % 4 === 0 || i === 11 || i === 13) continue; zigzag(ctx, a, 21, i % 2 ? (variant === 0 ? 29.5 : 27) : 26, i % 2 ? 1.5 : 1.1, i % 2 ? K.mustard : K.rust); }
    disc(ctx, 3.2, 3.2, 21, K.sandDeep);
    gear(ctx, 18.2, 22, variant === 0 ? 12 : 16, K.mustard, 0.13);
    ctx.save(); ctx.beginPath(); ctx.moveTo(-40, 40); ctx.lineTo(40, -40); ctx.lineTo(40, 40); ctx.closePath(); ctx.clip(); gear(ctx, 18.2, 22, variant === 0 ? 12 : 16, K.mustardDark, 0.13); ctx.restore();
    disc(ctx, 0, 0, 18.6, K.inkMid);
    ring(ctx, 0, 0, 17.2, 0.5, K.mustard);
  }
  plaque(ctx);

  for (const s of L.inputs) { roundel(ctx, s.x, s.z, s.r + 0.3, K.ink, 0.75); symbol(ctx, s.material, s.x, s.z + (s.material === 'ore' ? s.r * 0.08 : 0), s.r * 1.5); }
  const o = L.product;
  if (o.material) {
    roundel(ctx, o.x, o.z, o.r + 0.8, K.ink, 0.7); ring(ctx, o.x, o.z, o.r - 0.7, 0.9, K.rust);
    symbol(ctx, o.material, o.x, o.z, o.r * 1.42);
  } else {
    disc(ctx, o.x, o.z, o.r + 0.6, K.ink); ring(ctx, o.x, o.z, o.r - 0.8, 0.55, K.mustard);
    bolt(ctx, o.x - 1.3, o.z + 0.4, 13.4, { fill: K.bolt });
    plus(ctx, o.x + 4.5, o.z - 3.9, 4.6, K.paper, 1.1);
  }
  // The power cost as insignia: a lozenge for each bolt.
  for (const b of L.bolts) {
    poly(ctx, [[b.x, b.z - 5.4], [b.x + 3.75, b.z], [b.x, b.z + 5.4], [b.x - 3.75, b.z]], K.ink);
    bolt(ctx, b.x, b.z, 6.6, { fill: K.bolt });
  }
}

function mine(ctx: Ctx, p: PieceInfo): void {
  const c = p.hexCentres[0]!, n = Number(p.kind.slice(-1));
  // The pit as a target of strata, its conveyors as the rays of a rising sun.
  ring(ctx, c.x, c.z, 20.6, 0.6, K.sandDeep);
  ctx.save(); ctx.setLineDash([2.4, 1.6]); ring(ctx, c.x, c.z, 23.6, 0.6, K.sandDeep); ctx.restore();
  for (const t of p.tracks) {
    const pts = trackPath(p, t.pos), total = lineLength(pts), left: P2[] = [], right: P2[] = [];
    let run = 0;
    pts.forEach((q, i) => {
      const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      if (i) run += Math.hypot(q.x - pts[i - 1]!.x, q.z - pts[i - 1]!.z);
      const w = 1.3 + 2 * Math.min(1, run / Math.min(total - 4, 22));
      left.push({ x: q.x - ((b.z - a.z) / l) * w, z: q.z + ((b.x - a.x) / l) * w }); right.push({ x: q.x + ((b.z - a.z) / l) * w, z: q.z - ((b.x - a.x) / l) * w });
    });
    polyline(ctx, [...left, ...right.reverse()]); ctx.closePath(); ctx.fillStyle = K.ink; ctx.fill();
    chevrons(ctx, pts, 1, K.cream, 400, total - 7.6);
    for (const q of walk(pts, 5.2, 2.6)) if (q.s < total - 11.5) icon(ctx, 'ore', q.x, q.z, 1.9 + 1.1 * Math.min(1, q.s / 20), { fill: GREEN.ore }, Math.atan2(q.tz, q.tx) + Math.PI / 2);
  }
  disc(ctx, c.x, c.z, 16.2, K.ink);
  ring(ctx, c.x, c.z, 13, 2, K.rust); ring(ctx, c.x, c.z, 9.4, 1.6, K.mustard); ring(ctx, c.x, c.z, 6.2, 1.2, K.sage);
  ctx.save(); ctx.beginPath(); ctx.moveTo(c.x - 30, c.z + 30); ctx.lineTo(c.x + 30, c.z - 30); ctx.lineTo(c.x + 30, c.z + 30); ctx.closePath(); ctx.clip();
  ring(ctx, c.x, c.z, 13, 2, K.rustDark); ring(ctx, c.x, c.z, 9.4, 1.6, K.mustardDark); ring(ctx, c.x, c.z, 6.2, 1.2, K.inkMid);
  ctx.restore();
  for (let i = 0; i < 7; i++) { const a = i * 2.4 + n, r = 1.4 + ((i * 1.37) % 2.6); icon(ctx, 'ore', c.x + Math.cos(a) * r, c.z + Math.sin(a) * r, 2.1, { fill: GREEN.ore }, a); }

  // The second half: two medals for the meeple, and one, two or three stars of rank.
  for (const s of p.mineSlots) {
    disc(ctx, s.x + 2.2, s.z + 2.2, 11.6, K.sandDeep);
    roundel(ctx, s.x, s.z, 11.6, K.ink, 1.1); ring(ctx, s.x, s.z, 9.5, 0.7, K.rust);
    if (s.what === 'resource') {
      const m = s.material!;
      icon(ctx, m, s.x, s.z + (m === 'ore' ? 0.7 : 0), 13.4, { fill: GREEN[m], stroke: K.ink, width: 0.5 });
      plus(ctx, s.x, s.z + (m === 'ore' ? 1.6 : 0), 5.8, m === 'sphere' ? K.paper : K.ink, 1.25);
    } else {
      const k = s.squares!, off = 0.13 * 14.6 * (k - 1) * 0.5;
      stackedSquares(ctx, s.x, s.z, k, 14.6, { fill: UPGRADE_BLUE, stroke: K.paper, width: 0.5 });
      plus(ctx, s.x + off, s.z + off, 5.6, K.ink, 1.2);
    }
  }
  const first = p.kind === 'mine-1', sx = first ? 41 : 34.4, sz = -21.5;
  for (let i = 0; i < n; i++) star5(ctx, sx + (i - (n - 1) / 2) * 7.4, sz, 3.3, K.rust);
  for (let i = 0; i < n; i++) star5(ctx, sx + (i - (n - 1) / 2) * 7.4, sz, 1.5, K.mustard);
  flag(ctx, first ? 53 : 29, first ? -12 : 23);
}

/** Which edge middles the bands of a blank join, per variant. */
const BLANKS: readonly (readonly [number, number])[][] = [
  [[0, 1], [2, 3], [4, 5]],
  [[0, 3], [1, 2], [4, 5]],
  [[0, 2], [3, 5], [1, 4]],
  [[0, 2], [3, 4], [5, 1]],
  [[0, 3], [1, 4], [2, 5]],
  [[0, 2], [1, 3], [4, 5]],
];

const design: FlatDesign = {
  type: 'flat', id: 'flat-poster', name: 'Homeland Propaganda', group: 'planet',
  blurb: 'The recruitment poster for the brave pioneers: seven flat inks on cream paper, bands of strata that run on from tile to tile, and every building an emblem (a hipped hall, a ring, a four-point star in glory, a gear throwing lightning).',
  variants: { blank: 6, plateFact: 2, sphereFact: 2, tesseractFact: 2, powerPlant: 2 },
  look: { core: '#c7b88f', cutLine: 0.25, faceRoughness: 0.78, table: { color: '#0f262d', roughness: 0.9 }, background: '#0a1a1f' },
  draw(ctx, p, variant, rng) {
    ctx.fillStyle = K.cream;
    ctx.fillRect(-80, -50, 160, 100);
    const built = isBuilding(p), mineP = isMine(p);
    // Strata: on a blank from edge to edge, on everything else from every edge to the hub.
    if (p.kind === 'blank') for (const [i, j] of BLANKS[variant % BLANKS.length]!) band(ctx, bandLine({ x: 0, z: 0 }, i, j));
    else p.edges.forEach((e, i) => {
      const c = p.hexCentres[e.hex]!, m = edgeMid(p, i, -4);
      band(ctx, [m, mineP && e.hex === 1 ? { x: c.x - 6, z: c.z } : c]);
    });
    if (mineP) band(ctx, [p.hexCentres[0]!, { x: p.hexCentres[1]!.x - 6, z: 0 }]);

    if (p.kind === 'blank') {
      // Loose things on the open ground: craters, boulders, now and then a flag.
      const taken: (P2 & { r: number })[] = [];
      const place = (r: number, tries = 60): P2 | null => {
        for (let t = 0; t < tries; t++) {
          const a = rng() * TAU, d = between(rng, 2, 24), q = { x: Math.cos(a) * d, z: Math.sin(a) * d };
          if (edgeFrame(p, q.x, q.z).d < r * 1.4 + 5 || portDistance(p, q.x, q.z) < r * 1.4 + 6 || taken.some(o => Math.hypot(o.x - q.x, o.z - q.z) < o.r + r * 1.4 + 3)) continue;
          taken.push({ ...q, r: r * 1.4 }); return q;
        }
        return null;
      };
      const sizes = [[6.2, 2.6, 1.6], [4.4, 3.2], [2.4, 1.8, 1.4], [5.2, 2], [3.4, 2.6, 1.6], [7, 1.8]][variant % 6]!;
      for (const r of sizes) { const q = place(r); if (q) crater(ctx, q.x, q.z, r); }
      if (variant === 1 || variant === 4) { const q = place(5); if (q) flag(ctx, q.x - 2, q.z + 2); }
      if (variant === 2 || variant === 5) for (let i = 0; i < 3; i++) { const q = place(1.8); if (q) boulder(ctx, q.x, q.z, between(rng, 1.3, 2.1), rng() * TAU); }
      for (const q of p.ports) socket(ctx, q);
    }
    if (built) building(ctx, p, variant);
    if (mineP) mine(ctx, p);
    printGrain(ctx, p, 0.5, 9, 60);
  },
};
export default design;
