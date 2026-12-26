// Regolith Colony: the loose parts. Belts are troughed conveyors in the owner's colour over their
// whole width, with light arrow heads; a Control Module is a reactor cartridge that is pushed into a
// bay on the roof, its number on a small screen that turns to the viewer; the worker is an
// astronaut; a Teleporter is an airlock gate that stands over the conveyor.
//
// Every part is one or two meshes of the theme's four materials, and exists in a `far` form.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fitted } from '../lib/belts';
import { buriedMesh, buriedPath, buriedShape, TRACE_ORDER, aboveTrace, type BuriedLook } from '../lib/buriedPath';
import { SLOT_END } from '../lib/underground';
import { FACE_VIEWER, type Detail, type Material, type Parts, type PieceBelt, type PieceInfo, type Seat } from '../lib/types';
import { GREEN, TAU, TOP, boltShape, dieFaces, lay, pips, roundedPoly, shade, symbolShape } from '../shared-colony/kit';
import { ALONG, BELT, BELT_LAMP, BELT_PLAIN, C, FINISH, buried, numeralRect, trace } from './materials';
import { bay, tesseract } from './pieces';
import { TILT, standing, type BaySeat, type Screen } from './seats';
import { Bag, Kit, box, cyl, disc, flat, ring, rod, stone, tie, trough } from './shapes';

const quad = (w: number, d: number): THREE.BufferGeometry => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);

// ── Belt ────────────────────────────────────────────────────────────────────────────────────────

/** One mesh of the one conveyor material: the trough in the owner's colour, its ties, and what finishes each end. */
function belt(b: PieceBelt, _p: PieceInfo, detail?: Detail): THREE.Object3D {
  const k = new Kit(detail), w = BELT.width / 2, plain = [0, BELT_PLAIN] as const, lit = [0, BELT_LAMP] as const;
  if (b.buried) {
    // Under the ground: only its two ends are to be seen, each going down into its slot.
    trough(k.belt, b, b.color, k.far, { s1: b.s0 + SLOT_END });
    trough(k.belt, b, b.color, k.far, { s0: b.s1 - SLOT_END });
  } else trough(k.belt, b, b.color, k.far);
  const across = (s: number): number => { const f = b.at(s); return Math.atan2(f.tx, f.tz); };
  if (!k.far && !b.buried) {
    // A tie under every arrow head. Where the belt climbs over another it stands on two legs instead.
    const fit = fitted(b, ALONG), start = b.chainStart * fit;
    for (let u = Math.ceil(start / ALONG - 0.5) * ALONG + ALONG / 2; u < start + (b.s1 - b.s0) * fit; u += ALONG) {
      const s = b.s0 + (u - start) / fit;
      if (s < b.s0 + 1.2 || s > b.s1 - 1.2) continue;
      const f = b.at(s), lift = f.y - TOP;
      if (lift < 0.25) tie(k.belt, b, s);
      else if (lift < 1.3) for (const side of [-1, 1]) k.belt.add(box(1.1, lift + 3.3, 1.4), C.steel, { x: f.x - f.tz * side * (w + 0.35), y: TOP - 2.5, z: f.z + f.tx * side * (w + 0.35), yaw: across(s) }, plain);
    }
  }
  // An end that connects to nothing: a stop with two lamps. A joined end has nothing at all, so the band runs on across the edge.
  for (const [end, s, dir] of [[b.prev, b.s0, 1], [b.next, b.s1, -1]] as const) {
    if (end.joins !== 'none') continue;
    const at = s + dir * 0.75, f = b.at(at), yaw = across(at);
    k.belt.add(box(BELT.width + 1.2, BELT.height + 1, 1.5), C.white, { x: f.x, y: f.y, z: f.z, yaw }, plain);
    if (!k.far) for (const side of [-1, 1]) k.belt.add(quad(1.4, 1.1), C.light, { x: f.x - f.tz * side * (w - 0.6), y: f.y + BELT.height + 1.03, z: f.z + f.tx * side * (w - 0.6), yaw }, lit);
  }
  const out = k.build('belt');
  if (b.buried) {
    const y = TOP + 0.06 + b.index * 0.04;
    out.add(buriedMesh(buriedPath(b, y, b.planned ? PLANNED : PATH, detail), buried));
    if (TRACE) out.add(buriedMesh(buriedPath(b, y, FAINT, detail), trace, TRACE_ORDER));
  }
  return out;
}
/** How a belt's path shows on the ground above it. */
const PATH: BuriedLook = { half: BELT.width / 2, fill: 0.4, edge: 0.85, arrow: 0.7 };
/** The same on a planned route, which is see-through as a whole already. */
const PLANNED: BuriedLook = { ...PATH, fill: 0.75, edge: 1, arrow: 1 };
/** Whether a faint trace of it also shows through the building that stands on it, and how. */
const TRACE = false;
const above = <T extends THREE.Object3D>(o: T): T => (TRACE ? aboveTrace(o) : o);
const FAINT: BuriedLook = { half: BELT.width / 2, fill: 0.07, edge: 0.32, arrow: 0.22, premultiplied: true };

