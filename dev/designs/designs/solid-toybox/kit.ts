// Toy Box: the shared kit. Palette, the few materials every piece shares (so a piece stays a
// handful of draw calls), painted textures, and block-shaped geometry with rounded edges.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { canvasTexture } from '../../lib/solid';
import { bolt, icon, plus, stackedSquares } from '../../lib/flat';
import { makeRng } from '../../lib/noise';
import type { Material, P2 } from '../../lib/types';

/** Scandinavian wooden toys: bare woods, cream and soft pastels. No hue of a player colour at full strength. */
export const C = {
  felt: '#e2dccd', feltDeep: '#d3ccba', feltSide: '#b9b09c', thread: '#b3a180', threadDark: '#9c8c72',
  maple: '#f0dfbd', beech: '#e3c391', cherry: '#cc9163', walnut: '#7d583d',
  cream: '#f7efdc', blush: '#edbdb1', rose: '#dea097', butter: '#f4d67c', sun: '#f3bf2f',
  powder: '#b7cfde', mist: '#d9e5ec', lilac: '#cec1e0', mint: '#c4decd', sage: '#bcc6a8',
  coal: '#4d4640', ink: '#2c2723',
} as const;

export const GREEN: Readonly<Record<Material, string>> = { ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218' };

export const TOP = 3;

// ── Textures ────────────────────────────────────────────────────────────────────────────────────

/** Wood grain: near-white with darker streaks along x. It is multiplied with the block's own colour. */
function grainTexture(strength: number, seed: number): THREE.CanvasTexture {
  const t = canvasTexture(256, 256, (g, w, h) => {
    const r = makeRng(seed);
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const y = r() * h, a = (0.05 + r() * 0.16) * strength, wave = 2 + r() * 7, ph = r() * 6.3, k = 0.6 + r() * 1.4;
      g.strokeStyle = `rgba(96,58,24,${a.toFixed(3)})`;
      g.lineWidth = 0.6 + r() * 2.4;
      for (const dy of [-h, 0, h]) {
        g.beginPath();
        for (let x = 0; x <= w; x += 8) { const yy = y + dy + Math.sin(ph + (x / w) * Math.PI * 2 * Math.round(k)) * wave; if (x) g.lineTo(x, yy); else g.moveTo(x, yy); }
        g.stroke();
      }
    }
    // A few broad warm bands.
    for (let i = 0; i < 7; i++) { g.fillStyle = `rgba(120,70,20,${(0.03 * strength).toFixed(3)})`; g.fillRect(0, r() * h, w, 10 + r() * 30); }
  }, { repeat: true });
  return t;
}

/** Felt: fine fibres in every direction. uv is millimetres on the ground, so it repeats every 24 mm. */
const feltTexture = canvasTexture(256, 256, (g, w, h) => {
  const r = makeRng(77);
  g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 5200; i++) {
    const x = r() * w, y = r() * h, a = r() * Math.PI, l = 2 + r() * 7, light = r() < 0.5;
    g.strokeStyle = light ? `rgba(255,255,255,${(0.25 + r() * 0.4).toFixed(2)})` : `rgba(90,74,52,${(0.05 + r() * 0.13).toFixed(2)})`;
    g.lineWidth = 0.7 + r() * 0.8;
    for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
      if (x + dx < -10 || x + dx > w + 10 || y + dy < -10 || y + dy > h + 10) continue;
      g.beginPath(); g.moveTo(x + dx, y + dy); g.lineTo(x + dx + Math.cos(a) * l, y + dy + Math.sin(a) * l); g.stroke();
    }
  }
}, { repeat: true });
feltTexture.repeat.set(1 / 24, 1 / 24);

// ── Materials (made once) ───────────────────────────────────────────────────────────────────────

