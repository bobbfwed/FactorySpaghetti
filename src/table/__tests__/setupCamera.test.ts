// The camera during the setup of the board: framed for the starting position from the first frame
// (also while the introduction holds the picture before the setup), still until the end, and at the
// end framed exactly as a plain snap to the starting position is framed. Follows what the 3D table
// does (table.ts): animateTo shows the starting position (framingTableOf of it, frameAll on the
// first game), a panel or the board changing calls keepInView, the setup's end snaps to the same
// state. Checked with the desktop and the phone (held upright) viewports measured in the game.

import { describe, it, expect } from 'vitest';
import { createGame } from '../../engine/rules/setup';
import { PLAYER_COUNTS } from '../../engine/config';
import type { GameState } from '../../engine/state';
import { CameraRig } from '../camera';
import { frameAll, framingTableOf, freshView, keepInView, shownGame, sideAnchor } from '../framing';
import { ACROSS_FLATS, axialToWorld, boardBounds, type Bounds } from '../layout';
import { beforeSetup, planSetup } from '../setup';

interface Screen { name: string; w: number; h: number; insets: { top: number; right: number; bottom: number; left: number }; minTilePx: number }

/** The free areas the game measured at these sizes (tableGameView measureFree; phone: tiles at least 64 px). */
const SCREENS: readonly Screen[] = [
  { name: 'desktop 1440 × 900', w: 1440, h: 900, insets: { top: 90, right: 1440 - 1116, bottom: 900 - 632, left: 82 }, minTilePx: 0 },
  { name: 'phone 360 × 740', w: 360, h: 740, insets: { top: 114, right: 360 - 300, bottom: 740 - 384, left: 12 }, minTilePx: 64 },
];

/** The camera as the table sets it up for the first game it shows. */
function firstFrame(s: Screen, shown: GameState): { rig: CameraRig; framed: Bounds; anchor: Bounds } {
  const rig = new CameraRig();
  rig.setSize(s.w, s.h);
  rig.setInsets(s.insets, s.minTilePx > 0 ? ACROSS_FLATS / s.minTilePx : undefined);
  const portrait = s.h > s.w * 1.15;
  const anchor = sideAnchor(null, boardBounds(shown.board));
  const framed = frameAll(rig, framingTableOf(shown, portrait, anchor), false);
  return { rig, framed, anchor };
}

/** Where some fixed points of the table are on the screen (the view, as the player sees it). */
function view(rig: CameraRig): string {
  return [{ q: 0, r: 0 }, { q: -3, r: 0 }, { q: 3, r: 0 }, { q: 0, r: -3 }, { q: 0, r: 3 }]
    .map(c => { const p = axialToWorld(c); const s = rig.project(p.x, 3, p.z); return `${s.x.toFixed(2)},${s.y.toFixed(2)}`; }).join(' ');
}

describe('the camera during the setup of the board', () => {
  for (const s of SCREENS) {
    for (const n of PLAYER_COUNTS) {
      it(`${s.name}, ${n} players: framed for the starting position from the first frame, still to the end, as a plain snap`, () => {
        for (const seed of [3, 7, 42]) {
          const start = createGame(seed, n);
          const before = beforeSetup(start)!;
          const plan = planSetup(start)!;
          const portrait = s.h > s.w * 1.15;
          // The setup (held or playing) shows the starting position: the table frames that.
          const { rig, framed, anchor } = firstFrame(s, start);
          const first = view(rig);
          // While it plays: panels come and go and the screen re-measures (keepInView), at every step.
          for (let i = 0; i < plan.steps.length; i++) {
            expect(keepInView(rig, framingTableOf(start, portrait, anchor), framed)).toBeNull();
          }
          // Its end snaps to the same state: not a fresh view, so no re-frame.
          expect(freshView(shownGame(start), start)).toBe(false);
          expect(view(rig)).toBe(first);
          // Exactly as a plain snap to the starting position (what 0.1.12 showed) is framed.
          expect(view(firstFrame(s, start).rig)).toBe(first);
          // Framing the picture before the setup instead would be another view (so this test notices
          // it; on a phone with 2 players both happen to be framed at the smallest tile size, alike).
          if (n === 4) expect(view(firstFrame(s, before).rig)).not.toBe(first);
        }
      });
    }
  }
});
