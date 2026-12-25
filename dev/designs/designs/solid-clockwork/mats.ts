// Clockwork: the materials, colours and the wheel work shared by its pieces and parts.

import * as THREE from 'three';
import { TAU } from '../_shared-E/kit';

/** Tints of the one metal material (vertex colours). */
export const M = {
  brass: '#d0b06a', brassDeep: '#a5844a', bronze: '#72552e', steel: '#c3c7cf', rail: '#a3a8b2', blued: '#2b3f7a', gun: '#3d4048', rose: '#cf9372', dark: '#1d1c20',
} as const;
/** Tints of the one enamel (glossy, not metal) material. */
export const E = {
  cream: '#f0e7d0', ebony: '#17110c', garnet: '#7a1028', walnut: '#4a2c19', walnutDark: '#2c1a0f', yellow: '#ffd21a', felt: '#1e1b22',
  ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218', squares: '#1b8fd0',
} as const;

export const metal = new THREE.MeshStandardMaterial({ name: 'metal', vertexColors: true, metalness: 1, roughness: 0.34 });
export const enamel = new THREE.MeshStandardMaterial({ name: 'enamel', vertexColors: true, metalness: 0, roughness: 0.36, envMapIntensity: 0.4 });
export const wood = new THREE.MeshStandardMaterial({ name: 'wood', vertexColors: true, metalness: 0, roughness: 0.62, envMapIntensity: 0.4 });
/** The mainspring and the heart of a tesseract: gold that glows. */
export const ember = new THREE.MeshStandardMaterial({ name: 'ember', color: '#ffc93a', emissive: '#ff9a00', emissiveIntensity: 0.55, metalness: 0.5, roughness: 0.3 });
/** Unlit, for things that glow. */
export const lamp = new THREE.MeshBasicMaterial({ name: 'lamp', vertexColors: true, toneMapped: false });
export const glass = new THREE.MeshStandardMaterial({ name: 'glass', color: '#e8f6ff', transparent: true, opacity: 0.2, roughness: 0.03, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide });

// ── Wheels ──────────────────────────────────────────────────────────────────────────────────────

export interface WheelOptions {
  /** Height of the teeth (default 0.42 of the pitch). */
  depth?: number;
  /** Windows between this many spokes (0: a solid disc). */
  spokes?: number;
  /** Radius of the hub and width of the rim, in mm. */
  hub?: number; rim?: number;
  /** Teeth leaning one way, as on an escape or ratchet wheel. */
  escape?: boolean;
  /** A hole in the middle instead of spokes and hub (a ring of teeth). */
  bore?: number;
}

/** The outline of a toothed wheel of pitch radius r, a tooth centred on angle 0. */
export function wheelShape(teeth: number, r: number, o: WheelOptions = {}): THREE.Shape {
  const p = TAU / teeth, d = o.depth ?? Math.min(1.7, r * p * 0.42), tip = r + d / 2, root = r - d / 2, s = new THREE.Shape();
  const pt = (a: number, rad: number, first = false): void => { const x = rad * Math.cos(a), y = rad * Math.sin(a); if (first) s.moveTo(x, y); else s.lineTo(x, y); };
  for (let k = 0; k < teeth; k++) {
    const a = k * p;
    if (o.escape) { pt(a - 0.5 * p, root, k === 0); pt(a - 0.06 * p, tip + d * 0.35); pt(a + 0.1 * p, root); } else { pt(a - 0.27 * p, root, k === 0); pt(a - 0.14 * p, tip); pt(a + 0.14 * p, tip); pt(a + 0.27 * p, root); }
  }
  s.closePath();
  if (o.bore) { const h = new THREE.Path(); h.absarc(0, 0, o.bore, 0, TAU, true); s.holes.push(h); return s; }
  const n = o.spokes ?? 0;
  if (n > 0) {
    const hub = o.hub ?? Math.max(1.2, r * 0.22), inner = root - (o.rim ?? Math.max(0.9, r * 0.13)), w = Math.max(0.55, r * 0.085);
    if (inner - hub > 1.2) for (let k = 0; k < n; k++) {
      const a0 = (k * TAU) / n, a1 = ((k + 1) * TAU) / n, g0 = Math.asin(Math.min(0.9, w / inner)), g1 = Math.asin(Math.min(0.9, w / hub)), h = new THREE.Path();
      const steps = Math.max(3, Math.round(((a1 - a0) * inner) / 2.2));
      for (let i = 0; i <= steps; i++) { const a = a0 + g0 + ((a1 - a0 - 2 * g0) * i) / steps; if (i) h.lineTo(inner * Math.cos(a), inner * Math.sin(a)); else h.moveTo(inner * Math.cos(a), inner * Math.sin(a)); }
      for (let i = 2; i >= 0; i--) { const a = a0 + g1 + ((a1 - a0 - 2 * g1) * i) / 2; h.lineTo(hub * Math.cos(a), hub * Math.sin(a)); }
      h.closePath();
      s.holes.push(h);
    }
  }
  return s;
}