export const M = {
  /** The felt mat: vertex colours. */
  felt: new THREE.MeshStandardMaterial({ name: 'felt', vertexColors: true, roughness: 1, map: feltTexture }),
  /** Bare wood, coloured per block by vertex colours. */
  wood: new THREE.MeshStandardMaterial({ name: 'wood', vertexColors: true, roughness: 0.62, map: grainTexture(1, 5) }),
  /** Satin paint with the grain just showing through. */
  paint: new THREE.MeshStandardMaterial({ name: 'paint', vertexColors: true, roughness: 0.38, map: grainTexture(0.32, 9) }),
  /** Lit windows and lamps. */
  glow: new THREE.MeshStandardMaterial({ name: 'glow', color: '#ffe7a6', emissive: '#ffc452', emissiveIntensity: 1.5, roughness: 0.5 }),
  /** The four materials. */
  green: new THREE.MeshStandardMaterial({ name: 'green', vertexColors: true, roughness: 0.3 }),
  core: new THREE.MeshStandardMaterial({ name: 'core', color: '#7CF08A', emissive: '#49e06a', emissiveIntensity: 1.6, roughness: 0.3 }),
};

const paints = new Map<string, THREE.MeshStandardMaterial>();
/** Satin paint in one colour (a player's): one material per colour. */
export function playerPaint(color: string): THREE.MeshStandardMaterial {
  let m = paints.get(color);
  if (!m) paints.set(color, m = new THREE.MeshStandardMaterial({ name: `paint-${color}`, color, roughness: 0.36 }));
  return m;
}

export function shade(color: string, k: number): string {
  const c = new THREE.Color(color);
  if (k < 0) c.multiplyScalar(1 + k); else c.lerp(new THREE.Color('#ffffff'), k);
  return `#${c.getHexString()}`;
}

// ── Shapes ──────────────────────────────────────────────────────────────────────────────────────

/**
 * A block with its edges cut off and smooth normals across the cuts: it catches the light like a
 * rounded block for 44 triangles.
 */
function chamferBox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const half = [w / 2, h / 2, d / 2] as const, inner = half.map(v => v - r);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  type V = readonly [number, number, number];
  const at = (s: V, axis: number): V => [0, 1, 2].map(i => s[i]! * (i === axis ? half[i]! : inner[i]!)) as unknown as V;
  const tri = (p: V, q: V, t: V): void => {
    const c = [0, 1, 2].map(i => (p[i]! + q[i]! + t[i]!) / 3), e1 = [0, 1, 2].map(i => q[i]! - p[i]!), e2 = [0, 1, 2].map(i => t[i]! - p[i]!);
    const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const out = n[0]! * c[0]! + n[1]! * c[1]! + n[2]! * c[2]! >= 0, list = out ? [p, q, t] : [p, t, q];
    // The face it mostly looks along decides how the grain lies on it.
    const ax = [0, 1, 2].reduce((m, i) => (Math.abs(n[i]!) > Math.abs(n[m]!) ? i : m), 0), u = ax === 0 ? 2 : 0, v = ax === 1 ? 2 : 1;
    for (const x of list) {
      const m = [0, 1, 2].map(i => x[i]! - Math.max(-inner[i]!, Math.min(inner[i]!, x[i]!))), l = Math.hypot(m[0]!, m[1]!, m[2]!) || 1;
      pos.push(x[0], x[1] + half[1], x[2]); nor.push(m[0]! / l, m[1]! / l, m[2]! / l); uv.push(x[u]! / (2 * half[u]!) + 0.5, x[v]! / (2 * half[v]!) + 0.5);
    }
  };
  const S = [-1, 1] as const;
  for (let axis = 0; axis < 3; axis++) {
    const o = [0, 1, 2].filter(i => i !== axis) as [number, number];
    const sign = (sa: number, s1: number, s2: number): V => { const s = [0, 0, 0]; s[axis] = sa; s[o[0]] = s1; s[o[1]] = s2; return s as unknown as V; };
    for (const sa of S) {
      // The face itself.
      const q = [sign(sa, -1, -1), sign(sa, 1, -1), sign(sa, 1, 1), sign(sa, -1, 1)].map(s => at(s, axis));
      tri(q[0]!, q[1]!, q[2]!); tri(q[0]!, q[2]!, q[3]!);
      // The cut edges between this face and those of the next axis, running along the third.
      const nx = (axis + 1) % 3, third = (axis + 2) % 3;
      for (const sb of S) {
        const s = (sc: number): V => { const t = [0, 0, 0]; t[axis] = sa; t[nx] = sb; t[third] = sc; return t as unknown as V; };
        const e = [at(s(-1), axis), at(s(1), axis), at(s(1), nx), at(s(-1), nx)];
        tri(e[0]!, e[1]!, e[2]!); tri(e[0]!, e[2]!, e[3]!);
      }
    }
  }
  for (const sx of S) for (const sy of S) for (const sz of S) tri(at([sx, sy, sz], 0), at([sx, sy, sz], 1), at([sx, sy, sz], 2));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

