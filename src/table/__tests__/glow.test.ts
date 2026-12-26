// The light on what may be touched (glow.ts): the rim of the looks with ground of their own keeps
// light next to dark for every player colour, one draw call per shape; the printed set's glow is
// only the player's colour, as ever.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PLAYER_COLOR_HEX, PLAYER_COLOR_IDS } from '../../session/playerColors';
import { GlowParts, softRing, tint } from '../glow';

const luminance = (c: THREE.Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const contrast = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
/** The solid colours of a shape from its middle outwards. */
function bands(g: THREE.BufferGeometry): number[] {
  const c = g.getAttribute('color'), out: number[] = [];
  for (let i = 0; i < c.count; i++) {
    if (c.getW(i) < 0.7) continue;
    const l = luminance(new THREE.Color(c.getX(i), c.getY(i), c.getZ(i)));
    if (out[out.length - 1] !== l) out.push(l);
  }
  return out;
}
const at = new THREE.Matrix4();

describe('what is lit', () => {
  it('in a rimmed look every shape has a light line beside a dark one, whatever the player colour', () => {
    const root = new THREE.Group(), glow = new GlowParts(root, true);
    for (const id of PLAYER_COLOR_IDS) {
      glow.begin(PLAYER_COLOR_HEX[id]);
      for (const part of [glow.hex, glow.spot, glow.dot, glow.rect, glow.band]) {
        const b = bands(part.mesh.geometry), player = luminance(new THREE.Color(PLAYER_COLOR_HEX[id]));
        expect(b).toHaveLength(3);
        expect(b[0]).toBeCloseTo(player, 5);
        expect(contrast(b[1]!, b[2]!)).toBeGreaterThan(12);
        expect(contrast(b[1]!, b[0]!)).toBeGreaterThan(1.9);
      }
    }
  });

  it('one material, and only shapes in use are drawn', () => {
    const root = new THREE.Group(), glow = new GlowParts(root, true);
    glow.begin('#2f6fd6');
    for (let i = 0; i < 50; i++) glow.dot.push(at);
    glow.end();
    const drawn = (): THREE.InstancedMesh[] => (root.children as THREE.InstancedMesh[]).filter(m => m.visible);
    expect(drawn()).toHaveLength(1);
    expect(drawn()[0]!.count).toBe(50);
    expect(new Set((root.children as THREE.InstancedMesh[]).map(m => m.material)).size).toBe(1);
    glow.dispose();
    expect(root.children).toHaveLength(0);
  });

  it('the printed set\'s shapes stay white for the material to colour, also when a colour is written', () => {
    const root = new THREE.Group(), glow = new GlowParts(root, false);
    glow.begin('#d63a2f');
    const c = glow.hex.mesh.geometry.getAttribute('color');
    expect([c.getX(0), c.getY(0), c.getZ(0)]).toEqual([1, 1, 1]);
    expect((glow.hex.material as THREE.MeshBasicMaterial).color.getHexString()).toBe('d63a2f');
    const plain = softRing(6, [[0, 0.1], [1, 0]], 5);
    tint(plain, new THREE.Color('#ff0000'));
    expect(plain.getAttribute('color').getY(0)).toBe(1);
  });
});