const wheels = new Map<string, THREE.BufferGeometry>();
/** A wheel lying flat from y = 0 to `thick`, in white (tint it). */
export function wheel(teeth: number, r: number, thick: number, o: WheelOptions = {}): THREE.BufferGeometry {
  const key = `${teeth}|${r}|${thick}|${JSON.stringify(o)}`;
  let g = wheels.get(key);
  if (!g) wheels.set(key, g = new THREE.ExtrudeGeometry(wheelShape(teeth, r, o), { depth: thick, bevelEnabled: false, curveSegments: 10 }).rotateX(-Math.PI / 2));
  return g;
}

/**
 * The turn (rotation.y) that makes wheel B mesh with wheel A: A at (ax, az) turned by `phaseA`,
 * B at (bx, bz). Their speeds are as teethA to -teethB.
 */
export function meshPhase(ax: number, az: number, teethA: number, phaseA: number, bx: number, bz: number, teethB: number): number {
  // rotation.y turns +x towards -z, so the direction to B as such an angle is:
  const alpha = Math.atan2(-(bz - az), bx - ax);
  const uA = ((alpha - phaseA) * teethA) / TAU;
  return alpha + Math.PI - ((0.5 - uA) * TAU) / teethB;
}

/** Mark an object as turning about its own upright axis: `w` radians a second from `phase`. */
export function spin<T extends THREE.Object3D>(o: T, w: number, phase = 0, axis: 'x' | 'y' | 'z' = 'y'): T {
  o.name = 'spin'; o.userData = { ...o.userData, w, ph: phase, axis }; o.rotation[axis] = phase;
  return o;
}
/** Mark an object as swinging to and fro about its upright axis. */
export function swing<T extends THREE.Object3D>(o: T, w: number, amp: number, phase = 0, axis: 'x' | 'y' | 'z' = 'y'): T {
  o.name = 'swing'; o.userData = { ...o.userData, w, amp, ph: phase, axis }; o.rotation[axis] = phase + amp * 0.6;
  return o;
}

const movers = new WeakMap<THREE.Object3D, THREE.Object3D[]>();
/** Turn everything marked with spin or swing to where it is at time t. */
export function animate(root: THREE.Object3D, t: number): void {
  let list = movers.get(root);
  if (!list) { const l: THREE.Object3D[] = []; root.traverse(o => { if (o.name === 'spin' || o.name === 'swing') l.push(o); }); movers.set(root, list = l); }
  for (const o of list) {
    const u = o.userData as { w: number; ph: number; amp?: number; axis: 'x' | 'y' | 'z' };
    o.rotation[u.axis] = o.name === 'spin' ? u.ph + u.w * t : u.ph + (u.amp ?? 0) * Math.sin(u.w * t + 0.64);
  }
}
