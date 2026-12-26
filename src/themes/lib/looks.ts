// The light and table a design gets where it does not set its own (types.ts Look), and the look it
// has in the end. Used by the game's table and by the design viewer.

import type { Design, Look } from './types';

/** Painted colours come back as painted on a lit, unshaded face: sun * sin(el) + fill * sin(el) + sky = pi. */
export const FLAT_LOOK: Look = {
  toneMapping: 'none', exposure: 1, background: '#1d130c', environment: 0,
  sun: { color: '#ffffff', intensity: 1.75, az: -38, el: 61 }, sky: { color: '#ffffff', ground: '#8a7a6c', intensity: 1.38 }, fill: { color: '#ffffff', intensity: 0.45, az: 127, el: 31 },
};
export const SOLID_LOOK: Look = {
  toneMapping: 'neutral', exposure: 1, background: '#15161a', environment: 0.35,
  sun: { color: '#fff6e8', intensity: 2.3, az: -38, el: 55 }, sky: { color: '#eef3ff', ground: '#4a4038', intensity: 1.0 }, fill: { color: '#dfe8ff', intensity: 0.4, az: 127, el: 31 },
};

type Light = { color: string; intensity: number; az: number; el: number };
export type FullLook = Omit<Look, 'sun' | 'sky' | 'fill'> & { sun: Light; sky: { color: string; ground: string; intensity: number }; fill: Light };

export function fullLook(own: Look | undefined, base: Look): FullLook {
  const o = own ?? {};
  return { ...base, ...o, sun: { ...base.sun, ...o.sun }, sky: { ...base.sky, ...o.sky }, fill: { ...base.fill, ...o.fill } } as FullLook;
}

export const lookOf = (d: Design): FullLook => fullLook(d.look, d.type === 'flat' ? FLAT_LOOK : SOLID_LOOK);
