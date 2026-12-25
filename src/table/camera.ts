// Orthographic "isometric" camera looking down at the table, with animated moves.
// State: a target point on the table, an azimuth (turns in 30-degree steps), an elevation
// (45 degrees, or 90 for top-down) and a scale in millimetres per CSS pixel.

import * as THREE from 'three';
import { VIEW_ELEVATION, type Bounds } from './layout';

/** One press of a turn button: 30 degrees, so twelve views, among them every seat's own side. */
export const TURN_STEP = Math.PI / 6;
/** How long one turn step takes (ms). */
const TURN_MS = 320;
const DIST = 4000;
/** How far the camera stands from the middle of the view (mm). */
export const CAMERA_DISTANCE = DIST;
export const ISO_ELEVATION = VIEW_ELEVATION;
const TOP_ELEVATION = Math.PI / 2 - 1e-4;
const MIN_SCALE = 0.04;
const MAX_SCALE = 6;

interface View { tx: number; tz: number; az: number; el: number; scale: number }

/**
 * A table point that keeps its place on the screen while the view turns: `a` and `b` are its
 * offset from the screen centre along the camera's right and up axes, in table millimetres.
 */
interface Pivot { x: number; z: number; a: number; b: number }

interface Tween { from: View; to: View; start: number; dur: number; pivot?: Pivot }

