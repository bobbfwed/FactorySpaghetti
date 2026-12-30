// Turns a GameState into things on the table: where every piece, module, belt, pile and die is now,
// transitions included. What each looks like is the business of the look (look.ts) of the chosen
// theme; without one this is the printed set (printedLook.ts). Rebuilding is cheap (a few hundred
// matrices), so each update writes everything afresh from the state.

import * as THREE from 'three';
import type { BoardPiece, GameState, PieceType, PlayerId } from '../engine/state';
import type { ModelLib, ModelPart } from './models';
import { moduleBelowFloor } from '../engine/rules/modules';
import { teleportersOf } from '../engine/rules/teleporters';
import type { Leaving, SceneFx } from './animator';
import { InstancedPart } from './instancedPart';
import {
  CARD, DIE_SIZE, HEX_RADIUS, PENDING_MINE_LIFT, REVEAL_LIFT, TILE_TOP,
  axialToWorld, boardBounds, minePileAt, pieceCells, piecePlacement, pileTopY, revealedStack, sideLayout,
  stackHeight, type Bounds, type SideLayout,
} from './layout';
import type { Look, Owner } from './look';
import type { ModuleAt } from './places';
import { Barriers, shownOn, type Tried } from './openEnds';
import { freshView, shownGame, sideAnchor } from './framing';
import { pileLiftScale } from './pileFade';
import { PrintedLook } from './printedLook';
import { cardBackTexture, cardFaceTexture, diceAtlas, diceCell } from './textures';

export { InstancedPart } from './instancedPart';
export { MATERIALS } from './printedLook';
export { beltShape, bendBeltItems, bendBelts, type BeltItem, type BeltShape } from './beltModel';

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
/** How long the drawn piece takes to flip face-up and rise off its pile. */
const FLIP_MS = 520;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

function mat4(x: number, y: number, z: number, yaw: number, s = 1): THREE.Matrix4 {
  _q.setFromAxisAngle(Y_AXIS, yaw);
  return _m.compose(_p.set(x, y, z), _q, _s.set(s, s, s));
}

const _qr = new THREE.Quaternion();
const _pivot = new THREE.Matrix4();
const _grow = new THREE.Matrix4();
/** A tile turned by `yaw`, then by `roll` about its own X axis through its middle (Math.PI: face down, still lying on y). */
function rolled(x: number, y: number, z: number, yaw: number, roll: number): THREE.Matrix4 {
  _q.setFromAxisAngle(Y_AXIS, yaw).multiply(_qr.setFromAxisAngle(X_AXIS, roll));
  _m.compose(_p.set(x, y + TILE_TOP / 2, z), _q, _s.set(1, 1, 1));
  return _m.multiply(_pivot.makeTranslation(0, -TILE_TOP / 2, 0));
}

/** A Control Module `t` (0-1) of the way from one place to another. */
function between(a: ModuleAt, b: ModuleAt, t: number): ModuleAt {
  const mix = (p: number, q: number): number => p + (q - p) * t;
  const turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z), s: mix(a.s, b.s), yaw: a.yaw + turn * t, tilt: mix(a.tilt, b.tilt), seat: t < 0.5 ? a.seat : b.seat };
}

const DROP_MS = 320;
const DROP_HEIGHT = 22;

export class TableScene {
  readonly root = new THREE.Group();
  side: SideLayout = sideLayout(boardBounds([]), 1);
  game: GameState | null = null;

  /** The printed set: always there (a theme draws the parts it has none of with it). */
  readonly printed: PrintedLook;
  private current: Look;
  private readonly shadowCasters: InstancedPart;
  private readonly deck: { box: THREE.Mesh; top: THREE.Mesh };
  private readonly discard: { box: THREE.Mesh; top: THREE.Mesh };
  private readonly deckBack: THREE.Texture;
  private discardCard: string | null | undefined = undefined;
  private readonly dice: THREE.Mesh[] = [];
  private readonly diceGeos = new Map<number, THREE.BoxGeometry>();
  private readonly diceMaterial: THREE.MeshStandardMaterial;
  private readonly appear = new Map<string, number>();
  private readonly known = new Set<string>();
  /** Which pile's piece is drawn face-up ("index:pieceId", '' for none), and when it began to flip. */
  private revealKey = '';
  private revealAt: number | null = null;
  private colors: THREE.Color[] = [];
  private colorKey = '';
  private readonly textures: THREE.Texture[] = [];

