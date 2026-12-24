// The page's one 3D table (tableHost.ts), with the table itself and the page faked: borrowing in
// turn, a later borrower ending the earlier lease (revoke) versus a borrower giving it back
// (release), a dead lease doing nothing, two borrows while the table loads, and trying again after a
// failed load or without WebGL.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Table } from '../../table/types';

type Call = [string, ...unknown[]];

/** A fake table: records the calls that reach it; subscriptions count how many are live. */
function fakeTable(): Table & { calls: Call[]; live: Set<unknown> } {
  const calls: Call[] = [];
  const live = new Set<unknown>();
  const sub = (fn: unknown): (() => void) => { live.add(fn); return () => { live.delete(fn); }; };
  const rec = (name: string) => (...a: unknown[]): void => { calls.push([name, ...a]); };
  return {
    calls, live,
    setGame: rec('setGame'), animateTo: rec('animateTo'), finishAnimation: rec('finishAnimation'), isAnimating: () => true,
    onAnimationEnd: sub, setPlayerColors: rec('setPlayerColors'), setTargets: rec('setTargets'), setTapSnap: rec('setTapSnap'), setGhost: rec('setGhost'),
    setRoute: rec('setRoute'), setRoutePreview: rec('setRoutePreview'), setPreview: rec('setPreview'), onPick: sub, onHover: sub,
    screenPosition: () => ({ x: 1, y: 1 }), rotateBy: rec('rotateBy'), recenter: rec('recenter'), keepInView: rec('keepInView'),
    setHomeView: rec('setHomeView'), setTopDown: rec('setTopDown'), pinView: () => true, setAutoFrame: rec('setAutoFrame'),
    followView: () => true, frameGame: () => 1000,
    reset: rec('reset'), resize: rec('resize'), dispose: rec('dispose'), setViewport: rec('setViewport'), onFrame: sub,
    setTipLine: rec('setTipLine'), setPortalMotion: rec('setPortalMotion'), setCovered: rec('setCovered'), setDebugPoints: rec('setDebugPoints'),
    stats: () => ({ calls: 0, triangles: 0, frameMs: 0, frames: 0 }), renderNow: rec('renderNow'),
  } as Table & { calls: Call[]; live: Set<unknown> };
}

const made: ReturnType<typeof fakeTable>[] = [];
let failNext = 0;
let webgl = true;
let gate: Promise<void> = Promise.resolve();

vi.mock('../../table', () => ({
  createTable: vi.fn(async () => {
    await gate;
    if (failNext > 0) { failNext--; throw new Error('The models did not load'); }
    const t = fakeTable();
    made.push(t);
    return t;
  }),
}));

interface FakeEl { parentElement: FakeEl | null; children: FakeEl[]; attrs: Record<string, string>; className: string }
function el(): FakeEl & { append(c: FakeEl): void; remove(): void; setAttribute(k: string, v: string): void; getContext(k: string): unknown } {
  const e = {
    parentElement: null as FakeEl | null, children: [] as FakeEl[], attrs: {} as Record<string, string>, className: '',
    append(c: FakeEl & { remove(): void }): void { c.remove(); c.parentElement = e; e.children.push(c); },
    remove(): void { const p = e.parentElement; if (p) p.children = p.children.filter(x => x !== e); e.parentElement = null; },
    setAttribute(k: string, v: string): void { e.attrs[k] = v; },
    getContext: (k: string): unknown => (k === 'webgl2' && webgl ? { getExtension: () => ({ loseContext: () => undefined }) } : null),
  };
  return e;
}

async function host(): Promise<typeof import('../tableHost')> {
  vi.resetModules();
  return import('../tableHost');
}

