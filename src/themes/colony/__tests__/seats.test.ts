// The numbers on the buildings of Regolith Colony: large enough, and no screen in front of the digits of
// another, from any of the table's twelve sides.

import { describe, expect, it } from 'vitest';
import { pieceInfo } from '../../lib/pieceInfo';
import type { PieceKind } from '../../lib/types';
import { TILT, seats, standing } from '../seats';

const KINDS: readonly PieceKind[] = ['plateFact', 'sphereFact', 'tesseractFact', 'powerPlant'];
/** Height angle of the view. */
const EL = Math.PI / 4;
/** Share of a screen its digits take up from side to side, and from top to bottom. */
const DIGITS = { w: 0.6, h: 0.54 };

/** The screens as seen from `az`: middle on the picture (mm), half sizes, and how near they are. */
function seen(kind: PieceKind, filled: number, az: number): { u: number; v: number; near: number; size: number }[] {
  return seats(pieceInfo(kind), filled).slice(0, filled).map((s) => {
    const { pivot, middle } = standing(s.screen, true), x = s.x + s.screen.arm[0], z = s.z + s.screen.arm[2], y = s.y + pivot + middle;
    const back = x * Math.sin(az) + z * Math.cos(az) + 0.3;
    return { u: x * Math.cos(az) - z * Math.sin(az), v: y * Math.cos(EL) - back * Math.sin(EL), near: y * Math.sin(EL) + back * Math.cos(EL), size: s.screen.size };
  });
}
/** A leaning screen's height on the picture, per mm of its size. */
const TALL = Math.cos(Math.PI / 2 - EL - TILT);

describe('the Control Modules of Regolith Colony', () => {
  it('have screens at least as wide as the printed modules on a building with as many (16, 13 and 11 mm), or nearly', () => {
    for (const kind of KINDS) for (const [filled, least] of [[1, 15], [2, 13], [3, 11.4]] as const) {
      const all = seats(pieceInfo(kind), filled);
      expect(all).toHaveLength(3);
      for (const s of all.slice(0, filled)) expect(s.screen.size, `${kind} with ${filled}`).toBeGreaterThanOrEqual(least);
    }
  });

  it('keep their digits free of each other from all twelve sides', () => {
    for (const kind of KINDS) for (const filled of [2, 3]) for (let k = 0; k < 12; k++) {
      const all = seen(kind, filled, (k * Math.PI) / 6);
      for (const back of all) for (const front of all) {
        if (front === back || front.near <= back.near) continue;
        const across = Math.abs(front.u - back.u) >= front.size / 2 + (back.size * DIGITS.w) / 2;
        const upright = Math.abs(front.v - back.v) >= TALL * (front.size / 2 + (back.size * DIGITS.h) / 2);
        expect(across || upright, `${kind} with ${filled}, side ${k}`).toBe(true);
      }
    }
  });
});