const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class CameraRig {
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, DIST * 3);
  private view: View = { tx: 0, tz: 0, az: 0, el: ISO_ELEVATION, scale: 1 };
  private tween: Tween | null = null;
  private width = 1;
  private height = 1;
  private readonly raycaster = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  constructor() { this.apply(); }

  get azimuth(): number { return this.view.az; }
  /** Millimetres of table per CSS pixel. */
  get scale(): number { return this.view.scale; }
  get targetAzimuth(): number { return this.tween ? this.tween.to.az : this.view.az; }
  get elevation(): number { return this.view.el; }
  get animating(): boolean { return this.tween !== null; }

  /** A copy at rest where this one is going (size, insets, framing limit and view), to try moves on. */
  clone(): CameraRig {
    const c = new CameraRig();
    c.width = this.width;
    c.height = this.height;
    c.insets = { ...this.insets };
    c.frameMaxScale = this.frameMaxScale;
    c.view = { ...(this.tween ? this.tween.to : this.view) };
    c.apply();
    return c;
  }

  /** The canvas size (CSS px). */
  get size(): { w: number; h: number } { return { w: this.width, h: this.height }; }

  setSize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.apply();
  }

  // ── Following a point slowly (follow) ──
  private followGoal: FollowGoal | null = null;
  /** The follow's speed on the screen (CSS px a second, along the screen's right and up). */
  private followVel = { u: 0, v: 0 };
  private followMoving = false;
  private followAt = -1;

  /**
   * Drift the view so that table point `world` comes to canvas point `screen`, slowly: a smooth
   * approach that starts and ends gently (a critically damped follow taking about `smoothMs`),
   * never faster than `maxSpeedPx` CSS px a second, and not starting at all while the point is
   * less than `deadPx` from where it should be. Scale and angle stay. Calling it again retargets
   * without a jump; null stops where the view is. An animated move (frame, turn, pin with a glide)
   * goes first; the follow waits until it has ended.
   */
  follow(goal: FollowGoal | null): void {
    this.followGoal = goal;
    if (!goal) this.stopFollow();
  }

  /** The follow is under way (the view drifts). */
  get following(): boolean { return this.followMoving; }

  private stopFollow(): void {
    this.followVel = { u: 0, v: 0 };
    this.followMoving = false;
  }

  /** One step of the follow at time `now` (ms); true while it moves. */
  private stepFollow(now: number): boolean {
    const g = this.followGoal;
    const last = this.followAt;
    this.followAt = now;
    if (!g) return false;
    // At most a tenth of a second a step: after a pause (no frames) it carries on, it does not leap.
    const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, (now - last) / 1000));
    const v = this.view;
    const s = Math.max(0.2, Math.sin(v.el));
    const rgt = { x: Math.cos(v.az), z: -Math.sin(v.az) };
    const fwd = { x: -Math.sin(v.az), z: -Math.cos(v.az) };
    // The camera target in screen pixels (along the screen's right and up), and back.
    const toUV = (tx: number, tz: number): { u: number; v: number } => ({ u: (tx * rgt.x + tz * rgt.z) / v.scale, v: ((tx * fwd.x + tz * fwd.z) * s) / v.scale });
    const goal = this.pinTarget(g.world, g.screen, v.scale, v.az, v.el);
    const cur = toUV(v.tx, v.tz);
    const tgt = toUV(goal.tx, goal.tz);
    const dist = Math.hypot(tgt.u - cur.u, tgt.v - cur.v);
    if (!this.followMoving) {
      if (dist < g.deadPx) return false;
      this.followMoving = true;
    }
    let out: { u: number; v: number };
    if (dist < 0.5 && Math.hypot(this.followVel.u, this.followVel.v) < 3) {
      out = tgt;
      this.stopFollow();
    } else {
      out = smoothDamp(cur, tgt, this.followVel, Math.max(0.05, g.smoothMs / 1000), g.maxSpeedPx, dt);
    }
    this.view = { ...v, tx: rgt.x * out.u * v.scale + fwd.x * (out.v * v.scale) / s, tz: rgt.z * out.u * v.scale + fwd.z * (out.v * v.scale) / s };
    this.apply();
    return this.followMoving;
  }

  /** Advance the animation; returns true while still moving. */
  update(now: number): boolean {
    if (!this.tween) return this.stepFollow(now);
    this.followAt = now;
    const t = Math.min(1, (now - this.tween.start) / this.tween.dur);
    const k = ease(t);
    const a = this.tween.from, b = this.tween.to;
    this.view = {
      tx: a.tx + (b.tx - a.tx) * k,
      tz: a.tz + (b.tz - a.tz) * k,
      az: a.az + (b.az - a.az) * k,
      el: a.el + (b.el - a.el) * k,
      scale: a.scale * Math.pow(b.scale / a.scale, k),
    };
    // Turning about a pivot: the pivot stays where it is on the screen all the way round.
    const p = this.tween.pivot;
    if (p) this.view = { ...this.view, ...pivotTarget(p, this.view.az, this.view.el) };
    if (t >= 1) {
      this.view = { ...b, az: normAngle(b.az) };
      this.tween = null;
    }
    this.apply();
    return this.tween !== null;
  }

  private animateTo(to: Partial<View>, dur = 420, pivot?: Pivot): void {
    const from = { ...this.view };
    const target = { ...(this.tween ? this.tween.to : this.view), ...to };
    this.tween = pivot ? { from, to: target, start: performance.now(), dur, pivot } : { from, to: target, start: performance.now(), dur };
  }

  /**
   * Turn the table by 30-degree steps (TURN_STEP; twelve steps go all the way round, through every
   * seat's view and every view square to the rows of hexes). Positive steps move the camera
   * clockwise round the table as seen from above, so the table turns anticlockwise on the screen;
   * negative steps the other way. Steps add up from where the view is going, so quick presses
   * all count. The turn is about table point `pivot`, which keeps its place on the screen;
   * without one, about the point in the middle of the free area (the canvas less the insets), so
   * what the player sees in the middle stays in the middle. The scale is kept.
   */
  rotateBy(steps: number, pivot: { x: number; z: number } | null = null): void {
    const goal = this.tween ? this.tween.to : this.view;
    const az = goal.az - steps * TURN_STEP;
    const p = pivot ?? this.freeCentreGround(goal);
    const { right, up } = axes(goal.az, goal.el);
    const dx = p.x - goal.tx, dz = p.z - goal.tz;
    const piv: Pivot = { x: p.x, z: p.z, a: dx * right.x + dz * right.z, b: dx * up.x + dz * up.z };
    this.animateTo({ az, ...pivotTarget(piv, az, goal.el) }, TURN_MS, piv);
  }

  /** The table point in the middle of the free area, for view `v`. */
  private freeCentreGround(v: View): { x: number; z: number } {
    const { offX, offY } = this.freeArea();
    // The inverse of pivotTarget: the point at screen offset (offX, -offY) px from the centre.
    const a = offX * v.scale, b = -offY * v.scale;
    const s = Math.max(0.2, Math.sin(v.el));
    const rgt = { x: Math.cos(v.az), z: -Math.sin(v.az) };
    const fwd = { x: -Math.sin(v.az), z: -Math.cos(v.az) };
    return { x: v.tx + rgt.x * a + fwd.x * (b / s), z: v.tz + rgt.z * a + fwd.z * (b / s) };
  }

  /** Look from azimuth `az` (radians), the short way round when animated (over `durMs`). */
  turnTo(az: number, animate: boolean, durMs = 420): void {
    const from = this.targetAzimuth;
    const t = Math.PI * 2;
    let d = ((az - from) % t + t) % t;
    if (d > Math.PI) d -= t;
    if (animate) this.animateTo({ az: from + d }, durMs);
    else { this.tween = null; this.view = { ...this.view, az: normAngle(az) }; this.apply(); }
  }

  /** Back to the default angle at once: from the default side (azimuth 0), isometric (not top-down). */
  resetAngles(): void {
    this.tween = null;
    this.view = { ...this.view, az: 0, el: ISO_ELEVATION };
    this.apply();
  }

  /**
   * Put table point `world` (millimetres; y is its height) at canvas point `screen` (CSS px from
   * the top left), at `scale` millimetres per CSS pixel, keeping the angle the view has (or is
   * turning to). `durMs` > 0 glides there; otherwise the view jumps.
   */
  pin(world: { x: number; y: number; z: number }, screen: { x: number; y: number }, scale: number, durMs = 0): void {
    const goal = this.tween ? this.tween.to : this.view;
    const s = clamp(scale, MIN_SCALE, MAX_SCALE);
    const view: View = { ...goal, scale: s, ...this.pinTarget(world, screen, s, goal.az, goal.el) };
    this.stopFollow();
    if (durMs > 0) this.animateTo(view, durMs);
    else { this.tween = null; this.view = view; this.apply(); }
  }

  /** The camera target that puts `world` at canvas point `screen` at this scale and angle. */
  private pinTarget(world: { x: number; y: number; z: number }, screen: { x: number; y: number }, scale: number, az: number, el: number): { tx: number; tz: number } {
    const { up } = axes(az, el);
    // The point's offset from the screen centre (table mm along the camera's right and up axes);
    // its height moves it up the screen by y * up.y, which the ground offset must make up.
    const a = (screen.x - this.width / 2) * scale;
    const b = (this.height / 2 - screen.y) * scale - world.y * up.y;
    return pivotTarget({ x: world.x, z: world.z, a, b }, az, el);
  }

  setTopDown(on: boolean): void {
    this.animateTo({ el: on ? TOP_ELEVATION : ISO_ELEVATION });
  }

  get topDown(): boolean { return (this.tween ? this.tween.to.el : this.view.el) > 1.4; }

  /** Screen area covered by HTML (CSS px from each edge); framing fits into the rest. */
  private insets = { top: 0, right: 0, bottom: 0, left: 0 };
  /** Framing never zooms out further than this (millimetres per CSS pixel). */
  private frameMaxScale = MAX_SCALE;

  setInsets(insets: { top: number; right: number; bottom: number; left: number }, maxScale = MAX_SCALE): void {
    const c = (v: number): number => Math.max(0, Number.isFinite(v) ? v : 0);
    this.insets = { top: c(insets.top), right: c(insets.right), bottom: c(insets.bottom), left: c(insets.left) };
    this.frameMaxScale = clamp(maxScale, MIN_SCALE, MAX_SCALE);
  }

  /**
   * Frame the given table area (a height `top` above the table is included for stacks), keeping
   * the rotation. `noZoomIn`: never closer than the camera is going to be already (automatic
   * re-frames only ever zoom out). `durMs`: how long an animated move takes.
   */
  frame(b: Bounds, animate: boolean, top = 30, margin = 1.08, noZoomIn = false, durMs = 480): void {
    const goal = this.tween ? this.tween.to : this.view;
    const fitted = this.fitView(b, goal.az, goal.el, top, margin, noZoomIn ? goal.scale : 0);
    if (animate) this.animateTo(fitted, durMs);
    else { this.tween = null; this.view = fitted; this.apply(); }
  }

  /**
   * Whether area `b` (up to height `top`) lies inside the free part of the screen (the canvas less
   * the insets, less `marginPx`) with the camera where it is going (the end of any animation).
   */
  boxVisible(b: Bounds, top = 0, marginPx = 4): boolean {
    return this.boxOutside(b, top, marginPx) === 0;
  }

  /**
   * How far (CSS px) area `b` (up to height `top`) reaches out of the free part of the screen (less
   * `marginPx`) at its worst corner, with the camera where it is going; 0 when it lies inside.
   */
  boxOutside(b: Bounds, top = 0, marginPx = 4): number {
    const v = this.tween ? this.tween.to : this.view;
    const { right, up } = axes(v.az, v.el);
    const ins = this.insets;
    const l = ins.left + marginPx, r = this.width - ins.right - marginPx;
    const t = ins.top + marginPx, btm = this.height - ins.bottom - marginPx;
    let out = 0;
    for (const x of [b.minX, b.maxX]) for (const z of [b.minZ, b.maxZ]) for (const y of [0, top]) {
      const dx = x - v.tx, dz = z - v.tz;
      const sx = this.width / 2 + (dx * right.x + y * right.y + dz * right.z) / v.scale;
      const sy = this.height / 2 - (dx * up.x + y * up.y + dz * up.z) / v.scale;
      out = Math.max(out, l - sx, sx - r, t - sy, sy - btm);
    }
    return out;
  }

  /** Whether area `b` could be framed whole without zooming out past the framing limit. */
  boxFits(b: Bounds, top = 0, margin = 1.08): boolean {
    const v = this.tween ? this.tween.to : this.view;
    return this.fitScale(b, v.az, v.el, top, margin) <= this.frameMaxScale;
  }

  /** The free area between the insets, its size and the offset of its centre from the canvas centre. */
  private freeArea(): { freeW: number; freeH: number; offX: number; offY: number } {
    const ins = this.insets;
    // The free area between the insets; if panels leave less than 30 % of the canvas, a 30 % area
    // around the free area's own centre (kept on the canvas) is used instead.
    const span = (lo: number, hi: number, size: number): [number, number] => {
      const min = size * 0.3;
      if (hi - lo >= min) return [lo, hi];
      const a = clamp((lo + hi) / 2 - min / 2, 0, size - min);
      return [a, a + min];
    };
    const [fl, fr] = span(ins.left, this.width - ins.right, this.width);
    const [ft, fb] = span(ins.top, this.height - ins.bottom, this.height);
    // Where the free area's centre sits relative to the canvas centre (CSS px, y down).
    return { freeW: fr - fl, freeH: fb - ft, offX: (fl - (this.width - fr)) / 2, offY: (ft - (this.height - fb)) / 2 };
  }

  /** Box extent on screen (table mm along the camera's right and up axes) around the box centre. */
  private extent(b: Bounds, az: number, el: number, top: number): { minU: number; maxU: number; minV: number; maxV: number } {
    const { right, up } = axes(az, el);
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const x of [b.minX, b.maxX]) for (const z of [b.minZ, b.maxZ]) for (const y of [0, top]) {
      const dx = x - cx, dz = z - cz;
      const u = dx * right.x + y * right.y + dz * right.z;
      const v = dx * up.x + y * up.y + dz * up.z;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    return { minU, maxU, minV, maxV };
  }

  private fitScale(b: Bounds, az: number, el: number, top: number, margin: number): number {
    const { freeW, freeH } = this.freeArea();
    const e = this.extent(b, az, el, top);
    return Math.max((e.maxU - e.minU) / freeW, (e.maxV - e.minV) / freeH) * margin;
  }

  private fitView(b: Bounds, az: number, el: number, top: number, margin: number, minScale = 0): View {
    const { offX, offY } = this.freeArea();
    const { minU, maxU, minV, maxV } = this.extent(b, az, el, top);
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const fit = this.fitScale(b, az, el, top, margin);
    // Never closer than minScale (an automatic re-frame does not zoom in), and the framing limit
    // never zooms in past where the camera already is either.
    const scale = clamp(Math.max(Math.min(fit, Math.max(this.frameMaxScale, minScale)), minScale), MIN_SCALE, MAX_SCALE);
    // Shift the target so the box centre lands in the middle of the free area: a move of d along
    // the ground "forward" direction shifts screen v by d * sin(el).
    const du = (minU + maxU) / 2 - offX * scale, dv = (minV + maxV) / 2 + offY * scale;
    const fwd = { x: -Math.sin(az), z: -Math.cos(az) };
    const rgt = { x: Math.cos(az), z: -Math.sin(az) };
    const s = Math.max(0.2, Math.sin(el));
    return { tx: cx + rgt.x * du + fwd.x * (dv / s), tz: cz + rgt.z * du + fwd.z * (dv / s), az, el, scale };
  }

  /** Pan so that the table point under screen point a moves to screen point b. */
  panPixels(ax: number, ay: number, bx: number, by: number): void {
    const p = this.groundAt(ax, ay), q = this.groundAt(bx, by);
    if (!p || !q) return;
    this.cancelTweenKeepingRotation();
    this.view.tx += p.x - q.x;
    this.view.tz += p.z - q.z;
    this.apply();
  }

  /** Zoom by factor (>1 zooms in) keeping the table point under (px, py) fixed on screen. */
  zoomAt(px: number, py: number, factor: number): void {
    const before = this.groundAt(px, py);
    this.cancelTweenKeepingRotation();
    this.view.scale = clamp(this.view.scale / factor, MIN_SCALE, MAX_SCALE);
    this.apply();
    const after = this.groundAt(px, py);
    if (before && after) {
      this.view.tx += before.x - after.x;
      this.view.tz += before.z - after.z;
      this.apply();
    }
  }

  private cancelTweenKeepingRotation(): void {
    // A user pan/zoom stops a framing animation but lets a rotation or tilt finish (about the
    // camera target from here on: the pan or zoom has moved what was under the pivot).
    if (this.tween) {
      const to = this.tween.to;
      this.tween = (to.az !== this.tween.from.az || to.el !== this.tween.from.el)
        ? { from: { ...this.view }, to: { ...to, tx: this.view.tx, tz: this.view.tz, scale: this.view.scale }, start: performance.now(), dur: this.tween.dur }
        : null;
    }
  }

  /** Point on the table plane (height y) under canvas-relative CSS pixel (px, py). */
  groundAt(px: number, py: number, y = 0): THREE.Vector3 | null {
    this.raycaster.setFromCamera(new THREE.Vector2((px / this.width) * 2 - 1, -(py / this.height) * 2 + 1), this.camera);
    this.plane.constant = -y;
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.plane, out);
  }

  ray(px: number, py: number): THREE.Ray {
    this.raycaster.setFromCamera(new THREE.Vector2((px / this.width) * 2 - 1, -(py / this.height) * 2 + 1), this.camera);
    return this.raycaster.ray.clone();
  }

  /** World point to canvas-relative CSS pixels. */
  project(x: number, y: number, z: number): { x: number; y: number } {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x + 1) / 2 * this.width, y: (1 - v.y) / 2 * this.height };
  }

  private apply(): void {
    const { tx, tz, az, el, scale } = this.view;
    const cam = this.camera;
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    cam.position.set(tx + dir.x * DIST, dir.y * DIST, tz + dir.z * DIST);
    cam.up.set(-Math.sin(az), 0, -Math.cos(az)); // screen-up on the table; valid for every elevation
    cam.lookAt(tx, 0, tz);
    const hw = (this.width / 2) * scale, hh = (this.height / 2) * scale;
    cam.left = -hw; cam.right = hw; cam.top = hh; cam.bottom = -hh;
    cam.near = 1; cam.far = DIST * 3;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}

