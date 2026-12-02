// Building the introduction throws at a game start: the game must not wait for this player.

import { describe, expect, it, vi } from 'vitest';
import { asCtrl, fakeCtrl } from './fakeCtrl';

vi.mock('../viewer', () => ({
  showIntro: (): never => { throw new Error('a scene did not build'); },
  hideIntro: (): void => undefined,
  refreshIntroView: (): void => undefined,
}));

const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); };

describe('building the introduction throws at the game start', () => {
  it('sends introDone, shows the notice, and clears what it was opened for', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { syncIntroAtStart, introOpenedFor, INTRO_FAILED_TEXT } = await import('../gameStart');
    const { isIntroLoading } = await import('../open');
    const c = fakeCtrl();
    syncIntroAtStart(asCtrl(c));
    await settle();
    expect(isIntroLoading()).toBe(false);
    expect(c.done).toBe(1);
    expect(c.notices).toEqual([INTRO_FAILED_TEXT]);
    expect(introOpenedFor()).toBeNull();
    // Not tried again by itself on the next redraw.
    syncIntroAtStart(asCtrl(c));
    await settle();
    expect(c.done).toBe(1);
    warn.mockRestore();
  });
});
