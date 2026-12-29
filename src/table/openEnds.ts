// The barriers of the 3D themes: every belt end, input and output on the table that connects to
// nothing is closed off (themes/lib/connect.ts has the rule). What counts is what stands on the table
// now: a piece, belt, Control Module or Teleporter counts from the moment it has landed until it begins
// to leave, and a piece a player is only trying counts as if it lay there, for its neighbours as well.
// While a change is played, a barrier that is there before and after it stays, one that is there neither
// before nor after never shows in between, and any other comes or goes once.

import * as THREE from 'three';
import type { Belt, BoardPiece, GameState, PieceType, PlayerId } from '../engine/state';
import { teleportersOf, withTeleporter } from '../engine/rules/teleporters';
import { barrierAt, openEnds, pieceAcross, type OpenEnd } from '../themes/lib/connect';
import { kindOf } from '../themes/lib/pieceInfo';
import type { Leaving, SceneFx } from './animator';
import { TILE_TOP, piecePlacement } from './layout';

/** A piece a player is trying at a space, not placed yet, and where it is drawn now. */
export interface Tried { readonly type: PieceType; readonly id: string; readonly q: number; readonly r: number; readonly rotation: number; readonly at: THREE.Matrix4 }

const turned = (r: number | undefined): number => (((r ?? 0) % 6) + 6) % 6;
const BUFFERS = ['input', 'output'] as const;
const STANDS: ReadonlySet<string> = new Set();

/** Where a piece is drawn while it is on its way to where it belongs, or null when it is not there yet. */
export interface Standing {
  readonly board: readonly BoardPiece[];
  readonly belts: readonly Belt[];
  /** Pieces drawn elsewhere than they lie (still travelling, being tried): null, their barriers are not shown. */
  readonly moving: ReadonlyMap<string, THREE.Matrix4 | null>;
}

const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0);
const pose = (x: number, y: number, z: number, yaw: number): THREE.Matrix4 => new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromAxisAngle(_up, yaw), _one);

/**
 * What is standing on the table now. `settled`: pieces placed where they had just been tried; they
 * count all along, so nothing flashes while they come down. `gone`: what is leaving; it counts until it lifts off.
 */
export function standing(game: GameState, fx: SceneFx | null, settled: ReadonlySet<string> = STANDS, tried: readonly Tried[] = [], gone?: Leaving): Standing {
  const moving = new Map<string, THREE.Matrix4 | null>();
  let board: readonly BoardPiece[] = game.board, belts: readonly Belt[] = game.belts;
  if (fx?.active) {
    board = game.board.flatMap((p): BoardPiece[] => {
      const at = fx.piece(p.id);
      if (at !== null) {
        if (!settled.has(p.id)) return [];
        moving.set(p.id, at === 'hide' ? null : pose(at.x, at.y, at.z, at.yaw));
        return [p];
      }
      return [landed(p, fx, gone)];
    });
    belts = game.belts.filter(b => fx.belt(b.id) === null);
  }
  if (gone) {
    const back = gone.pieces.filter(g => still(g) && !g.at).map(g => g.piece).filter(p => !board.some(b => b.id === p.id));
    if (back.length > 0) board = [...board, ...back];
    // Belts that leave together (a turn's belts taken back) count as gone together, from the first that lifts off.
    const lying = gone.belts.every(still) ? gone.belts.flatMap(g => g.game.belts.filter(b => b.id === g.beltId)) : [];
    if (lying.length > 0) belts = [...belts, ...lying];
  }
  if (tried.length > 0) {
    board = [...board, ...tried.map((t): BoardPiece => ({ id: t.id, type: t.type, coord: { q: t.q, r: t.r }, rotation: t.rotation, claims: [], input: null, output: null }))];
    for (const t of tried) moving.set(t.id, t.at);
  }
  return { board, belts, moving };
}
/** Something leaving that has not set off yet. */
const still = (g: { readonly y: number; readonly s: number }): boolean => g.y === 0 && g.s === 1;

