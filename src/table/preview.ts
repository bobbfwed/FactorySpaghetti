// What players are considering but have not done yet, shown to everyone: this player's planned belt
// route (drawn with the real belt model, solid / translucent / fading by what the player can afford;
// lighter while only looked at), other players' belts being planned (start marker and see-through
// route in their colour), and one unconfirmed choice per player (a board piece or mine hovering over
// a space, or a meeple on a building or mine slot), each in its player's colour and animated when it
// changes. When the move is made, the real piece, meeple or belt takes the preview's place.
// Also Tutorial mode's suggested line of belts, as an outline (tipLine.ts).

import * as THREE from 'three';
import type { GameState } from '../engine/state';
import type { Preview, RoutePreview, RouteSegment, RouteTier } from './types';
import { printedCopies, seeThrough, solidPart, type Copies } from './copies';
import type { LookPart, MadeParts, PieceLike } from './look';
import type { ModelLib } from './models';
import type { TableScene } from './scene';
import type { Tried } from './openEnds';
import { softRing } from './glow';
import { orientRoute } from './beltArrows';
import { tipLineGeometry, tipLineMaterial, type TipSegment } from './tipLine';
import {
  HEX_RADIUS, PENDING_MINE_LIFT, TILE_TOP, axialToWorld, ghostPlacement,
  minePileAt, modelFor, pieceCells, pointCount, pointWorld, type XZ,
} from './layout';

/** Height a previewed piece floats above the table: clearly not placed yet. */
export const PREVIEW_LIFT = 6;
const PIECE_OPACITY = 0.86;
const MEEPLE_OPACITY = 0.78;
const APPEAR_MS = 420;
const MOVE_MS = 320;
const LEAVE_MS = 340;
/** Route tiers other than the player's own belts (see PreviewLayer's routeMats). */
const ROUTE_BUY_COLOR = new THREE.Color(0xe8b730);
const ROUTE_CANT_COLOR = new THREE.Color(0x9a968e);
/** A route segment the player cannot afford yet fades in and out over this period. */
const CANT_PERIOD_MS = 1800;
const TIER_OPACITY: Readonly<Record<RouteTier, number>> = { own: 1, buy: 0.92, cant: 0.35 };
/** A route only looked at (hovering an end point) is drawn at this share of a planned route's opacity. */
const FAINT = 0.45;
/** Another player's route: planned (waiting for Place), and only looked at. */
const SEAT_PLANNED_OPACITY = 0.55;
const SEAT_LOOKING_OPACITY = 0.3;
/** The other player's chosen start point: the meeple spot glow, this much smaller. */
const START_MARK_SCALE = 0.55;

interface SeatRoute {
  preview: RoutePreview;
  color: THREE.Color;
  /** What is built (segments, look, colour, start, piece places); '' to rebuild. */
  key: string;
  objects: THREE.Object3D[];
  /** What was made for them, to be let go with them. */
  made: Made | null;
  marker: THREE.MeshBasicMaterial | null;
  /** The state and preview the key was last worked out for (nothing to do while both are the same). */
  builtFor?: { game: GameState | null; preview: RoutePreview } | null;
}

interface Pose { x: number; y: number; z: number; yaw: number; fade: number }

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const easeInOut = (x: number): number => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