const boxes = new Map<string, THREE.BufferGeometry>();
/** A block with rounded edges, standing on y = 0. seg 1: the cheap cut-edge block; more: truly round. */
export function rbox(w: number, h: number, d: number, r = 0.7, seg = 1): THREE.BufferGeometry {
  const k = `${w}|${h}|${d}|${r}|${seg}`;
  let g = boxes.get(k);
  if (!g) {
    const rr = Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
    boxes.set(k, g = seg <= 1 ? chamferBox(w, h, d, rr) : new RoundedBoxGeometry(w, h, d, seg, rr).translate(0, h / 2, 0));
  }
  return g;
}

/** A turned shape (lathe): [radius, height] from the bottom up. */
export function turned(profile: readonly (readonly [number, number])[], sides = 24): THREE.BufferGeometry {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), sides);
}
/** A dowel or drum with softened rims. */
export function drum(r: number, h: number, round = 0.5, sides = 20): THREE.BufferGeometry {
  const e = Math.min(round, r * 0.6, h / 2);
  return turned([[0, 0], [r - e, 0], [r, e], [r, h - e], [r - e, h], [0, h]], sides);
}
export function cone(r: number, h: number, sides = 20): THREE.BufferGeometry {
  return turned([[0, 0], [r - 0.4, 0], [r, 0.4], [r * 0.5, h * 0.52], [0.35, h - 0.25], [0, h]], sides);
}
export const ball = (r: number, sides = 16): THREE.BufferGeometry => new THREE.SphereGeometry(r, sides, Math.max(8, Math.round(sides * 0.6))).translate(0, r, 0);
export const ring = (r: number, tube: number, sides = 20): THREE.BufferGeometry => new THREE.TorusGeometry(r, tube, 6, sides).rotateX(Math.PI / 2).translate(0, tube, 0);

/** A closed outline (x, z) with its corners rounded by r, as a shape for extruding (shape y = -z). */
export function roundPoly(pts: readonly (readonly [number, number])[], r: number): THREE.Shape {
  const s = new THREE.Shape(), n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i]!, a = pts[(i + n - 1) % n]!, b = pts[(i + 1) % n]!;
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), k = Math.min(r, la / 2, lb / 2);
    const s0 = [p[0] + ((a[0] - p[0]) / la) * k, p[1] + ((a[1] - p[1]) / la) * k] as const, s1 = [p[0] + ((b[0] - p[0]) / lb) * k, p[1] + ((b[1] - p[1]) / lb) * k] as const;
    if (i === 0) s.moveTo(s0[0], -s0[1]); else s.lineTo(s0[0], -s0[1]);
    s.quadraticCurveTo(p[0], -p[1], s1[0], -s1[1]);
  }
  s.closePath();
  return s;
}
/** A plank cut to an outline, lying on y = 0, `h` thick, its edges softened. */
export function plank(shape: THREE.Shape, h: number, soft = 0.35): THREE.BufferGeometry {
  const e = Math.min(soft, h / 2 - 0.01);
  return new THREE.ExtrudeGeometry(shape, { depth: h - 2 * e, bevelEnabled: true, bevelSize: e, bevelThickness: e, bevelSegments: 2, curveSegments: 8 }).rotateX(-Math.PI / 2).translate(0, e, 0);
}
export const rect = (hx: number, hz: number, r: number, skew = 0): THREE.Shape => roundPoly([[-hx + skew, -hz], [hx + skew, -hz], [hx - skew, hz], [-hx - skew, hz]], r);

