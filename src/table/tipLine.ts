// Tutorial mode's suggested line of belts, drawn on the table so that nobody takes it for belts that
// are laid (0.2.04: a see-through chain in the player's own colour was): the outline of the belts in
// the Tip's light blue, dashed like the Tip's other marks and empty between its two edges (small
// arrows there read as the links of a chain when zoomed out). The dashes move slowly the way the
// material will run. A ring marks where it starts, a large arrowhead where it ends.
//
// Geometry only, plus one shader material: a flat ribbon over each belt's centre line (arched over
// the belts already there, as the belts will be). The table moves `uTime` and lets it come to rest
// with the portals (portal.ts), so a tip nobody looks at does not keep redrawing the board.
// The state is never touched: Control Modules move aside only for belts that are laid (modulePlace.ts).

import * as THREE from 'three';
import type { GameState } from '../engine/state';
import { orientRoute } from './beltArrows';
import { BELT_WIDTH, liftAtFraction } from './beltLift';
import { PRINTED_PLACES, type Places } from './places';
import { POINT_INSET, TILE_TOP, beltCurve, curveFrameAt, pointCount, pointNormal, pointWorld, sampleCurve, type XZ } from './layout';

/** The Tip's light blue and its dark rim (ui/game/tutor.css --tip, --tip-ink). */
export const TIP_COLOR = 0x62e2ff;
export const TIP_INK = 0x04232b;
/** The moving pattern's repeat along the line (mm); each belt holds a whole number of them. */
export const TIP_PITCH = 11;
/** How fast the pattern moves (repeats a second). */
export const TIP_SPEED = 0.45;
/** Half the ribbon's width: the outline runs just outside a belt's own edges (mm). */
const HALF = BELT_WIDTH / 2 + 2.4;
/** Height of the ribbon over the top of a laid belt (mm). */
const RISE = 0.35;
/** Ribbon cross-sections along each belt. */
const STEPS = 40;
/** Two belt ends closer than this meet at a shared edge (mm): the line goes on there. */
const MEET = POINT_INSET * 2 + 1;
/** The end marks: the start ring's outer radius and the arrowhead's half-width and length (mm). */
const RING = 7;
const HEAD = { half: 8.5, length: 12 } as const;

export interface TipSegment { readonly pieceId: string; readonly from: number; readonly to: number }

/** One belt of the line, along the way material runs: `tail` where it comes in, `head` where it leaves. */
export interface TipBelt {
  readonly pieceId: string;
  readonly tail: number;
  readonly head: number;
  /** No other belt of the line joins on here: the line starts (ends) at this end. */
  readonly starts: boolean;
  readonly ends: boolean;
}

/** The line's belts with their direction (as they will point once laid) and which ends are the line's own. */
export function tipBelts(game: GameState | null, segments: readonly TipSegment[]): TipBelt[] {
  const board = game?.board ?? [];
  const segs = orientRoute(game, segments.filter(s => {
    const p = board.find(b => b.id === s.pieceId);
    return !!p && s.from >= 0 && s.to >= 0 && s.from < pointCount(p) && s.to < pointCount(p) && s.from !== s.to;
  }));
  const at = (pieceId: string, point: number): XZ => pointWorld(board.find(b => b.id === pieceId)!, point);
  const ends = segs.map(s => ({ head: at(s.pieceId, s.from), tail: at(s.pieceId, s.to) }));
  const near = (a: XZ, b: XZ): boolean => Math.hypot(a.x - b.x, a.z - b.z) < MEET;
  // (orientRoute: `from` is the arrow's end.)
  return segs.map((s, i) => ({
    pieceId: s.pieceId, tail: s.to, head: s.from,
    starts: !ends.some((e, j) => j !== i && (near(e.head, ends[i]!.tail) || near(e.tail, ends[i]!.tail))),
    ends: !ends.some((e, j) => j !== i && (near(e.head, ends[i]!.head) || near(e.tail, ends[i]!.head))),
  }));
}

/**
 * The line as one flat geometry: position, and `tip` = (across -1..1 of the ribbon's half width,
 * along in repeats of the pattern, 0 ribbon / 1 solid light blue / 2 dark rim). Null without a belt.
 */
