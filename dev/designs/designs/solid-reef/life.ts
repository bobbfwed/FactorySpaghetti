// Deep Reef: materials, the shapes of living things, and what moves them.

import * as THREE from 'three';
import { Builder, tint } from '../../lib/solid';
import { fbm } from '../../lib/noise';
import { TAU, lathe } from '../_shared-E/kit';

/** Colours of the reef. None is a player's colour: pale, chalky, or dark. */
export const R = {
  shell: '#f3ead8', shellWarm: '#ecd3b8', pearl: '#fbf6ee', lip: '#e59a94', peach: '#f3b98f', rose: '#e9a3b4', mauve: '#b89ab0', plum: '#6d5a70', bone: '#e9e1cf',
  sand: '#d9c9a0', rock: '#77656f', rockDark: '#463c48', basalt: '#2c2a33', kelp: '#7f9a54', kelpDark: '#566f3d', foam: '#d8efe6', ink: '#14202a', white: '#ffffff',
  glow: '#a8fff0', glowDim: '#6fb5ad', vent: '#ffd23a', ventHot: '#ff9a1f', jelly: '#fff1b8', ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218',
} as const;

/** Matt living things. */
export const matt = new THREE.MeshStandardMaterial({ name: 'matt', vertexColors: true, roughness: 0.82, metalness: 0, side: THREE.DoubleSide });
/** Wet shell, pearl, glass. */
export const wet = new THREE.MeshStandardMaterial({ name: 'wet', vertexColors: true, roughness: 0.22, metalness: 0, envMapIntensity: 0.9, side: THREE.DoubleSide });
/** Things that give light. */
export const lamp = new THREE.MeshBasicMaterial({ name: 'lamp', vertexColors: true, toneMapped: false });
/** Soft glowing flesh: jellyfish, the vents' mouths. */
export const glowing = new THREE.MeshStandardMaterial({ name: 'glowing', color: '#fff3c4', emissive: '#ffc93a', emissiveIntensity: 0.7, roughness: 0.5 });

// ── Movement ────────────────────────────────────────────────────────────────────────────────────

type Axis = 'x' | 'y' | 'z';
interface Move { kind: 'sway' | 'spin' | 'rise' | 'bob'; w: number; amp: number; ph: number; axis: Axis; base: number }
const mark = <T extends THREE.Object3D>(o: T, m: Move): T => { o.name = 'moves'; o.userData = { ...o.userData, move: m }; return o; };
/** To and fro about an axis. */
export const sway = <T extends THREE.Object3D>(o: T, w: number, amp: number, ph = 0, axis: Axis = 'z'): T => { const base = o.rotation[axis]; o.rotation[axis] = base + amp * Math.sin(ph); return mark(o, { kind: 'sway', w, amp, ph, axis, base }); };
export const spin = <T extends THREE.Object3D>(o: T, w: number, ph = 0, axis: Axis = 'y'): T => { o.rotation[axis] = ph; return mark(o, { kind: 'spin', w, amp: 0, ph, axis, base: 0 }); };
/** Up `amp` mm again and again (bubbles). */
export const rise = <T extends THREE.Object3D>(o: T, w: number, amp: number, ph = 0): T => { const base = o.position.y; o.position.y = base + ((ph % 1) * amp); return mark(o, { kind: 'rise', w, amp, ph, axis: 'y', base }); };
/** Gently up and down. */
export const bob = <T extends THREE.Object3D>(o: T, w: number, amp: number, ph = 0): T => { const base = o.position.y; o.position.y = base + amp * Math.sin(ph); return mark(o, { kind: 'bob', w, amp, ph, axis: 'y', base }); };

const movers = new WeakMap<THREE.Object3D, THREE.Object3D[]>();
export function animate(root: THREE.Object3D, t: number): void {
  let list = movers.get(root);
  if (!list) { const l: THREE.Object3D[] = []; root.traverse(o => { if (o.name === 'moves') l.push(o); }); movers.set(root, list = l); }
  for (const o of list) {
    const m = o.userData['move'] as Move;
    if (m.kind === 'sway') o.rotation[m.axis] = m.base + m.amp * Math.sin(m.w * t + m.ph);
    else if (m.kind === 'spin') o.rotation[m.axis] = m.ph + m.w * t;
    else if (m.kind === 'bob') o.position.y = m.base + m.amp * Math.sin(m.w * t + m.ph);
    else o.position.y = m.base + (((m.w * t + m.ph) % 1 + 1) % 1) * m.amp;
  }
}