/** A shape in an upright plane (x across, y up), `d` thick along z, centred on z: roofs, arches, flags. */
export function upright(pts: readonly (readonly [number, number])[], d: number, soft = 0.3): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const e = Math.min(soft, d / 2 - 0.01);
  return new THREE.ExtrudeGeometry(s, { depth: d - 2 * e, bevelEnabled: e > 0.02, bevelSize: e, bevelThickness: e, bevelSegments: 1 }).translate(0, 0, -d / 2 + e);
}

/** A flat band along a line of points on the ground: `w` wide, from y0 up by h. uv.x runs along it in mm. */
export function ribbon(pts: readonly P2[], w: number, y0: number, h: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [];
  let run = 0;
  const side = (i: number): { l: THREE.Vector3; r: THREE.Vector3 } => {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1, tx = (b.x - a.x) / l, tz = (b.z - a.z) / l, p = pts[i]!;
    return { l: new THREE.Vector3(p.x + (tz * w) / 2, 0, p.z - (tx * w) / 2), r: new THREE.Vector3(p.x - (tz * w) / 2, 0, p.z + (tx * w) / 2) };
  };
  let s0 = side(0);
  for (let i = 1; i < pts.length; i++) {
    const s1 = side(i), d = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z), u0 = run, u1 = run + d;
    const quad = (a: THREE.Vector3, ya: number, b: THREE.Vector3, yb: number, c: THREE.Vector3, yc: number, e: THREE.Vector3, ye: number, va: number, vb: number): void => {
      pos.push(a.x, ya, a.z, b.x, yb, b.z, c.x, yc, c.z, a.x, ya, a.z, c.x, yc, c.z, e.x, ye, e.z);
      uv.push(u0, va, u0, vb, u1, vb, u0, va, u1, vb, u1, va);
    };
    const t = y0 + h;
    quad(s0.l, t, s0.r, t, s1.r, t, s1.l, t, 0, w); // top
    quad(s0.l, y0, s0.l, t, s1.l, t, s1.l, y0, 0, h); // left wall
    quad(s0.r, t, s0.r, y0, s1.r, y0, s1.r, t, 0, h); // right wall
    s0 = s1; run = u1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export function scaleUv(g: THREE.BufferGeometry, su: number, sv = su): THREE.BufferGeometry {
  const a = g.getAttribute('uv');
  for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * su, a.getY(i) * sv);
  return g;
}

/** A chevron lying flat, pointing along +z: `w` across, `t` thick lines. */
export const chevron = ((): THREE.BufferGeometry => {
  const w = 2.6, a = 1.7, t = 1.15;
  const s = new THREE.Shape([[-w, -a], [0, 0], [w, -a], [w, -a - t], [0, -t], [-w, -a - t]].map(([x, y]) => new THREE.Vector2(x!, y!)));
  return new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false }).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0, (a + t) / 2);
})();

// ── Signs: one sheet for every symbol in the design ─────────────────────────────────────────────

