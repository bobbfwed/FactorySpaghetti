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
    poly(ctx, [[0, 0], a, [x, z]], i % 2 === 0 ? light : dark);
    poly(ctx, [[0, 0], b, [x, z]], i % 2 === 0 ? dark : light);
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

function symbol(ctx: Ctx, m: Material, x: number, z: number, size: number): void {
  icon(ctx, m, x, z, size, { fill: GREEN[m], stroke: K.ink, width: Math.max(0.3, size * 0.045) });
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

function shield(ctx: Ctx, x: number, z: number, w: number, h: number, m: Material): void {
  // A shield for each thing that goes in.
  const path = (g: number): void => {
    const a = w / 2 + g, t = z - h / 2 - g, b = z + h / 2 + g * 1.3;
    ctx.beginPath(); ctx.moveTo(x - a, t); ctx.lineTo(x + a, t); ctx.lineTo(x + a, z + h * 0.08); ctx.quadraticCurveTo(x + a, z + h * 0.36, x, b); ctx.quadraticCurveTo(x - a, z + h * 0.36, x - a, z + h * 0.08); ctx.closePath();
  };
  path(0.75); ctx.fillStyle = K.ink; ctx.fill();
  path(0); ctx.fillStyle = K.paper; ctx.fill();
  symbol(ctx, m, x, z - h * 0.07 + (m === 'ore' ? w * 0.03 : 0), w * 0.74);
}

function rosette(ctx: Ctx, x: number, z: number, r: number): void {
  // The product wears a prize rosette.
  for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU; disc(ctx, x + Math.cos(a) * (r - 0.6), z + Math.sin(a) * (r - 0.6), r * 0.2, i % 2 ? K.rust : K.rustDark); }
  disc(ctx, x, z, r - 0.5, K.ink); disc(ctx, x, z, r - 1.3, K.paper); ring(ctx, x, z, r - 2.2, 0.45, K.mustard);
}

function moduleHint(ctx: Ctx, colour: string = K.paper): void {
  ctx.save(); ctx.strokeStyle = colour; ctx.lineWidth = 0.42; ctx.setLineDash([1.7, 1.5]); ctx.strokeRect(-8.5, -8.5, 17, 17); ctx.restore();
}

