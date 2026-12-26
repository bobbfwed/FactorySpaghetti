// Buildings of a 3D look stand up: a meeple placed on one must not stand right behind it, as the picture of
// the example is turned, or the reader never sees what the caption says.

import { describe, expect, it } from 'vitest';
import type { GameState } from '../../../engine/state';
import { buildingMeepleWorld, piecePlacement } from '../../../table/layout';
import { INTRO } from '../../intro/content';
import { buildIntro } from '../../intro/build';
import { GUIDE } from '../content';
import type { Block } from '../types';
import { buildTimeline, statesOf } from '../figures/play';
import { sceneState } from '../figures/scene';

/** How far in front of its building's middle each meeple stands (mm), seen with the view turned by `turn` 60-degree steps. */
function inFront(states: readonly GameState[], turn: number): number[] {
  const az = (-turn * Math.PI) / 3;
  return states.flatMap(s => s.players.flatMap((p) => {
    const piece = s.board.find(b => b.id === p.meepleOnPieceId);
    if (!piece || piece.type === 'mine') return [];
    const at = buildingMeepleWorld(piece), mid = piecePlacement(piece);
    return [(at.x - mid.x) * Math.sin(az) + (at.z - mid.z) * Math.cos(az)];
  }));
}
const figures = (blocks: readonly Block[]): Block[] => blocks.flatMap(b => ('blocks' in b ? [b, ...figures(b.blocks as readonly Block[])] : [b]));

describe('a meeple on a building', () => {
  it('stands in front of it in every example and scene of the guide', () => {
    const hidden: string[] = [];
    for (const t of GUIDE.topics) for (const b of figures(t.blocks)) {
      if (b.k !== 'figure') continue;
      if (b.show.kind === 'play' && inFront(statesOf(buildTimeline(b.show.play)), b.show.play.turn ?? 0).some(d => d < -12)) hidden.push(b.show.play.id);
      if (b.show.kind === 'scene' && inFront([sceneState(b.show.scene)], b.show.scene.turn ?? 0).some(d => d < -12)) hidden.push(`${t.id}: ${b.alt}`);
    }
    expect(hidden).toEqual([]);
  });

  it('and in the introduction, on a picture of either shape', () => {
    const hidden: string[] = [];
    for (const group of ['any', 'few', 'many'] as const) for (const b of buildIntro(INTRO, group).boards) {
      const states = statesOf(b.timeline);
      for (const turn of [b.example.turn ?? 0, b.portraitTurn ?? b.example.turn ?? 0]) if (inFront(states, turn).some(d => d < -12)) hidden.push(`${b.example.id} turned ${turn}`);
    }
    expect(hidden).toEqual([]);
  });
});
