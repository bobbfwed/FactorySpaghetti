// The barriers of the 3D themes: every belt end, input and output on the table that connects to
// nothing is closed off (themes/lib/connect.ts has the rule). What counts is what stands on the table
// now: a piece, belt, Control Module or Teleporter counts from the moment it has landed until it begins
// to leave, and a piece a player is only trying counts as if it lay there, for its neighbours as well.

import * as THREE from 'three';
import type { Belt, BoardPiece, GameState, PieceType, PlayerId } from '../engine/state';
import { teleportersOf, withTeleporter } from '../engine/rules/teleporters';
import { barrierAt, openEnds, type OpenEnd } from '../themes/lib/connect';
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
    const lying = gone.belts.filter(still).flatMap(g => g.game.belts.filter(b => b.id === g.beltId));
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

/** A piece with only those Control Modules and Teleporters on it that have landed. */
function landed(p: BoardPiece, fx: SceneFx, gone?: Leaving): BoardPiece {
  const out = teleportersLanded(p, fx, gone);
  return p.claims.some((_, i) => fx.claim(p.id, i) === 'hide') ? { ...out, claims: p.claims.filter((_, i) => fx.claim(p.id, i) !== 'hide') } : out;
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

/** Where the barriers stand now; the rule is asked again only when something changed that it looks at. */
export class Barriers {
  private tried: readonly Tried[] = [];
  /** Pieces placed where they had just been tried (standing()). */
  settled: ReadonlySet<string> = STANDS;
  private key = '';
  private ends: readonly OpenEnd[] = [];
  /** How often the rule was asked, for checks. */
  asked = 0;

  /** What players are trying now. True: something about it changed. */
  trying(tried: readonly Tried[]): boolean {
    const was = this.tried;
    if (tried.length === was.length && tried.every((t, i) => { const w = was[i]!; return t.id === w.id && t.type === w.type && t.q === w.q && t.r === w.r && t.rotation === w.rotation && t.at.equals(w.at); })) return false;
    this.tried = tried.map(t => ({ ...t, at: t.at.clone() }));
    return true;
  }

  /** `lift`: how high a piece that drops in is above its place. */
  at(game: GameState | null, fx: SceneFx | null, lift: (id: string) => number): THREE.Matrix4[] {
    if (!game) return [];
    const s = standing(game, fx, this.settled, this.tried, fx?.active ? fx.leaving?.() : undefined), key = signature(s);
    if (key !== this.key) { this.key = key; this.ends = openEnds(s); this.asked++; }
    const pieces = new Map(s.board.map(p => [p.id, p])), places = new Map<string, THREE.Matrix4 | null>(), out: THREE.Matrix4[] = [];
    for (const e of this.ends) {
      const piece = pieces.get(e.pieceId)!;
      let on = places.get(e.pieceId);
      if (on === undefined) {
        const pl = piecePlacement(piece), moved = s.moving.get(e.pieceId);
        on = moved === undefined ? pose(pl.x, lift(e.pieceId), pl.z, pl.yaw) : moved;
        places.set(e.pieceId, on);
      }
      const b = on && barrierAt(kindOf(piece), e.pos);
      if (b) out.push(pose(b.x, TILE_TOP, b.z, b.yaw).premultiply(on!));
    }
    return out;
  }
}

/** The pieces on `next` that lie exactly where one like them was being tried. */
export function settledAt(next: GameState, placed: readonly string[], tried: readonly Tried[]): ReadonlySet<string> {
  return new Set(next.board.filter(p => placed.includes(p.id) && tried.some(t => t.type === p.type && t.q === p.coord.q && t.r === p.coord.r && turned(t.rotation) === turned(p.rotation))).map(p => p.id));
}
