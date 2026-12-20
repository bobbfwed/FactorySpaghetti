// Chip text that does not fit scrolls sideways (marquee.ts): only when it is actually cut, slowly,
// with a rest at each end; never with reduced motion or the game's animation off.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../../engine';
import { playingRoom } from '../../../session/__tests__/helpers';
import { installFakeDom, type FakeEl } from '../../guide/__tests__/fakeDom';
import type { Ctx } from '../context';
import { initialUi } from '../context';
import { MARQUEE_MIN_MOVE_MS, MARQUEE_PASSES, MARQUEE_PAUSE_MS, MARQUEE_SPEED, marqueeMode, marqueeText, marqueeTiming, noteMarqueeInput, syncMarquee, syncMarquees } from '../marquee';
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
  it('scrolls text that overflows: the marquee class and one slow there-and-back animation, MARQUEE_PASSES times', () => {
    const b = box('away Â· bot in 0:42 Â· next', 60, 140);
    expect(sync(b, true)).toBe('scroll');
    expect(b.box.classList.contains('mq-on')).toBe(true);
    expect(b.animate).toHaveBeenCalledTimes(1);
    const [frames, opts] = b.animate.mock.calls[0] as unknown as [{ transform: string; offset: number }[], { duration: number; iterations: number; direction: string }];
    expect(frames.map(f => f.transform)).toEqual(['translateX(0px)', 'translateX(0px)', 'translateX(-82px)', 'translateX(-82px)']);
    // An even number of one-way passes: it ends back at the start.
    expect(opts).toMatchObject({ iterations: MARQUEE_PASSES * 2, direction: 'alternate' });
    // About 35 px a second while moving, plus the rests at each end.
    expect(opts.duration).toBe(Math.round((82 / MARQUEE_SPEED) * 1000 + MARQUEE_PAUSE_MS));
    // Its full text is its name.
    expect(b.box.getAttribute('title')).toBe('away Â· bot in 0:42 Â· next');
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
    const b = box('away Â· bot in 0:42 Â· next', 60, 140);
    expect(sync(b, false)).toBe('nomotion');
    expect(b.box.classList.contains('mq-on')).toBe(false);
    expect(b.animate).not.toHaveBeenCalled();
    expect(b.box.getAttribute('title')).toBe('away Â· bot in 0:42 Â· next');
  });

  it('keeps a running scroll through a small change (a countdown digit), restarts for a big one, and stops once the text fits', () => {
    const b = box('away Â· bot in 0:42', 60, 140);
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

  it('rests at its start after its passes, and scrolls again after a tap or when its words change (battery)', () => {
    const b = box('Bea Â· placing a piece', 60, 140);
    const at = (now: number): string => syncMarquee(b.box as unknown as HTMLElement, true, now);
    noteMarqueeInput(-Infinity);
    at(0);
    const [, opts] = b.animate.mock.calls[0] as unknown as [unknown, { duration: number; iterations: number }];
    const end = opts.duration * opts.iterations;
    // Still scrolling, and after its end with nothing new: it rests (no new animation).
    at(end / 2);
    at(end + 5000);
    expect(b.animate).toHaveBeenCalledTimes(1);
    // A tap during the scroll does not count; one after it has ended does.
    noteMarqueeInput(end / 2);
    at(end + 6000);
    expect(b.animate).toHaveBeenCalledTimes(1);
    noteMarqueeInput(end + 7000);
    at(end + 7500);
    expect(b.animate).toHaveBeenCalledTimes(2);
    expect(b.cancels[0]).toHaveBeenCalled();
    // Rested again: a countdown's digits ticking do not start it, other words do.
    const end2 = end + 7500 + end;
    b.inner.textContent = 'Bea Â· placing a piece 0:41';
    at(end2 + 100);
    b.inner.textContent = 'Bea Â· placing a piece 0:40';
    at(end2 + 1100);
    expect(b.animate).toHaveBeenCalledTimes(3); // the first change of words (the countdown appeared)
    at(end2 + 1100 + end + 100);
    b.inner.textContent = 'Bea Â· placing a piece 0:39';
    at(end2 + 1100 + end + 1100);
    expect(b.animate).toHaveBeenCalledTimes(3);
    b.inner.textContent = 'Bea Â· rolling the dice';
    at(end2 + 1100 + end + 2100);
    expect(b.animate).toHaveBeenCalledTimes(4);
  });

  it('new words in the middle of a scroll get their own full passes (battery review)', () => {
    const b = box('Bea · placing a piece', 60, 140);
    const at = (now: number): string => syncMarquee(b.box as unknown as HTMLElement, true, now);
    noteMarqueeInput(-Infinity);
    at(0);
    const [, opts] = b.animate.mock.calls[0] as unknown as [unknown, { duration: number; iterations: number }];
    const end = opts.duration * opts.iterations;
    // Two thirds through, the words change: a new scroll from the start, with all its passes.
    b.inner.textContent = 'Bea · buying a Leverage';
    at(end * 0.66);
    expect(b.animate).toHaveBeenCalledTimes(2);
    expect(b.cancels[0]).toHaveBeenCalled();
    // Still scrolling past the first scroll's end: no new animation, and none of the old end applies.
    at(end * 1.2);
    expect(b.animate).toHaveBeenCalledTimes(2);
    noteMarqueeInput(end * 1.3);
    at(end * 1.4);
    expect(b.animate).toHaveBeenCalledTimes(2); // a tap while it still scrolls changes nothing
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

  it('a bot\'s status on a crowded chip never says "away" (the text the owner saw cut: "away Â· NEXâ€¦")', () => {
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