// ── Shapes ──────────────────────────────────────────────────────────────────────────────────────

const lump = fbm(1, 5, 3);
/** A rounded lump: rock, sponge, brain coral. `rough` 0 smooth .. 0.5 craggy. */
export function blob(rx: number, ry: number, rz: number, rough: number, seed = 0, detail = 2): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail), pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), k = 1 + (lump(x * 1.7 + seed * 7.3, z * 1.7 + y * 2.1 - seed * 3.1) - 0.5) * 2 * rough;
    pos.setXYZ(i, x * rx * k, Math.max(-0.25, y) * ry * k, z * rz * k);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * One valve of a clam: a fluted fan from its hinge (at the origin) towards +z, cupped downwards by
 * `depth` (negative: domed upwards), its lip wavy. Coloured from `inner` at the hinge to `lip`.
 */
export function valve(radius: number, spread: number, depth: number, flutes: number, inner: string, lip: string, na = 16, nr = 6): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], idx: number[] = [], a = new THREE.Color(inner), b = new THREE.Color(lip), c = new THREE.Color();
  for (let i = 0; i <= na; i++) for (let j = 0; j <= nr; j++) {
    const ang = -spread + (2 * spread * i) / na, t = j / nr, wave = Math.cos(ang * flutes), rho = radius * t * (1 + 0.08 * wave * t);
    pos.push(rho * Math.sin(ang), -depth * (Math.sin(Math.PI * Math.min(1, t * 1.04)) ** 0.8) * (0.85 + 0.15 * Math.cos(ang * 1.1)) + Math.abs(depth) * 0.16 * wave * t, rho * Math.cos(ang));
    c.copy(a).lerp(b, t * t * (0.75 + 0.25 * wave));
    col.push(c.r, c.g, c.b);
  }
  for (let i = 0; i < na; i++) for (let j = 0; j < nr; j++) { const p = i * (nr + 1) + j, q = p + nr + 1; idx.push(p, p + 1, q, p + 1, q + 1, q); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

/** Height of a pearl's seat above the foot of its shell. */
export const CUP_FLOOR = 0.6;
/**
 * Half a clam, lying open with its lip pointing along `turn`: where a pearl (a Control Module)
 * settles. (x, z) is the pearl's place; empty, its soft pink mantle shows.
 */
export function cup(b: Builder, x: number, y: number, z: number, turn: number, empty: boolean): void {
  const back = 5.4, hx = x - Math.sin(turn) * back, hz = z - Math.cos(turn) * back;
  b.add(wet, valve(10.4, 0.9, 1.5, 9, R.pearl, R.lip, 16, 5), { x: hx, y: y + 1.45, z: hz, yaw: turn });
  b.add(matt, blob(2.3, 1.5, 1.4, 0.1, 3, 1), { x: hx, y: y + 0.5, z: hz, yaw: turn }, R.shellWarm);
  // Empty: three seed pearls where the big one will lie.
  if (empty) for (const [dx, dz, r] of [[0, 0.6, 1.05], [-1.7, -0.6, 0.8], [1.6, -0.8, 0.7]] as const) b.add(wet, new THREE.SphereGeometry(r, 10, 8), { x: x + dx * Math.cos(turn) + dz * Math.sin(turn), y: y + 0.45 + r * 0.7, z: z - dx * Math.sin(turn) + dz * Math.cos(turn) }, R.pearl);
}

/** An anemone's crown of tentacles, about the origin, reaching out to about `r`. */
export function crown(r: number, n: number, color: string, tip: string, rng: () => number, rings = 2): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let k = 0; k < rings; k++) for (let i = 0; i < n - k * 3; i++) {
    const a = (i / (n - k * 3)) * TAU + k * 0.4 + rng() * 0.25, lean = 0.95 - k * 0.42 + rng() * 0.2, len = r * (0.95 - k * 0.2) * (0.85 + rng() * 0.3), base = r * (0.34 - k * 0.16);
    const g = new THREE.CylinderGeometry(0.07 * r, 0.125 * r, len, 5, 2).translate(0, len / 2, 0), c = g.getAttribute('position') as THREE.BufferAttribute, cols = new Float32Array(c.count * 3), c0 = new THREE.Color(color), c1 = new THREE.Color(tip), cc = new THREE.Color();
    for (let v = 0; v < c.count; v++) { const tt = c.getY(v) / len; cc.copy(c0).lerp(c1, tt * tt); cols.set([cc.r, cc.g, cc.b], v * 3); c.setX(v, c.getX(v) + tt * tt * len * 0.22); }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(-a).multiply(new THREE.Matrix4().makeTranslation(base, 0, 0)).multiply(new THREE.Matrix4().makeRotationZ(-lean)));
    out.push(g);
  }
  return out;
}

