// When the game screen sends my preview and shows the others' (previewSync.ts, used by
// tableGameView's syncOwnPreview / syncOtherPreviews).

import { describe, expect, it } from 'vitest';
import type { Room } from '../../../session/room';
import type { Preview } from '../../../session/preview';
import { hoverFor, liveOther, ownWireStep, resendAfter } from '../previewSync';

const LOOK: Preview = { k: 'belt', s: [3, 7], r: [3, 7, 1] };
const PLAN: Preview = { k: 'belt', r: [3, 7, 1], plan: 1 };
const idle = { busy: false, pending: false };

/** The screen's loop: offer the step to a session that takes it or not, and keep the key only when taken. */
function run(wires: (Preview | null)[], take: (p: Preview | null) => boolean, s = idle): { sent: (Preview | null)[]; key: string } {
  let key = '';
  const sent: (Preview | null)[] = [];
  for (const w of wires) {
    const step = ownWireStep(key, w, s);
    if (step && take(w)) { sent.push(w); key = step.key; }
  }
  return { sent, key };
}

describe('my preview', () => {
  it('is sent when it changes, once; nothing is sent for "nothing" when nothing was shown', () => {
    expect(run([null, LOOK, LOOK, PLAN, PLAN, null, null], () => true).sent).toEqual([LOOK, PLAN, null]);
  });

  it('waits while a move is in flight or the picture catches up, and the latest goes afterwards', () => {
    let key = JSON.stringify(LOOK);
    expect(ownWireStep(key, PLAN, { busy: false, pending: true })).toBeNull();
    expect(ownWireStep(key, null, { busy: true, pending: false })).toBeNull();
    // The move is answered: the plan (or its end) goes now.
    expect(ownWireStep(key, null, idle)).toEqual({ key: '' });
    key = '';
    expect(ownWireStep(key, PLAN, idle)).toEqual({ key: JSON.stringify(PLAN) });
  });

  it('is sent again for a new move number (the key is forgotten then), and not otherwise', () => {
    const key = JSON.stringify(PLAN);
    expect(ownWireStep(key, PLAN, idle)).toBeNull();
    expect(ownWireStep('', PLAN, idle)).toEqual({ key });
  });

  it('one the session could not take (on hold, in recovery) is offered again until it is taken: a Cancel is never lost', () => {
    let open = false;
    const r = run([LOOK, null, null, null], (p) => (p === null ? open : true));
    expect(r.sent).toEqual([LOOK]);
    expect(r.key).toBe(JSON.stringify(LOOK)); // the clearing is still owed
    open = true;
    let key = r.key;
    const step = ownWireStep(key, null, idle)!;
    expect(step).toEqual({ key: '' });
    if (open) key = step.key;
    expect(key).toBe('');
  });

  it('is sent again when the game is put on hold or continued at the same move number', () => {
    const room = { seq: 7, hold: false } as unknown as Room;
    expect(resendAfter(room, { ...room, hold: true })).toBe(true);
    expect(resendAfter({ ...room, hold: true }, room)).toBe(true);
    expect(resendAfter(room, { ...room })).toBe(false);
    expect(resendAfter(room, { ...room, seq: 8, hold: true })).toBe(false); // a new move number: sent again anyway
    expect(resendAfter(null, room)).toBe(false);
  });
});

describe('the hovered target', () => {
  it('reaches the play controller only while moves can be made, and comes back as it was once they can', () => {
    const t = { kind: 'point' as const, pieceId: 'a', point: 3 };
    expect(hoverFor(t, { drained: false, locked: false })).toBeNull();
    expect(hoverFor(t, { drained: true, locked: true })).toBeNull();
    // The same remembered target, given again once the picture has caught up (no pointer move needed).
    expect(hoverFor(t, { drained: true, locked: false })).toBe(t);
    expect(hoverFor(null, { drained: true, locked: false })).toBeNull();
  });
});

describe('the other players\' previews', () => {
  it('show only for the move number on screen and never while the picture catches up', () => {
    const e = { p: PLAN, seq: 5 };
    expect(liveOther(e, { busy: false, shownSeq: 5 })).toBe(PLAN);
    expect(liveOther(e, { busy: true, shownSeq: 5 })).toBeNull();
    expect(liveOther(e, { busy: false, shownSeq: 6 })).toBeNull();
    expect(liveOther(undefined, { busy: false, shownSeq: 5 })).toBeNull();
  });
});
