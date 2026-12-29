// The viewer's own small renderer: a stage (boards.ts) drawn in a design, under an orthographic
// camera, with the game's parts or the design's. Nothing here knows about the page round it.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { BoardPiece } from '../../../src/engine/state';
import type { Material } from '../../../src/engine/config';
import { moduleBelowFloor } from '../../../src/engine/rules/modules';
import { teleporterOn } from '../../../src/engine/rules/teleporters';
import { PLAYER_COLOR_HEX, PLAYER_COLOR_IDS } from '../../../src/session/playerColors';
import { APOTHEM, BUFFER_MATERIAL_SCALE, HEX_RADIUS, TILE_TOP, buildingMeepleWorld, bufferSlotWorld, mineSlotWorld, modelToWorld, teleporterPlacement, type Bounds, type Placement } from '../../../src/table/layout';
import type { ModelLib } from '../../../src/table/models';
import { mixHex } from '../../../src/table/materialColors';
import { modulePose } from '../../../src/table/modulePlace';
import { woodTexture } from '../../../src/table/textures';
import { boardBelts, onChain, type BoardBelt } from './belts';
import { KIND_NAME, placeOf, stageBounds, type Placed, type Stage } from './boards';
import { flatTile, pieceRng, variantsOf } from './face';
import { Proto, type PlaceAt } from './instances';
import { hashString } from './noise';
import { kindOf, pieceInfo } from './pieceInfo';
import { Printed } from './printed';
import { barrierAt, openEnds } from '../../../src/themes/lib/connect';
import { fullLook, lookOf, type FullLook } from '../../../src/themes/lib/looks';
import { SHRINK, SINK, under } from '../../../src/themes/lib/underground';
import type { Animated, Design, Detail, Look, ModuleFace, PieceBelt, Seat, SolidDesign } from './types';

/** `design` null: today's printed models. */
const GAME_LOOK: Look = {
  toneMapping: 'aces', exposure: 1.05, background: '#1d130c', environment: 0,
  sun: { color: '#fff8ee', intensity: 2.3, az: -38, el: 61 }, sky: { color: '#fff1e0', ground: '#3a2a1e', intensity: 1.25 }, fill: { color: '#dfe8ff', intensity: 0.45, az: 127, el: 31 },
};
const TONE = { none: THREE.NoToneMapping, neutral: THREE.NeutralToneMapping, aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping } as const;

const COLORS = PLAYER_COLOR_IDS;
const GREY = '#8c8c8c';
const DIST = 3000;
const DEG = Math.PI / 180;

export interface Camera { cx: number; cz: number; /** Degrees. */ az: number; el: number; /** Pixels per mm. */ scale: number }

const T = (x: number, y: number, z: number, yaw: number, s = 1): THREE.Matrix4 =>
  new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(s, s, s)).setPosition(x, y, z);
const still = (m: THREE.Matrix4): PlaceAt => (_az, _t, out) => out.copy(m);

