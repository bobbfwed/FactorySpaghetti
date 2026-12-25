// A deliberately plain 3D design: grey boxes that belts tunnel through, a moving conveyor belt, a
// cartridge for a Control Module and a crate for Ore. It proves the interface and shows how the
// pieces of it fit together. Open with ?design=_example-solid.

import * as THREE from 'three';
import { Builder, beltCrossings, canvasTexture, hexGround, numeral, portalFrame, sweepBelt, tunnelMaterial } from '../../lib/solid';
import { edgeSymmetricNoise, smoothstep } from '../../lib/noise';
import { FACE_VIEWER, type P2, type PieceInfo, type Seat, type SolidDesign } from '../../lib/types';

// Materials are made once and shared: that keeps the draw calls and shader programs few.
const ground = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
const wall = new THREE.MeshStandardMaterial({ color: '#8d929b', roughness: 0.8 });
const roof = new THREE.MeshStandardMaterial({ color: '#6d727c', roughness: 0.7 });
const dark = new THREE.MeshStandardMaterial({ color: '#2b2d33', roughness: 0.6 });
const trim = new THREE.MeshStandardMaterial({ color: '#d9a531', roughness: 0.5 });
const rubber = new THREE.MeshStandardMaterial({ roughness: 0.75 });
const green = new THREE.MeshStandardMaterial({ color: '#92DF7E', roughness: 0.6 });

const BELT = { width: 9, height: 2.2 };
const SPEED = 14;
/** One tread every 6 mm; the texture is 6 mm of belt long. u of sweepBelt is mm, so repeat = 1 / 6. */
const tread = canvasTexture(64, 64, (g, w, h) => {
  g.fillStyle = '#3a3c42'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#54575f'; g.fillRect(0, 0, w * 0.22, h);
}, { repeat: true });
tread.repeat.set(1 / 6, 1);
rubber.map = tread;
const rails = new Map<string, THREE.Material>();
const rail = (color: string): THREE.Material => {
  let m = rails.get(color);
  if (!m) rails.set(color, m = new THREE.MeshStandardMaterial({ color, roughness: 0.45 }));
  return m;
};

/** The building's footprint: half sizes, and its height. */
const HALL: Record<string, { hx: number; hz: number; h: number }> = {
  plateFact: { hx: 15, hz: 13, h: 13 }, sphereFact: { hx: 16, hz: 14, h: 18 }, tesseractFact: { hx: 17, hz: 14, h: 19 }, powerPlant: { hx: 15, hz: 13, h: 13 },
};
const corners = (hx: number, hz: number): P2[] => [{ x: -hx, z: -hz }, { x: hx, z: -hz }, { x: hx, z: hz }, { x: -hx, z: hz }];
const seats = (p: PieceInfo): Seat[] => [-9.4, 0, 9.4].map(x => ({ x, y: TOP + HALL[p.kind]!.h, z: 4, faces: 'fixed' as const }));
const TOP = 3;