function doorway(ctx: Ctx, x: number, z: number, turn: number): void {
  ctx.save(); ctx.translate(x, z); ctx.rotate(turn);
  ctx.fillStyle = K.ink; ctx.beginPath(); ctx.moveTo(-0.2, -4.3); ctx.lineTo(1.2, -4.3); ctx.quadraticCurveTo(4.6, -4.3, 4.6, 0); ctx.quadraticCurveTo(4.6, 4.3, 1.2, 4.3); ctx.lineTo(-0.2, 4.3); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function lowerRight(ctx: Ctx, draw: () => void, cx = 0, cz = 0): void {
  // The half of a shape that lies in its own shade.
  ctx.save(); ctx.beginPath(); ctx.moveTo(cx - 60, cz + 60); ctx.lineTo(cx + 60, cz - 60); ctx.lineTo(cx + 60, cz + 60); ctx.closePath(); ctx.clip(); draw(); ctx.restore();
}

function emblemUnder(ctx: Ctx, p: PieceInfo, variant: number): void {
  const k = p.kind, v = variant === 0;
  const rays = (n: number, skip: (i: number) => boolean, r0: number, long: number, short: number, w: number, a: string, b: string): void => {
    for (let i = 0; i < n; i++) { if (skip(i)) continue; const l = i % 2 === 1; ctx.save(); ctx.rotate((i / n) * TAU); poly(ctx, [[r0, -w], [l ? long : short, 0], [r0, w]], l ? a : b); ctx.restore(); }
  };
  if (k === 'tesseractFact') rays(48, i => i % 8 === 0, 20, 29.8, 26.6, 0.8, K.rust, K.mustard);
  if (k === 'powerPlant' && v) rays(24, i => i % 4 === 0 || i === 11 || i === 13, 21, 29.5, 26, 1.4, K.mustard, K.rust);
  if (k === 'powerPlant' && !v) rays(16, () => false, 14, 27.6, 23.4, 3, K.mustard, K.rust);
}

function emblem(ctx: Ctx, p: PieceInfo, variant: number): void {
  const k = p.kind, v = variant === 0, rustMid = '#983d25', rustDeep = '#6f2819', rustLight = '#bf5a38';
  if (k === 'plateFact' && v) {
    // One hall under one great hipped roof: four facets and a ridge.
    const hx = 19.8, hz = 16.8, rx = 8.6;
    poly(ctx, [[-hx + 3.4, hz + 3.4], [hx + 3.4, hz + 3.4], [hx + 3.4, -hz + 3.4], [hx, -hz], [hx, hz], [-hx, hz]], K.sandDeep);
    chimney(ctx, p, -11.6, -21.4, 2.4);
    poly(ctx, [[-hx, -hz], [hx, -hz], [rx, 0], [-rx, 0]], rustLight);
    poly(ctx, [[-hx, -hz], [-rx, 0], [-hx, hz]], K.rust);
    poly(ctx, [[hx, -hz], [hx, hz], [rx, 0]], K.rustDark);
    poly(ctx, [[-hx, hz], [hx, hz], [rx, 0], [-rx, 0]], rustDeep);
    ctx.strokeStyle = K.paper; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(-rx, 0); ctx.lineTo(rx, 0); ctx.stroke();
    ctx.strokeStyle = K.ink; ctx.lineWidth = 0.8; ctx.strokeRect(-hx, -hz, hx * 2, hz * 2);
    ctx.fillStyle = K.paper; for (let x = -15; x <= 15; x += 6) { ctx.fillRect(x - 1.5, -hz + 1.4, 3, 1.2); }
    disc(ctx, 12.4, -8.8, 2.5, K.ink); disc(ctx, 12.4, -8.8, 1.7, K.mustard); disc(ctx, 12.4, -8.8, 0.9, K.ink);
    doorway(ctx, -hx, 9.14, 0); doorway(ctx, hx, 9.14, Math.PI);
    moduleHint(ctx);
  } else if (k === 'plateFact') {
    // A works of two blocks under saw-tooth roofs, set a step apart.
    const blocks: [number, number, number, number, number][] = [[-20.4, 3, -16.6, 12.6, 4], [3, 20.4, -9.4, 16.8, 3]];
    for (const [x0, x1, z0, z1] of blocks) poly(ctx, [[x0 + 3.2, z1 + 3.2], [x1 + 3.2, z1 + 3.2], [x1 + 3.2, z0 + 3.2], [x1, z0], [x1, z1], [x0, z1]], K.sandDeep);
    chimney(ctx, p, 12, -14.6, 2.5); chimney(ctx, p, -14.4, 18.2, 2.2);
    for (const [x0, x1, z0, z1, n] of blocks) {
      const w = (x1 - x0) / n;
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = i % 2 ? K.rust : rustLight; ctx.fillRect(x0 + i * w, z0, w * 0.64, z1 - z0);
        ctx.fillStyle = i % 2 ? rustDeep : K.rustDark; ctx.fillRect(x0 + i * w + w * 0.64, z0, w * 0.36, z1 - z0);
        ctx.fillStyle = K.paper; ctx.fillRect(x0 + i * w + w * 0.64 - 0.25, z0 + 1.2, 0.5, z1 - z0 - 2.4);
      }
      ctx.strokeStyle = K.ink; ctx.lineWidth = 0.8; ctx.strokeRect(x0, z0, x1 - x0, z1 - z0);
    }
    doorway(ctx, -20.4, 9.14, 0); doorway(ctx, 20.4, 9.14, Math.PI);
    moduleHint(ctx);
  } else if (k === 'sphereFact' && v) {
    // A rotunda: one faceted dome, ring within ring.
    const R = 19.8;
    disc(ctx, 3.4, 3.4, R + 1, K.sandDeep);
    chimney(ctx, p, 14.4, -21.6, 2.2); chimney(ctx, p, 19.4, 18.4, 2.5);
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * TAU, a1 = ((i + 1) / 16) * TAU, lit = Math.cos((a0 + a1) / 2 + 2.36);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, a0, a1); ctx.closePath();
      ctx.fillStyle = lit > 0.35 ? (i % 2 ? rustLight : K.rust) : lit > -0.35 ? (i % 2 ? K.rust : rustMid) : i % 2 ? K.rustDark : rustDeep; ctx.fill();
    }
    ring(ctx, 0, 0, R + 0.4, 1.4, K.ink); ring(ctx, 0, 0, R - 2.2, 0.5, K.paper);
    ring(ctx, 0, 0, 12.6, 1.5, K.mustard); lowerRight(ctx, () => ring(ctx, 0, 0, 12.6, 1.5, K.mustardDark));
    disc(ctx, 0, 0, 4.6, K.ink); disc(ctx, -1, -1, 1.5, K.paper);
    doorway(ctx, -19.4, 9.14, 0.44); doorway(ctx, 19.4, 9.14, Math.PI - 0.44);
    moduleHint(ctx);
  } else if (k === 'sphereFact') {
    // Three domes round a hub.
    const cs: [number, number][] = [[0, -9.4], [8.6, 5.4], [-8.6, 5.4]];
    for (const [x, z] of cs) disc(ctx, x + 3.2, z + 3.2, 11, K.sandDeep);
    chimney(ctx, p, 15.4, -20.4, 2.3); chimney(ctx, p, 19.6, 18.2, 2.3);
    for (const [x, z] of cs) {
      disc(ctx, x, z, 11, K.ink); disc(ctx, x, z, 10.3, K.rust);
      lowerRight(ctx, () => disc(ctx, x, z, 10.3, K.rustDark), x, z);
      ctx.save(); ctx.beginPath(); ctx.arc(x, z, 10.3, 0, TAU); ctx.clip(); disc(ctx, x - 3.4, z - 3.4, 5.6, rustLight); ctx.restore();
      ring(ctx, x, z, 8.2, 0.45, K.paper);
    }
    disc(ctx, 0, 0.6, 6.4, K.ink); ring(ctx, 0, 0.6, 5.2, 0.6, K.mustard); star5(ctx, 0, 0.6, 3.6, K.mustard);
    for (const [x, z] of cs) { disc(ctx, x * 1.25, z * 1.25, 2.2, K.ink); disc(ctx, x * 1.25, z * 1.25, 1.2, K.mustard); }
    doorway(ctx, -18.4, 9.14, 0.3); doorway(ctx, 18.4, 9.14, Math.PI - 0.3);
    moduleHint(ctx);
  } else if (k === 'tesseractFact') {
    // The masterpiece: the great four-point star of the Tesseract in facets, in a ring (or on a bevelled plinth), a cube within a cube at its heart.
    disc(ctx, 3.4, 3.4, 22.8, K.sandDeep);
    if (v) {
      for (const [sx, sz] of [[1, -1], [1, 1], [-1, 1], [-1, -1]] as const) {
        const a = Math.atan2(sz * 17.4, sx * 20), tip: [number, number] = [Math.cos(a) * 27.4, Math.sin(a) * 27.4], l: [number, number] = [Math.cos(a - Math.PI / 2) * 6.4, Math.sin(a - Math.PI / 2) * 6.4];
        poly(ctx, [[0, 0], l, tip], sx * sz > 0 ? K.rust : K.rustDark); poly(ctx, [[0, 0], [-l[0], -l[1]], tip], sx * sz > 0 ? K.rustDark : K.rust);
      }
      ring(ctx, 0, 0, 21.2, 2.4, K.mustard); lowerRight(ctx, () => ring(ctx, 0, 0, 21.2, 2.4, K.mustardDark)); ring(ctx, 0, 0, 23.4, 0.5, K.ink);
    } else {
      const hx = 22, hz = 19.6, b = 4.4;
      poly(ctx, [[-hx, -hz], [hx, -hz], [hx - b, -hz + b], [-hx + b, -hz + b]], rustLight); poly(ctx, [[-hx, -hz], [-hx + b, -hz + b], [-hx + b, hz - b], [-hx, hz]], K.rust);
      poly(ctx, [[hx, -hz], [hx, hz], [hx - b, hz - b], [hx - b, -hz + b]], K.rustDark); poly(ctx, [[-hx, hz], [hx, hz], [hx - b, hz - b], [-hx + b, hz - b]], rustDeep);
      ctx.fillStyle = K.mustard; ctx.fillRect(-hx + b, -hz + b, (hx - b) * 2, (hz - b) * 2);
      lowerRight(ctx, () => { ctx.fillStyle = K.mustardDark; ctx.fillRect(-hx + b, -hz + b, (hx - b) * 2, (hz - b) * 2); });
      ctx.strokeStyle = K.ink; ctx.lineWidth = 0.7; ctx.strokeRect(-hx, -hz, hx * 2, hz * 2);
      for (const [sx, sz] of [[1, -1], [1, 1], [-1, 1], [-1, -1]] as const) { disc(ctx, sx * (hx - 2.2), sz * (hz - 2.2), 2.9, K.ink); star5(ctx, sx * (hx - 2.2), sz * (hz - 2.2), 2.2, K.paper, 0.3); }
    }
    star4(ctx, 31.6, 28.6, v ? 10.4 : 11.6, '#3f7684', K.ink);
    ctx.strokeStyle = K.mustard; ctx.lineWidth = 0.45; ctx.beginPath();
    for (const [x, z] of [[31.6, 0], [-31.6, 0], [0, 28.6], [0, -28.6]] as const) { ctx.moveTo(0, 0); ctx.lineTo(x * 0.93, z * 0.93); } ctx.stroke();
    if (!v) { ring(ctx, 0, 0, 14.4, 0.45, K.mustard); }
    // The heart: a cube within a cube. Its outer square is the size of a Control Module.
    ctx.fillStyle = K.ink; ctx.fillRect(-8.5, -8.5, 17, 17);
    ctx.strokeStyle = K.paper; ctx.lineWidth = 0.75; ctx.strokeRect(-8.5, -8.5, 17, 17);
    const q = v ? 3.9 : 5.2, inner: [number, number][] = v ? [[-q, -q], [q, -q], [q, q], [-q, q]] : [[0, -q], [q, 0], [0, q], [-q, 0]];
    poly(ctx, inner, K.mustard); lowerRight(ctx, () => poly(ctx, inner, K.mustardDark));
    ctx.strokeStyle = K.paper; ctx.lineWidth = 0.5; ctx.beginPath();
    [[-8.5, -8.5], [8.5, -8.5], [8.5, 8.5], [-8.5, 8.5]].forEach(([x, z], i) => { ctx.moveTo(x!, z!); ctx.lineTo(inner[i]![0], inner[i]![1]); });
    if (!v) [[8.5, -8.5], [8.5, 8.5], [-8.5, 8.5], [-8.5, -8.5]].forEach(([x, z], i) => { ctx.moveTo(x!, z!); ctx.lineTo(inner[i]![0], inner[i]![1]); });
    ctx.stroke();
    poly(ctx, inner.map(([x, z]) => [x * 0.45, z * 0.45] as const), K.paper);
  } else if (v) {
    // Power Plant: a gear driven by a turbine.
    disc(ctx, 3.2, 3.2, 21, K.sandDeep);
    gear(ctx, 18.2, 22, 12, K.mustard, 0.13); lowerRight(ctx, () => gear(ctx, 18.2, 22, 12, K.mustardDark, 0.13));
    disc(ctx, 0, 0, 18.6, K.ink);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU, at = (r: number, da: number): [number, number] => [Math.cos(a + da) * r, Math.sin(a + da) * r];
      ctx.beginPath(); ctx.moveTo(...at(3.4, 0)); ctx.quadraticCurveTo(...at(11, 0.02), ...at(16.4, 0.62)); ctx.quadraticCurveTo(...at(9.5, 0.62), ...at(3.4, 0.7)); ctx.closePath();
      ctx.fillStyle = i % 2 ? K.mustard : K.mustardDark; ctx.fill();
    }
    ring(ctx, 0, 0, 17.3, 0.5, K.mustard); disc(ctx, 0, 0, 3.6, K.paper); disc(ctx, 0, 0, 1.6, K.ink);
    moduleHint(ctx);
  } else {
    // Power Plant: a sun of coils.
    disc(ctx, 3.2, 3.2, 16, K.sandDeep);
    disc(ctx, 0, 0, 16.4, K.ink);
    for (const [r, w] of [[13.4, 1.5], [9.8, 1.2], [6.4, 1]] as const) { ring(ctx, 0, 0, r, w, K.mustard); lowerRight(ctx, () => ring(ctx, 0, 0, r, w, K.mustardDark)); }
    ctx.strokeStyle = K.ink; ctx.lineWidth = 0.5; ctx.beginPath(); for (let i = 0; i < 36; i++) { const a = (i / 36) * TAU; ctx.moveTo(Math.cos(a) * 5.6, Math.sin(a) * 5.6); ctx.lineTo(Math.cos(a) * 14.4, Math.sin(a) * 14.4); } ctx.stroke();
    disc(ctx, 0, 0, 3.4, K.paper); star5(ctx, 0, 0, 2.6, K.rust);
    moduleHint(ctx);
  }
}

