// Frost Moon: the loose parts. Belts are ribbons of light that goods float along, Control Modules
// are crystals that lock into a socket and carry their number on a badge above them. Everything
// here is drawn with the theme's five materials (world.ts): the player's colour is painted on the
// shape, never a material of its own.

import * as THREE from 'three';
import { beltCrossings, sweepBelt } from '../lib/solid';
import { makeRng } from '../lib/noise';
import { FACE_VIEWER, type Material, type ModuleFace, type Parts, type PieceBelt, type PieceInfo, type Seat } from '../lib/types';
import { TAU, bar, blend, pathMaterial, prism } from '../shared-frost/kit';
import { footprintOf } from './pieces';
import { BELT, Bag, C, RIBBON_PLAIN, TOP, ribbonV, shard, tinted, type Detail, type Sign } from './world';

const M4 = THREE.Matrix4;
const move = (x: number, y: number, z: number): THREE.Matrix4 => new M4().makeTranslation(x, y, z);
const flatDisc = (r: number, sides: number): THREE.BufferGeometry => new THREE.CircleGeometry(r, sides).rotateX(-Math.PI / 2);

// ── Belts: ribbons of light ─────────────────────────────────────────────────────────────────────

/** How far the ribbon's light reaches over the snow beside it, and how much of the snow it covers at the ribbon's edge. */
const SPILL = 2.4, SPILL_ALPHA = 0.5;

function belt(b: PieceBelt, p?: PieceInfo, detail: Detail = 'near'): THREE.Object3D {
  const bag = new Bag(), far = detail === 'far', hw = BELT.width / 2 - 0.6;
  // Loose ends run out to a point; joined ones go on.
  const a = b.prev.joins === 'none' ? b.s0 + 5 : b.s0, e = b.next.joins === 'none' ? b.s1 - 5 : b.s1;
  const step = far ? Math.max(6, (e - a) / 14) : 2.2, dark = blend(b.color, '#05070f', 0.45);
  // Ribbons that brush each other without crossing lie one over the other, never in one plane.
  const over = 0.9 + b.index * 0.02;
  const top = sweepBelt(b, [[-hw, over], [hw, over]], { s0: a, s1: e, step, closed: false }), uv = top.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, ribbonV(uv.getY(i) / (2 * hw)));
  bag.ribbon(tinted(top, b.color));
  if (!far) for (const side of [[[-hw, 0.4], [-hw, over]], [[hw, over], [hw, 0.4]]] as const) bag.ribbon(tinted(sweepBelt(b, side, { s0: a, s1: e, step, closed: false }), dark, [0, RIBBON_PLAIN]));
  for (const [end, s, dir] of [[b.prev, b.s0, 1], [b.next, b.s1, -1]] as const) {
    if (end.joins !== 'none') continue;
    const f = b.at(s + dir * 5), tipAt = b.at(s + dir * 0.6), nx = -f.tz, nz = f.tx;
    const tri = new THREE.BufferGeometry(), p0 = [f.x + nx * hw, f.y + over, f.z + nz * hw], p1 = [f.x - nx * hw, f.y + over, f.z - nz * hw], p2 = [tipAt.x, tipAt.y + over, tipAt.z];
    tri.setAttribute('position', new THREE.Float32BufferAttribute(dir > 0 ? [...p0, ...p2, ...p1] : [...p0, ...p1, ...p2], 3));
    bag.ribbon(tinted(tri, b.color, [0, RIBBON_PLAIN]));
    // The crystal it springs from.
    bag.ribbon(tinted(new THREE.OctahedronGeometry(1.5, 0).scale(1, 1.2, 1).rotateY(0.6).translate(tipAt.x, tipAt.y + 1.4, tipAt.z), blend(b.color, '#ffffff', 0.75), [0, RIBBON_PLAIN]));
  }
  // Its colour on the snow beside it, laid over the snow (two ribbons' lights never add up to white). It
  // comes and goes softly: nothing at an end no other ribbon carries on from or at a building's
  // wall, full strength 6 mm on.
  const foot = p ? footprintOf(p.kind) : null, walls = foot ? beltCrossings(foot, b).map(q => q.s).sort((x, y) => x - y) : [];
  const power = (s: number): number => {
    let f = 1;
    if (b.prev.joins !== 'belt') f = Math.min(f, (s - b.s0 - 1) / 6);
    if (b.next.joins !== 'belt') f = Math.min(f, (b.s1 - 1 - s) / 6);
    for (let i = 0; i + 1 < walls.length; i += 2) {
      if (s > walls[i]! - 0.5 && s < walls[i + 1]! + 0.5) return 0;
      f = Math.min(f, Math.abs(s - walls[i]!) / 5, Math.abs(s - walls[i + 1]!) / 5);
    }
    return Math.max(0, Math.min(1, f));
  };
  {
    const c = blend(b.color, '#ffffff', 0.15), across: [number, number][] = far ? [[hw - 0.4, 1], [hw + SPILL, 0]] : [[hw - 0.4, 1], [hw + 0.9, 0.5], [hw + SPILL, 0]];
    const n = Math.max(1, Math.ceil((b.s1 - b.s0) / (far ? Math.max(6, (b.s1 - b.s0) / 14) : 2.6))), pos: number[] = [], col: number[] = [], y = TOP + 0.1; // over the floors of channels (0.07), under their arrows
    let f0 = b.at(b.s0), k0 = power(b.s0);
    for (let i = 1; i <= n; i++) {
      const s = b.s0 + ((b.s1 - b.s0) * i) / n, f1 = b.at(s), k1 = power(s);
      if (k0 > 0 || k1 > 0) for (const sg of [-1, 1]) for (let k = 1; k < across.length; k++) {
        const [w0, p0] = across[k - 1]!, [w1, p1] = across[k]!;
        const P = (f: typeof f0, w: number): [number, number, number] => [f.x - f.tz * w * sg, y, f.z + f.tx * w * sg];
        const A = P(f0, w0), B = P(f0, w1), Cc = P(f1, w1), D = P(f1, w0), aA = p0 * k0, aB = p1 * k0, aC = p1 * k1, aD = p0 * k1;
        const quad: [[number, number, number], number][] = sg > 0 ? [[A, aA], [B, aB], [Cc, aC], [A, aA], [Cc, aC], [D, aD]] : [[A, aA], [Cc, aC], [B, aB], [A, aA], [D, aD], [Cc, aC]];
        // The colour already multiplied by how much of the snow it covers.
        for (const [q, f] of quad) { const al = f * SPILL_ALPHA; pos.push(...q); col.push(c.r * al, c.g * al, c.b * al, al); }
      }
      f0 = f1; k0 = k1;
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
      bag.halo(g);
    }
  }
  return bag.build('ribbon');
}