beforeEach(() => {
  made.length = 0;
  failNext = 0;
  webgl = true;
  gate = Promise.resolve();
  vi.stubGlobal('document', { createElement: () => el() });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('tableHost', () => {
  it('one table for every borrower; the canvas moves into each borrower in turn', async () => {
    const h = await host();
    const a = el(), b = el();
    const ta = await h.borrowTable(a as unknown as HTMLElement, { label: 'menu' });
    const tb = await h.borrowTable(b as unknown as HTMLElement, { label: 'game' });
    expect(made).toHaveLength(1);
    expect(ta).not.toBeNull();
    expect(tb).not.toBeNull();
    expect(a.children).toHaveLength(0);
    expect(b.children).toHaveLength(1);
    expect(b.children[0]!.attrs['aria-label']).toBe('game');
  });

  it('a later borrower revokes the earlier lease: onLost, its listeners gone, its calls dead; the table starts afresh', async () => {
    const h = await host();
    const lost = vi.fn();
    const ta = (await h.borrowTable(el() as unknown as HTMLElement, { label: 'a', onLost: lost }))!;
    const t = made[0]!;
    ta.onFrame(() => undefined);
    ta.onPick(() => undefined);
    expect(t.live.size).toBe(2);
    t.calls.length = 0;
    const tb = (await h.borrowTable(el() as unknown as HTMLElement, { label: 'b' }))!;
    expect(lost).toHaveBeenCalledTimes(1);
    expect(t.live.size).toBe(0);
    expect(t.calls.slice(0, 2)).toEqual([['reset', false], ['resize']]);
    // The dead lease does nothing at all.
    t.calls.length = 0;
    ta.setGame(null);
    ta.recenter();
    ta.dispose();
    const off = ta.onFrame(() => undefined);
    off();
    expect(t.calls).toEqual([]);
    expect(t.live.size).toBe(0);
    expect(ta.isAnimating()).toBe(false);
    expect(ta.screenPosition({ kind: 'deck' })).toBeNull();
    // The live one does.
    tb.recenter();
    expect(t.calls).toEqual([['recenter']]);
    expect(h.tableBorrowed()).toBe(true);
  });

  it('keeping the picture: reset(true) and the camera held until the borrower lets it go', async () => {
    const h = await host();
    await h.borrowTable(el() as unknown as HTMLElement, { label: 'menu' });
    const t = made[0]!;
    t.calls.length = 0;
    await h.borrowTable(el() as unknown as HTMLElement, { label: 'game', keep: true });
    expect(t.calls).toEqual([['reset', true], ['setAutoFrame', false], ['resize']]);
  });

  it('release (the borrower is done): the table is emptied, the canvas leaves, nobody is told it was lost', async () => {
    const h = await host();
    const lost = vi.fn();
    const box = el();
    const ta = (await h.borrowTable(box as unknown as HTMLElement, { label: 'a', onLost: lost }))!;
    const t = made[0]!;
    ta.onFrame(() => undefined);
    t.calls.length = 0;
    ta.dispose();
    expect(lost).not.toHaveBeenCalled();
    expect(t.calls).toEqual([['reset', false]]);
    expect(t.live.size).toBe(0);
    expect(box.children).toHaveLength(0);
    expect(h.tableBorrowed()).toBe(false);
    // Released twice, or used after: nothing.
    ta.dispose();
    ta.setGame(null);
    expect(t.calls).toEqual([['reset', false]]);
  });

  it('two borrows while the table loads: the earlier gets nothing (null), the later gets the table', async () => {
    const h = await host();
    let open!: () => void;
    gate = new Promise(r => { open = r; });
    const pa = h.borrowTable(el() as unknown as HTMLElement, { label: 'menu' });
    const pb = h.borrowTable(el() as unknown as HTMLElement, { label: 'game' });
    open();
    expect(await pa).toBeNull();
    expect(await pb).not.toBeNull();
    expect(made).toHaveLength(1);
  });

  it('a failed load rejects, and the next borrow tries again', async () => {
    const h = await host();
    failNext = 1;
    await expect(h.borrowTable(el() as unknown as HTMLElement, { label: 'menu' })).rejects.toThrow(/models/);
    const t = await h.borrowTable(el() as unknown as HTMLElement, { label: 'game' });
    expect(t).not.toBeNull();
    expect(made).toHaveLength(1);
  });

  it('the model files are fetched as the 3D code is asked for, not after it, and handed to the table', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => { asked.push(url); return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)) }); });
    const h = await host();
    const { createTable } = await import('../../table');
    vi.mocked(createTable).mockClear();
    let open!: () => void;
    gate = new Promise(r => { open = r; });
    const p = h.borrowTable(el() as unknown as HTMLElement, { label: 'menu' });
    // Asked at once, while the 3D code is still on its way.
    expect(asked).toContain('./models/mine-1.glb');
    expect(asked).toHaveLength(16);
    open();
    await p;
    const opts = vi.mocked(createTable).mock.calls[0]![1] as { modelsBase: string; models: ReadonlyMap<string, Promise<ArrayBuffer | null>> };
    expect(opts.modelsBase).toBe('./models');
    expect([...opts.models.keys()]).toHaveLength(16);
    expect(await opts.models.get('belt')).toBeInstanceOf(ArrayBuffer);
  });

  it('without WebGL 2 the 3D code is not loaded (nor the models); asked again on the next borrow', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => { asked.push(url); return Promise.resolve({ ok: false }); });
    const h = await host();
    const { createTable } = await import('../../table');
    vi.mocked(createTable).mockClear();
    webgl = false;
    await expect(h.borrowTable(el() as unknown as HTMLElement, { label: 'menu' })).rejects.toThrow(/WebGL/);
    expect(createTable).not.toHaveBeenCalled();
    expect(asked).toEqual([]);
    webgl = true;
    expect(await h.borrowTable(el() as unknown as HTMLElement, { label: 'game' })).not.toBeNull();
    expect(createTable).toHaveBeenCalledTimes(1);
  });
});