function axes(az: number, el: number): { right: THREE.Vector3; up: THREE.Vector3 } {
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
  const up = new THREE.Vector3().crossVectors(dir, right).normalize();
  return { right, up };
}

/** The camera target that puts pivot `p` at its screen offset (p.a, p.b) when looking from (az, el). */
function pivotTarget(p: Pivot, az: number, el: number): { tx: number; tz: number } {
  // A ground step d along the camera's right axis moves a point d along screen u; a step d along
  // the ground "forward" direction moves it d * sin(el) along screen v (see fitView).
  const s = Math.max(0.2, Math.sin(el));
  const rgt = { x: Math.cos(az), z: -Math.sin(az) };
  const fwd = { x: -Math.sin(az), z: -Math.cos(az) };
  return { tx: p.x - rgt.x * p.a - fwd.x * (p.b / s), tz: p.z - rgt.z * p.a - fwd.z * (p.b / s) };
}

/**
 * How long a glide should take: `minMs` for a short way, up to `maxMs` when table point `of` (Mine 1
 * at the origin) travels a screen's diagonal or more between the view now and the view `move` sets.
 */
export function glideTime(rig: CameraRig, move: (probe: CameraRig) => void, minMs: number, maxMs: number, of = { x: 0, y: 0, z: 0 }): number {
  const before = rig.project(of.x, of.y, of.z);
  const probe = rig.clone();
  move(probe);
  const after = probe.project(of.x, of.y, of.z);
  const { w, h } = rig.size;
  const share = Math.min(1, Math.hypot(after.x - before.x, after.y - before.y) / Math.max(1, Math.hypot(w, h)));
  return minMs + (maxMs - minMs) * share;
}

