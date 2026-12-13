// CameraRig.follow (Table.followView): the view drifts slowly so a table point comes to a screen
// point - a smooth approach (starting and ending gently), a speed limit in screen pixels, a dead
// zone it does not start in, settling (no more frames) once there, retargeting without a jump,
// frame-rate independence; and glideTime (how long the hand-over's glide takes).

import { describe, it, expect } from 'vitest';
import { CameraRig, TURN_STEP, glideTime, smoothDamp } from '../camera';

const GOAL = { smoothMs: 2500, maxSpeedPx: 120, deadPx: 40 };

function rig(w = 1440, h = 900): CameraRig {
  const r = new CameraRig();
  r.setSize(w, h);
  r.pin({ x: 0, y: 0, z: 0 }, { x: w / 2, y: h / 2 }, 0.5);
  return r;
}

/** Run the rig's frames every `frameMs` from `t0` for `ms`; where the table point (x, z) is on screen each frame. */
function run(r: CameraRig, at: { x: number; z: number }, t0: number, ms: number, frameMs = 16): { t: number; x: number; y: number; moving: boolean }[] {
  const out = [];
  for (let t = t0; t <= t0 + ms; t += frameMs) {
    const moving = r.update(t);
    const p = r.project(at.x, 0, at.z);
    out.push({ t, x: p.x, y: p.y, moving });
  }
  return out;
}

