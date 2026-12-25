// Regolith Colony: the loose parts. Belts are troughed conveyors whose rails glow in the owner's
// colour; a Control Module is a reactor cartridge that is pushed into a bay on the roof, its number
// on a small screen that turns to the viewer; the worker is an astronaut; a Teleporter is an airlock
// gate that stands over the conveyor.

import * as THREE from 'three';
import { Builder, numeral, sweepBelt } from '../../lib/solid';
import { FACE_VIEWER, type Material, type Parts, type PieceBelt, type Seat } from '../../lib/types';
import { GREEN, TAU, TOP, bar, boltShape, dieFaces, lay, pips, rectShape, roundedPoly, shade } from '../_shared-C/kit';
import { BELT, C, TROUGH, beltMaterial, facets, foil, lamp, paint, playerPaint } from './materials';
import { bay, tesseract } from './pieces';

function plain<T extends THREE.BufferGeometry>(g: T): T {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, 0, 0);
  return g;
}

// ── Belt ────────────────────────────────────────────────────────────────────────────────────────

function belt(b: PieceBelt): THREE.Object3D {
  const g = new Builder(), w = BELT.width / 2;
  g.add(beltMaterial(b.color), sweepBelt(b, TROUGH, { closed: false }));
  const across = (s: number): number => { const f = b.at(s); return Math.atan2(f.tx, f.tz); };
  // Feet every 9 mm of the chain; under an arch they grow into legs.
  for (let u = Math.ceil((b.chainStart - 4.5) / 9) * 9 + 4.5; u < b.chainStart + (b.s1 - b.s0); u += 9) {
    const s = b.s0 + u - b.chainStart;
    if (s < b.s0 + 1 || s > b.s1 - 1) continue;
    const f = b.at(s);
    for (const side of [-1, 1]) g.box(paint, 1.1, f.y - TOP + 1.1, 1.5, { x: f.x - f.tz * side * (w + 0.4), y: TOP, z: f.z + f.tx * side * (w + 0.4), yaw: across(s) + Math.PI / 2 }, C.steel);
  }
  // Each end: a coupling where it is joined, a stop with two lamps where it ends loose.
  for (const [end, s, dir] of [[b.prev, b.s0, 1], [b.next, b.s1, -1]] as const) {
    const loose = end.joins === 'none', at = s + dir * (loose ? 0.75 : 0.24), f = b.at(at), yaw = across(at);
    if (!loose) { g.box(paint, BELT.width + 0.9, BELT.height + 0.35, 0.48, { x: f.x, y: f.y, z: f.z, yaw }, C.white); continue; }
    g.box(paint, BELT.width + 1.2, BELT.height + 1, 1.5, { x: f.x, y: f.y, z: f.z, yaw }, C.white);
    g.box(paint, BELT.width - 2.4, BELT.height + 1.3, 1.1, { x: f.x, y: f.y, z: f.z, yaw }, C.dark);
    for (const side of [-1, 1]) g.box(lamp, 1.3, 0.5, 1.56, { x: f.x - f.tz * side * (w - 0.1), y: f.y + BELT.height + 1, z: f.z + f.tx * side * (w - 0.1), yaw }, C.light);
  }
  return g.build('belt');
}

// ── Control Module ──────────────────────────────────────────────────────────────────────────────

/** A reactor cartridge. `up`: how far its foot is below the origin (it stands 5 mm deep in a bay). */
function cartridge(n: number, color: string, seated: boolean, turning: boolean): THREE.Object3D {
  const g = new Builder(), foot = seated ? -5 : 0, body = playerPaint(color);
  g.cylinder(body, 2.5, 8.4, { y: foot }, { sides: 20 });
  g.cylinder(body, 3.9, 0.7, { y: foot + 5.05 }, { sides: 24, top: 3.2 });
  for (const y of [6.3, 7.7]) g.add(paint, plain(new THREE.CylinderGeometry(2.58, 2.58, 0.5, 20, 1, true)), { y: foot + y }, C.white);
  g.add(lamp, new THREE.CylinderGeometry(2.55, 2.55, 0.7, 20, 1, true), { y: foot + 7 }, shade(color, 0.45).getStyle());
  g.cylinder(paint, 2.65, 0.8, { y: foot + 8.4 }, { top: 2.1, sides: 20, color: C.dark });
  const out = g.build('cartridge');
  // The screen: it leans back and (in a bay) turns to whoever looks.
  const face = new THREE.Group(), lean = new THREE.Group(), s = new Builder();
  face.name = turning ? FACE_VIEWER : 'number';
  face.position.y = foot + 8.9;
  lean.rotation.x = 0.6;
  lean.position.set(0, 2.2, 0.3);
  s.add(body, lay(rectShape(9.6, 9.6, 2.3), 0.6), { y: -0.6 });
  s.add(paint, plain(lay(rectShape(7.6, 7.6, 1.5), 0.12)), {}, C.black);
  const screen = s.build('screen');
  const num = numeral(n, 7.3, '#ffffff', { glow: true, weight: 800 });
  num.position.y = 0.16;
  num.userData['shadow'] = false;
  lean.add(screen, num);
  face.add(lean);
  out.add(face);
  return out;
}