/** What CameraRig.follow aims for (see there). */
export interface FollowGoal {
  world: { x: number; y: number; z: number };
  screen: { x: number; y: number };
  smoothMs: number;
  maxSpeedPx: number;
  deadPx: number;
}

/**
 * One step of a critically damped approach from `cur` to `tgt` (2D, any unit) taking about `smooth`
 * seconds, speed `vel` (units a second; updated in place) never above `maxSpeed`, over `dt` seconds.
 * Frame-rate independent; never overshoots (Game Programming Gems 4, 1.10).
 */
export function smoothDamp(cur: { u: number; v: number }, tgt: { u: number; v: number }, vel: { u: number; v: number }, smooth: number, maxSpeed: number, dt: number): { u: number; v: number } {
  if (dt <= 0) return { ...cur };
  const omega = 2 / smooth;
  const x = omega * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  let cu = cur.u - tgt.u, cv = cur.v - tgt.v;
  // Never aim further than the speed limit allows: a far target is approached at that speed.
  const maxChange = maxSpeed * smooth;
  const len = Math.hypot(cu, cv);
  if (len > maxChange) { cu *= maxChange / len; cv *= maxChange / len; }
  const tu = cur.u - cu, tv = cur.v - cv;
  const tmpU = (vel.u + omega * cu) * dt, tmpV = (vel.v + omega * cv) * dt;
  vel.u = (vel.u - omega * tmpU) * e;
  vel.v = (vel.v - omega * tmpV) * e;
  let ou = tu + (cu + tmpU) * e, ov = tv + (cv + tmpV) * e;
  // The speed limit, strictly.
  const stepLen = Math.hypot(ou - cur.u, ov - cur.v);
  if (stepLen > maxSpeed * dt) {
    const k = (maxSpeed * dt) / stepLen;
    ou = cur.u + (ou - cur.u) * k; ov = cur.v + (ov - cur.v) * k;
  }
  const sp = Math.hypot(vel.u, vel.v);
  if (sp > maxSpeed) { vel.u *= maxSpeed / sp; vel.v *= maxSpeed / sp; }
  // Past the target: stop on it.
  if ((tgt.u - cur.u) * (ou - tgt.u) + (tgt.v - cur.v) * (ov - tgt.v) > 0) {
    ou = tgt.u; ov = tgt.v;
    vel.u = 0; vel.v = 0;
  }
  return { u: ou, v: ov };
}

function clamp(v: number, lo: number, hi: number): number { return Math.min(hi, Math.max(lo, v)); }
function normAngle(a: number): number {
  const t = Math.PI * 2;
  return ((a % t) + t) % t;
}
