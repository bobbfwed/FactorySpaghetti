// What the pieces stand in: the table's surface, the light, the background and the way colours are
// shown. One Three.js scene per look; changing the look moves the pieces from one to the other, so
// nothing of the look before is left behind. This one is the printed set's; a theme's is made in
// themed/themedStage.ts.

import * as THREE from 'three';
import type { Bounds } from './layout';
import { woodTexture } from './textures';

export interface Stage {
  readonly scene: THREE.Scene;
  readonly toneMapping: THREE.ToneMapping;
  readonly exposure: number;
  /** Aim the light that throws shadows at this part of the table. */
  fit(area: Bounds): void;
  /**
   * Run `draw` with the light aimed at `area` and a shadow map of its own, then put both back: a
   * picture of something by itself, which leaves the table's shadows as they are.
   */
  alone?(area: Bounds, draw: () => void): void;
  /** The graphics context came back after it was lost: make again what lived only there. */
  restored?(): void;
  dispose(): void;
}

export function printedStage(): Stage {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1d130c);

  const wood = woodTexture();
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(12000, 12000),
    new THREE.MeshStandardMaterial({ map: wood, roughness: 0.82, metalness: 0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  ground.receiveShadow = true;
  scene.add(ground);

  scene.add(new THREE.HemisphereLight(0xfff1e0, 0x3a2a1e, 1.25));
  const sun = new THREE.DirectionalLight(0xfff8ee, 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.4;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.45);
  fill.position.set(400, 300, -300);
  scene.add(fill);

  return {
    scene,
    toneMapping: THREE.ACESFilmicToneMapping,
    exposure: 1.05,
    fit(b): void {
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) * 0.6 + 120;
      sun.position.set(cx - span * 0.55, span * 1.6, cz + span * 0.7);
      sun.target.position.set(cx, 0, cz);
      const cam = sun.shadow.camera;
      cam.left = -span; cam.right = span; cam.top = span; cam.bottom = -span;
      cam.near = 1; cam.far = span * 5;
      cam.updateProjectionMatrix();
      sun.target.updateMatrixWorld();
    },
    dispose(): void {
      wood.dispose();
      ground.geometry.dispose();
      ground.material.dispose();
      sun.dispose();
    },
  };
}