// ── Materials ───────────────────────────────────────────────────────────────────────────────────

const ball = new THREE.MeshStandardMaterial({ name: 'sphere', color: GREEN.sphere, emissive: GREEN.sphere, emissiveIntensity: 0.12, roughness: 0.22, metalness: 0.35 });
const sheet = new THREE.MeshStandardMaterial({ name: 'plate', color: GREEN.plate, roughness: 0.38, metalness: 0.45 });

function material(m: Material): THREE.Object3D {
  const g = new Builder();
  if (m === 'ore') {
    // A lump of raw ore: three-sided, as its symbol is.
    // (A thick three-sided block, its point to the far side as on the symbol: a triangle from above, a slab from any side.)
    const lump = new THREE.CylinderGeometry(5.4, 8.4, 4.4, 3, 1).rotateY(Math.PI).translate(0, 2.2, 0);
    g.add(facets, lump.toNonIndexed(), {}, GREEN.ore);
    g.add(facets, new THREE.CylinderGeometry(4.2, 5.3, 0.5, 3, 1).rotateY(Math.PI).translate(0, 4.6, 0), {}, '#b6f0a4');
    g.add(facets, new THREE.ConeGeometry(1.5, 2.6, 4).translate(0, 1.3, 0), { x: -1.4, y: 4.6, z: 1.2, roll: 0.25 }, '#c9f7bb');
    g.add(facets, new THREE.ConeGeometry(1.1, 2, 4).translate(0, 1, 0), { x: 1.5, y: 4.6, z: 0.4, roll: -0.3, yaw: 1 }, '#a6e894');
  } else if (m === 'plate') {
    // Two pressed plates, slanted as the symbol is.
    const one = (): THREE.BufferGeometry => lay(roundedPoly([[-3.4, 4.2], [7.6, 4.2], [3.4, -4.2], [-7.6, -4.2]], 0.8), 1.5);
    g.add(sheet, one(), { y: 0 }).add(sheet, one(), { x: 0.9, y: 1.9, z: -0.5 });
    g.add(paint, plain(lay(roundedPoly([[-3.2, 4.3], [7.5, 4.3], [3.2, -4.3], [-7.5, -4.3]], 0.8), 0.4)), { x: 0.45, y: 1.5, z: -0.25 }, C.black);
  } else if (m === 'sphere') {
    g.add(ball, new THREE.SphereGeometry(4.3, 28, 18), { y: 4.3 });
  } else {
    // The prize: a cube of dark green bars round a lit cube that turns the other way, floating.
    const t = tesseract(7, 0.1, false);
    t.position.y = 5;
    const out = new THREE.Group();
    out.name = 'tesseract';
    out.add(t);
    return out;
  }
  return g.build(m);
}

// ── The rest ────────────────────────────────────────────────────────────────────────────────────

