// CameraRig.pin (Table.pinView): a table point lands on a chosen canvas point at a chosen scale,
// at once or after a glide, at any angle and height; resetAngles goes back to the default angle.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { CameraRig, TURN_STEP } from '../camera';

afterEach(() => { vi.useRealTimers(); });

/** Millimetres per CSS pixel measured on screen: the distance of two table points along the camera's right axis. */
function measuredScale(rig: CameraRig): number {
  const az = rig.azimuth;
  const a = rig.project(0, 0, 0);
  const b = rig.project(Math.cos(az) * 100, 0, -Math.sin(az) * 100);
  return 100 / Math.hypot(b.x - a.x, b.y - a.y);
}

describe('CameraRig.pin', () => {
  it('puts a ground point at the screen point at the scale, at once', () => {
    const rig = new CameraRig();
    rig.setSize(1440, 900);
    rig.pin({ x: 12, y: 0, z: -30 }, { x: 720, y: 450 }, 0.5);
    const p = rig.project(12, 0, -30);
    expect(p.x).toBeCloseTo(720, 3);
    expect(p.y).toBeCloseTo(450, 3);
    expect(rig.scale).toBeCloseTo(0.5, 6);
    expect(measuredScale(rig)).toBeCloseTo(0.5, 4);
    expect(rig.animating).toBe(false);
  });

  it('holds for points above the table, off-centre screen points and turned views', () => {
    const rig = new CameraRig();
    rig.setSize(412, 915);
    rig.turnTo(3 * TURN_STEP, false);
    for (const [world, screen] of [
      [{ x: 0, y: 6, z: 0 }, { x: 206, y: 457.5 }],
      [{ x: -250, y: 20, z: 140 }, { x: 40, y: 800 }],
    ] as const) {
      rig.pin(world, screen, 0.9);
      const p = rig.project(world.x, world.y, world.z);
      expect(p.x).toBeCloseTo(screen.x, 3);
      expect(p.y).toBeCloseTo(screen.y, 3);
    }
    expect(rig.azimuth).toBeCloseTo(3 * TURN_STEP, 9);
  });

  it('glides there over the given time, then rests exactly on the point', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const rig = new CameraRig();
    rig.setSize(1000, 800);
    const t0 = performance.now();
    rig.pin({ x: 300, y: 0, z: 200 }, { x: 500, y: 400 }, 0.4, 700);
    expect(rig.animating).toBe(true);
    expect(rig.update(t0 + 350)).toBe(true);
    expect(rig.update(t0 + 700)).toBe(false);
    const p = rig.project(300, 0, 200);
    expect(p.x).toBeCloseTo(500, 3);
    expect(p.y).toBeCloseTo(400, 3);
    expect(rig.scale).toBeCloseTo(0.4, 6);
  });

  it('resetAngles: back to the default side, isometric, at once', () => {
    const rig = new CameraRig();
    rig.setSize(800, 600);
    rig.turnTo(5 * TURN_STEP, false);
    rig.setTopDown(true);
    rig.resetAngles();
    expect(rig.animating).toBe(false);
    expect(rig.azimuth).toBe(0);
    expect(rig.topDown).toBe(false);
  });
});
