// Today's parts, from the game's own models (public/models/*.glb), as ordinary objects with the
// same frames as the parts a design makes (types.ts Parts): used for flat designs, for `current`,
// and for every part a 3D design does not restyle.

import * as THREE from 'three';
import type { Material } from '../../../src/engine/config';
import { partsOf, type ModelLib } from '../../../src/table/models';
import { bendBeltItems, type BeltItem } from '../../../src/table/scene';
import type { LiftProfile } from '../../../src/table/beltLift';
import { CARD, DIE_SIZE, TELEPORTER_SCALE, TILE_MODEL, type ModelName } from '../../../src/table/layout';
import { portalGeometry, portalMaterial } from '../../../src/table/portal';
import { cardBackTexture, diceAtlas, diceCell, numeralAtlas, numeralCell, NUMERAL_COLS, NUMERAL_ROWS } from '../../../src/table/textures';
import type { BoardBelt } from './belts';
import type { ModuleFace, PieceKind } from './types';

/** The models the viewer needs beyond the ones the table draws. */
export const EXTRA_MODELS = ['power-token', 'starting-player', 'control-module-tray'] as const;

/** The 18 places of the tray (measured from control-module-tray.glb): 3 across, 6 down, floor at y = 1. */
export function trayPlace(n: number): { x: number; y: number; z: number } {
  const i = n - 1;
  return { x: -23.1 + (i % 3) * 22.5, y: 1.05, z: -52.7 + Math.floor(i / 3) * 22.14 };
}

export class Printed {
  private readonly tinted = new Map<string, THREE.MeshStandardMaterial>();
  private readonly atlas = numeralAtlas();
  private readonly dice = diceAtlas();
  private readonly numeralMat = new THREE.MeshStandardMaterial({ map: this.atlas, color: 0x111111, alphaTest: 0.45, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
  private readonly beltMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 });
  private readonly portalGeo = portalGeometry();
  private readonly portalMat = portalMaterial();
  private constructor(private readonly lib: ModelLib) {}

  private static readonly made = new WeakMap<ModelLib, Printed>();
  /** One set for all the tables of the page. */
  static of(lib: ModelLib): Printed { let p = Printed.made.get(lib); if (!p) Printed.made.set(lib, p = new Printed(lib)); return p; }

  private mat(part: string, base: THREE.MeshStandardMaterial, color: string): THREE.MeshStandardMaterial {
    const k = `${part}|${color}`;
    let m = this.tinted.get(k);
    if (!m) { m = base.clone(); m.color.set(color); this.tinted.set(k, m); }
    return m;
  }

  model(name: string, color?: string): THREE.Group {
    const g = new THREE.Group();
    g.name = name;
    for (const p of partsOf(this.lib, name)) g.add(new THREE.Mesh(p.geometry, color && p.material === 'player' ? this.mat(name, p.mat, color) : p.mat));
    return g;
  }

  tile(kind: PieceKind): THREE.Group { return this.model(kind.startsWith('mine') ? kind : TILE_MODEL[kind as keyof typeof TILE_MODEL] as ModelName); }

  controlModule(m: ModuleFace): THREE.Group {
    const g = this.model('control-module', m.color);
    const q = new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2), uv = q.getAttribute('uv') as THREE.BufferAttribute, [cx, cy] = numeralCell(m.n);
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + cx) / NUMERAL_COLS, (uv.getY(i) + cy) / NUMERAL_ROWS);
    const face = new THREE.Mesh(q, this.numeralMat);
    face.position.y = 2.04;
    face.userData['shadow'] = false;
    g.add(face);
    return g;
  }

  meeple(color: string): THREE.Group { return this.model('meeple', color); }
  material(m: Material): THREE.Group { return this.model(m); }
  powerToken(): THREE.Group { return this.model('power-token'); }
  startingPlayer(): THREE.Group { return this.model('starting-player'); }

  teleporter(color: string): THREE.Group {
    const g = new THREE.Group(), body = this.model('teleporter', color);
    body.add(new THREE.Mesh(this.portalGeo, this.portalMat));
    body.scale.setScalar(TELEPORTER_SCALE);
    g.add(body);
    return g;
  }

  /** Today's tray, holding modules made by `make`. */
  moduleTray(inTray: readonly number[], make: (n: number) => THREE.Object3D): THREE.Group {
    const g = this.model('control-module-tray');
    for (const n of inTray) { const m = make(n).clone(), p = trayPlace(n); m.position.set(p.x, p.y, p.z); g.add(m); }
    return g;
  }

  die(value: number): THREE.Object3D {
    const g = new THREE.BoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE).translate(0, DIE_SIZE / 2, 0), uv = g.getAttribute('uv') as THREE.BufferAttribute;
    // Box faces in order +x, -x, +y, -y, +z, -z (as scene.ts dieGeometry).
    const rest = [1, 2, 3, 4, 5, 6].filter(v => v !== value && v !== 7 - value), l = rest[0]!, r = rest.find(v => v !== l && v !== 7 - l)!;
    [l, 7 - l, value, 7 - value, r, 7 - r].forEach((v, f) => {
      const [u0, v0, u1, v1] = diceCell(v);
      for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
    });
    return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: this.dice, roughness: 0.45 }));
  }

  /** A Leverage card face down; `paint`: the design's own back. */
  cardBack(paint?: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): THREE.Group {
    let map: THREE.Texture;
    if (paint) {
      const c = document.createElement('canvas');
      c.width = 630; c.height = 880;
      paint(c.getContext('2d')!, c.width, c.height);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      map = t;
    } else map = cardBackTexture();
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(CARD.w, 1.2, CARD.d).translate(0, 0.6, 0), new THREE.MeshStandardMaterial({ color: 0xe9e2cf, roughness: 0.9 })));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(CARD.w, CARD.d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, roughness: 0.6 }));
    face.position.y = 1.23;
    g.add(face);
    return g;
  }

  /** Today's belts, bent and arched as in the game, in the model frame of the pieces given. */
  belts(list: readonly { belt: BoardBelt; piece: BeltItem['piece'] }[]): THREE.Mesh {
    const items = list.map(({ belt: b, piece }): BeltItem => {
      const lift = [...b.lift].reverse(), n = lift.length - 1, max = Math.max(...lift); // read from the head: that is where the arrow points
      const slope = lift.map((_, i) => ((lift[Math.min(n, i + 1)]! - lift[Math.max(0, i - 1)]!) / ((Math.min(n, i + 1) - Math.max(0, i - 1)) * b.length)) * n);
      const profile: LiftProfile = { len: b.length, max, lift, slope };
      return { piece, from: b.to, to: b.from, color: new THREE.Color(b.color), ...(max > 1e-6 ? { lift: profile } : {}) };
    });
    return new THREE.Mesh(bendBeltItems(partsOf(this.lib, 'belt')[0]!.geometry, items), this.beltMat);
  }
}