const PX = 28; // pixels per mm on the sheet
interface Cell { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
const cells = new Map<string, Cell>();
const SHEET = 1024;
const OUT = '#2c2723';

function strip(g: CanvasRenderingContext2D, inputs: readonly Material[], power: number, product: Material, w: number, h: number): void {
  plaque(g, w, h);
  const m = h / 2, is = 5.5, n = inputs.length;
  inputs.forEach((what, i) => icon(g, what, 1.3 + is / 2 + i * (is - 0.35), m + (what === 'ore' ? 0.25 : 0), is, { fill: GREEN[what], stroke: OUT, width: 0.34 }));
  const left = 1.3 + is + (n - 1) * (is - 0.35), right = w - 1.4 - 6.2, mid = (left + right) / 2;
  for (let i = 0; i < power; i++) bolt(g, mid + (i - (power - 1) / 2) * 2.7, m, 5.3, { fill: '#f6c21c', stroke: OUT, width: 0.3 });
  icon(g, product, w - 1.4 - 3.1, m, 6.2, { fill: GREEN[product], stroke: OUT, width: 0.34 });
  // Small arrow heads either side of the bolts: in, out.
  g.strokeStyle = '#a79676'; g.lineWidth = 0.42; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const x of [(left + mid - power * 1.35) / 2, (right + mid + power * 1.35) / 2]) { if (Math.abs(x - mid) < power * 1.35 + 0.9) continue; g.beginPath(); g.moveTo(x - 0.5, m - 1.1); g.lineTo(x + 0.5, m); g.lineTo(x - 0.5, m + 1.1); g.stroke(); }
}
function plaque(g: CanvasRenderingContext2D, w: number, h: number, fill = '#f8f1df'): void {
  g.beginPath(); g.roundRect(0.12, 0.12, w - 0.24, h - 0.24, 1.3);
  g.fillStyle = fill; g.fill();
  g.strokeStyle = '#cdbb96'; g.lineWidth = 0.24; g.stroke();
}
function disc(g: CanvasRenderingContext2D, d: number, fill: string, edge: string): void {
  g.beginPath(); g.arc(d / 2, d / 2, d / 2 - 0.25, 0, Math.PI * 2);
  g.fillStyle = fill; g.fill(); g.strokeStyle = edge; g.lineWidth = 0.45; g.stroke();
}

