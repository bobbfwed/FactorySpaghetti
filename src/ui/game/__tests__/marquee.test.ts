// Chip text that does not fit scrolls sideways (marquee.ts): only when it is actually cut, slowly,
// with a rest at each end; never with reduced motion or the game's animation off.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../../engine';
import { playingRoom } from '../../../session/__tests__/helpers';
import { installFakeDom, type FakeEl } from '../../guide/__tests__/fakeDom';
import type { Ctx } from '../context';
import { initialUi } from '../context';
import { MARQUEE_MIN_MOVE_MS, MARQUEE_PAUSE_MS, MARQUEE_SPEED, marqueeMode, marqueeText, marqueeTiming, syncMarquee, syncMarquees } from '../marquee';
import { seatChips } from '../seats';

let undo: () => void = () => undefined;
beforeAll(() => { undo = installFakeDom(); });
afterAll(() => undo());

interface Box { box: FakeEl; inner: FakeEl; animate: ReturnType<typeof vi.fn>; cancels: ReturnType<typeof vi.fn>[]; setText(w: number): void }

/** A marquee box `boxW` px wide holding text `textW` px wide. */
function box(text: string, boxW: number, textW: number): Box {
  const b = marqueeText('st', text) as unknown as FakeEl;
  const inner = b.querySelector('.mq-in')!;
  let w = textW;
  const rect = (width: number): DOMRect => ({ width, height: 15, left: 0, top: 0, right: width, bottom: 15, x: 0, y: 0 } as DOMRect);
  (b as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = (): DOMRect => rect(boxW);
  (inner as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = (): DOMRect => rect(w);
  const cancels: ReturnType<typeof vi.fn>[] = [];
  const animate = vi.fn(() => { const cancel = vi.fn(); cancels.push(cancel); return { cancel }; });
  (inner as unknown as { animate: unknown }).animate = animate;
  return { box: b, inner, animate, cancels, setText: (nw: number): void => { w = nw; } };
}
const sync = (b: Box, motion: boolean): string => syncMarquee(b.box as unknown as HTMLElement, motion);

describe('the chip marquee', () => {
  it('scrolls text that overflows: the marquee class and one slow, endless there-and-back animation', () => {
    const b = box('away · bot in 0:42 · next', 60, 140);
    expect(sync(b, true)).toBe('scroll');
    expect(b.box.classList.contains('mq-on')).toBe(true);
    expect(b.animate).toHaveBeenCalledTimes(1);
    const [frames, opts] = b.animate.mock.calls[0] as unknown as [{ transform: string; offset: number }[], { duration: number; iterations: number; direction: string }];
    expect(frames.map(f => f.transform)).toEqual(['translateX(0px)', 'translateX(0px)', 'translateX(-82px)', 'translateX(-82px)']);
    expect(opts).toMatchObject({ iterations: Infinity, direction: 'alternate' });
    // About 35 px a second while moving, plus the rests at each end.
    expect(opts.duration).toBe(Math.round((82 / MARQUEE_SPEED) * 1000 + MARQUEE_PAUSE_MS));
    // Its full text is its name.
    expect(b.box.getAttribute('title')).toBe('away · bot in 0:42 · next');
  });

  it('leaves text that fits still', () => {
    const b = box('their turn', 80, 60);
    expect(sync(b, true)).toBe('still');
    expect(b.box.classList.contains('mq-on')).toBe(false);
    expect(b.animate).not.toHaveBeenCalled();
    // A sub-pixel overflow is not a cut.
    const edge = box('their turn', 80, 81);
    expect(sync(edge, true)).toBe('still');
  });

  it('does not move with reduced motion or the animation off', () => {
    const b = box('away · bot in 0:42 · next', 60, 140);
    expect(sync(b, false)).toBe('nomotion');
    expect(b.box.classList.contains('mq-on')).toBe(false);
    expect(b.animate).not.toHaveBeenCalled();
    expect(b.box.getAttribute('title')).toBe('away · bot in 0:42 · next');
  });

  it('keeps a running scroll through a small change (a countdown digit), restarts for a big one, and stops once the text fits', () => {
    const b = box('away · bot in 0:42', 60, 140);
    sync(b, true);
    b.setText(142);
    sync(b, true);
    expect(b.animate).toHaveBeenCalledTimes(1);
    b.setText(200);
    sync(b, true);
    expect(b.animate).toHaveBeenCalledTimes(2);
    expect(b.cancels[0]).toHaveBeenCalled();
    b.setText(50);
    expect(sync(b, true)).toBe('still');
    expect(b.cancels[1]).toHaveBeenCalled();
    expect(b.box.classList.contains('mq-on')).toBe(false);
    // Turning animation off stops a running scroll too.
    b.setText(200);
    sync(b, true);
    expect(sync(b, false)).toBe('nomotion');
    expect(b.cancels[2]).toHaveBeenCalled();
  });

  it('pure parts: the mode and the timing', () => {
    expect(marqueeMode(0, true)).toBe('still');
    expect(marqueeMode(30, true)).toBe('scroll');
    expect(marqueeMode(30, false)).toBe('nomotion');
    const t = marqueeTiming(70);
    expect(t.duration).toBe(2000 + MARQUEE_PAUSE_MS);
    expect(t.rest * t.duration).toBeCloseTo(MARQUEE_PAUSE_MS / 2);
    // A few pixels glide for a second rather than twitch.
    expect(marqueeTiming(4).duration).toBe(MARQUEE_MIN_MOVE_MS + MARQUEE_PAUSE_MS);
  });

  it('a bot\'s status on a crowded chip never says "away" (the text the owner saw cut: "away · NEX…")', () => {
    const game = createGame(5, 4);
    const room = playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'bot', name: 'Bea' }, { kind: 'bot', name: 'Cal' }, { kind: 'bot', name: 'Dee' }], 0);
    const ctx = {
      ctrl: { msLeft: () => 0 }, room, game, me: 0, view: {}, play: {}, feel: {}, busy: false, skip: () => undefined,
      upcomingOrder: null, ui: initialUi(), phone: true, landscape: false, redraw: () => undefined, camera: {},
    } as unknown as Ctx;
    const chips = seatChips(ctx) as unknown as FakeEl;
    const texts = chips.querySelectorAll('.st.mq').map(e => e.textContent);
    expect(texts.some(t => /away/.test(t))).toBe(false);
    expect(chips.querySelectorAll('.st.is-warn')).toHaveLength(0);
  });

  it('the phone chips put each name and status line in a marquee box', () => {
    const game = createGame(5, 4);
    const room = playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'bot', name: 'Bea' }, { kind: 'bot', name: 'Cal' }, { kind: 'bot', name: 'Dee' }], 0);
    const ctx = {
      ctrl: { msLeft: () => 0 }, room, game, me: 0, view: {}, play: {}, feel: {}, busy: false, skip: () => undefined,
      upcomingOrder: null, ui: initialUi(), phone: true, landscape: false, redraw: () => undefined, camera: {},
    } as unknown as Ctx;
    const chips = seatChips(ctx) as unknown as FakeEl;
    expect(chips.querySelectorAll('.nm.mq').map(e => e.textContent)).toEqual(['Bea', 'Cal', 'Dee']);
    expect(chips.querySelectorAll('.st.mq')).toHaveLength(3);
    // Each box measures as fitting in the fake page (no widths): nothing scrolls.
    syncMarquees(chips as unknown as ParentNode, true);
    expect(chips.querySelectorAll('.mq-on')).toHaveLength(0);
  });
});
