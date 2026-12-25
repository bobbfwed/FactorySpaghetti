// The chit-board looks when their pictures do not come (offline): nothing is painted in their place,
// the bare board stands in, and everything is asked for again later.

import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { FlatDesign } from '../../themes/lib/types';
import type { LookFrame } from '../look';
import type { PrintedLook } from '../printedLook';
import { FlatLook } from '../themed/flatLook';

const load = vi.hoisted(() => ({ online: false, asked: [] as string[] }));
vi.mock('../../themes/lib/face', async (original) => ({
  ...await original<typeof import('../../themes/lib/face')>(),
  // (The real ones paint paper textures on a canvas.)
  chitMaterials: (): unknown => ({ body: new THREE.MeshStandardMaterial(), face: (map: THREE.Texture): THREE.Material => new THREE.MeshStandardMaterial({ map }), dispose: (): void => undefined }),
  releaseChit: (): void => undefined,
  faceTexture: (_d: unknown, kind: string, v: number): Promise<THREE.Texture> => { load.asked.push(`${kind}|${v}`); return load.online ? Promise.resolve(new THREE.Texture()) : Promise.reject(new Error('offline')); },
}));

const design: FlatDesign = { type: 'flat', id: 'flat-survey', name: '', blurb: '', group: 'planet', variants: {}, draw: () => { throw new Error('painted in the game'); } };
const base = new Proxy({ moving: 0, pending: 0 }, { get: (t, k): unknown => (k in t ? (t as Record<string | symbol, unknown>)[k] : (): undefined => undefined) }) as unknown as PrintedLook;
const frame: LookFrame = { game: null, az: 0, colorKey: '', colorOf: () => new THREE.Color() };
const blank = { type: 'blank', id: 'e' } as const;
const show = (look: FlatLook): void => { look.begin(frame); look.tile(blank, new THREE.Matrix4(), null); look.end(); };
const settle = async (): Promise<void> => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
/** The pictures drawn now. */
const pictures = (look: FlatLook): number => look.root.children.filter(c => c.visible && (((c as THREE.Mesh).material as THREE.MeshStandardMaterial).map ?? null) !== null).length;

describe('a chit-board look without its pictures', () => {
  afterEach(() => { vi.restoreAllMocks(); load.online = false; load.asked = []; });

  it('says so, shows the bare board, and gets them when they can be had', async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const look = new FlatLook(design, base, 1);
    show(look);
    look.work(10);
    await settle();
    expect(look.trouble?.message).toBe('offline');
    expect([look.waiting, pictures(look)]).toEqual([1, 0]);
    // A preview or ghost made meanwhile is a stand-in with something to see.
    const ghost = look.copyPiece(blank), before = look.newer;
    expect([ghost.standIn, ghost.parts.length]).toEqual([true, 2]);
    // Not asked for again at once, but after a while.
    const n = load.asked.length;
    look.work(10); await settle();
    expect(load.asked.filter(k => k === 'blank|0')).toHaveLength(1);
    expect(load.asked.length).toBeGreaterThanOrEqual(n);
    load.online = true;
    now += 15_000;
    look.work(10); await settle();
    expect(look.work(10)).toBe(true);
    show(look);
    expect([look.waiting, pictures(look)]).toEqual([0, 1]);
    expect(look.newer).toBeGreaterThan(before);
    expect(look.copyPiece(blank).standIn).toBeUndefined();
    look.dispose();
  });
});