// ── Control Module ──────────────────────────────────────────────────────────────────────────────

/** The body of a reactor cartridge, its foot at `y`. */
function cartridge(k: Kit, color: string, x: number, y: number, z: number): void {
  const n = k.n(10, 6);
  k.hull.add(cyl(2.5, 8.4, n, { caps: 'none' }), color, { x, y, z }, FINISH.player);
  if (!k.far) {
    k.hull.add(cyl(3.9, 0.7, 12, { top: 3.2 }), color, { x, y: y + 5.05, z }, FINISH.player);
    k.hull.add(cyl(2.58, 0.5, n, { caps: 'none' }), C.white, { x, y: y + 6.15, z });
  }
  k.hull.add(cyl(2.56, 0.9, n, { caps: 'none' }), shade(color, 0.4), { x, y: y + 6.9, z }, FINISH.core);
  k.hull.add(cyl(2.65, 0.8, n, { top: 2.1 }), C.dark, { x, y: y + 8.4, z });
}

/** Its screen, `w` wide: a plate in the owner's colour that leans back, a black face, the number. All of it shines, so the number and the colour read in any light. */
function screen(bag: Bag, n: number, color: string, at: THREE.Matrix4, w: number): void {
  bag.add(box(w, 0.6, w).translate(0, -0.6, 0), color, at);
  bag.add(quad(w * 0.82, w * 0.82).translate(0, 0.04, 0), C.black, at);
  bag.add(quad(w * 0.81, w * 0.81).translate(0, 0.1, 0), '#ffffff', at, numeralRect(n));
}
/** Leaning towards the viewer, its lower edge just over the cartridge. */
const lean = (w: number): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(0, (w / 2) * Math.sin(TILT) - 0.5, 0.3).multiply(new THREE.Matrix4().makeRotationX(TILT));
/** The screen of a cartridge that is in no bay (mm). */
const LOOSE: Screen = { size: 13, arm: [0, 0, 0] };

function controlModule(n: number, color: string, seat: Seat | null, detail?: Detail): THREE.Object3D {
  const held = (seat as BaySeat | null)?.screen ?? LOOSE, { size, arm } = held, { foot, pivot } = standing(held, !!seat), k = new Kit(detail);
  cartridge(k, color, 0, foot, 0);
  // The arm that holds the screen.
  if (arm[1] > 0 || arm[0] !== 0 || arm[2] !== 0) k.hull.add(rod([0, foot + 8.6, 0], [arm[0], pivot + 0.7, arm[2]], 1.1), C.dark);
  const out = k.build('cartridge'), top = new Kit(detail), face = new THREE.Group();
  // In a bay the screen turns to whoever looks.
  face.name = seat ? FACE_VIEWER : 'number';
  face.position.set(arm[0], pivot, arm[2]);
  screen(top.lamp, n, color, lean(size), size);
  for (const m of top.build('').children.slice()) face.add(m);
  out.add(face);
  return out;
}