export class DesignTable {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, DIST * 2.5);
  view: Camera = { cx: 0, cz: 0, az: 0, el: 45, scale: 2 };
  bounds: Bounds;
  /** Set once anything moves by itself: the page then draws every frame. */
  readonly animated: boolean;
  private readonly protos = new Map<string, Proto>();
  private readonly pieces = new THREE.Group();
  private readonly sun: THREE.DirectionalLight;
  private readonly look: FullLook;
  private readonly solid: SolidDesign | null;
  private readonly printed: Printed;
  private readonly env: THREE.Texture | null = null;
  private groundMap: THREE.Texture | null = null;
  private lastAz = NaN;
  private lastT = NaN;

  constructor(private readonly renderer: THREE.WebGLRenderer, lib: ModelLib, private readonly design: Design | null, readonly stage: Stage, private readonly detail: Detail = 'near') {
    this.solid = design?.type === 'solid' ? design : null;
    this.printed = Printed.of(lib);
    this.look = design ? lookOf(design) : fullLook(undefined, GAME_LOOK);
    this.bounds = stageBounds(stage);
    const L = this.look;
    this.scene.background = new THREE.Color(L.background);
    if (L.environment) {
      const gen = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
      this.env = gen.fromScene(room, 0.04).texture;
      this.scene.environment = this.env;
      this.scene.environmentIntensity = L.environment;
      room.dispose(); gen.dispose();
    }
    this.scene.add(new THREE.HemisphereLight(L.sky.color, L.sky.ground, L.sky.intensity));
    this.sun = new THREE.DirectionalLight(L.sun.color, L.sun.intensity);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.3;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);
    if (L.fill.intensity) {
      const f = new THREE.DirectionalLight(L.fill.color, L.fill.intensity);
      f.position.copy(sunDir(L.fill.az, L.fill.el).multiplyScalar(500));
      this.scene.add(f);
    }
    if (L.fog) this.scene.fog = new THREE.Fog(L.fog.color, DIST + L.fog.from, DIST + L.fog.to);
    this.ground();
    this.scene.add(this.pieces);
    this.addPieces();
    for (const l of stage.loose) this.addLoose(l);
    for (const p of this.protos.values()) p.mount(this.pieces);
    L.scenery?.(this.scene);
    this.animated = !!this.solid && (!!this.solid.update || !!this.solid.tick || (this.solid.beltSpeed ?? 0) !== 0);
  }

  // ── Building the scene ─────────────────────────────────────────────────────────────────────────

  private ground(): void {
    const t = this.look.table ?? {};
    if (t.hidden) return;
    let map: THREE.Texture | null = null;
    if (t.paint) {
      const px = 1024, c = document.createElement('canvas');
      c.width = c.height = px;
      t.paint(c.getContext('2d')!, px);
      map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.repeat.setScalar(12000 / (t.size ?? 600));
    } else if (!t.color) map = woodTexture();
    this.groundMap = map;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshStandardMaterial({ map, color: map ? '#ffffff' : t.color ?? '#ffffff', roughness: t.roughness ?? 0.82, metalness: t.metalness ?? 0 }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = -0.05;
    m.receiveShadow = true;
    this.scene.add(m);
  }

  private put(key: string, what: Animated | 'fixed', make: () => THREE.Object3D, at: PlaceAt, shadows = { cast: true, receive: true }): void {
    let p = this.protos.get(key);
    if (!p) { p = new Proto(make(), what, shadows); this.protos.set(key, p); }
    p.add(at);
  }

  private module(m: ModuleFace, seat: Seat | null): { key: string; what: Animated | 'fixed'; make: () => THREE.Object3D } {
    const own = this.solid?.parts?.controlModule;
    return own ? { key: `module|${m.n}|${m.color}|${JSON.stringify(seat)}`, what: 'controlModule', make: () => own(m, seat, this.detail) } : { key: `module|${m.n}|${m.color}`, what: 'fixed', make: () => this.printed.controlModule(m) };
  }

  private material(m: Material): { key: string; what: Animated | 'fixed'; make: () => THREE.Object3D } {
    const own = this.solid?.parts?.material;
    return { key: `material|${m}`, what: own ? 'material' : 'fixed', make: () => (own ? own(m, this.detail) : this.printed.material(m)) };
  }

  private variantOf(p: BoardPiece): number {
    const forced = this.stage.variant.get(p.id);
    if (forced !== undefined) return forced;
    return this.design ? hashString(`${p.coord.q},${p.coord.r}`) % variantsOf(this.design, kindOf(p)) : 0;
  }

  private addPieces(): void {
    const { stage, solid, design } = this;
    const belts = boardBelts(stage.board, stage.belts, COLORS, solid ?? undefined, stage.cargoEvery);
    const open = solid?.parts?.barrier ? openEnds(stage) : [];
    const color = (i: number): string => PLAYER_COLOR_HEX[COLORS[i]!];
    const places = new Map(stage.board.map(p => [p.id, placeOf(stage, p)]));
    const printedBelts = new Map<string, { belt: BoardBelt; piece: BoardPiece }[]>();

    for (const p of stage.board) {
      const kind = kindOf(p), info = pieceInfo(kind), pl = places.get(p.id)!, variant = this.variantOf(p);
      const on = belts.byPiece.get(p.id) ?? [];
      const world = still(T(pl.x, 0, pl.z, pl.yaw));
      if (!design) this.put(`tile|${kind}`, 'fixed', () => this.printed.tile(kind), world);
      else if (design.type === 'flat') this.put(`tile|${kind}|${variant}`, 'fixed', () => flatTile(design, kind, variant, this.renderer.capabilities.getMaxAnisotropy()), world);
      else {
        // Whose it is: a building has one owner (some of the viewer's boards mix players on one, to show the colours: the first counts).
        const owner = p.claims[0] ? color(p.claims[0].ownerId) : null;
        const key = `tile|${kind}|${variant}|${on.map(b => `${b.from}>${b.to}${b.owner}${b.prev.joins}${b.next.joins}`).join(',')}|${p.claims.length}${owner ?? ''}`;
        this.put(key, 'piece', () => design.build(info, variant, pieceRng(kind, variant), on, p.claims.length, this.detail, owner), world);
        const way = design.parts?.way, barrier = design.parts?.barrier;
        if (way) for (const s of info.stubs) {
          const cut = teleporterOn(s.kind === 'input' ? p.input : p.output, s.slot) !== null;
          this.put(`way|${kind}|${s.kind}|${s.slot}|${cut}`, 'way', () => way(info, s, cut, this.detail), world);
        }
        if (barrier) for (const e of open.filter(o => o.pieceId === p.id)) {
          const at = barrierAt(kind, e.pos)!, w = modelToWorld(pl, at.x, at.z);
          this.put('barrier', 'barrier', () => barrier(this.detail), still(T(w.x, TILE_TOP, w.z, pl.yaw + at.yaw)));
        }
      }

      // Belts.
      const ownBelt = solid?.parts?.belt;
      for (const b of on) {
        if (ownBelt) this.put(`belt|${b.id}`, 'belt', () => ownBelt(b, info, this.detail), world);
        else {
          const s = stage.shift.get(p.id), k = s ? `${s.x},${s.z}` : '';
          const l = printedBelts.get(k);
          if (l) l.push({ belt: b, piece: p }); else printedBelts.set(k, [{ belt: b, piece: p }]);
        }
      }

      // Control Modules.
      const seats = solid?.moduleSeats && info.moduleSquare ? solid.moduleSeats(info, p.claims.length) : null;
      const off = stage.shift.get(p.id) ?? { x: 0, z: 0 };
      p.claims.forEach((c, i) => {
        const skipped = moduleBelowFloor(c.controlModule, stage.mineCount), face: ModuleFace = { n: c.controlModule, owner: COLORS[c.ownerId]!, color: skipped ? mixHex(color(c.ownerId), GREY, 0.72) : color(c.ownerId) };
        const seat = seats?.[i] ?? null, m = this.module(face, seat);
        if (seat) {
          const at = modelToWorld(pl, seat.x, seat.z), s = seat.scale ?? 1, tilt = new THREE.Matrix4().makeRotationX(seat.tilt ?? 0);
          this.put(m.key, m.what, m.make, (az, _t, out) => out.copy(T(at.x, seat.y, at.z, (seat.faces === 'viewer' ? az : pl.yaw) + (seat.yaw ?? 0), s)).multiply(tilt));
        } else this.put(m.key, m.what, m.make, (az, _t, out) => { const q = modulePose(stage, p, i, az); return out.copy(T(q.x + off.x, q.y, q.z + off.z, az, q.s)); });
      });

      // Material and Teleporters on the stubs.
      for (const st of info.stubs) {
        const buf = st.kind === 'input' ? p.input : p.output, m = buf?.slots[st.slot], tele = teleporterOn(buf, st.slot);
        const spot = solid?.materialSpot?.(info, st);
        if (m) {
          const w = tele === null && spot ? modelToWorld(pl, spot.x, spot.z) : bufferSlotWorld(p, st.kind, st.slot), free = tele === null && !!spot;
          const x = this.material(m);
          this.put(x.key, x.what, x.make, still(T(w.x + (free ? 0 : off.x), (spot?.y ?? TILE_TOP) + 0.05, w.z + (free ? 0 : off.z), pl.yaw, spot?.scale ?? BUFFER_MATERIAL_SCALE)));
        }
        if (tele !== null) {
          const own = solid?.parts?.teleporter, t = solid?.teleporterSpot?.(info, st) ?? st.teleporter, at = design ? { ...modelToWorld(pl, t.x, t.z), yaw: pl.yaw + t.yaw } : teleporterPlacement(p, st.kind, st.slot), o = design ? { x: 0, z: 0 } : off, c = color(tele);
          this.put(`teleporter|${c}|${st.kind}`, own ? 'teleporter' : 'fixed', () => (own ? own(c, st.kind, this.detail) : this.printed.teleporter(c)), still(T(at.x + o.x, solid?.teleporterY ?? TILE_TOP, at.z + o.z, at.yaw)));
        }
      }
    }
    for (const [k, list] of printedBelts) {
      const [x, z] = k ? k.split(',').map(Number) as [number, number] : [0, 0];
      this.put(`belts|${k}`, 'fixed', () => this.printed.belts(list), still(T(x, 0, z, 0)));
    }

    // Material riding on the belts.
    const byId = new Map(stage.board.map(p => [p.id, p]));
    const speed = solid?.beltSpeed ?? 0, surface = solid?.beltSurface ?? (solid?.beltSize?.height ?? 1.5);
    for (const c of belts.chains) for (const g of c.cargo) {
      const x = this.material(g.material);
      const ghost = solid?.parts?.buried;
      if (ghost) this.put(`buried|${g.material}`, 'buried', () => ghost(g.material, this.detail), (az, t, out) => {
        const { belt, s, end } = onChain(c, g.at + speed * t), f = belt.at(s), pl: Placement = places.get(belt.pieceId)!, w = modelToWorld(pl, f.x, f.z), deep = under(belt, s);
        return out.copy(T(w.x, TILE_TOP, w.z, az, Math.max(0.001, (deep * 2 - 1) * end)));
      }, { cast: false, receive: true });
      this.put(x.key, x.what, x.make, (az, t, out) => {
        const { belt, s, end } = onChain(c, g.at + speed * t), f = belt.at(s), pl: Placement = places.get(belt.pieceId)!;
        // It would hide the numbers of modules that lie flat on the tile: it goes under them, unseen.
        const p = byId.get(belt.pieceId)!, w = modelToWorld(pl, f.x, f.z), off = stage.shift.get(p.id) ?? { x: 0, z: 0 };
        const hid = !solid?.moduleSeats && p.claims.some((_, i) => { const m = modulePose(stage, p, i, az); return Math.hypot(m.x + off.x - w.x, m.z + off.z - w.z) < 9 * m.s + 7; });
        const pitch = new THREE.Matrix4().makeRotationZ(Math.atan(f.slope));
        // Local +x along the travel.
        const deep = under(belt, s);
        return out.copy(T(w.x, f.y + surface + 0.03 - SINK * deep, w.z, pl.yaw + Math.atan2(-f.tz, f.tx), BUFFER_MATERIAL_SCALE * (hid ? 0.001 : end) * (1 - deep * (1 - SHRINK)))).multiply(pitch);
      });
    }

    // Meeples.
    const used = new Map<string, number>();
    for (const pl of stage.players) {
      const p = stage.board.find(b => b.id === pl.meepleOnPieceId);
      if (!p) continue;
      const slot = pl.meepleSlotIndex ?? 0, key = `${p.id}:${slot}`, k = used.get(key) ?? 0, off = stage.shift.get(p.id) ?? { x: 0, z: 0 };
      used.set(key, k + 1);
      const spot = solid?.meepleSpot?.(pieceInfo(kindOf(p)), slot);
      const w = spot ? modelToWorld(places.get(p.id)!, spot.x, spot.z) : p.type === 'mine' ? mineSlotWorld(p, slot) : buildingMeepleWorld(p), m = spot ? { x: 0, z: 0 } : off;
      this.addMeeple(color(pl.id), (az, _t, out) => out.copy(T(w.x + m.x + 9 * k, (spot?.y ?? TILE_TOP) + 0.05, w.z + m.z, az)));
    }
  }

  private addMeeple(c: string, at: PlaceAt): void {
    const own = this.solid?.parts?.meeple;
    this.put(`meeple|${c}`, own ? 'meeple' : 'fixed', () => (own ? own(c, this.detail) : this.printed.meeple(c)), at);
  }

  private addLoose(l: Placed): void {
    const parts = this.solid?.parts, color = (i: number): string => PLAYER_COLOR_HEX[COLORS[i]!], at = still(T(l.x, 0, l.z, l.yaw ?? 0));
    const face = (n: number, owner: number): ModuleFace => ({ n, owner: COLORS[owner]!, color: color(owner) });
    switch (l.what) {
      case 'controlModule': { const m = this.module(face(l.n, l.owner), null); this.put(m.key, m.what, m.make, at); return; }
      case 'meeple': this.addMeeple(color(l.owner), at); return;
      case 'material': { const m = this.material(l.m); this.put(m.key, m.what, m.make, at); return; }
      case 'powerToken': this.put('powerToken', parts?.powerToken ? 'powerToken' : 'fixed', () => parts?.powerToken?.(this.detail) ?? this.printed.powerToken(), at); return;
      case 'startingPlayer': this.put('startingPlayer', parts?.startingPlayer ? 'startingPlayer' : 'fixed', () => parts?.startingPlayer?.(this.detail) ?? this.printed.startingPlayer(), at); return;
      case 'die': this.put(`die|${l.value}`, parts?.die ? 'die' : 'fixed', () => parts?.die?.(l.value, this.detail) ?? this.printed.die(l.value), at); return;
      case 'cardBack': this.put('card', 'fixed', () => this.printed.cardBack(parts?.cardBack?.bind(parts)), at); return;
      case 'moduleTray': this.put(`tray|${l.owner}`, parts?.moduleTray ? 'moduleTray' : 'fixed', () => parts?.moduleTray?.(color(l.owner), l.inTray, this.detail) ?? this.printed.moduleTray(l.inTray, n => this.module(face(n, l.owner), null).make()), at);
    }
  }

  // ── Drawing ────────────────────────────────────────────────────────────────────────────────────

  /** Pixels per mm at which the given area fills the window. */
  fit(w: number, h: number, az: number, el: number, b: Bounds = this.bounds): { scale: number; cx: number; cz: number } {
    const c = Math.cos(az * DEG), s = Math.sin(az * DEG), e = Math.sin(el * DEG);
    const u: number[] = [], v: number[] = [];
    for (const x of [b.minX, b.maxX]) for (const z of [b.minZ, b.maxZ]) { u.push(x * c - z * s); v.push((x * s + z * c) * e); }
    return { scale: Math.min(w / (Math.max(...u) - Math.min(...u) + 24), h / (Math.max(...v) - Math.min(...v) + 34)), cx: (b.minX + b.maxX) / 2, cz: (b.minZ + b.maxZ) / 2 };
  }

  private aim(w: number, h: number): void {
    const v = this.view, az = v.az * DEG, el = Math.min(89.99, Math.max(8, v.el)) * DEG, cam = this.camera;
    cam.left = -w / 2 / v.scale; cam.right = w / 2 / v.scale; cam.top = h / 2 / v.scale; cam.bottom = -h / 2 / v.scale;
    cam.position.set(v.cx + Math.sin(az) * Math.cos(el) * DIST, Math.sin(el) * DIST, v.cz + Math.cos(az) * Math.cos(el) * DIST);
    cam.up.set(-Math.sin(az), 0, -Math.cos(az)).multiplyScalar(Math.sin(el)).setY(Math.cos(el));
    cam.lookAt(v.cx, 0, v.cz);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    // The shadow map covers what is in view (as far as there are pieces), so close views get sharp shadows.
    const b = this.bounds, R = Math.min(Math.hypot(w, h / Math.sin(el)) / 2 / v.scale, Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2) + 60;
    const tx = Math.min(Math.max(v.cx, b.minX), b.maxX), tz = Math.min(Math.max(v.cz, b.minZ), b.maxZ);
    this.sun.target.position.set(tx, 0, tz);
    this.sun.position.copy(sunDir(this.look.sun.az, this.look.sun.el)).multiplyScalar(R + 300).add(this.sun.target.position);
    this.sun.target.updateMatrixWorld();
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -R; sc.right = sc.top = R; sc.near = 1; sc.far = 2 * R + 700;
    sc.updateProjectionMatrix();
  }

  draw(w: number, h: number, t: number): void {
    const r = this.renderer;
    r.toneMapping = TONE[this.look.toneMapping ?? 'none'];
    r.toneMappingExposure = this.look.exposure ?? 1;
    this.aim(w, h);
    const az = this.view.az * DEG;
    if (t !== this.lastT) this.solid?.tick?.(t);
    if (az !== this.lastAz || t !== this.lastT) {
      for (const p of this.protos.values()) {
        if (t !== this.lastT && p.what !== 'fixed') this.solid?.update?.(p.root, t, p.what);
        p.fill(az, t);
      }
      this.lastAz = az; this.lastT = t;
    }
    r.shadowMap.needsUpdate = true;
    r.render(this.scene, this.camera);
  }

  /** Draw calls and triangles of one picture: the visible pass, and with the shadow pass. */
  measure(): { calls: number; triangles: number; callsWithShadow: number; trianglesWithShadow: number } {
    const r = this.renderer, i = r.info.render;
    r.shadowMap.needsUpdate = true; r.render(this.scene, this.camera);
    const all = { c: i.calls, t: i.triangles };
    r.shadowMap.needsUpdate = false; r.render(this.scene, this.camera);
    return { calls: i.calls, triangles: i.triangles, callsWithShadow: all.c, trianglesWithShadow: all.t };
  }

  /** Where a table point is in the window (CSS pixels from the top left). */
  project(x: number, z: number, w: number, h: number): { x: number; y: number } {
    const p = new THREE.Vector3(x, 0, z).project(this.camera);
    return { x: ((p.x + 1) * w) / 2, y: ((1 - p.y) * h) / 2 };
  }

  /** The area of something to look at: a section of the view, 'kind' or 'kind:n' (its nth), or a piece's place in the list. */
  focusOn(focus: string): Bounds | null {
    const sec = this.stage.sections.get(focus);
    if (sec) return sec;
    const [name, nth] = focus.split(':'), i = Number(name);
    const p = Number.isInteger(i) ? this.stage.board[i] : this.stage.board.filter(b => kindOf(b) === name || b.id === name)[Number(nth ?? 1) - 1];
    if (!p) return null;
    const b = stageBounds(this.stage, new Set([p.id]));
    // Its neighbours show too.
    const m = this.stage.shift.has(p.id) ? 4 : p.type === 'mine' ? APOTHEM : HEX_RADIUS * 0.8;
    return { minX: b.minX - m, maxX: b.maxX + m, minZ: b.minZ - m, maxZ: b.maxZ + m };
  }

  /** Frees the graphics memory (geometry a design keeps for itself is simply sent again when next drawn). */
  dispose(): void {
    this.scene.traverse(o => { const m = o as THREE.InstancedMesh; if (m.isInstancedMesh) m.dispose(); if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
    if (this.design?.type === 'flat') for (const [k, p] of this.protos) if (k.startsWith('tile|')) p.root.traverse(o => { ((o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map?.dispose(); });
    this.groundMap?.dispose();
    this.sun.shadow.map?.dispose();
    this.env?.dispose();
    this.scene.clear();
  }
}

function sunDir(az: number, el: number): THREE.Vector3 {
  return new THREE.Vector3(Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), Math.cos(az * DEG) * Math.cos(el * DEG));
}

export { KIND_NAME };
export type { PieceBelt };
