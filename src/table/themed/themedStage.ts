// The light, table surface and surroundings of a theme (its design's `look`), as a scene of its own
// (stage.ts).

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { lookOf } from '../../themes/lib/looks';
import { tunnelsLost } from '../../themes/lib/tunnels';
import type { Design } from '../../themes/lib/types';
import type { Bounds } from '../layout';
import type { Stage } from '../stage';
import { woodTexture } from '../textures';

const TONE = { none: THREE.NoToneMapping, neutral: THREE.NeutralToneMapping, aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping } as const;
const DEG = Math.PI / 180;
/** The tallest building with a module on it (mm): it must be inside the light's box. */
const TALL = 75;
const direction = (az: number, el: number): THREE.Vector3 =>
  new THREE.Vector3(Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), Math.cos(az * DEG) * Math.cos(el * DEG));

export interface StageOptions { readonly shadowSize: number; readonly anisotropy: number; readonly cameraDistance: number }

export function themedStage(renderer: THREE.WebGLRenderer, design: Design, o: StageOptions): Stage {
  const L = lookOf(design), scene = new THREE.Scene();
  scene.background = new THREE.Color(L.background);
  let env: THREE.WebGLRenderTarget | null = null;
  const surround = (): void => {
    if (!L.environment) return;
    const gen = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
    env = gen.fromScene(room, 0.04);
    scene.environment = env.texture;
    scene.environmentIntensity = L.environment;
    room.dispose();
    gen.dispose();
  };
  surround();

  scene.add(new THREE.HemisphereLight(L.sky.color, L.sky.ground, L.sky.intensity));
  const sun = new THREE.DirectionalLight(L.sun.color, L.sun.intensity), dir = direction(L.sun.az, L.sun.el);
  sun.castShadow = true;
  sun.shadow.mapSize.set(o.shadowSize, o.shadowSize);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.4;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  if (L.fill.intensity > 0) {
    const fill = new THREE.DirectionalLight(L.fill.color, L.fill.intensity);
    fill.position.copy(direction(L.fill.az, L.fill.el)).multiplyScalar(500);
    scene.add(fill);
  }
  if (L.fog) scene.fog = new THREE.Fog(L.fog.color, o.cameraDistance + L.fog.from, o.cameraDistance + L.fog.to);

  // The table's surface.
  const t = L.table ?? {};
  let map: THREE.Texture | null = null, ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial> | null = null;
  if (!t.hidden) {
    if (t.paint) {
      const px = 1024, c = document.createElement('canvas');
      c.width = c.height = px;
      t.paint(c.getContext('2d')!, px);
      map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = o.anisotropy;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.repeat.setScalar(12000 / (t.size ?? 600));
    } else if (!t.color) map = woodTexture();
    ground = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshStandardMaterial({ map, color: map ? '#ffffff' : t.color ?? '#ffffff', roughness: t.roughness ?? 0.82, metalness: t.metalness ?? 0 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    ground.receiveShadow = true;
    scene.add(ground);
  }

  // Whatever else the design puts there, so it can be taken away with the rest.
  const own = new Set(scene.children);
  L.scenery?.(scene);
  const scenery = scene.children.filter(c => !own.has(c));

  const corner = new THREE.Vector3();
  /** The shadow of a thing by itself (alone), made when first asked for. */
  let small: THREE.DirectionalLightShadow | null = null;
  function aim(b: Bounds): void {
    // The smallest box along the light that holds everything on this part of the table.
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, far = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 400;
    sun.target.position.set(cx, 0, cz);
    sun.position.copy(dir).multiplyScalar(far).add(sun.target.position);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
    const cam = sun.shadow.camera;
    cam.position.copy(sun.position);
    cam.lookAt(sun.target.position);
    cam.updateMatrixWorld();
    const box = new THREE.Box3();
    for (const x of [b.minX - 20, b.maxX + 20]) for (const z of [b.minZ - 20, b.maxZ + 20]) for (const y of [0, design.type === 'solid' ? TALL : 40]) box.expandByPoint(corner.set(x, y, z).applyMatrix4(cam.matrixWorldInverse));
    cam.left = box.min.x; cam.right = box.max.x; cam.bottom = box.min.y; cam.top = box.max.y;
    cam.near = Math.max(1, -box.max.z - 20); cam.far = -box.min.z + 20;
    cam.updateProjectionMatrix();
  }
  return {
    scene,
    toneMapping: TONE[L.toneMapping ?? 'none'],
    exposure: L.exposure ?? 1,
    fit: aim,
    alone(area, draw): void {
      const usual = sun.shadow, at = sun.position.clone(), to = sun.target.position.clone();
      if (!small) {
        small = usual.clone();
        small.mapSize.set(1024, 1024);
      }
      sun.shadow = small;
      try {
        aim(area);
        draw();
      } finally {
        sun.shadow = usual;
        sun.position.copy(at);
        sun.target.position.copy(to);
        sun.target.updateMatrixWorld();
        sun.updateMatrixWorld();
      }
    },
    // (What was in the lost context is gone with it: nothing to free.)
    restored(): void { surround(); tunnelsLost(); small?.dispose(); small = null; },
    dispose(): void {
      env?.dispose();
      map?.dispose();
      ground?.geometry.dispose();
      ground?.material.dispose();
      sun.dispose();
      small?.dispose();
      for (const s of scenery) {
        s.traverse((x) => {
          const m = x as THREE.Mesh;
          m.geometry?.dispose();
          for (const y of m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : []) y.dispose();
        });
        s.removeFromParent();
      }
      scene.clear();
    },
  };
}
