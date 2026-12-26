// Copies of the pieces for things not on the table yet: the ghost of a piece, previews, planned
// routes. Each look (look.ts) makes them from its own shapes; these are the printed ones.

import * as THREE from 'three';
import type { GameState } from '../engine/state';
import { bendBeltItems, type BeltItem } from './beltModel';
import { modelFor } from './layout';
import type { Look, LookPart, MadeParts, PieceLike } from './look';
import { partsOf, type ModelLib } from './models';
import { PRINTED_PLACES, type PlannedBelt } from './places';

export type Copies = Pick<Look, 'places' | 'rim' | 'newer' | 'copyPiece' | 'copyMeeple' | 'copyBelts'>;

export function printedCopies(lib: ModelLib, beltBase: THREE.BufferGeometry): Copies {
  const copy = (model: string, color?: THREE.Color): MadeParts => {
    const made: THREE.Material[] = [];
    const parts = partsOf(lib, model).map((p): LookPart => {
      if (p.material !== 'player' || !color) return { geometry: p.geometry, mat: p.mat, player: false };
      const mat = p.mat.clone();
      mat.color.copy(color);
      made.push(mat);
      return { geometry: p.geometry, mat, player: true };
    });
    return { parts, dispose: (): void => { for (const m of made) m.dispose(); } };
  };
  const beltMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 });
  return {
    places: PRINTED_PLACES,
    copyPiece: (piece: PieceLike) => copy(modelFor(piece)),
    copyMeeple: (color) => copy('meeple', color),
    copyBelts(game: GameState | null, segs: readonly PlannedBelt[], which, color): MadeParts {
      // The planned belts are the newest on their pieces: they arch over the belts already there.
      const lifts = PRINTED_PLACES.planned(game, segs);
      const items = segs.flatMap((s, i): BeltItem[] => {
        const piece = which(i) ? game?.board.find(b => b.id === s.pieceId) : undefined;
        const lift = lifts[i];
        return piece ? [{ piece, from: s.from, to: s.to, color, ...(lift && lift.max > 0 ? { lift } : {}) }] : [];
      });
      if (items.length === 0) return { parts: [], dispose: () => undefined };
      const geometry = bendBeltItems(beltBase, items);
      return { parts: [{ geometry, mat: beltMaterial, player: true }], dispose: (): void => { geometry.dispose(); } };
    },
  };
}

/**
 * A copy of a material that keeps its shader changes (Material.clone leaves them out). Its textures
 * are shared with the original.
 */
export function cloneMaterial<T extends THREE.Material>(m: T): T {
  const c = m.clone() as T;
  if (Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile')) {
    c.onBeforeCompile = m.onBeforeCompile;
    const key = m.customProgramCacheKey();
    c.customProgramCacheKey = (): string => key;
  }
  return c;
}

/**
 * A material whose colours are already multiplied by how solid they are (a glow): fading it means
 * less colour as well, or it would grow brighter as it goes.
 */
const premultiplied = (m: THREE.Material): boolean => m.blending === THREE.CustomBlending && m.blendSrc === THREE.OneFactor && !m.premultipliedAlpha;

function fadeColour(m: THREE.Material): void {
  const before = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, renderer): void => {
    before(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <premultiplied_alpha_fragment>', '#include <premultiplied_alpha_fragment>\ngl_FragColor.rgb *= opacity;');
  };
  m.customProgramCacheKey = (): string => `${key}|fades`;
}

/** Whether a see-through copy of a part hides what is behind it by depth: not a glow, which hides nothing. */
export const solidPart = (src: THREE.Material): boolean => src.depthWrite;

/** A see-through copy of a part's material, in its own colours. */
export function seeThrough(src: THREE.Material, opacity: number): THREE.Material {
  const m = cloneMaterial(src);
  if (premultiplied(src)) fadeColour(m);
  m.transparent = true;
  m.depthWrite = false;
  m.opacity = opacity;
  // Real glass would be drawn in a pass of its own, over everything: plain see-through is enough here.
  const glass = m as THREE.MeshPhysicalMaterial;
  if (glass.isMeshPhysicalMaterial && glass.transmission > 0) glass.transmission = 0;
  return m;
}