// ── Materials ───────────────────────────────────────────────────────────────────────────────────

function material(m: Material, detail?: Detail): THREE.Object3D {
  const k = new Kit(detail);
  if (m === 'ore') {
    // A lump of raw ore: three-sided, as its symbol is: a triangle from above, a slab from any side, its point to the far side.
    k.hull.add(cyl(8.4, 4.4, 3, { top: 5.4 }).rotateY(Math.PI), GREEN.ore, null, FINISH.paint, true);
    if (!k.far) k.hull.add(cyl(5.3, 0.5, 3, { top: 4.2 }).rotateY(Math.PI), '#b6f0a4', { y: 4.4 }, FINISH.paint, true);
    k.hull.add(new THREE.ConeGeometry(1.5, 2.6, 4, 1, true).translate(0, 1.3, 0), '#c9f7bb', { x: -1.4, y: 4.6, z: 1.2, roll: 0.25 }, FINISH.core, true);
    k.hull.add(new THREE.ConeGeometry(1.1, 2, 4, 1, true).translate(0, 1, 0), '#a6e894', { x: 1.5, y: 4.6, z: 0.4, roll: -0.3, yaw: 1 }, FINISH.core, true);
  } else if (m === 'plate') {
    // Two pressed plates, slanted as the symbol is.
    const round = k.far ? 0 : 0.8, one = (): THREE.BufferGeometry => lay(roundedPoly([[-3.4, 4.2], [7.6, 4.2], [3.4, -4.2], [-7.6, -4.2]], round), 1.5, 2);
    k.hull.add(one(), GREEN.plate, null, FINISH.gloss);
    k.hull.add(one(), GREEN.plate, { x: 0.9, y: 1.9, z: -0.5 }, FINISH.gloss);
    k.hull.add(flat(roundedPoly([[-3.2, 4.3], [7.5, 4.3], [3.2, -4.3], [-7.5, -4.3]], 0)).translate(0, 0.2, 0), C.black, { x: 0.45, y: 1.5, z: -0.25 });
    k.hull.add(box(10.4, 0.4, 0.3).translate(0.45, 1.5, 4.1), C.black);
  } else if (m === 'sphere') {
    k.hull.add(new THREE.SphereGeometry(4.3, k.n(16, 10), k.n(10, 6)), GREEN.sphere, { y: 4.3 }, FINISH.gloss);
  } else {
    // The prize: a cube of dark green bars round a lit cube, floating.
    const t = tesseract(7, detail, false);
    t.position.y = 5;
    const out = new THREE.Group();
    out.name = 'tesseract';
    out.add(t);
    return out;
  }
  return k.build(m);
}

/** Material under the ground: its symbol, faint. */
function buriedMaterial(m: Material): THREE.Object3D {
  const out = new THREE.Group(), shape = (size: number): THREE.BufferGeometry => flat(symbolShape(m, size), 6);
  const g = mergeGeometries([buriedShape(shape(11.4), C.white, 0.5, 0.26), buriedShape(shape(9), GREEN[m], 0.85, 0.28)].map(x => { x.deleteAttribute('uv'); return x; }));
  out.add(buriedMesh(g, buried));
  return out;
}

// ── The rest ────────────────────────────────────────────────────────────────────────────────────