function roundel(ctx: Ctx, x: number, z: number, r: number, edge: string, w: number): void {
  disc(ctx, x, z, r, edge); disc(ctx, x, z, r - w, K.paper);
}

// ── The pieces ───────────────────────────────────────────────────────────────────────────────────

function building(ctx: Ctx, p: PieceInfo, variant: number): void {
  const L = layout(p), k = p.kind;
  emblemUnder(ctx, p, variant);
  for (const q of p.ports) if (q.role === 'belt') socket(ctx, q);
  for (const s of p.stubs) stub(ctx, stubPath(p, s, 3.5, 2), s.kind === 'input' ? 1 : -1, k === 'powerPlant');
  emblem(ctx, p, variant);

  const m = L.inputs.map(s => s.material);
  if (m.length === 1) shield(ctx, -25.6, -3.6, 10.4, 11.4, m[0]!);
  if (m.length === 2) { shield(ctx, -28, -3.8, 8, 9.2, m[0]!); shield(ctx, -19.4, -3.8, 8, 9.2, m[1]!); }
  if (m.length === 3) { shield(ctx, -28.2, -6.6, 7, 7.8, m[0]!); shield(ctx, -20.4, -6.6, 7, 7.8, m[1]!); shield(ctx, -24.3, 0.9, 7, 7.8, m[2]!); }
  const o = L.product;
  if (o.material) { rosette(ctx, o.x, o.z, o.r + 0.6); symbol(ctx, o.material, o.x, o.z, o.r * 1.34); }
  else {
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