const sheet = canvasTexture(SHEET, SHEET, (g) => {
  let cx = 0, cy = 0, row = 0;
  /** Paint a sign of w x h mm at `px` pixels per mm, next free place on the sheet. */
  const put = (name: string, w: number, h: number, px: number, paint: () => void): void => {
    const pw = Math.ceil(w * px) + 4, ph = Math.ceil(h * px) + 4;
    if (cx + pw > SHEET) { cx = 0; cy += row; row = 0; }
    g.save(); g.setTransform(px, 0, 0, px, cx + 2, cy + 2); paint(); g.restore();
    cells.set(name, { x: cx + 2, y: cy + 2, w: w * px, h: h * px });
    cx += pw; row = Math.max(row, ph);
  };
  put('tesseractFact', 32.5, 7.2, PX, () => strip(g, ['ore', 'plate', 'sphere'], 3, 'tesseract', 32.5, 7.2));
  put('sphereFact', 27, 7.2, PX, () => strip(g, ['ore', 'plate'], 2, 'sphere', 27, 7.2));
  put('plateFact', 27, 7.2, PX, () => strip(g, ['ore'], 1, 'plate', 27, 7.2));
  put('powerPlant', 12, 7.2, PX, () => { plaque(g, 12, 7.2, '#fbf3dc'); bolt(g, 4.6, 3.6, 5.8, { fill: '#f6c21c', stroke: OUT, width: 0.32 }); plus(g, 8.6, 3.6, 3.3, OUT, 0.8); });
  put('token', 10, 10, 20, () => { bolt(g, 5, 5, 8, { fill: '#3a332d', stroke: '#3a332d', width: 0.2 }); });
  (['ore', 'plate', 'sphere'] as const).forEach(m => put(`slot-${m}`, 10, 10, 16, () => {
    disc(g, 10, '#f8f1df', '#cdbb96');
    icon(g, m, 5, 5 + (m === 'ore' ? 0.3 : 0), 7.4, { fill: GREEN[m], stroke: OUT, width: 0.3 });
    plus(g, 5, 5 + (m === 'ore' ? 0.9 : 0), 2.9, m === 'sphere' ? '#f8f1df' : OUT, 0.72);
  }));
  [2, 3, 4].forEach(n => put(`slot-${n}`, 10, 10, 16, () => {
    disc(g, 10, '#f8f1df', '#cdbb96');
    stackedSquares(g, 5, 5, n, 6.4, { fill: '#2f8fd8', stroke: '#1f5f96', width: 0.22 });
    plus(g, 5 + 0.42 * (n - 1), 5 + 0.42 * (n - 1), 2.7, OUT, 0.68);
  }));
  put('swirl', 8, 8, 16, () => {
    g.translate(4, 4);
    g.fillStyle = '#fff7e0'; g.beginPath(); g.arc(0, 0, 3.9, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#3a332d'; g.lineWidth = 0.62; g.lineCap = 'round';
    g.beginPath();
    for (let a = 0; a < Math.PI * 5.2; a += 0.1) { const r = 0.25 + a * 0.215; if (a === 0) g.moveTo(r, 0); else g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.stroke();
  });
});
sheet.anisotropy = 8;
export const signMat = new THREE.MeshStandardMaterial({ name: 'sign', map: sheet, alphaTest: 0.5, roughness: 0.5, side: THREE.DoubleSide });

/** A sign from the sheet lying face up, w x d mm, its top at -z. `mirror`: top at +z (to be read from behind). */
export function sign(name: string, w: number, d: number, mirror = false): THREE.BufferGeometry {
  const c = cells.get(name);
  if (!c) throw new Error(`toybox: no sign ${name}`);
  const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = mirror ? 1 - uv.getY(i) : uv.getY(i);
    uv.setXY(i, (c.x + u * c.w) / SHEET, 1 - (c.y + (1 - v) * c.h) / SHEET);
  }
  return g;
}

// ── Numerals 1 to 18 ────────────────────────────────────────────────────────────────────────────

const NUM = 128;
const numerals = canvasTexture(NUM * 6, NUM * 3, (g) => {
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  for (let n = 1; n <= 18; n++) {
    const x = ((n - 1) % 6) * NUM + NUM / 2, y = Math.floor((n - 1) / 6) * NUM + NUM / 2, text = String(n), bar = n === 6 || n === 9;
    g.font = `900 ${(text.length > 1 ? 0.64 : 0.8) * NUM}px "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
    const ty = y + (bar ? -0.06 : 0.03) * NUM;
    g.strokeStyle = '#2a241f'; g.lineWidth = NUM * 0.11; g.strokeText(text, x, ty);
    if (bar) { g.fillStyle = '#2a241f'; g.fillRect(x - NUM * 0.2, y + NUM * 0.3, NUM * 0.4, NUM * 0.13); }
    g.fillStyle = '#fffaf0'; g.fillText(text, x, ty);
    if (bar) g.fillRect(x - NUM * 0.17, y + NUM * 0.325, NUM * 0.34, NUM * 0.08);
  }
});
export const numeralMat = new THREE.MeshStandardMaterial({ name: 'numeral', map: numerals, alphaTest: 0.5, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 });
export const ghostMat = new THREE.MeshStandardMaterial({ name: 'ghost', map: numerals, alphaTest: 0.5, roughness: 0.8, color: '#8d7350', polygonOffset: true, polygonOffsetFactor: -2 });

/** The numeral n, `size` mm, lying face up with its top at -z. */
export function numeralQuad(n: number, size: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), uv = g.getAttribute('uv');
  const cx = (n - 1) % 6, cy = Math.floor((n - 1) / 6);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (cx + uv.getX(i)) / 6, 1 - (cy + 1 - uv.getY(i)) / 3);
  return g;
}