/** An astronaut, 13 mm tall, in the player's colour. */
function meeple(color: string, detail?: Detail): THREE.Object3D {
  const k = new Kit(detail), suit = FINISH.player;
  if (k.far) {
    k.hull.add(box(5.6, 4.4, 2.4), color, { y: 0 }, suit);
    k.hull.add(cyl(3, 6, 6, { top: 2.7, caps: 'none' }), color, { y: 3.8 }, suit);
    for (const s of [-1, 1]) k.hull.add(box(1.7, 4.4, 1.9), color, { x: s * 3.9, y: 4.4 }, suit);
    k.hull.add(box(5, 5.4, 2.4), C.white, { y: 4.8, z: -2.9 });
    k.hull.add(new THREE.SphereGeometry(2.75, 6, 4), C.white, { y: 10.9 });
    k.hull.add(box(3.2, 2.4, 0.9), C.foil, { y: 9.9, z: 2.1 }, FINISH.foil);
    return k.build('astronaut');
  }
  for (const s of [-1, 1]) {
    k.hull.add(box(2.3, 1.1, 3.2), C.shell, { x: s * 1.7, z: 0.3 });
    k.hull.add(box(2.1, 4.2, 2.3), color, { x: s * 1.7, y: 1 }, suit);
    // Arms, a little out from the body, and gloves.
    k.hull.add(new THREE.CapsuleGeometry(0.95, 3, 1, 5), color, { x: s * 4.1, y: 6.8, roll: s * 0.3 }, suit);
    k.hull.add(stone(1.05, false), C.shell, { x: s * 4.75, y: 4.6 });
  }
  k.hull.add(new THREE.CapsuleGeometry(3, 2.6, 2, 8), color, { y: 7 }, suit);
  k.hull.add(box(5, 5.4, 2.4), C.white, { y: 4.8, z: -2.9 });
  k.hull.add(box(2.6, 1.6, 0.5), C.dark, { y: 6.6, z: 2.9 });
  k.lamp.add(stone(0.4, false), C.cold, { x: 0.6, y: 7.4, z: 3.2 });
  k.hull.add(new THREE.SphereGeometry(2.75, 10, 6), C.white, { y: 10.9 });
  k.hull.add(new THREE.SphereGeometry(2.25, 8, 4, 0, TAU, 0.5, 1.7).rotateX(Math.PI / 2), C.foil, { y: 10.9, z: 0.75 }, FINISH.foil);
  k.hull.add(cyl(2.8, 0.7, 10, { top: 2.5, caps: 'none' }), color, { y: 9.2 }, suit);
  return k.build('astronaut');
}

/** An airlock gate over the conveyor: half a ball, its open mouth and the field in it towards the building (+x). */
function teleporter(color: string, _buffer: 'input' | 'output', detail?: Detail): THREE.Object3D {
  const k = new Kit(detail), y = 4.2, n = k.n(16, 8);
  k.hull.add(new THREE.SphereGeometry(5.3, k.n(12, 8), k.n(6, 3), 0, Math.PI).rotateY(-Math.PI / 2), color, { x: 1.6, y }, FINISH.player);
  for (const s of [-1, 1]) k.hull.add(box(6.2, 1.3, 1.5), color, { x: -0.6, z: s * 5.25 }, FINISH.player);
  const upright = (g: THREE.BufferGeometry, x: number): THREE.BufferGeometry => g.rotateZ(-Math.PI / 2).translate(x, y, 0);
  k.lamp.add(upright(disc(4.75, n), 1.62), shade(color, 0.62));
  k.hull.add(upright(ring(4.7, 5.5, n), 1.66), C.white);
  if (!k.far) {
    for (const [a, c] of [[3.1, 3.6], [1.5, 2]] as const) k.lamp.add(upright(ring(a, c, n), 1.7), '#ffffff');
    // A rib over its back.
    k.hull.add(new THREE.TorusGeometry(5.36, 0.32, 4, 8, Math.PI).rotateY(Math.PI / 2).translate(1.6, y, 0), C.white);
  }
  return k.build('teleporter');
}

function powerToken(detail?: Detail): THREE.Object3D {
  const k = new Kit(detail), n = k.n(24, 12);
  k.hull.add(cyl(11, 1.9, n), C.dark);
  k.hull.add(ring(9, 10.6, n), C.foil, { y: 1.93 }, FINISH.foil);
  k.hull.add(disc(9, n), C.black, { y: 1.94 });
  k.lamp.add(flat(boltShape(14.5)), C.power, { y: 2 });
  if (!k.far) for (let i = 0; i < 12; i++) k.lamp.add(quad(0.5, 1.3), '#b89a20', { x: Math.cos((i / 12) * TAU) * 7.9, y: 1.98, z: Math.sin((i / 12) * TAU) * 7.9, yaw: -(i / 12) * TAU + Math.PI / 2 });
  return k.build('powerToken');
}