/**
 * A piece with only those Control Modules and Teleporters on it that have landed. A module about to leave
 * is still on it, and so is one that only moves to another spot on the same building.
 */
function landed(p: BoardPiece, fx: SceneFx, gone?: Leaving): BoardPiece {
  const out = teleportersLanded(p, fx, gone), here = p.claims.filter((_, i) => fx.claim(p.id, i) !== 'hide');
  const staying = (gone?.modules ?? []).filter(m => m.piece.id === p.id && (still(m) || m.to?.piece.id === p.id)).map(m => ({ ownerId: m.owner as PlayerId, controlModule: m.module }));
  return here.length === p.claims.length && staying.length === 0 ? out : { ...out, claims: [...here, ...staying] };
}
/**
 * The piece as its tile is drawn: with the Control Modules and Teleporters that have landed, so a building
 * takes its owner's color as the module comes down on it. While its only module is swapped for another
 * of the same player (an upgrade) it stays theirs.
 */
export function shownOn(p: BoardPiece, fx: SceneFx | null, gone?: Leaving): BoardPiece {
  if (!fx?.active) return p;
  const on = landed(p, fx, gone), owner = p.claims[0]?.ownerId;
  const swapped = on.claims.length === 0 && owner !== undefined && (gone?.modules ?? []).some(m => m.piece.id === p.id && m.owner === owner);
  return swapped ? { ...on, claims: p.claims } : on;
}
/** A piece with only those Teleporters on it that have landed (`gone`: and those about to leave). */
export function teleportersLanded(p: BoardPiece, fx: SceneFx | null, gone?: Leaving): BoardPiece {
  let out = p;
  if (!fx?.active) return out;
  for (const b of BUFFERS) for (const { slot } of teleportersOf(p[b])) {
    const k = fx.teleporter(p.id, b, slot);
    if (k !== null && k < 0.5) out = { ...out, [b]: withTeleporter(out[b]!, slot, null) };
  }
  for (const t of gone?.teleporters ?? []) if (t.piece.id === p.id && still(t) && out[t.buffer]) out = { ...out, [t.buffer]: withTeleporter(out[t.buffer]!, t.slot, t.owner as PlayerId) };
  return out;
}

/** What a layout's open ends depend on. */
const signature = (s: Standing): string => s.board.map(p => `${p.id}/${p.type}/${p.coord.q},${p.coord.r}/${turned(p.rotation)}/${p.claims.map(c => c.ownerId).join('')}/${BUFFERS.map(b => teleportersOf(p[b]).map(t => t.slot).join('')).join('.')}`).join('|')
  + `#${s.belts.map(b => `${b.pieceId}/${b.fromPoint}/${b.toPoint}/${b.ownerId}`).join('|')}`;

const keyOf = (e: OpenEnd): string => `${e.pieceId}:${e.pos}`;
type Ends = ReadonlyMap<string, OpenEnd>;
const byKey = (ends: readonly OpenEnd[]): Ends => new Map(ends.map(e => [keyOf(e), e]));

/** The change being played: what is closed off before and after it, and the ends that have changed already. */
interface Change { readonly of: object; key: string; before: Ends; after: Ends; readonly done: Set<string> }

/** Less than the height of a barrier (mm), so that one on the other makes a wall. */
const WALL_STEP = 2;
/** How far above the first the other barriers of a wall stand that reaches up to `height`. */
export function wallTo(height: number): number[] {
  const n = Math.max(0, Math.ceil(height / WALL_STEP - 1e-6));
  return Array.from({ length: n }, (_, i) => (height * (i + 1)) / n);
}

/** Where the barriers stand now; the rule is asked again only when something changed that it looks at. */
export class Barriers {
  private tried: readonly Tried[] = [];
  /** Pieces placed where they had just been tried (standing()). */
  settled: ReadonlySet<string> = STANDS;
  private key = '';
  private ends: readonly OpenEnd[] = [];
  private change: Change | null = null;
  /** What was closed off last, for checks. */
  shown: readonly OpenEnd[] = [];
  /** How often the rule was asked, for checks. */
  asked = 0;