  /** Where a 3D theme closes off what connects to nothing. */
  private readonly ends = new Barriers();

  /** A transition being played (N8): asked while drawing where things are in between two states. */
  fx: SceneFx | null = null;
  /**
   * `farLib`: the same models with lighter geometry, used when zoomed out (see models.ts farDetail).
   * `printed`: the printed set of another scene that takes turns with this one (`claim`).
   */
  constructor(lib: ModelLib, farLib: ModelLib = lib, printed?: PrintedLook) {
    this.printed = printed ?? new PrintedLook(lib, farLib);
    this.current = this.printed;
    this.root.add(this.printed.root);

    // Invisible prisms under the board tiles: they cast the board's shadow cheaply (the detailed
    // tiles only receive shadows, which keeps the shadow pass small).
    const caster = new THREE.CylinderGeometry(HEX_RADIUS - 1, HEX_RADIUS - 1, TILE_TOP, 6);
    caster.translate(0, TILE_TOP / 2, 0);
    this.shadowCasters = new InstancedPart(this.root, caster, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), { cast: true }, 64);

    this.deckBack = cardBackTexture();
    this.textures.push(this.deckBack);
    this.deck = this.cardPile(this.deckBack);
    this.discard = this.cardPile(null);
    const datlas = diceAtlas();
    this.textures.push(datlas);
    this.diceMaterial = new THREE.MeshStandardMaterial({ map: datlas, roughness: 0.45 });
  }

  private cardPile(top: THREE.Texture | null): { box: THREE.Mesh; top: THREE.Mesh } {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xe9e2cf, roughness: 0.9 }));
    box.castShadow = true;
    box.receiveShadow = true;
    const plane = new THREE.PlaneGeometry(CARD.w, CARD.d);
    plane.rotateX(-Math.PI / 2);
    const face = new THREE.Mesh(plane, new THREE.MeshStandardMaterial({ map: top, roughness: 0.6 }));
    face.receiveShadow = true;
    this.root.add(box, face);
    return { box, top: face };
  }

  /** How the pieces look now (the theme). */
  get look(): Look { return this.current; }

  /** Draw with another look from the next rebuild on; the one before is taken off the table (its owner disposes it). */
  setLook(look: Look): void {
    if (look === this.current) return;
    if (this.current !== this.printed) this.root.remove(this.current.root);
    this.printed.rest();
    this.current = look;
    if (look !== this.printed) this.root.add(look.root);
    const back = this.deck.top.material as THREE.MeshStandardMaterial;
    back.map = look.cardBack ?? this.deckBack;
    back.needsUpdate = true;
  }

  /** Two scenes that draw with one look and one printed set in turn (studio.ts): they are on this one's table now. Rebuild afterwards. */
  claim(): void {
    this.root.add(this.printed.root);
    if (this.current !== this.printed) this.root.add(this.current.root);
  }

  /** Switch between full and light geometry. Returns true when something changed (rebuild then). */
  setFar(far: boolean): boolean { return this.current.setFar(far); }

  setColors(colors: readonly string[]): void {
    this.colors = colors.map(c => new THREE.Color(c));
    this.colorKey = this.colors.map(c => c.getHexString()).join(',');
  }

  colorOf(id: PlayerId | number): THREE.Color {
    return this.colors[id] ?? new THREE.Color(0x888888);
  }

  private owner(id: number): Owner { return { id, color: this.colorOf(id) }; }

  /** `keepLayout`: the piles keep their places even for another game (the start menu's board being cleared). */
  setGame(game: GameState | null, now: number, keepLayout = false): void {
    const prevKnown = this.known.size > 0;
    if (game) {
      for (const p of game.board) {
        if (!this.known.has(p.id)) {
          this.known.add(p.id);
          if (prevKnown) this.appear.set(p.id, now);
        }
      }
    } else {
      this.known.clear();
      this.appear.clear();
    }
    // Another game or a jump back (framing.ts freshView): the piles are laid out afresh round it.
    // A Sink Hole leaves them where they are (the board is one piece smaller, inside their area).
    if (!keepLayout && (!game || !this.game || freshView(shownGame(this.game), game))) this.anchor = null;
    this.game = game;
    this.updateSide();
    this.updateReveal(now, prevKnown && !!game);
  }

  /** Narrow screens put the card piles in front of the board instead of beside it. */
  portrait = false;
  /** The board area the piles are laid out around (framing.ts sideAnchor): only grows, in steps. */
  anchor: Bounds | null = null;

  updateSide(): void {
    const board = boardBounds(this.game?.board ?? []);
    this.anchor = this.game ? sideAnchor(this.anchor, board) : null;
    this.side = sideLayout(this.anchor ?? board, this.game?.mineCount ?? 1, this.portrait, this.game?.players.length ?? 4);
  }

  /** True while pieces are still settling. */
  get animating(): boolean { return this.appear.size > 0 || (!!this.fx?.active && !this.fx.still) || this.revealAt !== null; }

  /** Pieces an animated transition places itself: no plain drop-in for them. */
  clearAppear(ids: Iterable<string>): void {
    for (const id of ids) this.appear.delete(id);
  }

  private drop(id: string, now: number): number {
    const t0 = this.appear.get(id);
    if (t0 === undefined) return 0;
    const t = (now - t0) / DROP_MS;
    if (t >= 1) { this.appear.delete(id); return 0; }
    const k = 1 - Math.pow(1 - Math.max(0, t), 3);
    return DROP_HEIGHT * (1 - k);
  }

  /** Lay the state out in a look that is being got ready, without showing it: it then knows which shapes it needs. */
  layOut(look: Look, now: number, az: number): void {
    const shown = this.current;
    this.current = look;
    try { this.rebuild(now, az); } finally { this.current = shown; this.rebuild(now, az); }
  }

  /** Rewrite every instance buffer from the current state. `az` turns modules and meeples to face the viewer. */
  rebuild(now: number, az: number): void {
    const game = this.game;
    const look = this.current;
    look.begin({ game, az, colorOf: id => this.colorOf(id), colorKey: this.colorKey });
    this.shadowCasters.begin();

    // Pieces, belts, Teleporters and Control Modules no longer in the state, still leaving the table.
    const gone = this.fx?.leaving?.();
    if (game) {
      for (const piece of game.board) this.addPiece(piece, now, az, gone);
      this.addMeeples(game, az);
    }
    // Material that exists only in between two states (travelling, being used up).
    for (const e of this.fx?.extras() ?? []) {
      if (e.s > 0.01) look.material(e.material, mat4(e.x, e.y, e.z, e.yaw, e.s));
      if (e.under && e.under > 0.5) look.buried?.(e.material, mat4(e.x, TILE_TOP, e.z, az, Math.min(1, e.under * 2 - 1)));
    }
    if (gone) this.addLeaving(gone, az);
    // Piles (the drawn piece above its pile is one of the tile instances).
    this.buildStacks(game, now);
    this.shadowCasters.end();
    this.buildCards(game);
    this.buildDice(game);
    this.addBelts(game, gone?.belts ?? []);
    look.end();
    this.placeBarriers(now);
  }

  /** The pieces players are trying now (previews, the ghost). True: something changed, so `placeBarriers` or a rebuild is due. */
  setTried(tried: readonly Tried[]): boolean { return this.ends.trying(tried); }
  /** Pieces just placed exactly where they had been tried: they count as standing there from now on, whatever moves. */
  settle(ids: ReadonlySet<string>): void { this.ends.settled = ids; }
  /** Put the barriers where they belong now. Cheap: nothing else is laid out again. */
  placeBarriers(now: number): void {
    const look = this.current;
    look.barriers?.(this.ends.at(this.game, this.fx, id => this.drop(id, now)));
  }

  private addPiece(piece: BoardPiece, now: number, az: number, gone?: Leaving): void {
    const fx = this.fx, look = this.current, places = look.places;
    const pose = fx ? fx.piece(piece.id) : null;
    if (pose === 'hide') return;
    if (pose) {
      // Travelling from its stack: only the tile itself (what sits on it shows once it lands).
      look.tile(piece, pose.roll ? this.rolledTile(pose.x, pose.y, pose.z, pose.yaw, pose.roll) : mat4(pose.x, pose.y, pose.z, pose.yaw), null);
      return;
    }
    const pl = piecePlacement(piece);
    const y = this.drop(piece.id, now);
    if (!look.castsShadow) for (const cell of pieceCells(piece)) {
      const c = axialToWorld(cell);
      this.shadowCasters.push(mat4(c.x, y, c.z, 0));
    }
    look.tile(piece, mat4(pl.x, y, pl.z, pl.yaw), shownOn(piece, fx, gone));
    // Control Modules, turned to face the viewer, where no belt covers them (modulePlace.ts).
    piece.claims.forEach((claim, i) => {
      const a = fx ? fx.claim(piece.id, i) : null;
      if (a === 'hide') return;
      let at = places.module(this.game, piece, i, az);
      // Sliding from where it lay before (a belt laid or taken away).
      if (a?.from) at = between(places.module(a.from.game, a.from.piece, a.from.index, az), at, a.from.t);
      // A module below the number of Mines in play can never be rolled: greyed out.
      look.module({ ...at, y: at.y + y + (a ? a.y : 0), s: at.s * (a ? a.s : 1) }, claim.controlModule, this.owner(claim.ownerId), moduleBelowFloor(claim.controlModule, this.game?.mineCount ?? 1));
    });
    // Material in buffers, turned with the tile.
    for (const which of ['input', 'output'] as const) {
      const buf = which === 'input' ? piece.input : piece.output;
      if (!buf) continue;
      buf.slots.forEach((m, i) => {
        if (!m) return;
        const k = fx ? fx.slot(piece.id, which, i) : null;
        if (k !== null && k <= 0) return;
        const p = places.material(piece, which, i);
        look.material(m, mat4(p.x, p.y + y, p.z, pl.yaw, p.s * (k ?? 1)));
      });
      // Each teleporter at its own input (#55), or at the output.
      for (const { slot, owner } of teleportersOf(buf)) {
        const k = fx ? fx.teleporter(piece.id, which, slot) : null;
        if (k !== null && k <= 0) continue;
        const t = places.teleporter(piece, which, slot);
        look.teleporter({ ...t, y: t.y + y }, k ?? 1, this.owner(owner), which);
      }
    }
  }

  /** Draw what is leaving the table (animator.ts Leaving): lifted and shrinking about its own middle. */
  private addLeaving(gone: Leaving, az: number): void {
    const look = this.current, places = look.places;
    for (const g of gone.pieces) {
      const pl = g.at ?? piecePlacement(g.piece);
      const y = g.at ? g.at.y : g.y;
      look.tile(g.piece, mat4(pl.x, y, pl.z, pl.yaw, Math.max(0.001, g.s)), null);
    }
    for (const t of gone.teleporters) {
      const tp = places.teleporter(t.piece, t.buffer, t.slot);
      look.teleporter({ ...tp, y: tp.y + t.y }, t.s, this.owner(t.owner), t.buffer);
    }
    for (const m of gone.meeples) {
      const at = places.meeple(m.piece, m.slot);
      look.meeple(mat4(at.x, at.y + m.y, at.z, az, m.s), this.owner(m.player));
    }
    for (const md of gone.modules) {
      let at = places.module(md.game, md.piece, md.index, az, md.of);
      if (md.to) at = between(at, places.module(this.game, md.to.piece, md.to.index, az, md.to.of), md.to.t);
      look.module({ ...at, y: at.y + md.y, s: at.s * md.s }, md.module, this.owner(md.owner), moduleBelowFloor(md.module, this.game?.mineCount ?? 1));
    }
  }

  private addMeeples(game: GameState, az: number): void {
    const used = new Map<string, number>();
    for (const pl of game.players) {
      if (!pl.meepleOnPieceId) continue;
      const piece = game.board.find(p => p.id === pl.meepleOnPieceId);
      if (!piece) continue;
      const key = `${piece.id}:${pl.meepleSlotIndex ?? -1}`;
      const k = used.get(key) ?? 0;
      used.set(key, k + 1);
      const p = this.current.places.meeple(piece, pl.meepleSlotIndex);
      const a = this.fx ? this.fx.meeple(pl.id) : null;
      if (a === 'hide') continue;
      this.current.meeple(a ? mat4(a.x, a.y, a.z, az) : mat4(p.x + 9 * k, p.y, p.z, az), this.owner(pl.id));
    }
  }

  /** The pile whose top piece is drawn face-up (see revealedStack), or null. */
  revealed(): { index: number; type: PieceType; id: string; n: number } | null {
    const game = this.game;
    const i = game ? revealedStack(game) : null;
    if (!game || i === null) return null;
    const top = game.stacks[i].pieces[0];
    if (!top || top.type === 'mine') return null;
    return { index: i, type: top.type, id: top.id, n: game.stacks[i].pieces.length };
  }

  /** Set by the table while a preview shows the drawn piece (or the waiting mine) elsewhere. */
  hidePileTop = false;
  hideMineId: string | null = null;

  private updateReveal(now: number, animate: boolean): void {
    const r = this.revealed();
    const key = r ? `${r.index}:${r.id}` : '';
    if (key === this.revealKey) return;
    this.revealKey = key;
    this.revealAt = r && animate ? now : null;
  }

  /** The drawn piece flipping face-up and rising off its pile: 0 face-down on the pile, 1 lifted. */
  private flip(now: number): number {
    if (this.revealAt === null) return 1;
    const t = (now - this.revealAt) / FLIP_MS;
    if (t >= 1) { this.revealAt = null; return 1; }
    return Math.max(0, t);
  }

  /** Where the drawn piece is drawn now (centre height, flip angle about X), or null. */
  revealedPoseNow(now: number): { x: number; y: number; z: number; angle: number } | null {
    const r = this.revealed();
    if (!r) return null;
    const at = this.side.stacks[r.index]!;
    const p = this.flip(now);
    const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    const base = stackHeight(r.n - 1);
    return { x: at.x, y: base + TILE_TOP / 2 + REVEAL_LIFT * e + 10 * Math.sin(Math.PI * e), z: at.z, angle: Math.PI * (1 - e) };
  }

  /**
   * How far the piles beside the board (draw stacks with the Mines lying on them, the Leverage deck,
   * the discard pile, the dice) have gone: 0 in their places, 1 gone. In between they lift and
   * shrink away, each about its own place (or, going back towards 0, grow in there).
   */
  sideOut = 0;

  /** The lift and size of the piles now (see sideOut). */
  private sideK(): { s: number; lift: number } {
    return pileLiftScale(this.sideOut);
  }

  /** Matrix `m` of something on the pile standing at `at`, lifted and shrunk about the pile's place (sideOut). */
  private sideMat(m: THREE.Matrix4, at: { x: number; z: number }): THREE.Matrix4 {
    if (this.sideOut <= 0) return m;
    const { s, lift } = this.sideK();
    return new THREE.Matrix4().makeTranslation(at.x, lift, at.z)
      .multiply(new THREE.Matrix4().makeScale(s, s, s))
      .multiply(new THREE.Matrix4().makeTranslation(-at.x, 0, -at.z))
      .multiply(m);
  }

  private buildStacks(game: GameState | null, now: number): void {
    const look = this.current;
    if (game) {
      const rev = this.revealed();
      game.stacks.forEach((stack, i) => {
        const at = this.side.stacks[i]!;
        // The drawn piece is not part of the face-down pile any more; tiles a transition has still
        // to lift off (the setup) are.
        const n = stack.pieces.length - (rev?.index === i ? 1 : 0) + (this.fx?.stackExtra?.(i) ?? 0);
        for (let k = 0; k < n - 1; k++) look.layer(this.sideMat(mat4(at.x, k * TILE_TOP, at.z, 0), at), k);
        if (n > 0) {
          // Flipped about X: occupies (n-1)*3 .. n*3 with its back face up.
          _q.setFromAxisAngle(X_AXIS, Math.PI);
          look.back(this.sideMat(_m.compose(_p.set(at.x, n * TILE_TOP, at.z), _q, _s.set(1, 1, 1)), at));
        }
      });
      // The drawn piece: face-up, held a little above its pile (flipping over as it is drawn).
      // Taken back (#69): it lands there face up, without flipping over again.
      const returning = !!rev && !!this.fx?.returning?.(rev.id);
      if (returning) this.revealAt = null;
      const pose = rev && !this.hidePileTop && !returning ? this.revealedPoseNow(now) : null;
      if (rev && pose) {
        look.tile(rev, this.sideMat(this.rolledTile(pose.x, pose.y - TILE_TOP / 2, pose.z, 0, pose.angle), pose), null);
        if (this.sideOut <= 0 && !look.castsShadow) this.shadowCasters.push(mat4(pose.x, pose.y - TILE_TOP / 2, pose.z, 0));
      }
      // Mines 2 and 3 lie centred on the stacks they lock; a mine that has dropped but is not
      // placed yet hovers there too, slightly raised.
      const lying = [
        ...game.unplacedMines.map(m => ({ id: m.id, lift: 0 })),
        ...game.pendingMineIds.map(id => ({ id, lift: PENDING_MINE_LIFT })),
      ];
      for (const m of lying) {
        if (m.id === this.hideMineId || this.fx?.returning?.(m.id)) continue;
        const at = minePileAt(this.side, game, m.id);
        const { s, lift } = this.sideOut > 0 ? this.sideK() : { s: 1, lift: 0 };
        look.tile({ type: 'mine', id: m.id }, mat4(at.x, (at.y + m.lift) * s + lift, at.z, 0, s), null);
      }
    }
  }

  /** Height of the top of pile i, including a mine lying on it or the drawn piece above it (for picking and glow). */
  stackTopY(i: number): number {
    return this.game ? pileTopY(this.game, i) : 0;
  }

  deckHeight(which: 'deck' | 'discard'): number {
    const n = which === 'deck' ? (this.game?.cardDeck.length ?? 0) : (this.game?.cardDiscard.length ?? 0);
    return Math.max(0.4, n * CARD.thickness);
  }

  private buildCards(game: GameState | null): void {
    const { s, lift } = this.sideOut > 0 ? this.sideK() : { s: 1, lift: 0 };
    const place = (pile: { box: THREE.Mesh; top: THREE.Mesh }, at: { x: number; z: number }, h: number, show: boolean): void => {
      pile.box.visible = show;
      pile.top.visible = true;
      pile.box.scale.set(CARD.w * s, h * s, CARD.d * s);
      pile.box.position.set(at.x, (h / 2) * s + lift, at.z);
      pile.top.scale.setScalar(s);
      pile.top.position.set(at.x, (h + 0.02) * s + lift, at.z);
    };
    place(this.deck, this.side.deck, this.deckHeight('deck'), (game?.cardDeck.length ?? 0) > 0);
    const top = game && game.cardDiscard.length > 0 ? game.cardDiscard[game.cardDiscard.length - 1]! : null;
    if (top !== this.discardCard) {
      this.discardCard = top;
      const mat = this.discard.top.material as THREE.MeshStandardMaterial;
      mat.map?.dispose();
      mat.map = cardFaceTexture(top);
      mat.needsUpdate = true;
    }
    place(this.discard, this.side.discard, this.deckHeight('discard'), top !== null);
    this.deck.top.visible = (game?.cardDeck.length ?? 0) > 0;
  }

  private dieGeometry(v: number): THREE.BoxGeometry {
    let g = this.diceGeos.get(v);
    if (g) return g;
    g = new THREE.BoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE);
    // Face order px, nx, py, ny, pz, nz; py shows the value.
    const rest = [1, 2, 3, 4, 5, 6].filter(x => x !== v && x !== 7 - v);
    const a = rest[0]!, b = rest.find(x => x !== a && x !== 7 - a)!;
    const faces = [a, 7 - a, v, 7 - v, b, 7 - b];
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let f = 0; f < 6; f++) {
      const [u0, v0, u1, v1] = diceCell(faces[f]!);
      for (let k = 0; k < 4; k++) {
        const i = f * 4 + k;
        uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
      }
    }
    uv.needsUpdate = true;
    this.diceGeos.set(v, g);
    return g;
  }

  private buildDice(game: GameState | null): void {
    const n = game ? game.mineCount : 0;
    while (this.dice.length < n) {
      const d = new THREE.Mesh(this.dieGeometry(1), this.diceMaterial);
      d.castShadow = true;
      d.receiveShadow = true;
      this.root.add(d);
      this.dice.push(d);
    }
    // The introduction's pictures draw the dice larger and only once rolled (SideLayout); the game: 1, always.
    const sc = this.side.diceScale ?? 1;
    const shown = !this.side.diceRolledOnly || !!game?.lastRoll;
    this.dice.forEach((d, i) => {
      d.visible = i < n && shown;
      if (!d.visible) return;
      const value = Math.min(6, Math.max(1, game?.lastRoll?.[i] ?? 1));
      d.geometry = this.dieGeometry(value);
      const at = this.side.dice[i] ?? { x: 0, z: 0 };
      const rest = { x: at.x, z: at.z, yaw: 0.35 + i * 0.6 };
      const pose = this.fx ? this.fx.die(i, rest) : null;
      const own = (): void => { d.updateMatrix(); if (this.current.die(value, d.matrix)) d.visible = false; };
      if (pose) {
        d.position.set(pose.x, pose.y, pose.z);
        d.rotation.set(pose.rx, pose.ry, pose.rz);
        d.scale.setScalar(pose.s * sc);
        own();
        return;
      }
      const { s, lift } = this.sideOut > 0 ? this.sideK() : { s: 1, lift: 0 };
      d.position.set(at.x, (DIE_SIZE * sc * s) / 2 + lift, at.z);
      d.rotation.set(0, rest.yaw, 0);
      d.scale.setScalar(sc * s);
      own();
    });
  }

  private addBelts(game: GameState | null, gone: Leaving['belts']): void {
    // During a transition, belts not laid yet are left out and belts dropping in are drawn alone.
    const fx = this.fx;
    const dropping = new Map<string, number>();
    const all = game?.belts ?? [];
    const laid = fx?.active ? all.filter(b => {
      const a = fx.belt(b.id);
      if (a === null) return true;
      if (a !== 'hide') dropping.set(b.id, a);
      return false;
    }) : all;
    this.current.belts(laid, dropping, gone);
  }

  /** A tile turned over by `roll` about its length. A tall building grows out of it only as it comes face up. */
  private rolledTile(x: number, y: number, z: number, yaw: number, roll: number): THREE.Matrix4 {
    const m = rolled(x, y, z, yaw, roll);
    if (!this.current.tall || Math.abs(roll) < 1e-3) return m;
    return m.multiply(_grow.makeScale(1, Math.max(0.02, Math.min(1, (Math.cos(roll) + 0.3) / 1.3)), 1));
  }

  /** Portals, or things of a 3D theme, that move by themselves now. */
  get movingCount(): number { return this.current.moving; }
  /** Set the time the portals and other moving things show (seconds); a fixed value gives a still frame. */
  setPortalTime(t: number): void { this.current.setTime(t); }

  /** `shared`: the look and the printed set are another scene's (`claim`): it lets them go. */
  dispose(shared = false): void {
    if (!shared) {
      if (this.current !== this.printed) this.current.dispose();
      this.printed.dispose();
    }
    this.shadowCasters.mesh.geometry.dispose();
    this.shadowCasters.material.dispose();
    this.shadowCasters.dispose();
    for (const pile of [this.deck, this.discard]) for (const m of [pile.box, pile.top]) {
      const mat = m.material as THREE.MeshStandardMaterial;
      if (pile === this.discard) mat.map?.dispose();
      m.geometry.dispose();
      mat.dispose();
    }
    this.diceMaterial.dispose();
    for (const t of this.textures) t.dispose();
    for (const g of this.diceGeos.values()) g.dispose();
    this.root.clear();
  }
}

export type { ModelPart };
