// The studio (studio.ts): which look stands in when one cannot be had, how many boards there are, and
// a see-through picture's pixels. The drawing itself is checked in a browser.

import { describe, expect, it, vi } from 'vitest';
import { Studio, picture, type Board } from '../studio';
import type { TableRenderer } from '../types';
import type { ThemeId } from '../../themes';

const table = (o: { lost?: boolean } = {}): TableRenderer => ({ lost: () => !!o.lost, losses: () => 0, theme: () => 'printed' } as unknown as TableRenderer);
type Fake = Board & { dispose: ReturnType<typeof vi.fn> };
/** A studio whose boards are only names; looks in `missing` cannot be loaded. */
function studio(missing: readonly ThemeId[] = [], t = table()): { s: Studio; made: ThemeId[]; boards: Map<ThemeId, Fake> } {
  const s = new Studio(t), made: ThemeId[] = [], boards = new Map<ThemeId, Fake>();
  vi.spyOn(s as unknown as { make(id: ThemeId): Promise<Board> }, 'make').mockImplementation((id) => {
    made.push(id);
    if (missing.includes(id)) return Promise.reject(new Error('offline'));
    const b = { theme: id, lost: false, dispose: vi.fn() } as unknown as Fake;
    boards.set(id, b);
    return Promise.resolve(b);
  });
  return { s, made, boards };
}
const fine = (): Promise<boolean> => Promise.resolve(true);

describe('the board of a look', () => {
  it('is made once and used again', async () => {
    const { s, made } = studio();
    const a = await s.board('frost', fine);
    expect(await s.board('frost', fine)).toBe(a);
    expect(made).toEqual(['frost']);
  });

  it('Regolith Colony stands in for a look that cannot be loaded, the printed pieces for that; it is not tried again before the guide closes', async () => {
    const a = studio(['survey']);
    expect((await a.s.board('survey', fine))!.theme).toBe('colony');
    expect((await a.s.board('survey', fine))!.theme).toBe('colony');
    expect(a.made).toEqual(['survey', 'colony']);
    const b = studio(['survey', 'colony']);
    expect((await b.s.board('survey', fine))!.theme).toBe('printed');
  });

  it('also when the look is there but its pictures cannot be had', async () => {
    const { s } = studio();
    expect((await s.board('survey', b => Promise.resolve(b.theme !== 'survey')))!.theme).toBe('colony');
  });

  it('none without a graphics context', async () => {
    const { s, made } = studio([], table({ lost: true }));
    expect(await s.board('colony', fine)).toBeNull();
    expect(made).toEqual([]);
  });

  it('two at most: the guide\'s and the introduction\'s; closing lets all go', async () => {
    const { s, boards } = studio();
    for (const id of ['frost', 'colony', 'survey'] as const) await s.board(id, fine);
    await Promise.resolve();
    expect(boards.get('frost')!.dispose).toHaveBeenCalledTimes(1);
    expect(boards.get('colony')!.dispose).not.toHaveBeenCalled();
    s.dispose();
    await Promise.resolve();
    expect(boards.get('colony')!.dispose).toHaveBeenCalledTimes(1);
    expect(boards.get('survey')!.dispose).toHaveBeenCalledTimes(1);
    expect(await s.board('colony', fine)).toBeNull();
  });
});

describe('a picture read back', () => {
  it('stands upright; a see-through one gets its colours back from under their cover, any other is solid', () => {
    const from = new Uint8Array([100, 50, 0, 128, 9, 9, 9, 0, 1, 2, 3, 255, 4, 5, 6, 200]);
    expect([...picture(from, 2, 2, true)]).toEqual([1, 2, 3, 255, 5, 6, 8, 200, 199, 100, 0, 128, 9, 9, 9, 0]);
    expect([...picture(from, 2, 2, false)].filter((_, i) => i % 4 === 3)).toEqual([255, 255, 255, 255]);
  });
});
