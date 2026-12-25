// The looks of the table that are not the printed set: loaded only when a theme is chosen.

import type * as THREE from 'three';
import { loadTheme, type ThemeId } from '../../themes';
import type { PrintedLook } from '../printedLook';
import type { Stage } from '../stage';
import { FlatLook } from './flatLook';
import { SolidLook } from './solidLook';
import { themedStage, type StageOptions } from './themedStage';

export type ThemedLook = FlatLook | SolidLook;

/** A theme's look and stage, with nothing built yet. Rejects when its code cannot be loaded. */
export async function loadLook(id: Exclude<ThemeId, 'printed'>, renderer: THREE.WebGLRenderer, base: PrintedLook, o: StageOptions, alive: () => boolean): Promise<{ look: ThemedLook; stage: Stage } | null> {
  const design = await loadTheme(id);
  if (!design) throw new Error(`The theme ${id} has nothing to draw`);
  if (!alive()) return null;
  const look = design.type === 'flat' ? new FlatLook(design, base, o.anisotropy, (t) => { renderer.initTexture(t); }) : new SolidLook(design, base);
  return { look, stage: themedStage(renderer, design, o) };
}