/** An astronaut, 13 mm tall, in the player's colour. */
function meeple(color: string): THREE.Object3D {
  const g = new Builder(), suit = playerPaint(color);
  for (const s of [-1, 1]) {
    g.box(paint, 2.3, 1.1, 3.2, { x: s * 1.7, z: 0.3 }, C.shell);
    g.box(suit, 2.1, 4.2, 2.3, { x: s * 1.7, y: 1 });
    // Arms, a little out from the body, and gloves.
    g.add(suit, new THREE.CapsuleGeometry(0.95, 3, 3, 8), { x: s * 4.1, y: 6.8, roll: s * 0.3 });
    g.add(paint, plain(new THREE.SphereGeometry(1.05, 8, 6)), { x: s * 4.75, y: 4.6 }, C.shell);
  }
  g.add(suit, new THREE.CapsuleGeometry(3, 2.6, 4, 12), { y: 7 });
  g.box(paint, 5, 5.4, 2.4, { y: 4.8, z: -2.9 }, C.white);
  g.box(paint, 2.6, 1.6, 0.5, { y: 6.6, z: 2.9 }, C.dark);
  g.add(lamp, new THREE.SphereGeometry(0.4, 6, 5), { x: 0.6, y: 7.4, z: 3.2 }, C.cold);
  g.add(paint, plain(new THREE.SphereGeometry(2.75, 16, 12)), { y: 10.9 }, C.white);
  g.add(foil, new THREE.SphereGeometry(2.25, 14, 10, 0, TAU, 0.5, 1.7).rotateX(Math.PI / 2), { y: 10.9, z: 0.75 });
  g.add(suit, new THREE.CylinderGeometry(2.5, 2.8, 0.7, 14), { y: 9.2 });
  return g.build('astronaut');
}

/** An airlock gate over the conveyor: its field faces the building (+x). */
function teleporter(color: string, buffer: 'input' | 'output'): THREE.Object3D {
  const g = new Builder(), frame = playerPaint(color);
  // Half a ball over the conveyor, its open mouth towards the building: a shell from behind, a
  // lit ring from the side, a glowing field from the front.
  void buffer;
  const y = 4.2, shell = (r: number): THREE.BufferGeometry => new THREE.SphereGeometry(r, 24, 14, 0, Math.PI).rotateY(-Math.PI / 2).translate(1.6, y, 0);
  g.add(frame, shell(5.3));
  g.add(paint, plain(shell(4.7).scale(1, 1, 1)), {}, C.black);
  for (const s of [-1, 1]) g.box(frame, 6.2, 1.3, 1.5, { x: -0.6, z: s * 5.25 });
  g.add(paint, plain(new THREE.TorusGeometry(5.05, 0.55, 8, 30).rotateY(Math.PI / 2).translate(1.7, y, 0)), {}, C.white);
  g.add(lamp, new THREE.CircleGeometry(4.6, 30).rotateY(Math.PI / 2).translate(1.2, y, 0), {}, shade(color, 0.62).getStyle());
  for (const [a, c, at] of [[3.1, 3.6, 1.3], [1.5, 2, 1.4]] as const) g.add(lamp, new THREE.RingGeometry(a, c, 26).rotateY(Math.PI / 2).translate(at, y, 0), {}, '#ffffff');
  g.add(lamp, new THREE.TorusGeometry(5.05, 0.3, 6, 30).rotateY(Math.PI / 2).translate(2.3, y, 0), {}, shade(color, 0.5).getStyle());
  // Three ribs over its back.
  g.add(paint, plain(new THREE.TorusGeometry(5.36, 0.3, 6, 12, Math.PI / 2).rotateZ(Math.PI / 2).translate(1.6, y, 0)), {}, C.white);
  g.add(paint, plain(new THREE.TorusGeometry(5.36, 0.3, 6, 16, Math.PI).rotateX(Math.PI / 2).rotateY(-Math.PI / 2).translate(1.6, y, 0)), {}, C.white);
  return g.build('teleporter');
}

function powerToken(): THREE.Object3D {
  const g = new Builder();
  g.cylinder(paint, 11, 1.9, {}, { sides: 36, color: C.dark });
  g.add(foil, new THREE.TorusGeometry(10.4, 0.7, 8, 40).rotateX(Math.PI / 2), { y: 1.9 });
  g.add(paint, plain(new THREE.CylinderGeometry(8.9, 8.9, 0.3, 36)), { y: 2.05 }, C.black);
  g.add(lamp, lay(boltShape(14.5), 0.25), { y: 2.2 }, C.power);
  for (let i = 0; i < 12; i++) g.add(lamp, new THREE.BoxGeometry(0.5, 0.2, 1.3), { x: Math.cos((i / 12) * TAU) * 8, y: 2.25, z: Math.sin((i / 12) * TAU) * 8, yaw: -(i / 12) * TAU + Math.PI / 2 }, '#b89a20');
  return g.build('powerToken');
}