// ── Control Modules: crystals ───────────────────────────────────────────────────────────────────

const GEM = { glow: 0.7, rough: 0 } as const;
const BADGE_Y = 15.4, BADGE_TILT = 0.95;
/** The crystal itself, standing on `at`. */
function crystal(bag: Bag, m: ModuleFace, seated: boolean, far: boolean, at: THREE.Matrix4): void {
  const on = (x = 0, y = 0, z = 0, roll = 0, pitch = 0): THREE.Matrix4 => at.clone().multiply(move(x, y, z)).multiply(new M4().makeRotationFromEuler(new THREE.Euler(pitch, 0, roll, 'YXZ')));
  bag.solid(new THREE.LatheGeometry((far ? [[3.2, -1.4], [3.8, 3.4], [0.01, 12]] : [[2.8, -1.4], [3.9, 1.6], [3.3, 7], [0.01, 12]]).map(([x, y]) => new THREE.Vector2(x, y)), 6), on(), m.color, GEM);
  if (!far) {
    bag.solid(shard(1.3, 5.2), on(2.5, -0.4, 0.6, -0.5), m.color, GEM);
    bag.solid(shard(1.1, 4.2), on(-2.1, -0.4, -1.4, 0.5, -0.3), m.color, GEM);
  }
  if (!seated) bag.solid(new THREE.CylinderGeometry(4.2, 4.6, 1.0, 6).translate(0, 0.5, 0), on(0, -1.9), C.navy);
}
/** The number: a disc of dark glass ringed in the owner's colour, the figure in white light. Tipped towards its reader at +z. */
function badge(bag: Bag, m: ModuleFace, far: boolean, at: THREE.Matrix4): void {
  const on = (y: number): THREE.Matrix4 => at.clone().multiply(new M4().makeRotationX(BADGE_TILT)).multiply(move(0, y, 0));
  if (far) bag.glow(flatDisc(5.4, 6), on(0), m.color);
  else bag.glow(new THREE.CylinderGeometry(5.4, 5.4, 0.5, 6).rotateY(Math.PI / 6).translate(0, -0.25, 0), on(0), m.color);
  bag.glow(flatDisc(4.5, 6), on(0.04), '#0b1020');
  bag.sign(`n${m.n}` as Sign, 8.0, on(0.08));
}
function controlModule(m: ModuleFace, seat: Seat | null, detail: Detail = 'near'): THREE.Object3D {
  const far = detail === 'far', body = new Bag(), face = new Bag(), root = new THREE.Group();
  crystal(body, m, !!seat, far, new M4());
  body.build('crystal', root);
  badge(face, m, far, new M4());
  const top = face.build(seat ? FACE_VIEWER : 'badge');
  top.position.y = BADGE_Y;
  root.add(top);
  if (!seat) root.position.y = 2.1;
  const wrap = new THREE.Group();
  wrap.add(root);
  return wrap;
}