describe('CameraRig.follow', () => {
  it('drifts the point to its screen place, gently at both ends and never faster than the limit, then rests', () => {
    const r = rig();
    const pt = { x: 300, z: -120 };
    const start = r.project(pt.x, 0, pt.z);
    r.follow({ world: { x: pt.x, y: 0, z: pt.z }, screen: { x: 720, y: 450 }, ...GOAL });
    const f = run(r, pt, 1000, 20_000);
    let maxSpeed = 0;
    for (let i = 1; i < f.length; i++) maxSpeed = Math.max(maxSpeed, Math.hypot(f[i]!.x - f[i - 1]!.x, f[i]!.y - f[i - 1]!.y) / 0.016);
    expect(maxSpeed).toBeLessThanOrEqual(GOAL.maxSpeedPx + 0.5);
    // It starts gently: in the first tenth of a second it covers far less than the limit allows.
    const early = f.find(x => x.t >= 1100)!;
    expect(Math.hypot(early.x - start.x, early.y - start.y)).toBeLessThan(GOAL.maxSpeedPx * 0.1 * 0.5);
    const end = f.at(-1)!;
    expect(end.x).toBeCloseTo(720, 1);
    expect(end.y).toBeCloseTo(450, 1);
    expect(end.moving).toBe(false);
    expect(r.following).toBe(false);
    // The distance was well over the speed limit's worth for the smoothing time: it took a while.
    const reached = f.find(x => Math.hypot(x.x - 720, x.y - 450) < 2)!;
    expect(reached.t - 1000).toBeGreaterThan((Math.hypot(start.x - 720, start.y - 450) / GOAL.maxSpeedPx) * 1000);
  });

  it('does not start for a point less than the dead zone away', () => {
    const r = rig();
    const near = r.project(0, 0, 0);
    // A point whose place is 30 px away: nothing moves, no frames are asked for.
    r.follow({ world: { x: 0, y: 0, z: 0 }, screen: { x: near.x + 30, y: near.y }, ...GOAL });
    const f = run(r, { x: 0, z: 0 }, 0, 3000);
    expect(f.every(x => !x.moving)).toBe(true);
    expect(f.at(-1)!.x).toBeCloseTo(near.x, 6);
    // 50 px away: it goes, all the way (not just to the edge of the dead zone).
    r.follow({ world: { x: 0, y: 0, z: 0 }, screen: { x: near.x + 50, y: near.y }, ...GOAL });
    const g = run(r, { x: 0, z: 0 }, 3000, 15_000);
    expect(g.some(x => x.moving)).toBe(true);
    expect(g.at(-1)!.x).toBeCloseTo(near.x + 50, 1);
  });

  it('a new aim while drifting: no jump, the speed carries on smoothly', () => {
    const r = rig();
    r.follow({ world: { x: 400, y: 0, z: 0 }, screen: { x: 720, y: 450 }, ...GOAL });
    const a = run(r, { x: 0, z: 0 }, 0, 2000);
    r.follow({ world: { x: 400, y: 0, z: 300 }, screen: { x: 720, y: 450 }, ...GOAL });
    const b = run(r, { x: 0, z: 0 }, 2016, 200);
    const step = (p: { x: number; y: number }, q: { x: number; y: number }): number => Math.hypot(q.x - p.x, q.y - p.y);
    const before = step(a.at(-2)!, a.at(-1)!);
    const after = step(a.at(-1)!, b[0]!);
    expect(Math.abs(after - before)).toBeLessThan(0.5);
  });

  it('the same drift whatever the frame rate; a long gap between frames is not a leap', () => {
    const a = rig(), b = rig();
    const goal = { world: { x: 500, y: 0, z: -200 }, screen: { x: 720, y: 450 }, ...GOAL };
    a.follow(goal); b.follow(goal);
    const fa = run(a, { x: 0, z: 0 }, 0, 4000, 8);
    const fb = run(b, { x: 0, z: 0 }, 0, 4000, 33);
    expect(Math.abs(fa.at(-1)!.x - fb.at(-1)!.x)).toBeLessThan(3);
    // Five seconds without a frame (a hidden tab): the next frame moves at most a tenth of a second's worth.
    const c = rig();
    c.follow(goal);
    run(c, { x: 0, z: 0 }, 0, 1000);
    const p0 = c.project(0, 0, 0);
    c.update(6000);
    const p1 = c.project(0, 0, 0);
    expect(Math.hypot(p1.x - p0.x, p1.y - p0.y)).toBeLessThanOrEqual(GOAL.maxSpeedPx * 0.1 + 0.5);
  });

  it('null stops where the view is; a pin stops the drift too; scale and angle never change', () => {
    const r = rig();
    r.turnTo(2 * TURN_STEP, false);
    const scale = r.scale;
    r.follow({ world: { x: 600, y: 0, z: 0 }, screen: { x: 720, y: 450 }, ...GOAL });
    run(r, { x: 0, z: 0 }, 0, 1000);
    expect(r.following).toBe(true);
    expect(r.scale).toBe(scale);
    expect(r.azimuth).toBeCloseTo(2 * TURN_STEP, 9);
    r.follow(null);
    const p = r.project(0, 0, 0);
    expect(r.update(1100)).toBe(false);
    expect(r.project(0, 0, 0)).toEqual(p);
  });

  it('smoothDamp never overshoots and respects the limit', () => {
    const vel = { u: 0, v: 0 };
    let cur = { u: 0, v: 0 };
    let maxStep = 0;
    for (let i = 0; i < 2000; i++) {
      const next = smoothDamp(cur, { u: 300, v: 0 }, vel, 2.5, 120, 0.016);
      maxStep = Math.max(maxStep, Math.hypot(next.u - cur.u, next.v - cur.v));
      expect(next.u).toBeLessThanOrEqual(300 + 1e-9);
      cur = next;
    }
    expect(maxStep).toBeLessThanOrEqual(120 * 0.016 + 1e-9);
    expect(cur.u).toBeCloseTo(300, 3);
  });
});

describe('glideTime', () => {
  it('the minimum for a short way, up to the maximum for a screen\'s diagonal or more', () => {
    const r = rig();
    expect(glideTime(r, () => undefined, 900, 1200)).toBe(900);
    expect(glideTime(r, (p) => p.pin({ x: 0, y: 0, z: 0 }, { x: 720 + 1700, y: 450 }, 0.5), 900, 1200)).toBe(1200);
    const half = glideTime(r, (p) => p.pin({ x: 0, y: 0, z: 0 }, { x: 720 + Math.hypot(1440, 900) / 2, y: 450 }, 0.5), 900, 1200);
    expect(half).toBeCloseTo(1050, 0);
    // The rig itself has not moved.
    expect(r.project(0, 0, 0).x).toBeCloseTo(720, 6);
  });
});
