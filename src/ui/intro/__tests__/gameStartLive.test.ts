// The game start with the real opening path (open.ts and the viewer, no stand-ins): leaving the
// game during the wait closes the overlay quietly, or cancels an open still loading; coming back
// offers the safety net ("The game is waiting for you…") with its two buttons.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FakeEl } from '../../guide/__tests__/fakeDom';
import { click, installIntroDom, type FakeWorld } from './introDom';
import { asCtrl, fakeCtrl } from './fakeCtrl';

let w: FakeWorld;
beforeAll(async () => { await import('../viewer'); }, 60000);
beforeEach(async () => {
  w = installIntroDom();
  (await import('../gameStart')).resetIntroAtStart();
  (await import('../open')).setIntroHost(w.body as unknown as HTMLElement);
});
afterEach(async () => {
  (await import('../viewer')).hideIntro();
  w.restore();
});

/** Let the dynamic import of the viewer settle. */
const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); };

describe('the game start, end to end', () => {
  it('leaving the game closes the overlay quietly; coming back offers the safety net; both its buttons work', async () => {
    const { syncIntroAtStart, introWaitNotice, INTRO_YOURS_TEXT } = await import('../gameStart');
    const { isIntroOpen } = await import('../open');
    const c = fakeCtrl({ dropOnDone: true });
    syncIntroAtStart(asCtrl(c));
    await settle();
    expect(isIntroOpen()).toBe(true);
    // While it is open, this player gets no notice over the table.
    expect(introWaitNotice(asCtrl(c))).toBeNull();

    c.screen = 'menu';
    syncIntroAtStart(asCtrl(c));
    await settle();
    expect(isIntroOpen()).toBe(false);
    expect(c.done).toBe(0);

    c.screen = 'game';
    syncIntroAtStart(asCtrl(c));
    await settle();
    expect(isIntroOpen()).toBe(false); // not opened by itself a second time
    const note = introWaitNotice(asCtrl(c), 'on-table') as unknown as FakeEl;
    expect(note.textContent).toContain(INTRO_YOURS_TEXT);
    click(note.querySelector('[data-intro-reopen]'));
    await settle();
    expect(isIntroOpen()).toBe(true);
    const { hideIntro } = await import('../viewer');
    hideIntro();
    await settle();
    const again = introWaitNotice(asCtrl(c)) as unknown as FakeEl;
    click(again.querySelector('[data-intro-skipme]'));
    expect(c.done).toBe(1);
    // Done: no longer on the list, so the notice now says whom the game waits for.
    expect((introWaitNotice(asCtrl(c)) as unknown as FakeEl).textContent).toContain('Waiting for Bea and Cal');
  });

  it('leaving the game while the introduction is still loading cancels it: it never opens over the menu', async () => {
    const { syncIntroAtStart } = await import('../gameStart');
    const { isIntroOpen, isIntroLoading } = await import('../open');
    const c = fakeCtrl();
    syncIntroAtStart(asCtrl(c));
    expect(isIntroLoading()).toBe(true);
    c.screen = 'menu';
    syncIntroAtStart(asCtrl(c));
    expect(isIntroLoading()).toBe(false);
    await settle();
    expect(isIntroOpen()).toBe(false);
    expect(c.done).toBe(0);
  });
});