export function tipLineGeometry(game: GameState | null, segments: readonly TipSegment[], places: Places = PRINTED_PLACES): THREE.BufferGeometry | null {
  const belts = tipBelts(game, segments);
  if (belts.length === 0 || !game) return null;
  const base = TILE_TOP + places.beltTop + RISE, widen = (places.beltWidth - BELT_WIDTH) / 2, half = HALF + widen;
  const lifts = places.planned(game, belts.map(b => ({ pieceId: b.pieceId, from: b.tail, to: b.head })));
  const pos: number[] = [], tip: number[] = [], index: number[] = [];
  const vertex = (x: number, y: number, z: number, a: number, b: number, c: number): number => {
    pos.push(x, y, z); tip.push(a, b, c);
    return pos.length / 3 - 1;
  };
  belts.forEach((b, k) => {
    const piece = game.board.find(p => p.id === b.pieceId)!;
    const line = sampleCurve(beltCurve(piece, b.tail, b.head), 48);
    const nt = pointNormal(piece, b.tail), nh = pointNormal(piece, b.head);
    // Out to the piece's edge where the next belt takes over; an end of the whole line stops at its hole.
    const before = b.starts ? 0 : POINT_INSET, after = b.ends ? 0 : POINT_INSET;
    const len = line.len[line.len.length - 1]!, total = before + len + after;
    const repeats = Math.max(1, Math.round(total / TIP_PITCH));
    for (let i = 0; i <= STEPS; i++) {
      const s = (i / STEPS) * total - before;
      const f = curveFrameAt(line, Math.min(1, Math.max(0, s / len)));
      let { x, z } = f.p, t = f.t;
      if (s < 0) { x -= nt.x * s; z -= nt.z * s; t = { x: -nt.x, z: -nt.z }; }
      if (s > len) { x += nh.x * (s - len); z += nh.z * (s - len); t = { x: nh.x, z: nh.z }; }
      const y = base + liftAtFraction(lifts[k]!, s / len);
      const along = (i / STEPS) * repeats;
      const l = vertex(x + t.z * half, y, z - t.x * half, -1, along, 0);
      const r = vertex(x - t.z * half, y, z + t.x * half, 1, along, 0);
      if (i > 0) index.push(l - 2, l, r - 2, r - 2, l, r);
    }
    if (b.starts) {
      const c = pointWorld(piece, b.tail);
      ring(vertex, index, c, base + 0.05, RING + 1, 0, 2);
      ring(vertex, index, c, base + 0.1, RING, RING - 2.6, 1);
    }
    if (b.ends) {
      const c = pointWorld(piece, b.head);
      arrow(vertex, index, c, nh, base + 0.05, HEAD.half + 1.8, HEAD.length + 3, -1.1, 2);
      arrow(vertex, index, c, nh, base + 0.1, HEAD.half, HEAD.length, 0, 1);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('tip', new THREE.Float32BufferAttribute(tip, 3));
  g.setIndex(index);
  return g;
}

type Vertex = (x: number, y: number, z: number, a: number, b: number, c: number) => number;

function ring(vertex: Vertex, index: number[], c: XZ, y: number, outer: number, inner: number, part: number): void {
  const n = 28;
  let prev: [number, number] | null = null;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
    const cur: [number, number] = [vertex(c.x + dx * outer, y, c.z + dz * outer, 0, 0, part), vertex(c.x + dx * inner, y, c.z + dz * inner, 0, 0, part)];
    if (prev) index.push(prev[0], prev[1], cur[0], cur[0], prev[1], cur[1]);
    prev = cur;
  }
}

/** An arrowhead with its tip just past the hole `c`, pointing along `n`; `back` moves its base back. */
function arrow(vertex: Vertex, index: number[], c: XZ, n: XZ, y: number, half: number, length: number, back: number, part: number): void {
  const lead = length * 0.45;
  const bx = c.x + n.x * (lead - length + back), bz = c.z + n.z * (lead - length + back);
  const a = vertex(c.x + n.x * lead, y, c.z + n.z * lead, 0, 0, part);
  const b = vertex(bx + n.z * half, y, bz - n.x * half, 0, 0, part);
  const d = vertex(bx - n.z * half, y, bz + n.x * half, 0, 0, part);
  index.push(a, b, d);
}

const VERTEX = /* glsl */ `
attribute vec3 tip;
varying vec3 vTip;
void main() {
  vTip = tip;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
varying vec3 vTip;
uniform float uTime;
uniform float uAlpha;
uniform vec3 uBlue;
uniform vec3 uInk;
void main() {
  if (vTip.z > 1.5) { gl_FragColor = vec4(uInk, 0.85 * uAlpha); return; }
  if (vTip.z > 0.5) { gl_FragColor = vec4(uBlue, uAlpha); return; }
  float x = abs(vTip.x);
  float w = fwidth(vTip.x) + 0.001;
  float run = vTip.y - uTime * ${TIP_SPEED.toFixed(2)};
  // The outline: a light-blue dash on each edge, on a dark rim that keeps it readable on any piece.
  float edge = smoothstep(0.62 - w, 0.62, x) * (1.0 - smoothstep(0.90, 0.90 + w, x));
  float dash = 1.0 - smoothstep(0.62, 0.65, fract(run));
  float blue = edge * dash;
  // Empty between the edges: the piece under it shows, only a shade darker.
  float ink = mix(0.12, 0.8, smoothstep(0.52 - w, 0.52, x));
  gl_FragColor = vec4(mix(uInk, uBlue, blue), mix(ink, 1.0, blue) * uAlpha);
}
`;

/** The line's material. `behind`: the pass for what a piece or module stands in front of, shown faintly. */
export function tipLineMaterial(behind = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'tip-line',
    uniforms: {
      uTime: { value: 0 }, uAlpha: { value: behind ? 0.4 : 1 },
      uBlue: { value: new THREE.Color().setHex(TIP_COLOR, THREE.LinearSRGBColorSpace) }, uInk: { value: new THREE.Color().setHex(TIP_INK, THREE.LinearSRGBColorSpace) },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthFunc: behind ? THREE.GreaterDepth : THREE.LessEqualDepth,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}
