// Plays the table steps of a transition (see transition.ts) on the 3D scene. The scene already
// holds the new state; while a transition runs, the scene asks the animator, piece by piece,
// whether to draw something elsewhere (a tile still travelling from its stack), later (a belt not
// laid yet), smaller (a product popping out) or not at all, and draws the extra things that exist
// only in between (material travelling along a belt, inputs being used up, pulse rings, dice in
// the air). Time comes in through update(now); nothing here decides anything about the rules.

import * as THREE from 'three';
import type { BoardPiece, GameState, Material } from '../engine/state';
import {
  BELT_THICKNESS, BUFFER_MATERIAL_SCALE, DIE_SIZE, HEX_RADIUS, PENDING_MINE_LIFT, TILE_TOP, asidePileAt, axialToWorld, boardBounds,
  minePileAt, piecePlacement, revealedPose, revealedStack, stackHeight, type SideLayout, type XZ,
} from './layout';
import { pointAlong, type FlowPoint } from './flowPath';
import { PRINTED_PLACES, type Places, type XYZ } from './places';
import { isTableStep, type AnimStep, type Buf } from './transition';

/**
 * Where to draw a piece while it travels. `roll`: turned this far about its own length (radians,
 * about its middle; Math.PI = face down), for a tile lifted face down off a stack.
 */
export interface PiecePose { x: number; y: number; z: number; yaw: number; roll?: number }
/** `under`: how far it is under the ground, 0 to 1 (a 3D theme's belt passing under a building). */
export interface ExtraMaterial { material: Material; x: number; y: number; z: number; yaw: number; s: number; under?: number }
/** The size of material under the ground, as a part of its own. */
const UNDER_SIZE = 0.6;
export interface DiePose { x: number; y: number; z: number; rx: number; ry: number; rz: number; s: number }

/**
 * A Control Module lifted by `y` mm and scaled by `s`. `from`: it is sliding on its building (a belt
 * laid there or taken away, modulePlace.ts), `t` of the way (0-1) from claim `index` as `piece` had it in `game`.
 */
export interface ClaimPose { y: number; s: number; from?: { game: GameState; piece: BoardPiece; index: number; t: number } }

/** What the scene asks while drawing (see TableScene). null = draw as the state says. */
export interface SceneFx {
  readonly active: boolean;
  piece(id: string): PiecePose | 'hide' | null;
  claim(pieceId: string, index: number): ClaimPose | 'hide' | null;
  /** Scale of the material in a buffer slot (0 = not there yet). */
  slot(pieceId: string, buffer: Buf, index: number): number | null;
  teleporter(pieceId: string, buffer: Buf, slot: number): number | null;
  meeple(player: number): { x: number; y: number; z: number } | 'hide' | null;
  /** 'hide' before the belt is laid, a height while it drops, null once it lies. */
  belt(id: string): number | 'hide' | null;
  die(index: number, rest: { x: number; z: number; yaw: number }): DiePose | null;
  extras(): readonly ExtraMaterial[];
  /** Things no longer in the new state that are still leaving the table (drawn from the state before). */
  leaving?(): Leaving;
  /** Face-down tiles still on stack `index` that the new state no longer has there (the setup: not lifted off yet). */
  stackExtra?(index: number): number;
  /** The piece (or waiting Mine) on its way back to its pile (#69): not drawn on the pile until it lands. */
  returning?(pieceId: string): boolean;
  /** The transition being played: a new object for every one, with the state it started from. */
  readonly transition?: { readonly from: GameState | null } | null;
  /** Nothing moves (a transition held at its first moment): no need to draw frame after frame. */
  readonly still?: boolean;
}

/** A piece, belt, Teleporter or Control Module on its way off the table: lifted by `y` mm, scaled by `s`. */
export interface Leaving {
  /** `at`: travelling (back to its pile) instead of standing where `piece` was. */
  readonly pieces: readonly { piece: BoardPiece; y: number; s: number; at?: PiecePose }[];
  /** `game`: the state the belt is in (before), for its curve and colour. */
  readonly belts: readonly { game: GameState; beltId: string; y: number; s: number }[];
  readonly teleporters: readonly { piece: BoardPiece; buffer: Buf; slot: number; owner: number; y: number; s: number }[];
  /**
   * `index` of `of` claims on `piece` (as it was laid out in `game`). With `to`, it is travelling to claim
   * `to.index` of `to.of` on `to.piece`, `t` of the way (0-1).
   */
  readonly modules: readonly {
    game: GameState; piece: BoardPiece; index: number; of: number; owner: number; module: number; y: number; s: number;
    to?: { piece: BoardPiece; index: number; of: number; t: number };
  }[];
  /** A meeple taken back to be placed again (#75), from `slot` of a Mine or from a building (null). */
  readonly meeples: readonly { piece: BoardPiece; slot: number | null; player: number; y: number; s: number }[];
}