const design: SolidDesign = {
  type: 'solid', id: '_example-solid', name: 'Example (3D)', group: 'other',
  blurb: 'Grey boxes with tunnels, a running conveyor and cartridges: only there to prove the viewer.',
  variants: { blank: 2 },
  look: { table: { color: '#3b4048', roughness: 0.9 } },
  beltSize: BELT, beltSurface: BELT.height, beltSpeed: SPEED,

  build(p, variant, rng, belts, filled) {
    const b = new Builder();
    const n = edgeSymmetricNoise(p, { size: 16, seed: Math.floor(rng() * 1e6) });
    // A flat rim at 3 mm: belts and neighbours meet there. A hollow in the second blank, off the belts' way.
    const c = new THREE.Color();
    b.add(ground, hexGround(p, {
      height: (x, z) => 3 - (variant === 1 && belts.length === 0 ? 1.6 * Math.max(0, 1 - Math.hypot(x, z) / 14) : 0),
      color: (x, z) => c.setHSL(0.09, 0.12, 0.42 + n(x, z) * 0.16, THREE.SRGBColorSpace),
    }));
    if (p.mineSlots.length > 0) {
      const [m] = p.hexCentres;
      b.cylinder(dark, 15, 6, { x: m!.x, y: TOP, z: m!.z }, { top: 11 }).cylinder(green, 9, 1, { x: m!.x, y: TOP + 5.6, z: m!.z });
      for (const q of p.ports) if (q.role === 'ore_output') b.box(dark, 6, 0.6, 12, { x: q.x - q.nx * 6, y: TOP, z: q.z - q.nz * 6, yaw: Math.atan2(q.nx, q.nz) });
      for (const s of p.mineSlots) b.cylinder(s.what === 'resource' ? green : trim, 9, 0.8, { x: s.x, y: TOP, z: s.z });
      return b.build(p.kind);
    }
    const hall = HALL[p.kind];
    if (!hall) return b.build(p.kind);
    // The walls let the belts through; frames stand where they pass.
    const { hx, hz, h } = hall, foot = corners(hx, hz);
    // (They start half a millimetre down in the ground: two faces in one plane would flicker.)
    b.box(tunnelMaterial(wall, belts, { height: 9 }), hx * 2, h - 1, hz * 2, { y: TOP - 0.5 });
    b.box(roof, hx * 2 + 1.6, 1.5, hz * 2 + 1.6, { y: TOP + h - 1.5 });
    for (const belt of belts) for (const x of beltCrossings(foot, belt)) b.add(trim, portalFrame(x, { width: BELT.width + 2.4, height: 9, wall: foot }));
    // Posts under belts that beltLift raises.
    if (p.kind === 'sphereFact') for (const belt of belts) for (let s = 5; s < belt.length - 4; s += 8) { const f = belt.at(s); if (f.y > TOP + 1) b.box(dark, 1.4, f.y - TOP, 6, { x: f.x, y: TOP, z: f.z, yaw: Math.atan2(-f.tz, f.tx) }); }
    // Inputs and outputs: a ramp each, an arrow's worth of colour on the outputs.
    for (const s of p.stubs) b.box(s.kind === 'input' ? dark : trim, 8, 0.7, s.length, { x: s.start.x + (s.dir.x * s.length) / 2, y: TOP, z: s.start.z + (s.dir.z * s.length) / 2, yaw: Math.atan2(s.dir.x, s.dir.z) });
    // The power it takes: one light each. The slots for the cartridges, lit when taken.
    for (let i = 0; i < p.power; i++) b.cylinder(trim, 1.2, 2, { x: -hx + 4 + i * 4, y: TOP + h, z: -hz + 4 });
    if (p.kind === 'powerPlant') b.cylinder(dark, 4, 12, { x: 7, y: TOP + h, z: -7 }, { top: 3 }).cylinder(trim, 3.2, 0.5, { x: 7, y: TOP + h + 12, z: -7 });
    seats(p).forEach((s, i) => b.box(i < filled ? trim : dark, 9, 0.5, 13, { x: s.x, y: s.y, z: s.z }));
    return b.build(p.kind);
  },

  parts: {
    belt(b) {
      const g = new Builder(), w = b.size.width / 2, h = b.size.height;
      g.add(rubber, sweepBelt(b, [[-w + 1, 0.2], [-w + 1, h - 0.4], [w - 1, h - 0.4], [w - 1, 0.2]]));
      for (const s of [-1, 1]) { const [i, o] = s < 0 ? [-w, -w + 1] : [w - 1, w]; g.add(rail(b.color), sweepBelt(b, [[i!, 0], [i!, h], [o!, h], [o!, 0]], { caps: true })); }
      // A loose end gets a roller.
      for (const [e, s] of [[b.prev, b.s0 + 1.5], [b.next, b.s1 - 1.5]] as const) {
        if (e.joins !== 'none') continue;
        const f = b.at(s);
        g.add(trim, new THREE.CylinderGeometry(1.3, 1.3, b.size.width + 1, 14).rotateX(Math.PI / 2), { x: f.x, y: f.y + 1.2, z: f.z, yaw: Math.atan2(-f.tz, f.tx) });
      }
      return g.build('belt');
    },
    controlModule(m, seat) {
      const g = new Builder().box(rail(m.color), 8, 7, 12).box(dark, 8.6, 1, 12.6).build('cartridge');
      // In a slot the number turns to the viewer; loose, it lies as the cartridge does.
      const face = new THREE.Group();
      face.name = seat ? FACE_VIEWER : 'number';
      face.position.y = 7.05;
      face.add(numeral(m.n, 8, '#101010'));
      g.add(face);
      return g;
    },
    material(m) {
      const s = { ore: 9, plate: 10, sphere: 11, tesseract: 12 }[m], b = new Builder();
      const mat = rail({ ore: '#92DF7E', plate: '#4CA945', sphere: '#237228', tesseract: '#114218' }[m]);
      if (m === 'ore') b.box(mat, s, s * 0.7, s); else if (m === 'plate') b.box(mat, s * 1.3, 3, s); else if (m === 'sphere') b.add(mat, new THREE.SphereGeometry(s / 2, 24, 16), { y: s / 2 }); else b.add(mat, new THREE.OctahedronGeometry(s / 2), { y: s / 2 });
      return b.build(m);
    },
  },
  // In the Sphere Factory belts run 3 mm up, on posts.
  beltLift: (p, b, s) => (p.kind === 'sphereFact' ? 3 * smoothstep(4, 16, Math.min(s, b.length - s)) : 0),
  moduleSeats: seats,
  meepleSpot: (p, slot) => { const s = p.mineSlots[slot] ?? p.meeple ?? { x: 0, z: 0 }; return { x: s.x, z: s.z, y: p.mineSlots.length > 0 ? TOP + 0.8 : TOP }; },
  materialSpot: (_p, s) => ({ x: s.material.x, z: s.material.z, y: TOP + 0.7 }),
  update(_root, t, what) { if (what === 'belt') tread.offset.x = -((t * SPEED) / 6) % 1; },
};
export default design;