// ── The worker: an explorer in a parka ──────────────────────────────────────────────────────────

const CLOTH = { glow: 0.14, rough: 0.5, smooth: true } as const, FUR = { glow: 0.1, rough: 0.6, smooth: true } as const;
function meeple(color: string, detail: Detail = 'near'): THREE.Object3D {
  const bag = new Bag(), far = detail === 'far';
  const coat = (pts: number[][], sides: number): THREE.BufferGeometry => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), sides);
  if (far) {
    bag.solid(coat([[4.2, 0.4], [3.7, 6.2], [2.2, 10.2]], 8), undefined, color, CLOTH);
    bag.solid(new THREE.SphereGeometry(3.4, 7, 4), { y: 11.6 }, color, CLOTH);
    bag.solid(new THREE.CircleGeometry(2.3, 6), { y: 11.5, z: 3.0, pitch: -0.12 }, '#101627');
    return bag.build('explorer');
  }
  for (const s of [-1, 1]) bag.solid(new THREE.SphereGeometry(1, 5, 3).scale(1.5, 1.1, 2.2), { x: s * 1.7, y: 0.9, z: 0.5 }, C.navy, { smooth: true });
  bag.solid(coat([[3.9, 1.2], [4.3, 2.4], [3.6, 6.2], [2.6, 9.2], [2.2, 10.2]], 10), undefined, color, CLOTH);
  bag.solid(new THREE.TorusGeometry(4.15, 0.75, 4, 9).rotateX(Math.PI / 2), { y: 1.7 }, C.frost, FUR);
  // Hood with a fur edge, a face in shadow, two eyes of light.
  bag.solid(new THREE.SphereGeometry(3.4, 9, 5), { y: 11.6 }, color, CLOTH);
  bag.solid(new THREE.TorusGeometry(2.5, 0.75, 4, 9), { y: 11.5, z: 2.4, pitch: -0.12 }, C.frost, FUR);
  bag.solid(new THREE.CircleGeometry(2.3, 9), { y: 11.5, z: 2.75, pitch: -0.12 }, '#101627');
  for (const s of [-1, 1]) bag.glow(new THREE.SphereGeometry(0.45, 4, 2), { x: s * 0.85, y: 11.7, z: 2.95 }, '#c9f6ff');
  // Mittens, and a lantern held out.
  for (const s of [-1, 1]) {
    bag.solid(bar([s * 2.9, 8.2, 0.4], [s * 4.6, 5.6 + (s > 0 ? 1.6 : 0), 1.4 + (s > 0 ? 1.4 : 0)], 1.7), undefined, color, { glow: 0.14, rough: 0.5 });
    bag.solid(new THREE.SphereGeometry(1.1, 5, 3), { x: s * 4.8, y: 5.2 + (s > 0 ? 1.8 : 0), z: 1.6 + (s > 0 ? 1.5 : 0) }, C.frost, FUR);
  }
  bag.solid(new THREE.CylinderGeometry(0.9, 0.9, 0.4, 6).translate(0, 0.2, 0), { x: 4.9, y: 5.4, z: 3.3 }, C.navy);
  bag.glow(new THREE.CylinderGeometry(0.8, 0.8, 1.7, 6).translate(0, 0.85, 0), { x: 4.9, y: 3.7, z: 3.3 }, '#fff0b0');
  bag.solid(new THREE.CylinderGeometry(0.95, 0.95, 0.35, 6).translate(0, 0.17, 0), { x: 4.9, y: 3.4, z: 3.3 }, C.navy);
  return bag.build('explorer');
}

