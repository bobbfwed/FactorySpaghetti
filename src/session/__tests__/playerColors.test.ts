// The player colours (playerColors.ts): one per seat up to the largest game, each clearly its own,
// and readable on the white pieces and on the dark panels of the interface.

import { describe, it, expect } from 'vitest';
import { MAX_PLAYERS } from '../../engine/config';
import { PLAYER_COLORS, PLAYER_COLOR_HEX, PLAYER_COLOR_IDS, PLAYER_COLOR_NAME } from '../playerColors';
import { SEAT_COLORS } from '../room';
import { COLORS, COLOR_NAME } from '../../ui/icons';

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string): number => { const [r, g, b] = rgb(hex).map(lin) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string): number => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
/** CIE L*a*b* of an sRGB colour (D65). */
function lab(hex: string): [number, number, number] {
  const [r, g, b] = rgb(hex).map(lin) as [number, number, number];
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const deltaE = (a: string, b: string): number => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

describe('the player colours', () => {
  it('one per seat of the largest game, in seat order: the printed four, then purple and teal (#64)', () => {
    expect(PLAYER_COLOR_IDS).toEqual(['blue', 'red', 'orange', 'green', 'purple', 'teal']);
    expect(PLAYER_COLOR_IDS.length).toBeGreaterThanOrEqual(MAX_PLAYERS);
    expect(PLAYER_COLOR_HEX).toMatchObject({ purple: '#8a4fd0', teal: '#12a8b8' });
    expect(PLAYER_COLOR_NAME).toMatchObject({ purple: 'Purple', teal: 'Teal' });
    // Every layer reads the one table.
    expect(SEAT_COLORS).toEqual(PLAYER_COLOR_IDS);
    expect(COLORS).toEqual(PLAYER_COLOR_HEX);
    expect(COLOR_NAME).toEqual(PLAYER_COLOR_NAME);
    expect(new Set(PLAYER_COLORS.map(c => c.hex)).size).toBe(PLAYER_COLORS.length);
  });

  it('each is clearly different from every other (CIE76 colour difference of at least 30)', () => {
    const pairs: string[] = [];
    for (let i = 0; i < PLAYER_COLORS.length; i++) {
      for (let j = i + 1; j < PLAYER_COLORS.length; j++) {
        const a = PLAYER_COLORS[i]!, b = PLAYER_COLORS[j]!;
        const d = deltaE(a.hex, b.hex);
        pairs.push(`${a.id}/${b.id} ${d.toFixed(0)}`);
        expect(d, `${a.id} and ${b.id}`).toBeGreaterThanOrEqual(30);
      }
    }
    // eslint-disable-next-line no-console
    console.log(`colour differences: ${pairs.join(', ')}`);
  });

  it('each stands out against the white pieces and the dark panels', () => {
    for (const c of PLAYER_COLORS) {
      expect(contrast(c.hex, '#ffffff'), `${c.id} on white`).toBeGreaterThanOrEqual(2.2);
      expect(contrast(c.hex, '#141416'), `${c.id} on the dark panels`).toBeGreaterThanOrEqual(3);
    }
  });
});