const NOTHING_LEAVING: Leaving = { pieces: [], belts: [], teleporters: [], modules: [], meeples: [] };

type Timed = AnimStep & { t0: number; t1: number };

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const easeOut = (x: number): number => 1 - Math.pow(1 - x, 3);
const easeInOut = (x: number): number => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeBack = (x: number): number => { const c = 1.9; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };

/** Shortest turn from a to b (radians). */
function turn(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** A small deterministic hash so a transition always tumbles the same way. */
function hash(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

const RING_SEGMENTS = 48;

/**
 * The full throw of the introduction's dice (a dice step with `throw`), at progress p of the step:
 * the die comes in through the air over `from`, lands, bounces three times lower each time while
 * turning over, tips over one last edge onto its value and lies still for the rest of the step.
 * Deterministic (the same on every play); at p = 1 it lies flat at `rest` with its value (the
 * geometry's top face) up. `size`: the die's edge as drawn (mm).
 */
export const THROW = {
  /** Fractions of the step at which the die lands each time, starts its last roll and comes to rest. */
  land: [0.3, 0.5, 0.63, 0.71] as const,
  still: 0.86,
  /** Distance from its rest, in die sizes, where it starts and where it lands each time. */
  start: 6, at: [1.6, 1.28, 1.1, 1] as const,
  /** Height of the throw and of the three bounces, in die sizes. */
  high: 4.2, bounce: [1.5, 0.6, 0.22] as const,
  /** Turns while in the air, and a sideways tumble that settles by the third landing. */
  turns: 3, tumble: 1.1,
} as const;

const _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qy = new THREE.Quaternion();
const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _e = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0);

export function throwPose(p: number, rest: { x: number; z: number; yaw: number }, from: XZ, size: number): DiePose {
  const half = size / 2;
  const len = Math.hypot(rest.x - from.x, rest.z - from.z) || 1;
  // It travels square to its own faces (the side of the die nearest the way from `from`), so its
  // last roll tips it over an edge.
  const fx = (rest.x - from.x) / len, fz = (rest.z - from.z) / len;
  const cy = Math.cos(rest.yaw), sy = Math.sin(rest.yaw);
  const sides: [number, number][] = [[cy, -sy], [-cy, sy], [sy, cy], [-sy, -cy]];
  const [mx, mz] = sides.reduce((best, d) => (d[0] * fx + d[1] * fz > best[0] * fx + best[1] * fz ? d : best));
  const axis = new THREE.Vector3().crossVectors(UP, _v.set(mx, 0, mz)).normalize();
  const dir = new THREE.Vector3(mx, 0, mz);
  const [l1, l2, l3, roll] = THROW.land;
  const at = (d: number, y: number, turned: number, tumble: number): DiePose => {
    _qa.setFromAxisAngle(axis, -turned);
    _qb.setFromAxisAngle(dir, tumble);
    _qy.setFromAxisAngle(UP, rest.yaw);
    _q.copy(_qa).multiply(_qb).multiply(_qy);
    _e.setFromQuaternion(_q, 'XYZ');
    return { x: rest.x - mx * d * size, y, z: rest.z - mz * d * size, rx: _e.x, ry: _e.y, rz: _e.z, s: 1 };
  };
  if (p >= THROW.still) return at(0, half, 0, 0);
  if (p >= roll) {
    // Tipping over its front edge onto its value: a quarter turn about that edge.
    const u = Math.min(1, (p - roll) / (THROW.still - roll));
    const b = (Math.PI / 2) * easeInOut(u);
    const c = -half * Math.SQRT2 * Math.cos(Math.PI / 4 + b);
    // The centre relative to the edge it tips over (half a die before its rest).
    const d = (half - c) / size;
    return at(d, half * Math.SQRT2 * Math.sin(Math.PI / 4 + b), Math.PI / 2 - b, 0);
  }
  // In the air: turning over (a quarter turn short of flat when it starts its last roll) and tumbling sideways.
  const turned = Math.PI / 2 + THROW.turns * Math.PI * 2 * Math.pow(1 - p / roll, 1.4);
  const tumble = THROW.tumble * Math.PI * Math.pow(Math.max(0, 1 - p / l3), 2);
  const ends = [0, l1, l2, l3, roll];
  const dist = [THROW.start, ...THROW.at];
  let k = 0;
  while (k < 3 && p >= ends[k + 1]!) k++;
  const u = (p - ends[k]!) / (ends[k + 1]! - ends[k]!);
  const d = dist[k]! + (dist[k + 1]! - dist[k]!) * (k === 0 ? u : easeOut(u) * 0.5 + u * 0.5);
  // Falling from the throw's height, then three arcs.
  const arc = k === 0 ? THROW.high * (1 - u * u) : THROW.bounce[k - 1]! * 4 * u * (1 - u);
  // Its lowest corner or edge touches the table when it lands: the half-height of the turned cube.
  const pose = at(d, 0, turned, tumble);
  _m.makeRotationFromQuaternion(_q);
  const el = _m.elements;
  const ext = half * (Math.abs(el[1]!) + Math.abs(el[5]!) + Math.abs(el[9]!));
  return { ...pose, y: ext + arc * size };
}

export class Animator implements SceneFx {
  private steps: Timed[] = [];
  private prev: GameState | null = null;
  private next: GameState | null = null;
  private side: SideLayout | null = null;
  private fromPose: ReadonlyMap<string, PiecePose> = new Map();
  /** Where the set-aside pile of the setup stands (setup.ts), while a transition uses it. */
  private aside: XZ | null = null;
  /** Held at its first moment until the next start() or finish() (start's `hold`). */
  private held = false;
  private endAt = 0;
  private now = 0;
  private extraList: ExtraMaterial[] = [];
  private readonly rings: THREE.Mesh[] = [];
  private readonly ringGeo = new THREE.RingGeometry(0.78, 1, RING_SEGMENTS);
  private readonly glowGeo = new THREE.CircleGeometry(1, RING_SEGMENTS);

  /** Where things stand on the pieces in the look shown (places.ts). */
  private places: Places = PRINTED_PLACES;
  setPlaces(places: Places): void { this.places = places; this.ways.clear(); }
  /** The drawn way of each material travelling now, as the look's belts carry it. */
  private readonly ways = new Map<Timed, readonly FlowPoint[]>();

  constructor(private readonly root: THREE.Object3D, private readonly colorOf: (player: number) => THREE.Color) {
    this.ringGeo.rotateX(-Math.PI / 2);
    this.glowGeo.rotateX(-Math.PI / 2);
  }

  get active(): boolean { return this.steps.length > 0; }
  transition: { readonly from: GameState | null } | null = null;
  get still(): boolean { return this.held && this.steps.length > 0; }

  /**
   * Start a transition from `prev` to `next` (the scene already shows `next`). `from`: pieces
   * that were on show somewhere else (a preview) start their place step from there. `hold`: draw
   * the transition's first moment and stay there (nothing moves) until the next start() or finish().
   * `aside`: where the set-aside pile of the setup stands (default: asidePileAt).
   */
  start(
    prev: GameState | null, next: GameState, steps: readonly AnimStep[], scale: number, now: number, side: SideLayout,
    from?: ReadonlyMap<string, PiecePose>, opts?: { hold?: boolean; aside?: XZ },
  ): void {
    this.prev = prev;
    this.transition = { from: prev };
    this.next = next;
    this.side = side;
    this.fromPose = from ?? new Map();
    this.held = !!opts?.hold;
    const k = this.held ? 1 : Math.max(0, scale);
    this.steps = steps.filter(isTableStep).map(s => ({ ...s, t0: now + s.at * k, t1: now + (s.at + Math.max(1, s.dur)) * k }));
    this.endAt = this.steps.reduce((m, s) => Math.max(m, s.t1), now);
    if (k === 0) this.steps = [];
    this.ways.clear();
    this.aside = this.steps.some(s => s.kind === 'setAside' || (s.kind === 'place' && s.aside !== undefined))
      ? opts?.aside ?? asidePileAt(side, boardBounds(next.board)) : null;
    this.update(now);
  }

  /** Stop at once: everything is drawn as the state says. */
  finish(): void {
    this.held = false;
    this.steps = [];
    this.ways.clear();
    this.extraList = [];
    for (const r of this.rings) r.visible = false;
  }

  /** Move to time `now`. Returns true while something is still moving. */
  update(now: number): boolean {
    this.now = now;
    if (this.steps.length === 0) return false;
    if (this.held) {
      // Held at the first moment: nothing in between to draw.
      this.extraList = [];
      for (const r of this.rings) r.visible = false;
      return true;
    }
    if (now >= this.endAt) { this.finish(); return false; }
    this.extraList = [];
    let ring = 0;
    for (const s of this.steps) {
      const p = this.progress(s);
      if (s.kind === 'consume' && p < 1) {
        const piece = this.prev?.board.find(b => b.id === s.pieceId) ?? this.next?.board.find(b => b.id === s.pieceId);
        // A material that came out of a portal just now is not there before it has come out; from
        // then on it lies in the input at full size until its use-up step starts.
        if (piece && !(s.late && p <= 0 && !this.emerged(s))) {
          const at = this.places.material(piece, s.buffer, s.slot);
          const k = p <= 0 ? 1 : 1 - easeInOut(p);
          this.extraList.push({ material: s.material, x: at.x, y: at.y + 4 * Math.sin(Math.PI * clamp01(p)), z: at.z, yaw: piecePlacement(piece).yaw, s: at.s * k });
        }
      } else if (s.kind === 'portalIn' && p > 0 && p < 1) {
        // Out of the glowing end of the Teleporter, along its stub, into the input.
        const piece = this.prev?.board.find(b => b.id === s.pieceId);
        if (piece) {
          const from = this.places.portal(piece, 'input', s.slot), to = this.places.material(piece, 'input', s.slot);
          const e = easeOut(p);
          this.extraList.push({
            material: s.material, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e + 3 * Math.sin(Math.PI * e), z: from.z + (to.z - from.z) * e,
            yaw: piecePlacement(piece).yaw, s: to.s * (0.15 + 0.85 * easeOut(clamp01(p / 0.6))),
          });
        }
      } else if (s.kind === 'portalOut' && p > 0 && p < 1) {
        // The product pops up in the output, then goes into the portal of the Teleporter there.
        const piece = this.next?.board.find(b => b.id === s.pieceId) ?? this.prev?.board.find(b => b.id === s.pieceId);
        if (piece) {
          const from = this.places.material(piece, 'output', 0), to = this.places.portal(piece, 'output', 0);
          const pop = clamp01(p / 0.3), go = easeInOut(clamp01((p - 0.3) / 0.7));
          this.extraList.push({
            material: s.material, x: from.x + (to.x - from.x) * go, y: from.y + (to.y - from.y) * go + 3 * Math.sin(Math.PI * go), z: from.z + (to.z - from.z) * go,
            yaw: piecePlacement(piece).yaw, s: from.s * Math.max(0.01, easeBack(pop)) * (1 - 0.85 * go),
          });
        }
      } else if (s.kind === 'leave' && p < 1) {
        // Lifted out of its buffer and away (to a player, or to the bank).
        const piece = this.prev?.board.find(b => b.id === s.pieceId) ?? this.next?.board.find(b => b.id === s.pieceId);
        if (piece) {
          const at = this.places.material(piece, s.buffer, s.slot);
          const e = easeInOut(clamp01(p));
          this.extraList.push({ material: s.material, x: at.x, y: at.y + 26 * e, z: at.z, yaw: piecePlacement(piece).yaw + e * 2, s: at.s * (1 - clamp01((p - 0.35) / 0.65)) });
        }
      } else if (s.kind === 'slide' && p < 1) {
        // Moving aside on its stub (a teleporter landing there): drawn here until it arrives.
        const piece = this.next?.board.find(b => b.id === s.pieceId);
        const e = easeInOut(clamp01(p));
        const old = this.prev?.board.find(b => b.id === s.pieceId);
        const a: XYZ = old ? this.places.material(old, s.buffer, s.slot) : { ...s.from, y: TILE_TOP }, z = piece ? this.places.material(piece, s.buffer, s.slot) : { ...s.to, y: a.y, s: BUFFER_MATERIAL_SCALE };
        this.extraList.push({
          material: s.material, x: a.x + (z.x - a.x) * e, y: a.y + (z.y - a.y) * e + 3 * Math.sin(Math.PI * e),
          z: a.z + (z.z - a.z) * e, yaw: piece ? piecePlacement(piece).yaw : 0, s: z.s,
        });
      } else if (s.kind === 'flow' && p <= 0) {
        // Until it sets off it still lies where it was: in the input it leaves (going back, #59), or
        // in the output of the building that made it (a roll moves it on only after the dice).
        // Ore out of a Mine lies nowhere before.
        const piece = s.fromPieceId ? this.prev?.board.find(b => b.id === s.fromPieceId) : undefined;
        const lay = s.toBuffer !== undefined || !!piece?.output?.slots.includes(s.material);
        const at = s.path[0];
        if (piece && at && lay) this.extraList.push({ material: s.material, ...this.restAt(piece, at), yaw: piecePlacement(piece).yaw });
      } else if (s.kind === 'flow' && p > 0 && p < 1) {
        const e = easeInOut(p);
        const at = pointAlong(this.wayOf(s), e), deep = at.under ?? 0;
        // Drawn a little larger than a buffered piece, hopping along the belt (over its arches), so it can be followed.
        // Under the ground it does not hop, and is smaller.
        this.extraList.push({ material: s.material, x: at.x, y: TILE_TOP + BELT_THICKNESS + (at.lift ?? 0) + (1 - deep) * 4 * Math.abs(Math.sin(Math.PI * 4 * e)), z: at.z, yaw: e * 6, s: 1.1 * (1 - deep * (1 - UNDER_SIZE)), ...(deep > 0 ? { under: deep } : {}) });
      } else if (s.kind === 'pulse' && p > 0 && p < 1) {
        const piece = this.next?.board.find(b => b.id === s.pieceId);
        if (piece) ring = this.drawPulse(ring, piece, s.owner, p);
        const die = s.withDie ? this.side?.dice[0] : undefined;
        if (die) ring = this.drawRings(ring, die, DIE_SIZE * (this.side?.diceScale ?? 1) * 0.95, 0.3, s.owner, p);
      }
    }
    for (let i = ring; i < this.rings.length; i++) this.rings[i]!.visible = false;
    return true;
  }

  /** Where a material lies that is still in the buffer slot at `at` (the printed place of one of the piece's slots). */
  private restAt(piece: BoardPiece, at: XZ): XYZ & { s: number } {
    let best = { x: at.x, y: TILE_TOP + 0.05, z: at.z, s: BUFFER_MATERIAL_SCALE }, d = 1;
    for (const which of ['input', 'output'] as const) (piece[which]?.slots ?? []).forEach((_, i) => {
      const q = PRINTED_PLACES.material(piece, which, i), k = Math.hypot(q.x - at.x, q.z - at.z);
      if (k < d) { d = k; best = this.places.material(piece, which, i); }
    });
    return best;
  }

  /** The way of a travelling material on the belts as they are drawn (worked out once a step). */
  private wayOf(s: Timed & { kind: 'flow' }): readonly FlowPoint[] {
    if (this.places === PRINTED_PLACES || !this.next) return s.path;
    let w = this.ways.get(s);
    // A belt or piece that is gone by now was there before.
    if (!w) this.ways.set(s, w = this.places.flow(s.toBuffer !== undefined && this.prev ? this.prev : this.next, s.path));
    return w;
  }

  /** A late use-up step's material has finished coming out of its portal (no portal step: not yet). */
  private emerged(s: Timed & { kind: 'consume' }): boolean {
    const out = this.steps.find(x => x.kind === 'portalIn' && x.pieceId === s.pieceId && x.slot === s.slot && x.material === s.material);
    return !!out && this.progress(out) >= 1;
  }

  private progress(s: Timed): number {
    if (this.held || this.now <= s.t0) return 0;
    if (this.now >= s.t1) return 1;
    return (this.now - s.t0) / (s.t1 - s.t0);
  }

  private drawPulse(i: number, piece: BoardPiece, owner: number | null, p: number): number {
    const c = piece.type === 'mine' ? piecePlacement(piece) : axialToWorld(piece.coord);
    return this.drawRings(i, c, HEX_RADIUS, TILE_TOP, owner, p);
  }

  /** Two quick rings of size `size` round `c` at height `y`, and a soft glow under them. */
  private drawRings(i: number, c: XZ, size: number, y: number, owner: number | null, p: number): number {
    const color = owner === null ? new THREE.Color(0xf2d16b) : this.colorOf(owner);
    for (const [k, phase] of [[0, 0], [1, 0.35]] as const) {
      const q = clamp01((p - phase) / 0.65);
      const mesh = this.ring(i++);
      mesh.visible = q > 0 && q < 1;
      const r = size * (0.55 + 0.75 * easeOut(q));
      mesh.scale.set(r, 1, r);
      mesh.position.set(c.x, y + 0.6 + k * 0.05, c.z);
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.color.copy(color);
      mat.opacity = 0.95 * (1 - q);
    }
    const glow = this.ring(i++, true);
    glow.visible = true;
    const r = size * 0.95;
    glow.scale.set(r, 1, r);
    glow.position.set(c.x, y + 0.4, c.z);
    const gm = glow.material as THREE.MeshBasicMaterial;
    gm.color.copy(color);
    gm.opacity = 0.42 * Math.sin(Math.PI * p);
    return i;
  }

  private ring(i: number, glow = false): THREE.Mesh {
    let m = this.rings[i];
    const geo = glow ? this.glowGeo : this.ringGeo;
    if (!m) {
      m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
      m.renderOrder = 5;
      this.root.add(m);
      this.rings[i] = m;
    }
    if (m.geometry !== geo) m.geometry = geo;
    return m;
  }

  // ── Queries from the scene ─────────────────────────────────────────────────────────────────
  piece(id: string): PiecePose | 'hide' | null {
    // The setup: lifted off its stack onto the set-aside pile first (until then it is one of the
    // stack's face-down tiles, see stackExtra).
    const lift = this.steps.find((s): s is Timed & { kind: 'setAside' } => s.kind === 'setAside' && s.pieceId === id);
    if (lift) {
      const p = this.progress(lift);
      if (p <= 0) return 'hide';
      if (p < 1) return this.liftPose(lift, p);
    }
    for (const s of this.steps) {
      if (s.kind !== 'place' || s.pieceId !== id) continue;
      const p = this.progress(s);
      if (p >= 1) return null;
      const piece = this.next?.board.find(b => b.id === id);
      if (!piece) return null;
      const to = piecePlacement(piece);
      const from = s.aside !== undefined ? this.asidePose(s.aside) : this.placeFrom(s.stack, piece);
      if (p <= 0) return from ? { ...from } : 'hide';
      const e = easeInOut(p);
      if (!from) {
        // From above the board: drop with a little bounce.
        const y = 70 * Math.pow(1 - easeOut(p), 2);
        return { x: to.x, y, z: to.z, yaw: to.yaw };
      }
      const lift = 38 * Math.sin(Math.PI * e);
      return {
        x: from.x + (to.x - from.x) * e,
        y: from.y * (1 - e) + lift,
        z: from.z + (to.z - from.z) * e,
        yaw: from.yaw + turn(from.yaw, to.yaw) * easeInOut(clamp01((p - 0.15) / 0.75)),
      };
    }
    return null;
  }

  /**
   * Where a placed piece starts: where it was previewed, if it was (see start()); else the drawn
   * piece held face-up above its pile, the top of a face-down pile, or a mine lying centred on its pile.
   */
  private placeFrom(stack: number | null, piece: BoardPiece): PiecePose | null {
    const shown = this.fromPose.get(piece.id);
    if (shown) return shown;
    if (stack === null || !this.side || !this.prev) return null;
    const prev = this.prev;
    const at = this.side.stacks[stack];
    if (!at) return null;
    const n = prev.stacks[stack]?.pieces.length ?? 0;
    if (piece.type === 'mine') {
      const m = minePileAt(this.side, prev, piece.id);
      return { x: m.x, y: m.y + (prev.pendingMineIds.includes(piece.id) ? PENDING_MINE_LIFT : 0), z: m.z, yaw: 0 };
    }
    if (revealedStack(prev) === stack && prev.stacks[stack]?.pieces[0]?.id === piece.id) {
      const p = revealedPose(this.side, stack, n);
      return { x: p.x, y: p.y, z: p.z, yaw: 0 };
    }
    return { x: at.x, y: stackHeight(Math.max(0, n - 1)), z: at.z, yaw: 0 };
  }

  /** A tile lying face up on the set-aside pile at height `slot`, a little askew as if put down by hand. */
  private asidePose(slot: number): PiecePose | null {
    const at = this.aside;
    if (!at) return null;
    return { x: at.x + (hash(slot + 0.5) - 0.5) * 3, y: stackHeight(slot), z: at.z + (hash(slot + 7.5) - 0.5) * 3, yaw: (hash(slot + 13.5) - 0.5) * 0.5 };
  }

  /** A tile on its way from the top of its stack (face down) to the set-aside pile (face up). */
  private liftPose(s: Timed & { kind: 'setAside' }, p: number): PiecePose | null {
    const at = this.side?.stacks[s.stack];
    const to = this.asidePose(s.slot);
    if (!at || !to) return null;
    // Under it in the stack: what the new state keeps there, and the tiles lifted after it.
    const under = (this.next?.stacks[s.stack]?.pieces.length ?? 0)
      + this.steps.filter(x => x.kind === 'setAside' && x.stack === s.stack && x.slot > s.slot).length;
    const y0 = stackHeight(under);
    const e = easeInOut(p);
    return {
      x: at.x + (to.x - at.x) * e,
      y: y0 + (to.y - y0) * e + 30 * Math.sin(Math.PI * e),
      z: at.z + (to.z - at.z) * e,
      yaw: to.yaw * e,
      roll: Math.PI * (1 - easeInOut(clamp01((p - 0.1) / 0.7))),
    };
  }

  stackExtra(index: number): number {
    let n = 0;
    for (const s of this.steps) if (s.kind === 'setAside' && s.stack === index && this.progress(s) <= 0) n++;
    return n;
  }

  private placing(pieceId: string): boolean {
    return this.steps.some(s => s.kind === 'place' && s.pieceId === pieceId && this.progress(s) < 1);
  }

  claim(pieceId: string, index: number): ClaimPose | 'hide' | null {
    if (this.placing(pieceId)) return 'hide';
    let out: ClaimPose | null = null;
    for (const s of this.steps) {
      // Out of a belt's way (or back), before the belt drops in: a short slide with a low hop.
      if (s.kind === 'regroup' && s.pieceId === pieceId) {
        const p = this.progress(s), was = s.claims.find(c => c.to === index);
        const piece = this.prev?.board.find(b => b.id === pieceId);
        if (p < 1 && was && piece && this.prev && !this.places.seated) {
          const t = easeInOut(p);
          out = { y: 3 * Math.sin(Math.PI * t), s: 1, from: { game: this.prev, piece, index: was.from, t } };
        }
      }
      // A module on its way here from another building is drawn by leaving() until it lands.
      if (s.kind === 'unmodule' && s.toPieceId === pieceId && s.toIndex === index && this.progress(s) < 1) return 'hide';
      if (s.kind === 'module' && s.pieceId === pieceId && s.index === index) {
        const p = this.progress(s);
        if (p >= 1) continue;
        if (!s.upgrade && p <= 0) return 'hide';
        if (s.upgrade) return { y: 16 * Math.sin(Math.PI * p), s: 1 + 0.3 * Math.sin(Math.PI * p) };
        const e = easeOut(p);
        return { y: 34 * (1 - e) + 3 * Math.sin(Math.PI * clamp01((p - 0.6) / 0.4)), s: 1.35 - 0.35 * e };
      }
      // Activated: the modules on the building hop.
      if (s.kind === 'pulse' && s.pieceId === pieceId) {
        const p = this.progress(s);
        if (p > 0 && p < 1) out = { ...(out as ClaimPose | null), y: 7 * Math.sin(Math.PI * p), s: 1 + 0.18 * Math.sin(Math.PI * p) };
      }
    }
    return out;
  }

  slot(pieceId: string, buffer: Buf, index: number): number | null {
    if (this.placing(pieceId)) return 0;
    for (const s of this.steps) {
      // Sliding aside: drawn as an extra (update) until it arrives.
      if (s.kind === 'slide' && s.pieceId === pieceId && s.buffer === buffer && s.slot === index && this.progress(s) < 1) return 0;
      // A flow lands in an input, or (going back, #59) in an output or nowhere (back into a Mine).
      if ((s.kind === 'flow' && s.toPieceId === pieceId && buffer === (s.toBuffer === undefined ? 'input' : s.toBuffer) && s.slot === index)
        || (s.kind === 'appear' && s.pieceId === pieceId && s.buffer === buffer && s.slot === index)) {
        const p = this.progress(s);
        if (p >= 1) continue;
        if (s.kind === 'flow') return 0;
        return p <= 0 ? 0 : Math.max(0.01, easeBack(p));
      }
    }
    return null;
  }

  teleporter(pieceId: string, buffer: Buf, slot: number): number | null {
    if (this.placing(pieceId)) return 0;
    for (const s of this.steps) {
      if (s.kind !== 'teleporter' || s.pieceId !== pieceId || s.buffer !== buffer || s.slot !== slot) continue;
      const p = this.progress(s);
      if (p >= 1) continue;
      return p <= 0 ? 0 : Math.max(0.01, easeBack(p));
    }
    return null;
  }

  meeple(player: number): { x: number; y: number; z: number } | 'hide' | null {
    for (const s of this.steps) {
      if (s.kind !== 'meeple' || s.player !== player) continue;
      const p = this.progress(s);
      if (p >= 1) continue;
      const pl = this.next?.players[player];
      const piece = pl?.meepleOnPieceId ? this.next?.board.find(b => b.id === pl.meepleOnPieceId) : undefined;
      if (!pl || !piece) return null;
      const to = this.places.meeple(piece, pl.meepleSlotIndex);
      const fromPiece = s.fromPieceId ? this.prev?.board.find(b => b.id === s.fromPieceId) : undefined;
      const from = fromPiece ? this.places.meeple(fromPiece, s.fromSlot) : null;
      if (!from) {
        if (p <= 0) return 'hide';
        return { x: to.x, y: to.y + 50 * Math.pow(1 - easeOut(p), 2), z: to.z };
      }
      const e = easeInOut(p);
      return { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e + 26 * Math.sin(Math.PI * e), z: from.z + (to.z - from.z) * e };
    }
    return null;
  }

  belt(id: string): number | 'hide' | null {
    for (const s of this.steps) {
      if (s.kind !== 'belt' || s.beltId !== id) continue;
      const p = this.progress(s);
      if (p >= 1) return null;
      if (p <= 0) return 'hide';
      return 16 * Math.pow(1 - easeOut(p), 2);
    }
    // Belts on a tile still travelling are laid once it lands.
    const b = this.next?.belts.find(x => x.id === id);
    return b && this.placing(b.pieceId) ? 'hide' : null;
  }

  die(index: number, rest: { x: number; z: number; yaw: number }): DiePose | null {
    for (const s of this.steps) {
      if (s.kind !== 'dice') continue;
      const p = this.progress(s);
      if (p >= 1) return null;
      if (s.throw) return throwPose(p, rest, s.throw.from, DIE_SIZE * (this.side?.diceScale ?? 1));
      const seed = s.t0 * 0.001 + index * 7.31;
      // Thrown in from the board side, tumbling, bouncing twice and coming to rest.
      const dx = 150 + 50 * hash(seed), dz = -80 + 60 * hash(seed + 1);
      const e = easeOut(p);
      // Drawn larger while in the air so the throw reads at any zoom; full size once it lands.
      const sc = 1 + 0.9 * Math.pow(1 - e, 2);
      const h = (DIE_SIZE / 2) * sc + 95 * Math.pow(1 - p, 2) * Math.abs(Math.cos(2.6 * Math.PI * p));
      const spin = (1 - e) * (1 - e);
      return {
        x: rest.x + dx * (1 - e),
        y: h,
        z: rest.z + dz * (1 - e),
        rx: spin * (Math.PI * 4 + hash(seed + 2) * Math.PI) * 2,
        ry: rest.yaw + spin * Math.PI * 3 * (hash(seed + 3) - 0.5) * 2,
        rz: spin * (Math.PI * 3 + hash(seed + 4) * Math.PI) * 2,
        s: sc,
      };
    }
    return null;
  }

  returning(pieceId: string): boolean {
    return this.steps.some(s => s.kind === 'unplace' && s.pieceId === pieceId && this.progress(s) < 1);
  }

  /** A piece going back to its pile (#69): the way it came (piece()), to where the new state shows it there. */
  private unplacePose(piece: BoardPiece, stack: number, p: number): PiecePose {
    const from = piecePlacement(piece);
    const start: PiecePose = { x: from.x, y: 0, z: from.z, yaw: from.yaw };
    const next = this.next;
    if (!next || !this.side) return start;
    const mine = piece.type === 'mine' ? minePileAt(this.side, next, piece.id) : null;
    const to = mine ? { ...mine, y: mine.y + PENDING_MINE_LIFT } : revealedPose(this.side, stack, next.stacks[stack]?.pieces.length ?? 0);
    const e = easeInOut(clamp01(p));
    return {
      x: start.x + (to.x - start.x) * e,
      y: to.y * e + 38 * Math.sin(Math.PI * e),
      z: start.z + (to.z - start.z) * e,
      yaw: start.yaw + turn(start.yaw, 0) * easeInOut(clamp01((p - 0.1) / 0.75)),
    };
  }

  extras(): readonly ExtraMaterial[] { return this.extraList; }

  leaving(): Leaving {
    const prev = this.prev;
    if (!prev || !this.steps.some(s => s.kind === 'remove' || s.kind === 'unplace' || s.kind === 'unbelt' || s.kind === 'unteleport' || s.kind === 'unmodule' || s.kind === 'unmeeple')) return NOTHING_LEAVING;
    const out = { pieces: [] as Leaving['pieces'][number][], belts: [] as Leaving['belts'][number][], teleporters: [] as Leaving['teleporters'][number][], modules: [] as Leaving['modules'][number][], meeples: [] as Leaving['meeples'][number][] };
    // Until its step starts it stands where it was; then it lifts and shrinks away.
    const away = (p: number, lift: number): { y: number; s: number } => {
      const e = easeInOut(clamp01(p));
      return { y: lift * e, s: Math.max(0.01, 1 - 0.9 * e) };
    };
    for (const s of this.steps) {
      const p = this.progress(s);
      if (p >= 1) continue;
      if (s.kind === 'remove') {
        const piece = prev.board.find(b => b.id === s.pieceId);
        if (piece) out.pieces.push({ piece, ...away(p, 40) });
      } else if (s.kind === 'unplace') {
        const piece = prev.board.find(b => b.id === s.pieceId);
        if (piece) out.pieces.push({ piece, y: 0, s: 1, at: this.unplacePose(piece, s.stack, p) });
      } else if (s.kind === 'unbelt') {
        if (prev.belts.some(b => b.id === s.beltId)) out.belts.push({ game: prev, beltId: s.beltId, ...away(p, 22) });
      } else if (s.kind === 'unteleport') {
        const piece = prev.board.find(b => b.id === s.pieceId);
        if (piece) out.teleporters.push({ piece, buffer: s.buffer, slot: s.slot, owner: s.owner, ...away(p, 30) });
      } else if (s.kind === 'unmeeple') {
        const piece = prev.board.find(b => b.id === s.pieceId);
        if (piece) out.meeples.push({ piece, slot: s.slot, player: s.player, ...away(p, 34) });
      } else if (s.kind === 'unmodule') {
        const piece = prev.board.find(b => b.id === s.pieceId);
        if (!piece) continue;
        const base = { game: prev, piece, index: s.index, of: piece.claims.length, owner: s.owner, module: s.module };
        const dest = s.toPieceId ? this.next?.board.find(b => b.id === s.toPieceId) : undefined;
        if (dest) {
          // Lifted off, carried over in an arc, set down on the other building.
          const e = easeInOut(clamp01(p));
          out.modules.push({ ...base, y: 30 * Math.sin(Math.PI * e), s: 1 + 0.25 * Math.sin(Math.PI * e), to: { piece: dest, index: s.toIndex, of: dest.claims.length, t: e } });
        } else {
          out.modules.push({ ...base, ...away(p, 34) });
        }
      }
    }
    return out;
  }

  dispose(): void {
    for (const r of this.rings) { this.root.remove(r); (r.material as THREE.Material).dispose(); }
    this.rings.length = 0;
    this.ringGeo.dispose();
    this.glowGeo.dispose();
  }
}