// ── Teleporter: a ring of crystal with a skin of light ──────────────────────────────────────────

function teleporter(color: string, _buffer?: 'input' | 'output', detail: Detail = 'near'): THREE.Object3D {
  const bag = new Bag(), far = detail === 'far', y = 6.2, r = 4.9, film = blend(color, '#ffffff', 0.5);
  // A thick ring, so it shows from the side as well, with a lens of light in it.
  bag.solid(new THREE.TorusGeometry(r, 1.0, far ? 4 : 6, far ? 9 : 16).rotateY(Math.PI / 2).scale(2.6, 1, 1), { y }, color, GEM);
  bag.glow(new THREE.SphereGeometry(r - 0.7, far ? 6 : 10, far ? 3 : 4).scale(0.32, 1, 1), { y }, film);
  if (!far) {
    // Crystals grown out of the ring, the two at its foot standing in the snow.
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + TAU / 10; bag.solid(shard(1.2, 3.6).translate(0, -1.0, 0).rotateX(a), { y: y + Math.cos(a) * r, z: Math.sin(a) * r }, color, GEM); }
    for (const s of [-1, 1]) bag.solid(new THREE.CylinderGeometry(1.6, 2.2, 1.6, 6).translate(0, 0.8, 0), { z: s * 4.4 }, C.navy);
  }
  return bag.build('arch');
}

// ── Ore, Plate, Sphere, Tesseract ───────────────────────────────────────────────────────────────

const JEWEL = { glow: 0.45, rough: 0 } as const;
function material(m: Material, detail: Detail = 'near'): THREE.Object3D {
  const bag = new Bag(), far = detail === 'far';
  if (m === 'ore') {
    // Three crystals grown together: a triangle from above.
    const tri = [0, 1, 2].map((i) => { const a = -Math.PI / 2 + (i * TAU) / 3; return { x: Math.cos(a) * 7.2, z: Math.sin(a) * 7.2 + 0.9 }; });
    for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + (i * TAU) / 3; bag.solid(shard(3.1, 5.4 + (i === 0 ? 1.4 : 0), far), { x: Math.cos(a) * 3.5, y: 0.4, z: Math.sin(a) * 3.5 + 0.9, yaw: a }, C.ore, JEWEL); }
    bag.solid(prism(tri, 1.5, far ? 0 : 0.4), undefined, C.ore, JEWEL);
  } else if (m === 'plate') {
    // A pane cut out of square.
    bag.solid(prism([{ x: -4.2, z: -4.4 }, { x: 7.8, z: -4.4 }, { x: 4.2, z: 4.4 }, { x: -7.8, z: 4.4 }], 2.4, far ? 0 : 0.7), undefined, C.plate, { glow: 0.4, rough: 0 });
    bag.glow(prism([{ x: -2.6, z: -2.4 }, { x: 4.6, z: -2.4 }, { x: 2.6, z: 2.4 }, { x: -4.6, z: 2.4 }], 0.06), { y: 2.42 }, '#8fe08a');
  } else if (m === 'sphere') {
    bag.solid(new THREE.SphereGeometry(4.5, far ? 8 : 16, far ? 5 : 10), { y: 4.9 }, C.sphere, { glow: 0.55, rough: 0, smooth: true });
    bag.glow(far ? new THREE.RingGeometry(5.5, 6.0, 10).rotateX(-Math.PI / 2) : new THREE.TorusGeometry(5.75, 0.2, 4, 24).rotateX(Math.PI / 2), { y: 4.9, roll: 0.3, pitch: 0.2 }, '#7fdc86');
  } else {
    // The prize: a cube of dark green glass standing on its corner, a cube of light inside it.
    const a = 3.4, turn = new M4().makeTranslation(0, 6.2, 0).multiply(new M4().makeRotationFromEuler(new THREE.Euler(0.62, 0, 0.5)));
    const corners: [number, number, number][] = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map((z): [number, number, number] => [x * a, y * a, z * a])));
    if (far) {
      bag.solid(new THREE.BoxGeometry(a * 2, a * 2, a * 2), turn, '#1b6a30', { glow: 0.5, rough: 0 });
      // A window of light in each of its six faces.
      for (const [rx, ry] of [[0, 0], [0, Math.PI], [0, Math.PI / 2], [0, -Math.PI / 2], [Math.PI / 2, 0], [-Math.PI / 2, 0]] as const) bag.glow(new THREE.PlaneGeometry(a * 1.25, a * 1.25).translate(0, 0, a + 0.05).rotateX(rx).rotateY(ry), turn, '#d9ffcf');
    } else {
      for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if ([0, 1, 2].filter(q => corners[i]![q] !== corners[j]![q]).length === 1) bag.solid(bar(corners[i]!, corners[j]!, 0.72), turn, '#1b6a30', { glow: 0.5, rough: 0 });
      for (const c of corners) bag.solid(bar(c, [c[0] * 0.36, c[1] * 0.36, c[2] * 0.36], 0.34), turn, '#1b6a30', { glow: 0.5, rough: 0 });
      bag.glow(new THREE.BoxGeometry(a * 1.05, a * 1.05, a * 1.05), turn, '#d9ffcf');
      for (const c of corners) bag.glow(new THREE.OctahedronGeometry(0.55, 0), turn.clone().multiply(move(c[0], c[1], c[2])), '#8fe89a');
    }
    bag.glow(new THREE.RingGeometry(2.6, 3.2, 6).rotateX(-Math.PI / 2), { y: 0.1 }, '#3f9d4e');
  }
  return bag.build(m);
}