function turn(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

interface Entry {
  readonly playerId: number;
  readonly kind: 'piece' | 'meeple';
  readonly model: string;
  /** The piece it looks like. */
  readonly like: PieceLike;
  /** What is previewed now; null while it goes away. */
  target: Preview | null;
  /** Where the piece came from: the drawn piece above its pile, or a mine lying on its pile. */
  origin: 'pile' | { mineId: string } | null;
  /**
   * Which piece of the game this preview shows (the drawn piece, or the Mine waiting to be
   * placed), when known. The placement of that piece takes the preview's place (handOver), and the
   * preview may go back to its pile only while that piece is still there.
   */
  pieceId: string | null;
  readonly group: THREE.Group;
  readonly mats: THREE.Material[];
  readonly parts: MadeParts;
  /** How far the look's pictures had come when it was made (Copies.newer). */
  readonly newer: number;
  readonly glow: THREE.Mesh;
  from: Pose;
  /** Fixed end pose while going away (else the target's pose, worked out each frame). */
  leaveTo: Pose | null;
  t0: number;
  dur: number;
  arc: number;
}

/** See-through materials and shapes made for one thing shown. */
interface Made { readonly mats: THREE.Material[]; readonly parts: MadeParts[] }
const drop = (m: Made | null): void => { for (const x of m?.mats ?? []) x.dispose(); for (const x of m?.parts ?? []) x.dispose(); };

/** Depth-first translucency: a depth-only copy draws first, so only the front surface is blended. */
function translucentPair(geometry: THREE.BufferGeometry, mat: THREE.Material, order: number, solid = true): THREE.Mesh[] {
  const color = new THREE.Mesh(geometry, mat);
  color.renderOrder = order + 1;
  if (!solid) return [color];
  const depth = new THREE.Mesh(geometry, depthOnly(mat));
  depth.renderOrder = order;
  return [depth, color];
}

const DEPTH_ONLY = new THREE.MeshBasicMaterial({ colorWrite: false });
const cutOuts = new Map<string, THREE.Material>();
/** The depth-only copy's material: a cut-out picture (a symbol on a clear square) leaves its clear parts out here too. */
function depthOnly(mat: THREE.Material): THREE.Material {
  const map = (mat as THREE.MeshBasicMaterial).map;
  if (!map || mat.alphaTest <= 0) return DEPTH_ONLY;
  const key = `${map.uuid}|${mat.alphaTest}|${mat.side}`;
  let m = cutOuts.get(key);
  if (!m) cutOuts.set(key, m = new THREE.MeshBasicMaterial({ colorWrite: false, map, alphaTest: mat.alphaTest, side: mat.side }));
  return m;
}

export class PreviewLayer {
  readonly root = new THREE.Group();
  private readonly entries = new Map<number, Entry>();
  private readonly hexGlowGeo: THREE.BufferGeometry;
  private readonly spotGlowGeo: THREE.BufferGeometry;

  // Route
  private route: readonly RouteSegment[] | null = null;
  private routeColor = new THREE.Color(0xffffff);
  private routeKey = '';
  private readonly routeMeshes: THREE.Mesh[] = [];
  private routeMade: Made | null = null;
  /** The see-through materials of belts that cannot be paid for yet (they fade in and out), with their full opacity. */
  private cantMats: THREE.Material[] = [];
  private readonly routeMats: Record<RouteTier, THREE.MeshStandardMaterial>;
  /** The same tiers, lighter: a route only looked at (the pointer over an end point), not yet planned. */
  private readonly faintMats: Record<RouteTier, THREE.MeshStandardMaterial>;
  private faint = false;
  private get cantShown(): boolean { return this.cantMats.length > 0; }

  // Tutorial mode's suggested line (see setTipLine): two passes of one geometry, the second for what
  // something on the board stands in front of.
  private tip: readonly TipSegment[] | null = null;
  private tipKey = '';
  private readonly tipMats = [tipLineMaterial(), tipLineMaterial(true)] as const;
  private readonly tipMeshes = this.tipMats.map((m, i) => { const o = new THREE.Mesh(new THREE.BufferGeometry(), m); o.renderOrder = 13 - i; o.visible = false; o.frustumCulled = false; return o; });

  // Other players' belts being planned, by player id (see setRoutePreview).
  private readonly seatRoutes = new Map<number, SeatRoute>();
  private readonly seatMats: { planned: THREE.MeshStandardMaterial; looking: THREE.MeshStandardMaterial };

  /** Where things are and what they look like in the look shown (Table.setTheme). */
  private copies: Copies;

  constructor(lib: ModelLib, beltBase: THREE.BufferGeometry) {
    this.copies = printedCopies(lib, beltBase);
    this.hexGlowGeo = softRing(6, [[0, 0.1], [0.78, 0.14], [0.9, 0.85], [0.97, 0.85], [1.1, 0]], HEX_RADIUS);
    this.spotGlowGeo = softRing(28, [[0, 0.3], [0.6, 0.4], [0.8, 0.85], [1, 0]], 12);
    const make = (opacity: number): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.55, metalness: 0, transparent: opacity < 1, opacity, depthWrite: opacity >= 1,
    });
    // Three tiers that must read apart at a glance: own belts solid in the seat colour, belts to buy
    // solid gold (the colour of prices and the buy button), belts for later grey and faint.
    this.routeMats = { own: make(TIER_OPACITY.own), buy: make(TIER_OPACITY.buy), cant: make(TIER_OPACITY.cant) };
    this.faintMats = { own: make(FAINT * TIER_OPACITY.own), buy: make(FAINT * TIER_OPACITY.buy), cant: make(FAINT * TIER_OPACITY.cant) };
    // Another player's plan: always see-through in their colour, never mistaken for a laid belt.
    this.seatMats = { planned: make(SEAT_PLANNED_OPACITY), looking: make(SEAT_LOOKING_OPACITY) };
    this.root.add(...this.tipMeshes);
  }

  /** Another look: everything shown is made again from its shapes. */
  setLook(copies: Copies, colorOf: (id: number) => THREE.Color): void {
    this.copies = copies;
    this.routeKey = '';
    this.tipKey = '';
    for (const r of this.seatRoutes.values()) r.key = '';
    for (const e of [...this.entries.values()]) {
      this.reshape(e, colorOf(e.playerId));
    }
  }

  /** Make the see-through piece or meeple of an entry again. */
  private reshape(e: Entry, color: THREE.Color): Entry {
    const next = { ...e, ...this.shape(e.kind, e.like, color), newer: this.copies.newer ?? 0 };
    this.root.remove(e.group);
    dropEntry(e);
    this.entries.set(e.playerId, next);
    return next;
  }

  /**
   * The meshes of planned belts. In the printed look each tier has one material (the belt model takes
   * its colour from the vertices); a theme's own belts keep theirs, made see-through.
   */
  private beltMeshes(parts: readonly LookPart[], printed: THREE.MeshStandardMaterial, opacity: number, made: Made, order = 8): THREE.Mesh[] {
    return parts.flatMap((part): THREE.Mesh[] => {
      if (!this.copies.places.seated) {
        if (opacity < 1) return translucentPair(part.geometry, printed, order);
        return [shaded(new THREE.Mesh(part.geometry, printed))];
      }
      if (opacity >= 1) {
        const m = new THREE.Mesh(part.geometry, part.mat);
        return [solidPart(part.mat) ? shaded(m) : m, this.behind(part, 0.3, made)].filter(x => x !== null);
      }
      const mat = seeThrough(part.mat, opacity);
      made.mats.push(mat);
      return [...translucentPair(part.geometry, mat, order, solidPart(part.mat)), this.behind(part, opacity * 0.3, made)].filter(m => m !== null);
    });
  }

  /** The part of a planned belt that runs through a building of a 3D theme, faintly through its walls. */
  private behind(part: LookPart, opacity: number, made: Made): THREE.Mesh | null {
    if (!solidPart(part.mat)) return null;
    const mat = seeThrough(part.mat, opacity);
    mat.depthFunc = THREE.GreaterDepth;
    // Only behind something that stands well in front of it (about 4 mm), not behind its own upper side.
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = 0;
    mat.polygonOffsetUnits = -6000;
    made.mats.push(mat);
    const m = new THREE.Mesh(part.geometry, mat);
    m.renderOrder = 7;
    return m;
  }

  // ── Tutorial mode's suggested line ─────────────────────────────────────────────────────────────

  /** The line of belts the tip suggests (null: none): an outline in the Tip's colour, never a chain (tipLine.ts). */
  setTipLine(segments: readonly TipSegment[] | null): void {
    this.tip = segments && segments.length > 0 ? [...segments] : null;
    this.tipKey = '';
  }

  /** A suggested line is on the table (its outline moves slowly while the table is awake). */
  get tipShown(): boolean { return this.tip !== null; }

  setTipTime(seconds: number): void { for (const m of this.tipMats) m.uniforms.uTime!.value = seconds; }

  private tipFor: { game: GameState | null; tip: readonly TipSegment[] | null } | null = null;

  private buildTip(game: GameState | null): void {
    // Worked out once per state and line (this runs every frame), like the routes.
    if (this.tipKey !== '' && this.tipFor?.game === game && this.tipFor.tip === this.tip) return;
    this.tipFor = { game, tip: this.tip };
    this.tipKey = 'built';
    const g = this.tip ? tipLineGeometry(game, this.tip, this.copies.places) : null;
    const old = this.tipMeshes[0]!.geometry;
    for (const m of this.tipMeshes) { m.visible = g !== null; if (g) m.geometry = g; }
    if (g) old.dispose();
  }

  // ── Route ────────────────────────────────────────────────────────────────────────────────────

  /** This player's route: planned (`faint` false), or only looked at while hovering an end point (`faint`: lighter, every tier see-through). */
  setRoute(segments: readonly RouteSegment[] | null, color: string, faint = false): void {
    this.route = segments && segments.length > 0 ? [...segments] : null;
    this.routeColor = new THREE.Color(color);
    this.faint = faint;
    this.routeKey = '';
  }

  /**
   * Another player's belt being planned (null: none): the start point they chose (a marker in their
   * colour) and the route they look at or have planned, see-through in their colour.
   */
  setRoutePreview(playerId: number, preview: RoutePreview | null, color: THREE.Color): void {
    const cur = this.seatRoutes.get(playerId);
    if (!preview || (!preview.start && preview.segments.length === 0)) {
      if (cur) this.dropSeatRoute(playerId, cur);
      return;
    }
    if (cur) { cur.preview = preview; cur.color = color.clone(); cur.key = ''; return; }
    this.seatRoutes.set(playerId, { preview, color: color.clone(), key: '', objects: [], made: null, marker: null });
  }

  /**
   * Belts were laid: they leave the other players' previewed routes at once (the real belt takes
   * their place as it is laid; nothing of the preview stays or flies anywhere).
   */
  consumeBelts(belts: readonly { pieceId: string; fromPoint: number; toPoint: number }[]): void {
    if (belts.length === 0) return;
    const laid = (s: { pieceId: string; from: number; to: number }): boolean => belts.some(b => b.pieceId === s.pieceId
      && ((b.fromPoint === s.from && b.toPoint === s.to) || (b.fromPoint === s.to && b.toPoint === s.from)));
    for (const [id, r] of [...this.seatRoutes]) {
      const segments = r.preview.segments.filter(s => !laid(s));
      if (segments.length === r.preview.segments.length) continue;
      this.setRoutePreview(id, { ...r.preview, segments, start: null }, r.color);
    }
  }

  /** The other players' routes shown now, for checks. */
  routePreviews(): { playerId: number; start: RoutePreview['start']; segments: number; planned: boolean }[] {
    return [...this.seatRoutes].map(([playerId, r]) => ({ playerId, start: r.preview.start, segments: r.preview.segments.length, planned: r.preview.planned }));
  }

  private dropSeatRoute(playerId: number, r: SeatRoute): void {
    for (const o of r.objects) this.root.remove(o);
    drop(r.made);
    r.marker?.dispose();
    this.seatRoutes.delete(playerId);
  }

  private buildSeatRoutes(game: GameState | null): void {
    const board = game?.board ?? [];
    for (const r of this.seatRoutes.values()) {
      const p = r.preview;
      // Worked out once per state and preview (this runs every frame), like the own route.
      if (r.builtFor && r.builtFor.game === game && r.builtFor.preview === p && r.key !== '') continue;
      r.builtFor = { game, preview: p };
      const segs = orientRoute(game, p.segments.filter(s => {
        const piece = board.find(b => b.id === s.pieceId);
        return !!piece && s.from >= 0 && s.to >= 0 && s.from < pointCount(piece) && s.to < pointCount(piece) && s.from !== s.to;
      }));
      const startPiece = p.start ? board.find(b => b.id === p.start!.pieceId) : undefined;
      const start = startPiece && p.start && p.start.point >= 0 && p.start.point < pointCount(startPiece) ? { piece: startPiece, point: p.start.point } : null;
      const key = segs.map(s => `${s.pieceId}/${s.from}/${s.to}`).join('|') + `#${p.planned ? 1 : 0}#${r.color.getHexString()}#`
        + (start ? `${start.piece.id}/${start.point}` : '') + '#'
        + [...segs.map(s => s.pieceId), ...(start ? [start.piece.id] : [])].map(id => { const q = board.find(b => b.id === id)!; return `${q.coord.q},${q.coord.r},${q.rotation ?? 0}`; }).join('|')
        + '#' + beltsUnder(game, segs);
      if (key === r.key) continue;
      r.key = key;
      for (const o of r.objects) this.root.remove(o);
      drop(r.made);
      r.objects = [];
      r.made = null;
      if (segs.length > 0) {
        const parts = this.copies.copyBelts(game, segs, () => true, r.color);
        r.made = { mats: [], parts: [parts] };
        r.objects.push(...this.beltMeshes(parts.parts, p.planned ? this.seatMats.planned : this.seatMats.looking, p.planned ? SEAT_PLANNED_OPACITY : SEAT_LOOKING_OPACITY, r.made));
      }
      if (start) {
        // The chosen start point: a glow in the player's colour, like a lit point but theirs.
        r.marker ??= new THREE.MeshBasicMaterial({
          vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
          polygonOffset: true, polygonOffsetFactor: -4, side: THREE.DoubleSide,
        });
        r.marker.color.copy(r.color);
        const m = new THREE.Mesh(this.spotGlowGeo, r.marker);
        const at = pointWorld(start.piece, start.point);
        m.position.set(at.x, TILE_TOP + 0.5, at.z);
        m.scale.setScalar(START_MARK_SCALE);
        m.renderOrder = 6;
        r.objects.push(m);
      }
      for (const o of r.objects) this.root.add(o);
    }
  }

  private orientedFor: { game: GameState | null; route: readonly RouteSegment[] | null; segs: RouteSegment[] } | null = null;

  private buildRoute(game: GameState | null): void {
    const board = game?.board ?? [];
    // Drawn pointing the way the belts will point once laid (from = the arrow's end, beltArrows.ts);
    // worked out once per state and route (this runs every frame).
    if (!this.orientedFor || this.orientedFor.game !== game || this.orientedFor.route !== this.route) {
      this.orientedFor = {
        game, route: this.route,
        segs: orientRoute(game, (this.route ?? []).filter(s => {
          const p = board.find(b => b.id === s.pieceId);
          return !!p && s.from >= 0 && s.to >= 0 && s.from < pointCount(p) && s.to < pointCount(p) && s.from !== s.to;
        })),
      };
    }
    const segs = this.orientedFor.segs;
    const key = segs.map(s => `${s.pieceId}/${s.from}/${s.to}/${s.tier}`).join('|') + '#' + this.routeColor.getHexString()
      + (this.faint ? '#faint' : '')
      + '#' + segs.map(s => { const p = board.find(b => b.id === s.pieceId)!; return `${p.coord.q},${p.coord.r},${p.rotation ?? 0}`; }).join('|')
      + '#' + beltsUnder(game, segs);
    if (key === this.routeKey) return;
    this.routeKey = key;
    for (const m of this.routeMeshes) this.root.remove(m);
    drop(this.routeMade);
    this.routeMeshes.length = 0;
    this.cantMats = [];
    const made: Made = this.routeMade = { mats: [], parts: [] };
    for (const tier of ['own', 'buy', 'cant'] as const) {
      const color = tier === 'own' ? this.routeColor : tier === 'buy' ? ROUTE_BUY_COLOR : ROUTE_CANT_COLOR;
      const parts = this.copies.copyBelts(game, segs, i => segs[i]!.tier === tier, color);
      made.parts.push(parts);
      const opacity = TIER_OPACITY[tier] * (this.faint ? FAINT : 1), before = made.mats.length;
      this.routeMeshes.push(...this.beltMeshes(parts.parts, (this.faint ? this.faintMats : this.routeMats)[tier], opacity, made));
      if (tier === 'cant' && parts.parts.length > 0) this.cantMats = this.copies.places.seated ? made.mats.slice(before) : [this.routeMats.cant, this.faintMats.cant];
    }
    for (const m of this.routeMeshes) this.root.add(m);
  }

  // ── Previews ─────────────────────────────────────────────────────────────────────────────────

  setPreview(playerId: number, preview: Preview | null, now: number, scene: TableScene, colorOf: (id: number) => THREE.Color): void {
    const cur = this.entries.get(playerId);
    if (!preview) {
      if (!cur || !cur.target) return;
      const at = this.pose(cur, now, scene);
      const to = this.leavePose(cur, at, scene, now);
      // The piece is on the board in the state shown: the preview became it; nothing flies anywhere.
      if (to === null) { this.drop(cur); return; }
      cur.from = at;
      cur.t0 = now;
      cur.dur = LEAVE_MS;
      cur.leaveTo = to;
      cur.arc = cur.kind === 'piece' && cur.origin ? 14 : 0;
      cur.target = null;
      return;
    }
    const kind = preview.k === 'piece' ? 'piece' : 'meeple';
    const model = preview.k === 'piece' ? this.pieceModel(preview, scene.game) : 'meeple';
    const pieceId = preview.k === 'piece' ? this.pieceShown(preview, scene) : null;
    const like: PieceLike = { type: preview.k === 'piece' ? preview.pieceType : 'blank', id: preview.k === 'piece' ? this.likeId(preview, pieceId, model, scene.game) : 'preview' };
    if (cur && cur.kind === kind && cur.model === model) {
      // Same thing, somewhere else: glide (a piece) or hop (a meeple) from where it is now.
      const at = this.pose(cur, now, scene);
      cur.target = preview;
      cur.from = at;
      cur.leaveTo = null;
      cur.t0 = now;
      cur.dur = MOVE_MS;
      cur.arc = kind === 'piece' ? 10 : 22;
      if (pieceId) cur.pieceId = pieceId;
      // Another piece of the same kind (the next one of Overstock Supplies): it may look different.
      if (cur.like.id !== like.id) this.reshape({ ...cur, like }, colorOf(playerId));
      return;
    }
    if (cur) this.drop(cur);
    const e = this.create(playerId, kind, model, like, colorOf(playerId));
    e.target = preview;
    e.t0 = now;
    e.dur = APPEAR_MS;
    e.pieceId = pieceId;
    if (preview.k === 'piece') {
      const rev = scene.revealed();
      const pendingMine = scene.game?.pendingMineIds[0] ?? null;
      const target = this.targetPose(e, scene);
      if (preview.pieceType !== 'mine' && rev && rev.type === preview.pieceType && !this.pileClaimed(playerId)) {
        // Lifted off the drawn piece above its pile.
        const p = scene.revealedPoseNow(now);
        e.origin = 'pile';
        e.from = { x: p?.x ?? 0, y: (p?.y ?? 0) - TILE_TOP / 2, z: p?.z ?? 0, yaw: 0, fade: 1 };
        e.arc = 26;
      } else if (preview.pieceType === 'mine' && pendingMine && scene.game) {
        const m = minePileAt(scene.side, scene.game, pendingMine);
        e.origin = { mineId: pendingMine };
        e.from = { x: m.x, y: m.y + PENDING_MINE_LIFT, z: m.z, yaw: 0, fade: 1 };
        e.arc = 26;
      } else {
        e.from = target ? { ...target, y: target.y + 45, fade: 0 } : { x: 0, y: 45, z: 0, yaw: 0, fade: 0 };
        e.arc = 0;
      }
    } else {
      // A meeple drops in from above, as if leaving the player's supply.
      const target = this.targetPose(e, scene);
      e.from = target ? { ...target, y: target.y + 50, fade: 0.2 } : { x: 0, y: 50, z: 0, yaw: 0, fade: 0 };
      e.arc = 0;
    }
    this.entries.set(playerId, e);
  }

  /** Another player's preview already shows the drawn piece (only one can lift it off the pile). */
  private pileClaimed(except: number): boolean {
    for (const e of this.entries.values()) if (e.playerId !== except && e.origin === 'pile') return true;
    return false;
  }

  /** The piece of the shown state a piece preview stands for: the Mine waiting to be placed, or the drawn piece of that type. */
  private pieceShown(p: Extract<Preview, { k: 'piece' }>, scene: TableScene): string | null {
    if (p.pieceType === 'mine') return scene.game?.pendingMineIds[0] ?? null;
    const rev = scene.revealed();
    return rev && rev.type === p.pieceType ? rev.id : null;
  }

  /** The id a previewed piece's look follows from: its own where that is known, so that it looks the same once it is placed. */
  private likeId(p: Extract<Preview, { k: 'piece' }>, shown: string | null, model: string, game: GameState | null): string {
    const next = game?.overstockPieces?.[0];
    return shown ?? p.pieceId ?? (p.pieceType === 'mine' ? model : next?.type === p.pieceType ? next.id : 'preview');
  }

  private pieceModel(p: Extract<Preview, { k: 'piece' }>, game: GameState | null): string {
    const mineId = game?.pendingMineIds[0] ?? game?.unplacedMines[0]?.id ?? 'mine-2';
    return modelFor({ type: p.pieceType, id: p.pieceType === 'mine' ? mineId : 'preview' });
  }

  /** The see-through piece or meeple itself. */
  private shape(kind: 'piece' | 'meeple', like: PieceLike, color: THREE.Color): { group: THREE.Group; mats: THREE.Material[]; parts: MadeParts } {
    const group = new THREE.Group();
    const parts = kind === 'piece' ? this.copies.copyPiece(like) : this.copies.copyMeeple(color);
    const mats = parts.parts.map((part) => {
      const m = seeThrough(part.mat, kind === 'piece' ? PIECE_OPACITY : MEEPLE_OPACITY);
      group.add(...translucentPair(part.geometry, m, 11, solidPart(part.mat)));
      return m;
    });
    group.visible = false;
    this.root.add(group);
    return { group, mats, parts };
  }

  private create(playerId: number, kind: 'piece' | 'meeple', model: string, like: PieceLike, color: THREE.Color): Entry {
    const glowMat = new THREE.MeshBasicMaterial({
      color, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -4, side: THREE.DoubleSide,
    });
    const glow = new THREE.Mesh(kind === 'piece' ? this.hexGlowGeo : this.spotGlowGeo, glowMat);
    glow.renderOrder = 6;
    // A mine covers two cells: a second ring.
    const glow2 = new THREE.Mesh(this.hexGlowGeo, glowMat);
    glow2.renderOrder = 6;
    glow2.visible = false;
    glow.add(glow2);
    glow.visible = false;
    this.root.add(glow);
    return {
      playerId, kind, model, like, target: null, origin: null, pieceId: null, ...this.shape(kind, like, color), newer: this.copies.newer ?? 0, glow,
      from: { x: 0, y: 0, z: 0, yaw: 0, fade: 0 }, leaveTo: null, t0: 0, dur: 1, arc: 0,
    };
  }

  private drop(e: Entry): void {
    this.root.remove(e.group, e.glow);
    dropEntry(e);
    (e.glow.material as THREE.Material).dispose();
    this.entries.delete(e.playerId);
  }

  /** The cells a piece preview covers, and whether they are all still empty. */
  private pieceCellsOf(p: Extract<Preview, { k: 'piece' }>, game: GameState | null): { cells: XZ[]; free: boolean } {
    const fake = { type: p.pieceType, coord: { q: p.q, r: p.r }, rotation: p.rotation };
    const cells = pieceCells(fake);
    const board = game?.board ?? [];
    const free = cells.every(c => !board.some(b => pieceCells(b).some(d => d.q === c.q && d.r === c.r)));
    return { cells: cells.map(axialToWorld), free };
  }

  /** Where the preview should be (null: its space or piece no longer exists, so it is hidden). */
  private targetPose(e: Entry, scene: TableScene, az = 0): Pose | null {
    const t = e.target;
    if (!t) return null;
    const game = scene.game;
    if (t.k === 'piece') {
      if (!Number.isFinite(t.q) || !Number.isFinite(t.r)) return null;
      if (!this.pieceCellsOf(t, game).free) return null;
      const mineId = game?.pendingMineIds[0] ?? game?.unplacedMines[0]?.id ?? 'mine-2';
      const pl = ghostPlacement(t.pieceType, t.q, t.r, t.rotation, mineId);
      return { x: pl.x, y: PREVIEW_LIFT, z: pl.z, yaw: pl.yaw, fade: 1 };
    }
    const piece = game?.board.find(b => b.id === t.pieceId);
    if (!piece) return null;
    const at = this.copies.places.meeple(piece, t.slot);
    return { x: at.x, y: at.y + 0.55, z: at.z, yaw: az, fade: 1 };
  }

  /**
   * Where a preview goes when it is taken away: back onto its pile only while, in the state shown,
   * that very piece is still there (the player took the choice back); null when the piece is on
   * the board (the placement took the preview's place: it is removed, nothing flies); otherwise it
   * lifts away and fades.
   */
  private leavePose(e: Entry, at: Pose, scene: TableScene, now: number): Pose | null {
    const game = scene.game;
    if (e.kind === 'piece' && e.pieceId && game?.board.some(b => b.id === e.pieceId)) return null;
    if (e.kind === 'piece' && e.origin === 'pile') {
      const rev = scene.revealed();
      const p = rev && (e.pieceId === null || rev.id === e.pieceId) ? scene.revealedPoseNow(now) : null;
      if (p) return { x: p.x, y: p.y - TILE_TOP / 2, z: p.z, yaw: 0, fade: 1 };
    }
    if (e.kind === 'piece' && e.origin && e.origin !== 'pile' && game?.pendingMineIds.includes(e.origin.mineId)) {
      const m = minePileAt(scene.side, game, e.origin.mineId);
      return { x: m.x, y: m.y + PENDING_MINE_LIFT, z: m.z, yaw: 0, fade: 1 };
    }
    return { ...at, y: at.y + 45, fade: 0 };
  }

  /** The pose of a preview at time `now`. */
  private pose(e: Entry, now: number, scene: TableScene, az = 0): Pose {
    const to = e.leaveTo ?? this.targetPose(e, scene, az) ?? e.from;
    const p = clamp01((now - e.t0) / e.dur);
    const k = easeInOut(p);
    // A meeple dropping in falls (accelerates) rather than easing.
    const ky = e.kind === 'meeple' && e.arc === 0 && !e.leaveTo ? 1 - Math.pow(1 - p, 2) * (1 - p) : k;
    return {
      x: e.from.x + (to.x - e.from.x) * k,
      y: e.from.y + (to.y - e.from.y) * ky + e.arc * Math.sin(Math.PI * k),
      z: e.from.z + (to.z - e.from.z) * k,
      yaw: e.kind === 'meeple' ? az : e.from.yaw + turn(e.from.yaw, to.yaw) * k,
      fade: e.from.fade + (to.fade - e.from.fade) * Math.min(1, p * 1.6),
    };
  }

  /** Lay everything out for time `now`; tells the scene what not to draw on the piles. */
  update(now: number, az: number, scene: TableScene): void {
    this.buildRoute(scene.game);
    this.buildTip(scene.game);
    this.buildSeatRoutes(scene.game);
    if (this.cantShown) {
      const o = 0.15 + 0.3 * (0.5 - 0.5 * Math.cos((2 * Math.PI * now) / CANT_PERIOD_MS));
      this.routeMats.cant.opacity = o;
      this.faintMats.cant.opacity = o * FAINT;
      if (this.copies.places.seated) for (const m of this.cantMats) m.opacity = o * (this.faint ? FAINT : 1) * (m.depthFunc === THREE.GreaterDepth ? 0.3 : 1);
    }
    let hidePile = false;
    let hideMine: string | null = null;
    const board = scene.game?.board;
    for (let e of [...this.entries.values()]) {
      // It was made before the look had the piece's picture, and more have come since.
      if (e.parts.standIn && e.newer !== (this.copies.newer ?? 0)) e = this.reshape(e, (e.glow.material as THREE.MeshBasicMaterial).color);
      const done = now - e.t0 >= e.dur;
      if (!e.target && done) { this.drop(e); continue; }
      // Its piece is on the board in the state shown (shown at once, without a hand-over): the
      // preview is over; it neither stays nor flies back to a pile.
      if (e.kind === 'piece' && e.pieceId && board?.some(b => b.id === e.pieceId)) { this.drop(e); continue; }
      const valid = !e.target || this.targetPose(e, scene, az) !== null;
      e.group.visible = valid;
      e.glow.visible = valid && !!e.target;
      if (!valid) continue;
      const pose = this.pose(e, now, scene, az);
      // Fully faded: hidden altogether (its depth-only copy would still block what is behind).
      e.group.visible = pose.fade > 0.02;
      e.group.position.set(pose.x, pose.y, pose.z);
      e.group.rotation.set(0, pose.yaw, 0);
      const base = e.kind === 'piece' ? PIECE_OPACITY : MEEPLE_OPACITY;
      for (const m of e.mats) m.opacity = base * clamp01(pose.fade);
      if (e.origin === 'pile' && (e.target || !done)) hidePile = true;
      if (e.origin && e.origin !== 'pile' && (e.target || !done)) hideMine = e.origin.mineId;
      // The glow marks where the preview is (the target), on the table or the tile top.
      const t = e.target;
      const gm = e.glow.material as THREE.MeshBasicMaterial;
      gm.opacity = clamp01(pose.fade);
      if (t?.k === 'piece') {
        const { cells } = this.pieceCellsOf(t, scene.game);
        e.glow.position.set(cells[0]!.x, 0.4, cells[0]!.z);
        const second = e.glow.children[0]!;
        second.visible = cells.length > 1;
        if (cells[1]) second.position.set(cells[1].x - cells[0]!.x, 0, cells[1].z - cells[0]!.z);
      } else if (t?.k === 'meeple') {
        const tp = this.targetPose(e, scene, az);
        if (tp) e.glow.position.set(tp.x, tp.y - 0.1, tp.z);
      }
    }
    scene.hidePileTop = hidePile;
    scene.hideMineId = hideMine;
  }

  /** The pieces being tried at a space that is free, where they are drawn now (after `update`). */
  tried(scene: TableScene): Tried[] {
    return [...this.entries.values()].flatMap((e): Tried[] => {
      const t = e.target;
      if (t?.k !== 'piece' || !this.targetPose(e, scene)) return [];
      e.group.updateMatrix();
      return [{ type: t.pieceType, id: t.pieceType === 'mine' ? e.like.id : `tried-${e.playerId}`, q: t.q, r: t.r, rotation: t.rotation, at: e.group.matrix }];
    });
  }

  /** True while something here moves (a preview animating, or a route segment fading in and out). */
  animating(now: number): boolean {
    if (this.cantShown) return true;
    for (const e of this.entries.values()) if (now - e.t0 < e.dur) return true;
    return false;
  }

  /**
   * Pieces were placed (`placedIds`, still in the state shown before them): each preview of one of
   * them is removed at once, wherever it was (shown at another space or turned another way than the
   * placement, or already on its way back to the pile), and the pose it was drawn at is returned so
   * the real piece starts there. Call it before the new state is shown (poses are worked out on the
   * state the previews belong to). A piece without a preview is not in the map (it starts from its pile).
   */
  handOver(placedIds: readonly string[], now: number, scene: TableScene): Map<string, Pose> {
    const out = new Map<string, Pose>();
    if (placedIds.length === 0) return out;
    const placed = new Set(placedIds);
    for (const e of [...this.entries.values()]) {
      if (e.kind !== 'piece' || !e.pieceId || !placed.has(e.pieceId)) continue;
      const shown = !e.target || this.targetPose(e, scene) !== null;
      const pose = this.pose(e, now, scene);
      if (shown && pose.fade > 0.02 && !out.has(e.pieceId)) out.set(e.pieceId, pose);
      this.drop(e);
    }
    return out;
  }

  /** A meeple was placed: that player's meeple preview is removed at once (also while it was lifting away), so the real meeple takes its place. */
  consume(match: { kind: 'meeple'; playerId: number }): void {
    for (const e of [...this.entries.values()]) {
      if (e.playerId === match.playerId && e.kind === 'meeple') this.drop(e);
    }
  }

  /** What is shown, for checks: each preview, the piece it stands for, and where it is going when it is leaving. */
  inspect(): { playerId: number; kind: 'piece' | 'meeple'; pieceId: string | null; target: Preview | null; leaving: 'pile' | 'mine' | 'away' | null }[] {
    return [...this.entries.values()].map(e => ({
      playerId: e.playerId, kind: e.kind, pieceId: e.pieceId, target: e.target,
      leaving: e.target ? null : e.leaveTo && e.leaveTo.fade > 0 ? (e.origin === 'pile' ? 'pile' : e.origin ? 'mine' : 'away') : 'away',
    }));
  }

  /** Every preview, route and other player's route gone at once (the table handed to another screen). */
  clear(): void {
    for (const e of [...this.entries.values()]) this.drop(e);
    for (const [id, r] of [...this.seatRoutes]) this.dropSeatRoute(id, r);
    this.setRoute(null, '#ffffff');
    this.setTipLine(null);
  }

  dispose(): void {
    for (const e of [...this.entries.values()]) this.drop(e);
    for (const [id, r] of [...this.seatRoutes]) this.dropSeatRoute(id, r);
    drop(this.routeMade);
    this.tipMeshes[0]!.geometry.dispose();
    for (const m of this.tipMats) m.dispose();
    for (const m of [...Object.values(this.routeMats), ...Object.values(this.faintMats), ...Object.values(this.seatMats)]) m.dispose();
    this.hexGlowGeo.dispose();
    this.spotGlowGeo.dispose();
    this.root.clear();
  }
}

/** Pieces on the board of `next` that were not on the board of `prev` (placed in between). */
export function placedBetween(prev: GameState | null, next: GameState | null): string[] {
  if (!prev || !next) return [];
  const before = new Set(prev.board.map(b => b.id));
  return next.board.filter(b => !before.has(b.id)).map(b => b.id);
}

/** The belts already on the pieces of a planned route (a planned belt arches over them), for a rebuild key. */
function beltsUnder(game: GameState | null, segs: readonly { readonly pieceId: string }[]): string {
  if (!game || segs.length === 0) return '';
  const pieces = new Set(segs.map(s => s.pieceId));
  return game.belts.filter(b => pieces.has(b.pieceId)).map(b => b.id).join(',');
}

const shaded = (m: THREE.Mesh): THREE.Mesh => { m.castShadow = true; m.receiveShadow = true; return m; };
const dropEntry = (e: Entry): void => { for (const m of e.mats) m.dispose(); e.parts.dispose(); };