/** The first ship that landed: whoever holds it starts. */
function startingPlayer(detail?: Detail): THREE.Object3D {
  const k = new Kit(detail), n = k.n(12, 8);
  const side: (readonly [number, number])[] = k.far ? [[0, 39], [4.4, 32], [6.6, 16], [5, 7.4]] : [[0, 39], [1.6, 37.5], [4.4, 32], [6.2, 25], [6.6, 16], [6.2, 9], [5, 7.4]];
  k.hull.add(new THREE.LatheGeometry(side.map(([r, y]) => new THREE.Vector2(r, y)).reverse(), n), C.white);
  k.hull.add(cyl(6.6, 3.4, n, { top: 5, caps: 'none' }), C.foil, { y: 4 }, FINISH.foil);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
    k.hull.add(rod([c * 5.6, 12, s * 5.6], [c * 15, 0.6, s * 15], 1), C.grey);
    if (k.far) continue;
    k.hull.add(rod([c * 5, 5, s * 5], [c * 12.4, 2.6, s * 12.4], 0.6), C.grey);
    k.hull.add(cyl(2.3, 0.6, 6), C.foil, { x: c * 15, z: s * 15 }, FINISH.foil);
    k.lamp.add(stone(1.25, false), i % 2 ? C.warm : C.cold, { x: Math.cos(a + Math.PI / 4) * 6.1, y: 27 - (i % 2) * 5, z: Math.sin(a + Math.PI / 4) * 6.1 });
  }
  if (!k.far) {
    k.hull.add(cyl(4.2, 3.6, 10, { top: 2.4, caps: 'none' }), C.steel, { y: 1.4 });
    k.lamp.add(disc(2.3, 10).rotateX(Math.PI), C.warm, { y: 4.4 });
    k.hull.add(cyl(6.68, 2, n, { caps: 'none' }), C.dark, { y: 18 });
  }
  if (!k.far) k.lamp.add(stone(0.9, false), C.cold, { y: 39.6 });
  return k.build('lander');
}

/** A rack of eighteen bays, three by six, 1 to 18 from the far left. One piece: the cartridges in it are part of it. */
function moduleTray(color: string, inTray: readonly number[], detail?: Detail): THREE.Object3D {
  const k = new Kit(detail);
  k.hull.add(box(81, 5, 142), C.shell);
  k.hull.add(box(76, 0.5, 137), C.roof, { y: 5 });
  k.hull.add(box(82.4, 1.2, 143.4), color, { y: 0.6 }, FINISH.player);
  for (let n = 1; n <= 18; n++) {
    const x = ((n - 1) % 3 - 1) * 24.5, z = (Math.floor((n - 1) / 3) - 2.5) * 22.4, has = inTray.includes(n);
    bay(k, x, 5.5, z, has);
    if (!has) continue;
    cartridge(k, color, x, 1.6, z);
    screen(k.lamp, n, color, new THREE.Matrix4().makeTranslation(x, 10.5, z).multiply(lean(LOOSE.size)), LOOSE.size);
  }
  return k.build('rack');
}

function die(value: number, detail?: Detail): THREE.Object3D {
  const k = new Kit(detail), h = 8;
  k.hull.add(box(16, 16, 16, true), C.white);
  for (const f of dieFaces(value)) {
    for (const [u, v] of pips(f.value)) {
      const at = new THREE.Vector3(u * 8.4, h + 0.04, v * 8.4).applyQuaternion(f.q);
      k.lamp.add(disc(1.75, k.n(10, 4)).applyQuaternion(f.q).translate(at.x, at.y + h, at.z), C.black);
    }
  }
  return k.build('die');
}