// ── Power Token, starting player, tray, dice, card ──────────────────────────────────────────────

function powerToken(): THREE.Object3D {
  const bag = new Bag();
  bag.solid(new THREE.CylinderGeometry(10.4, 11, 2.0, 6).translate(0, 1, 0), undefined, C.navy);
  bag.glow(new THREE.RingGeometry(8.7, 9.5, 6).rotateX(-Math.PI / 2), { y: 2.04, yaw: Math.PI / 6 }, C.gold);
  bag.sign('bolt', 12.5, { y: 2.06 });
  return bag.build('token');
}

const PALE = '#cfe2f3';
function startingPlayer(detail: Detail = 'near'): THREE.Object3D {
  // First light: a tall needle of ice with a star turning over it.
  const bag = new Bag(), far = detail === 'far', root = new THREE.Group();
  bag.solid(new THREE.CylinderGeometry(12, 13.5, 2.4, 6).translate(0, 1.2, 0), undefined, C.navy);
  bag.glow(new THREE.RingGeometry(10.2, 11.2, 6).rotateX(-Math.PI / 2), { y: 2.44, yaw: Math.PI / 6 }, C.gold);
  bag.solid(new THREE.LatheGeometry([[6.2, 2.2], [7.0, 6], [4.6, 22], [0.01, 31]].map(([x, y]) => new THREE.Vector2(x, y)), 6), undefined, PALE, { glow: 0.2, rough: 0.05 });
  if (!far) {
    for (let i = 0; i < 3; i++) { const a = (i * TAU) / 3 + 0.5; bag.solid(shard(2.6, 13), { x: Math.cos(a) * 7.6, y: 2, z: Math.sin(a) * 7.6, yaw: -a }, PALE, { glow: 0.2, rough: 0.05 }); }
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + TAU / 10; bag.glow(bar([Math.cos(a) * 6.6, 6, Math.sin(a) * 6.6], [Math.cos(a) * 4.4, 22, Math.sin(a) * 4.4], 0.34), undefined, '#ffe9a0'); bag.glow(bar([Math.cos(a) * 4.4, 22, Math.sin(a) * 4.4], [0, 31.2, 0], 0.3), undefined, '#ffe9a0'); }
  }
  bag.build('needle', root);
  const shape = new THREE.Shape();
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, r = i % 2 ? 1.5 : 5.2; if (i) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r); else shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const star = new Bag().glow(new THREE.ExtrudeGeometry(shape, { depth: 1.0, bevelEnabled: false }).translate(0, 0, -0.5), undefined, '#ffe680').build('star');
  star.position.y = 36.5;
  root.add(star);
  return root;
}

