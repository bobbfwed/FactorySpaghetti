// The introduction's chunk fails to load at a game start (for example a phone kept the lobby open
// across a deploy and the old chunk is gone): the game must not wait for this player.

import { describe, expect, it, vi } from 'vitest';
import { asCtrl, fakeCtrl } from './fakeCtrl';

vi.mock('../viewer', () => { throw new Error('Failed to fetch dynamically imported module'); });

const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); };

describe('a failed chunk load at the game start', () => {
  it('sends introDone, shows the notice, and clears what it was opened for', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { syncIntroAtStart, introOpenedFor, INTRO_FAILED_TEXT } = await import('../gameStart');
    const { isIntroLoading, isIntroOpen } = await import('../open');
    const c = fakeCtrl();
    syncIntroAtStart(asCtrl(c));
    expect(isIntroLoading()).toBe(true);
    await settle();
    expect(isIntroLoading()).toBe(false);
    expect(isIntroOpen()).toBe(false);
    expect(c.done).toBe(1);
    expect(c.notices).toEqual([INTRO_FAILED_TEXT]);
    expect(INTRO_FAILED_TEXT).toBe('The introduction could not be opened. You can watch it later from the menu.');
    expect(introOpenedFor()).toBeNull();
    warn.mockRestore();
  });
});