/** The first ship that landed: whoever holds it starts. */
function startingPlayer(): THREE.Object3D {
  const g = new Builder();
  const hull = new THREE.LatheGeometry([[0, 39], [1.6, 37.5], [4.4, 32], [6.2, 25], [6.6, 16], [6.2, 9], [5, 7.4]].map(([r, y]) => new THREE.Vector2(r!, y!)).reverse(), 20);
  g.add(paint, plain(hull), {}, C.white);
  g.add(foil, new THREE.CylinderGeometry(5, 6.6, 3.4, 20, 1, true).translate(0, 5.7, 0));
  g.add(paint, plain(new THREE.CylinderGeometry(2.4, 4.2, 3.6, 14, 1, true).translate(0, 3.2, 0)), {}, C.steel);
  g.add(lamp, new THREE.CircleGeometry(2.3, 14).rotateX(Math.PI / 2), { y: 4.4 }, C.warm);
  g.add(paint, plain(new THREE.CylinderGeometry(6.66, 6.66, 2, 20, 1, true).translate(0, 19, 0)), {}, C.dark);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
    g.add(paint, plain(bar([c * 5.6, 12, s * 5.6], [c * 15, 0.6, s * 15], 1)), {}, C.grey);
    g.add(paint, plain(bar([c * 5, 5, s * 5], [c * 12.4, 2.6, s * 12.4], 0.6)), {}, C.grey);
    g.cylinder(foil, 2.3, 0.6, { x: c * 15, z: s * 15 }, { sides: 10 });
    g.add(lamp, new THREE.SphereGeometry(1.25, 10, 8), { x: Math.cos(a + Math.PI / 4) * 6.1, y: 27 - (i % 2) * 5, z: Math.sin(a + Math.PI / 4) * 6.1 }, i % 2 ? C.warm : C.cold);
  }
  g.add(lamp, new THREE.SphereGeometry(0.9, 8, 6), { y: 39.6 }, C.red);
  return g.build('lander');
}

/** A rack of eighteen bays, three by six, 1 to 18 from the far left. */
function moduleTray(color: string, inTray: readonly number[]): THREE.Object3D {
  const g = new Builder(), out = new THREE.Group();
  g.add(paint, plain(lay(rectShape(81, 142, 7), 5)), {}, C.shell);
  g.add(paint, plain(lay(rectShape(76, 137, 5), 0.5)), { y: 5 }, C.roof);
  g.add(playerPaint(color), lay(rectShape(82, 143, 7.5), 1.2), { y: 0.6 });
  for (let n = 1; n <= 18; n++) {
    const x = ((n - 1) % 3 - 1) * 24.5, z = (Math.floor((n - 1) / 3) - 2.5) * 22.4, has = inTray.includes(n);
    bay(g, x, 5.5, z, has);
    if (has) { const c = cartridge(n, color, true, false); c.position.set(x, 6.6, z); out.add(c); }
  }
  out.add(g.build('rack'));
  return out;
}

function die(value: number): THREE.Object3D {
  const g = new Builder(), h = 8;
  g.box(paint, 16, 16, 16, {}, C.white);
  for (const f of dieFaces(value)) {
    for (const [u, v] of pips(f.value)) {
      const at = new THREE.Vector3(u * 8.4, h + 0.03, v * 8.4).applyQuaternion(f.q);
      g.add(paint, plain(new THREE.CircleGeometry(1.6, 18).rotateX(-Math.PI / 2).applyQuaternion(f.q).translate(at.x, at.y + h, at.z)), undefined, C.black);
      g.add(lamp, new THREE.RingGeometry(1.6, 1.95, 18).rotateX(-Math.PI / 2).applyQuaternion(f.q).translate(at.x, at.y + h, at.z), undefined, '#f0a030');
    }
  }
  return g.build('die');
}

/** The back of a Leverage card: a lever on its fulcrum under the asteroid's sky. */
function cardBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  const r = (() => { let a = 12345; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; })();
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
  controlModule: (m, seat: Seat | null) => cartridge(m.n, m.color, seat !== null, seat !== null),
  meeple, teleporter, material, powerToken, startingPlayer, moduleTray, die, cardBack,
};