const cell = (n: number): { x: number; z: number } => ({ x: ((n - 1) % 3 - 1) * 25, z: (Math.floor((n - 1) / 3) - 2.5) * 22.4 });
function moduleTray(color: string, inTray: readonly number[], detail: Detail = 'near'): THREE.Object3D {
  const bag = new Bag(), far = detail === 'far', w = 80, d = 140;
  // A slab of ice with eighteen sockets; its near edge wears the owner's colour.
  bag.solid(prism([{ x: -w / 2 + 5, z: -d / 2 }, { x: w / 2 - 5, z: -d / 2 }, { x: w / 2, z: -d / 2 + 5 }, { x: w / 2, z: d / 2 - 5 }, { x: w / 2 - 5, z: d / 2 }, { x: -w / 2 + 5, z: d / 2 }, { x: -w / 2, z: d / 2 - 5 }, { x: -w / 2, z: -d / 2 + 5 }], 5.5, far ? 0 : 1), undefined, PALE, { glow: 0.14, rough: 0.1 });
  bag.glow(new THREE.BoxGeometry(w - 16, 1.2, 1.2), { y: 5.2, z: d / 2 - 3.2 }, color);
  for (let n = 1; n <= 18; n++) {
    const c = cell(n), full = inTray.includes(n);
    bag.solid(flatDisc(5.4, 6), { x: c.x, y: 5.54, z: c.z }, full ? C.navyLight : '#0c1222');
    bag.glow(new THREE.RingGeometry(5.5, 6.2, 6).rotateX(-Math.PI / 2), { x: c.x, y: 5.56, z: c.z, yaw: Math.PI / 6 }, full ? C.light : '#6f87a6');
    if (!full) continue;
    const m: ModuleFace = { n, color, owner: 'blue' }, at = move(c.x, 5.3 + 2.1, c.z);
    crystal(bag, m, false, far, at);
    badge(bag, m, far, at.clone().multiply(move(0, BADGE_Y, 0)));
  }
  return bag.build('tray');
}

function die(value: number, detail: Detail = 'near'): THREE.Object3D {
  const bag = new Bag(), s = 16, h = s / 2, far = detail === 'far';
  bag.solid(prism([{ x: -h, z: -h }, { x: h, z: -h }, { x: h, z: h }, { x: -h, z: h }], s, far ? 0 : 1.6), undefined, '#dcecfa', { glow: 0.1, rough: 0.05 });
  const rest = [1, 2, 3, 4, 5, 6].filter(v => v !== value && v !== 7 - value), l = rest[0]!, r = rest.find(v => v !== l && v !== 7 - l)!;
  const sides: [number, THREE.Matrix4][] = [
    [value, move(0, s + 0.05, 0)], [7 - value, new M4().makeRotationX(Math.PI).setPosition(0, -0.05, 0)],
    [l, new M4().makeRotationZ(-Math.PI / 2).setPosition(h + 0.05, h, 0)], [7 - l, new M4().makeRotationZ(Math.PI / 2).setPosition(-h - 0.05, h, 0)],
    [r, new M4().makeRotationX(Math.PI / 2).setPosition(0, h, h + 0.05)], [7 - r, new M4().makeRotationX(-Math.PI / 2).setPosition(0, h, -h - 0.05)],
  ];
  const spots: Record<number, [number, number][]> = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
  for (const [v, m] of sides) for (const [x, z] of spots[v]!) bag.solid(flatDisc(v === 1 ? 2.4 : 1.7, far ? 4 : 6), m.clone().multiply(move(x * 4.0, 0, z * 4.0)), C.navy);
  return bag.build('die');
}