  /** What players are trying now. True: something about it changed. */
  trying(tried: readonly Tried[]): boolean {
    const was = this.tried;
    if (tried.length === was.length && tried.every((t, i) => { const w = was[i]!; return t.id === w.id && t.type === w.type && t.q === w.q && t.r === w.r && t.rotation === w.rotation && t.at.equals(w.at); })) return false;
    this.tried = tried.map(t => ({ ...t, at: t.at.clone() }));
    return true;
  }

  /**
   * What is closed off now, with what is only passing left out: things land and leave one after another,
   * and an end that is the same before and after the whole change does not follow them.
   */
  private steady(game: GameState, fx: SceneFx | null): readonly OpenEnd[] {
    const of = fx?.active ? fx.transition : null;
    if (!of) { this.change = null; return this.ends; }
    const from = of.from ? standing(of.from, null, STANDS, this.tried) : null, to = standing(game, null, STANDS, this.tried), key = `${from ? signature(from) : ''}##${signature(to)}`;
    if (this.change?.of !== of) this.change = { of, key: '', before: new Map(), after: new Map(), done: new Set() };
    const c = this.change;
    if (c.key !== key) { c.key = key; c.before = byKey(from ? openEnds(from) : []); c.after = byKey(openEnds(to)); }
    const now = byKey(this.ends);
    return [...new Map([...c.before, ...c.after])].filter(([k]) => {
      if (now.has(k) === c.after.has(k)) c.done.add(k);
      return (c.done.has(k) ? c.after : c.before).has(k);
    }).map(([, e]) => e);
  }

  /** `lift`: how high a piece that drops in is above its place. */
  at(game: GameState | null, fx: SceneFx | null, lift: (id: string) => number): THREE.Matrix4[] {
    if (!game) return [];
    const s = standing(game, fx, this.settled, this.tried, fx?.active ? fx.leaving?.() : undefined), key = signature(s);
    if (key !== this.key) { this.key = key; this.ends = openEnds(s); this.asked++; }
    this.shown = this.steady(game, fx);
    const pieces = new Map(s.board.map(p => [p.id, p])), places = new Map<string, THREE.Matrix4 | null>(), out: THREE.Matrix4[] = [];
    for (const e of this.shown) {
      const piece = pieces.get(e.pieceId);
      if (!piece) continue;
      let on = places.get(e.pieceId);
      if (on === undefined) {
        const pl = piecePlacement(piece), moved = s.moving.get(e.pieceId);
        on = moved === undefined ? pose(pl.x, lift(e.pieceId), pl.z, pl.yaw) : moved;
        places.set(e.pieceId, on);
      }
      const b = on && barrierAt(kindOf(piece), e.pos);
      if (!b) continue;
      const m = pose(b.x, TILE_TOP, b.z, b.yaw).premultiply(on!);
      // A piece being tried hovers above its space and would hide what faces it from behind: those barriers reach up to it, as a wall of several.
      const facing = s.moving.size > 0 && !s.moving.has(e.pieceId) ? pieceAcross(piece, e.pos, s.board) : null, over = facing && s.moving.get(facing.id);
      out.push(m);
      for (const up of over ? wallTo(over.elements[13]!) : []) out.push(new THREE.Matrix4().makeTranslation(0, up, 0).multiply(m));
    }
    return out;
  }
}

/** The pieces on `next` that lie exactly where one like them was being tried. */
export function settledAt(next: GameState, placed: readonly string[], tried: readonly Tried[]): ReadonlySet<string> {
  return new Set(next.board.filter(p => placed.includes(p.id) && tried.some(t => t.type === p.type && t.q === p.coord.q && t.r === p.coord.r && turned(t.rotation) === turned(p.rotation))).map(p => p.id));
}