/** The back of a Leverage card: a lever on its fulcrum under the asteroid's sky. */
function cardBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  const r = ((): (() => number) => { let a = 12345; return (): number => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; })();
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#0b1020'); sky.addColorStop(0.62, '#141c33'); sky.addColorStop(1, '#232a3c');
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) { const s = r() < 0.92 ? 1 : 2.2; g.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.7})`; g.beginPath(); g.arc(r() * w, r() * h * 0.74, s * w / 630, 0, 7); g.fill(); }
  // The horizon: regolith, with craters.
  const y0 = h * 0.74;
  const land = g.createLinearGradient(0, y0, 0, h);
  land.addColorStop(0, '#b9b8b3'); land.addColorStop(1, '#6e6f74');
  g.fillStyle = land;
  g.beginPath(); g.moveTo(0, y0 + h * 0.02); g.quadraticCurveTo(w / 2, y0 - h * 0.035, w, y0 + h * 0.02); g.lineTo(w, h); g.lineTo(0, h); g.fill();
  for (let i = 0; i < 9; i++) {
    const x = r() * w, y = y0 + h * 0.05 + r() * h * 0.18, q = (14 + r() * 40) * (w / 630);
    g.fillStyle = 'rgba(70,72,80,0.6)'; g.beginPath(); g.ellipse(x, y, q, q * 0.32, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(235,235,230,0.7)'; g.lineWidth = 2 * (w / 630); g.beginPath(); g.ellipse(x, y, q, q * 0.32, 0, 0.2, 2.9); g.stroke();
  }
  // The lever: a beam on a fulcrum, a small weight lifting a large one.
  const cx = w / 2, cy = h * 0.43, u = (w / 630) * 1.3;
  g.save(); g.translate(cx, cy);
  g.strokeStyle = 'rgba(215,241,255,0.18)'; g.lineWidth = 2 * u;
  for (const q of [120, 170, 220]) { g.beginPath(); g.arc(0, 0, q * u, 0, 7); g.stroke(); }
  g.fillStyle = '#d9a63a';
  g.beginPath(); g.moveTo(-8 * u, 0); g.lineTo(8 * u, 0); g.lineTo(52 * u, 110 * u); g.lineTo(-52 * u, 110 * u); g.fill();
  g.rotate(-0.26);
  g.fillStyle = '#f1f3f5'; g.fillRect(-205 * u, -9 * u, 410 * u, 18 * u);
  g.fillStyle = '#ffd21f'; g.beginPath(); g.arc(0, 0, 15 * u, 0, 7); g.fill();
  g.fillStyle = '#92DF7E'; g.beginPath(); g.moveTo(-190 * u, -12 * u); g.lineTo(-166 * u, -54 * u); g.lineTo(-142 * u, -12 * u); g.fill();
  g.fillStyle = '#237228'; g.strokeStyle = '#7dffa6'; g.lineWidth = 5 * u;
  const s = 46 * u, k = 12 * u;
  g.translate(160 * u, -64 * u);
  g.beginPath(); g.moveTo(0, -s); g.lineTo(k, -k); g.lineTo(s, 0); g.lineTo(k, k); g.lineTo(0, s); g.lineTo(-k, k); g.lineTo(-s, 0); g.lineTo(-k, -k); g.closePath(); g.fill(); g.stroke();
  g.restore();
  // A double border with cut corners.
  for (const [inset, width, color] of [[20, 7, '#d9a63a'], [36, 2.5, 'rgba(241,243,245,0.75)']] as const) {
    const a = inset * u, c = 34 * u;
    g.strokeStyle = color; g.lineWidth = width * u;
    g.beginPath(); g.moveTo(a + c, a); g.lineTo(w - a - c, a); g.lineTo(w - a, a + c); g.lineTo(w - a, h - a - c); g.lineTo(w - a - c, h - a); g.lineTo(a + c, h - a); g.lineTo(a, h - a - c); g.lineTo(a, a + c); g.closePath(); g.stroke();
  }
}

export const parts: Parts = {
  belt,
  controlModule: (m, seat, detail) => above(controlModule(m.n, m.color, seat, detail)),
  meeple: (color, detail) => above(meeple(color, detail)),
  teleporter: (color, buffer, detail) => above(teleporter(color, buffer, detail)),
  material: (m, detail) => above(material(m, detail)), buried: buriedMaterial, powerToken, startingPlayer, moduleTray, die, cardBack,
};