/** The back of a Leverage card: the same either way up. The aurora over a horizon of ice, and again below it. */
function cardBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  const r = makeRng(77);
  g.fillStyle = '#e9f1f8'; g.fillRect(0, 0, w, h);
  g.save(); g.beginPath(); g.roundRect(30, 30, w - 60, h - 60, 30); g.clip();
  const half = (): void => {
    const sky = g.createLinearGradient(0, 30, 0, h / 2);
    sky.addColorStop(0, '#070b1c'); sky.addColorStop(0.55, '#14204a'); sky.addColorStop(1, '#2a2f6a');
    g.fillStyle = sky; g.fillRect(0, 0, w, h / 2);
    for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,255,255,${0.35 + r() * 0.6})`; g.beginPath(); g.arc(r() * w, 30 + r() * h * 0.36, 0.7 + r() * 1.7, 0, TAU); g.fill(); }
    // Curtains of light.
    g.globalCompositeOperation = 'lighter';
    for (const [x0, col, amp] of [[90, '80,255,170', 70], [250, '70,230,255', 100], [400, '190,110,255', 80], [520, '90,255,190', 60]] as const) {
      for (let i = 0; i < 46; i++) {
        const x = x0 + (i - 23) * 5 + Math.sin(i * 0.5) * 18, top = 70 + Math.sin(i * 0.33 + x0) * 36, len = amp * 2.4 + Math.sin(i * 0.8) * 40;
        const gr = g.createLinearGradient(0, top, 0, top + len);
        gr.addColorStop(0, `rgba(${col},0)`); gr.addColorStop(0.3, `rgba(${col},0.22)`); gr.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gr; g.fillRect(x, top, 7, len);
      }
    }
    g.globalCompositeOperation = 'source-over';
    // The horizon: spires of ice, pale against the sky.
    g.fillStyle = '#9fc4e6';
    g.beginPath(); g.moveTo(0, h / 2);
    let x = 0;
    while (x < w) { const sw = 22 + r() * 46, sh = 30 + r() * r() * 150; g.lineTo(x, h / 2 - 12); g.lineTo(x + sw * 0.45, h / 2 - sh); g.lineTo(x + sw, h / 2 - 12); x += sw; }
    g.lineTo(w, h / 2); g.closePath(); g.fill();
    g.fillStyle = '#dcefff';
    g.beginPath(); g.moveTo(0, h / 2); x = -10;
    while (x < w) { const sw = 30 + r() * 60, sh = 16 + r() * 60; g.lineTo(x, h / 2 - 4); g.lineTo(x + sw * 0.55, h / 2 - sh); g.lineTo(x + sw, h / 2 - 4); x += sw; }
    g.lineTo(w, h / 2); g.closePath(); g.fill();
  };
  half();
  g.translate(w, h); g.rotate(Math.PI); half();
  g.restore();
  // The middle: a six-sided crystal with the star of the Tesseract in it.
  g.save(); g.translate(w / 2, h / 2);
  const hex = (rad: number): void => { g.beginPath(); for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + TAU / 10; if (i) g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); else g.moveTo(Math.cos(a) * rad, Math.sin(a) * rad); } g.closePath(); };
  hex(104); g.fillStyle = '#0c1430'; g.fill(); g.strokeStyle = '#e9f6ff'; g.lineWidth = 8; g.stroke();
  hex(84); g.strokeStyle = '#7fe3d0'; g.lineWidth = 3; g.stroke();
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + TAU / 10; g.strokeStyle = 'rgba(160,220,255,0.5)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * 84, Math.sin(a) * 84); g.stroke(); }
  g.fillStyle = '#f4fbff'; g.fill(pathMaterial('tesseract', 104));
  g.fillStyle = '#7fe3d0'; g.fill(pathMaterial('tesseract', 46));
  g.restore();
  g.strokeStyle = '#0c1430'; g.lineWidth = 6; g.beginPath(); g.roundRect(30, 30, w - 60, h - 60, 30); g.stroke();
  for (const q of [0, 1]) {
    g.save(); g.translate(w / 2, h / 2); g.rotate(q * Math.PI); g.translate(0, h / 2 - 78);
    g.fillStyle = '#e9f6ff'; g.font = '700 30px "Segoe UI", Roboto, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('L E V E R A G E', 0, 0);
    g.restore();
  }
}

export const parts: Parts = { belt, controlModule, meeple, teleporter, material, powerToken, startingPlayer, moduleTray, die, cardBack };
