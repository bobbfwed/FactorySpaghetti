// The baked pictures of the chit-board looks: one that cannot be loaded is an error, never painted
// during a game, and a failure is not remembered.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { faceSource } from '../lib/face';
import type { FlatDesign } from '../lib/types';

const draw = vi.fn();
const design: FlatDesign = { type: 'flat', id: 'flat-survey', name: '', blurb: '', group: 'planet', variants: {}, draw };

describe('the picture of a chit-board face', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('offline: an error, nothing painted; asked for again the next time', async () => {
    const fetched = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    vi.stubGlobal('fetch', fetched);
    await expect(faceSource(design, 'blank', 0)).rejects.toThrow('Failed to fetch');
    await expect(faceSource(design, 'blank', 1)).rejects.toThrow('Failed to fetch');
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(draw).not.toHaveBeenCalled();

    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false, status: 404 })));
    await expect(faceSource(design, 'blank', 0)).rejects.toThrow('404');

    const face = { file: 'blank-0.webp', kind: 'blank', variant: 0 }, good = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ faces: [face] }) }));
    vi.stubGlobal('fetch', good);
    let works = false;
    vi.stubGlobal('Image', class { src = ''; decode(): Promise<void> { return works ? Promise.resolve() : Promise.reject(new Error('no picture')); } });
    await expect(faceSource(design, 'blank', 0)).rejects.toThrow('no picture');
    works = true;
    expect((await faceSource(design, 'blank', 0)).baked).toBe(true);
    expect(good).toHaveBeenCalledTimes(1); // the list itself is kept once it is here
    await expect(faceSource(design, 'blank', 5)).rejects.toThrow('bake.mjs');
    expect(draw).not.toHaveBeenCalled();
  });
});
