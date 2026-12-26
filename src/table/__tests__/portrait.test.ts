// The picture of one piece in the look shown (themed/portrait.ts): what is hidden, lit and shadowed for
// it is put back, a chit-board piece waits for its own picture, and what was made is let go. The
// renderer is a stand-in; the drawing itself is checked in a browser.

/* eslint-disable @typescript-eslint/explicit-function-return-type -- small stand-ins */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { MadeParts } from '../look';
import type { Stage } from '../stage';
import { Portrait, upright } from '../themed/portrait';

const mat = new THREE.MeshStandardMaterial();
const view = { azimuth: 0, w: 4, h: 2 };
const blank = { type: 'blank', id: 'b1', rotation: 0 } as const;

function setup(copies?: () => MadeParts): { portrait: Portrait; look: { newer: number; made: number; gone: number; el: number[] }; table: THREE.Group; seen: string[]; renderer: { shadowMap: { needsUpdate: boolean } } } {
  const seen: string[] = [], table = new THREE.Group(), scene = new THREE.Scene();
  scene.add(table);
  let target: unknown = null;
  const look = {
    newer: 0, made: 0, gone: 0, el: [] as number[],
    copyPiece(): MadeParts { look.made++; return copies?.() ?? { parts: [{ geometry: new THREE.BoxGeometry(60, 30, 60), mat, player: false }], dispose: () => { look.gone++; } }; },
    setElevation(el: number): void { look.el.push(el); },
  };
  const note = (what: string): void => { seen.push(`${what} table:${table.visible} things:${scene.children.length - 1} target:${target !== null}`); };
  const renderer = {
    shadowMap: { needsUpdate: false }, getPixelRatio: () => 1, getRenderTarget: () => target, setRenderTarget: (t: unknown) => { target = t; },
    compileAsync: () => { note('compile'); return Promise.resolve(); }, render: () => { note(`render shadow:${renderer.shadowMap.needsUpdate}`); },
    readRenderTargetPixelsAsync: () => Promise.resolve(),
  };
  const stage = { scene, alone: (_a: unknown, act: () => void): void => { act(); } } as unknown as Stage;
  return { portrait: new Portrait(renderer as unknown as THREE.WebGLRenderer, look, stage), look, table, seen, renderer };
}
function page(): void {
  vi.stubGlobal('ImageData', class { });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ putImageData: () => undefined }), toBlob: (f: (b: Blob) => void) => { f(new Blob(['x'])); } }) });
}
afterEach(() => { vi.unstubAllGlobals(); });

describe('a picture of one piece in the look shown', () => {
  it('rows come the right way up and every pixel is solid', () => {
    const px = (n: number): number[] => [n, n, n, 0];
    expect([...upright(new Uint8Array([...px(1), ...px(2), ...px(3), ...px(4)]), 2, 2)]).toEqual([3, 3, 3, 255, 4, 4, 4, 255, 1, 1, 1, 255, 2, 2, 2, 255]);
  });

  it('is drawn with the table\'s things hidden and a shadow map of its own, and leaves everything as it was', async () => {
    page();
    const { portrait, look, table, seen, renderer } = setup();
    expect(await portrait.draw(blank, view, [table], () => false, 0.7)).toMatch(/^blob:/);
    expect(seen).toEqual(['compile table:false things:1 target:true', 'render shadow:true table:false things:1 target:true']);
    expect(table.visible).toBe(true);
    expect(renderer.shadowMap.needsUpdate).toBe(false);
    expect(look.el[look.el.length - 1]).toBe(0.7);
    // Turned: the same shapes again. Another piece: those of the one before go.
    await portrait.draw({ ...blank, rotation: 1 }, view, [table], () => false, 0.7);
    expect([look.made, look.gone]).toEqual([1, 0]);
    await portrait.draw({ ...blank, id: 'b2' }, view, [table], () => false, 0.7);
    expect([look.made, look.gone]).toEqual([2, 1]);
    portrait.dispose();
    expect(look.gone).toBe(2);
  });

  it('two asked for at once are drawn one after the other', async () => {
    page();
    const { portrait, look, table } = setup();
    const both = await Promise.all([blank, { ...blank, id: 'b2' }].map(p => portrait.draw(p, view, [table], () => false, 0.7)));
    for (const url of both) expect(url).toMatch(/^blob:/);
    expect([look.made, look.gone]).toEqual([2, 1]);
  });

  it('a chit-board piece waits until its own picture is there', async () => {
    page();
    let here = false;
    const { portrait, look, seen, table } = setup(() => ({ parts: [{ geometry: new THREE.BoxGeometry(60, 3, 60), mat, player: false }], ...(here ? {} : { standIn: true }), dispose: () => undefined }));
    const picture = portrait.draw(blank, view, [table], () => false, 0.7);
    await new Promise(r => setTimeout(r, 60));
    expect(seen).toEqual([]);
    here = true;
    look.newer++;
    expect(await picture).toMatch(/^blob:/);
  });

  it('none without a graphics context, or when the look goes meanwhile', async () => {
    page();
    const a = setup();
    expect(await a.portrait.draw(blank, view, [a.table], () => true, 0.7)).toBeNull();
    const b = setup(), picture = b.portrait.draw(blank, view, [b.table], () => false, 0.7);
    await Promise.resolve();
    b.portrait.dispose();
    expect(await picture).toBeNull();
    expect(b.look.gone).toBe(1);
  });
});