/** A branching coral: `levels` of forks from a foot at the origin, about `height` tall. Returns branches and the places of its tips. */
export function branches(height: number, levels: number, spread: number, rng: () => number, thick = 0.09): { geo: THREE.BufferGeometry[]; tips: THREE.Vector3[] } {
  const geo: THREE.BufferGeometry[] = [], tips: THREE.Vector3[] = [], up = new THREE.Vector3(0, 1, 0);
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, level: number): void => {
    const to = from.clone().addScaledVector(dir, len), g = new THREE.CylinderGeometry(r * 0.66, r, len, 5, 1).translate(0, len / 2, 0);
    g.applyMatrix4(new THREE.Matrix4().compose(from, new THREE.Quaternion().setFromUnitVectors(up, dir), new THREE.Vector3(1, 1, 1)));
    geo.push(g);
    if (level >= levels) { tips.push(to); return; }
    const n = level === 0 ? 3 : 2, a0 = rng() * TAU;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i * TAU) / n + (rng() - 0.5) * 0.7, side = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      grow(to, dir.clone().multiplyScalar(1).addScaledVector(side, spread * (0.7 + rng() * 0.6)).normalize(), len * (0.62 + rng() * 0.16), r * 0.66, level + 1);
    }
  };
  grow(new THREE.Vector3(0, -0.3, 0), up.clone(), height * 0.42, height * thick, 0);
  return { geo, tips };
}

/** A tall shell: a cone of whorls. */
export function turret(r: number, h: number, whorls: number): THREE.BufferGeometry {
  const pts: [number, number][] = [[r, 0]];
  for (let i = 0; i < whorls; i++) { const t0 = i / whorls, t1 = (i + 1) / whorls, ra = r * (1 - t0 * 0.93), rb = r * (1 - t1 * 0.93); pts.push([ra * 1.04, h * (t0 + 0.4 / whorls)], [rb * 0.9, h * t1]); }
  pts.push([0.01, h * 1.03]);
  return lathe(pts, 14);
}

/** A starfish lying on y = 0. */
export function starfish(r: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5, rr = i % 2 ? r * 0.36 : r; if (i) s.lineTo(rr * Math.sin(a), rr * Math.cos(a)); else s.moveTo(rr * Math.sin(a), rr * Math.cos(a)); }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: r * 0.1, bevelEnabled: true, bevelSize: r * 0.12, bevelThickness: r * 0.12, bevelSegments: 2, curveSegments: 4 }).rotateX(-Math.PI / 2).translate(0, r * 0.1, 0);
}

/** A tuft of sea grass: blades from the origin, as one geometry. */
export function grass(n: number, h: number, rng: () => number, color: string, tip: string): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], a = new THREE.Color(color), b = new THREE.Color(tip);
  for (let i = 0; i < n; i++) {
    const ang = rng() * TAU, lean = 0.15 + rng() * 0.5, hh = h * (0.6 + rng() * 0.5), w = 0.5 + rng() * 0.3, bx = (rng() - 0.5) * 2.4, bz = (rng() - 0.5) * 2.4, dx = Math.cos(ang), dz = Math.sin(ang), nx = -dz, nz = dx;
    const pt = (t: number, s: number): [number, number, number] => [bx + dx * lean * hh * t * t + nx * w * s * (1 - t * 0.8), hh * t, bz + dz * lean * hh * t * t + nz * w * s * (1 - t * 0.8)];
    for (let k = 0; k < 3; k++) {
      const t0 = k / 3, t1 = (k + 1) / 3, quad = [pt(t0, -1), pt(t0, 1), pt(t1, 1), pt(t0, -1), pt(t1, 1), pt(t1, -1)], cs = [t0, t0, t1, t0, t1, t1];
      quad.forEach((q, j) => { pos.push(...q); const c = a.clone().lerp(b, cs[j]!); col.push(c.r, c.g, c.b); });
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** A mesh of several tinted geometries in one material. */
export function meshOf(material: THREE.Material, parts: readonly (readonly [THREE.BufferGeometry, string | null])[]): THREE.Mesh {
  const b = new Builder();
  for (const [g, c] of parts) b.add(material, c ? tint(g, c) : g);
  return b.build().children[0] as THREE.Mesh;
}
