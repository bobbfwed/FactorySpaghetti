// The introduction's holdings as small piles (PlaySide.piles): a well per kind a scene uses (Power
// Tokens, Ore, Plate, Sphere, Tesseract), with fixed places for its pieces and the count beside
// them. A piece paid leaves from the pile's last occupied place; a piece gained lands on the next
// free place and stays there. The pieces are the game's own icons, the one in flight the same
// picture at the same size as the one in the pile.

import type { GameState, Material } from '../../../engine/state';
import { h } from '../../dom';
import { icon } from '../../icons';
import type { Point } from '../../game/fx';

export type PileKind = 'power' | Material;
export const PILE_KINDS: readonly PileKind[] = ['power', 'ore', 'plate', 'sphere', 'tesseract'];
/** Places in a well (a count above it still shows as a number). */
export const PILE_CAP: Readonly<Record<PileKind, number>> = { power: 10, ore: 6, plate: 6, sphere: 6, tesseract: 6 };
/** Places per row. */
const PILE_COLS: Readonly<Record<PileKind, number>> = { power: 5, ore: 3, plate: 3, sphere: 3, tesseract: 3 };
const ICON: Readonly<Record<PileKind, 'power' | 'ore' | 'plate' | 'sphere' | 'tess'>> = { power: 'power', ore: 'ore', plate: 'plate', sphere: 'sphere', tesseract: 'tess' };
export const PILE_WORD: Readonly<Record<PileKind, string>> = { power: 'Power Tokens', ore: 'Ore', plate: 'Plates', sphere: 'Spheres', tesseract: 'Tesseracts' };

/** How many of `kind` the player holds. */
export function held(g: GameState, player: number, kind: PileKind): number {
  const pl = g.players[player];
  if (!pl) return 0;
  return kind === 'power' ? pl.powerTokens : pl.inventory[kind];
}

/** The kinds a player ever holds in these states (the wells a scene shows), in the game's order. */
export function pileKinds(states: readonly GameState[], player: number): PileKind[] {
  return PILE_KINDS.filter(k => states.some(s => held(s, player, k) > 0));
}

/** A piece of a pile (and the one in flight): the game's icon in a small round seat. */
export function pilePiece(kind: PileKind): HTMLElement {
  return h('span', { class: `g-wpiece k-${kind}` }, icon(ICON[kind]));
}

/** An empty place: a faint outline of the kind's own piece, so an empty well still says what it holds. */
export function pileGhost(kind: PileKind): HTMLElement {
  return h('span', { class: `g-wghost k-${kind}` }, icon(ICON[kind]));
}

/** One well: its places (the first `n` filled, the rest faint outlines of the kind) and the count. */
export function wellEl(player: number, kind: PileKind, n: number): HTMLElement {
  const cap = PILE_CAP[kind];
  const places = h('span', { class: 'g-wplaces', style: `--cols:${PILE_COLS[kind]}` });
  for (let i = 0; i < cap; i++) {
    const place = h('span', { class: 'g-wplace', attrs: { 'data-place': String(i) } });
    place.append(i < Math.min(n, cap) ? pilePiece(kind) : pileGhost(kind));
    places.append(place);
  }
  return h('span', { class: 'g-well', attrs: { 'data-well': `${player}-${kind}`, 'aria-label': `${PILE_WORD[kind]}: ${n}` } },
    places, h('b', { class: 'num', text: String(n) }));
}

/** The middle of place `index` of a well (the last place for anything beyond it), in `layer`'s pixels. */
export function placePoint(row: HTMLElement | null | undefined, player: number, kind: PileKind, index: number, layer: HTMLElement): (Point & { size: number }) | null {
  const well = row?.querySelector<HTMLElement>(`[data-well="${player}-${kind}"]`);
  if (!well) return null;
  const i = Math.max(0, Math.min(PILE_CAP[kind] - 1, index));
  const el = well.querySelector<HTMLElement>(`[data-place="${i}"]`);
  if (!el) return null;
  const a = el.getBoundingClientRect(), b = layer.getBoundingClientRect();
  return { x: a.left - b.left + a.width / 2, y: a.top - b.top + a.height / 2, size: a.width };
}

/**
 * A Power Token used up at a building (or the reverse, made there): it travels from its place in
 * the pile to the building's Control Module and, over the last part of the way, shrinks into it
 * (`s1`: its scale as wide as the module). `gained`: the other way, growing out of the module.
 */
export function usedUpFrames(place: Point, module: Point, s1: number, gained = false): Keyframe[] {
  const dx = module.x - place.x, dy = module.y - place.y;
  const dist = Math.hypot(dx, dy);
  const mx = place.x + dx * 0.5, my = place.y + dy * 0.5 - Math.min(70, 20 + dist * 0.15);
  const at = (x: number, y: number, sc: number): string => `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${sc})`;
  const there = [
    { transform: at(mx, my, (1 + s1) / 2), opacity: 1, offset: 0.4 },
    { transform: at(module.x, module.y, s1), opacity: 1, offset: 0.75 },
    { transform: at(module.x, module.y, s1 * 0.08), opacity: 0.6, offset: 1 },
  ];
  const out: Keyframe[] = [{ transform: at(place.x, place.y, 1), opacity: 1, offset: 0 }, ...there];
  if (!gained) return out;
  // Made at the building: the same way back, growing out of the module.
  return out.slice().reverse().map(k => ({ ...k, offset: 1 - (k.offset as number) }));
}

/**
 * The keyframes of a piece travelling as itself (no fade, no pop): from `from` at scale `s0` to `to`
 * at scale `s1`, over a gentle arc. Used for the introduction's pile pieces and Control Modules.
 */
export function travelFrames(from: Point, to: Point, s0: Scale = 1, s1: Scale = 1): Keyframe[] {
  const dx = to.x - from.x, dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  const mx = from.x + dx * 0.5, my = from.y + dy * 0.5 - Math.min(70, 20 + dist * 0.15);
  const xy = (s: Scale): [number, number] => (typeof s === 'number' ? [s, s] : [s.x, s.y]);
  const [ax, ay] = xy(s0), [bx, by] = xy(s1);
  const at = (x: number, y: number, sx: number, sy: number): string => `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${sx}, ${sy})`;
  // Its size changes evenly along the way (halfway: between the two, as wide as it is tall).
  const mid = ((ax + ay + bx + by) / 4) * 1.04;
  return [
    { transform: at(from.x, from.y, ax, ay), opacity: 1 },
    { transform: at(mx, my, mid, mid), opacity: 1, offset: 0.5 },
    { transform: at(to.x, to.y, bx, by), opacity: 1 },
  ];
}

/** A uniform scale, or one per screen axis. */
export type Scale = number | { readonly x: number; readonly y: number };
