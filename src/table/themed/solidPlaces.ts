// Where things stand on the pieces of a 3D theme (places.ts): on the seats, spots and belts its
// design gives, turned with the piece. Pure geometry (the design's own functions, no drawing).

import type { Belt, BoardPiece, GameState, PlayerId } from '../../engine/state';
import { boardBelts, DEFAULT_BELT_SIZE, type BoardBelt, type BoardBelts } from '../../themes/lib/belts';
import { kindOf, pieceInfo } from '../../themes/lib/pieceInfo';
import type { PlayerColor, SolidDesign } from '../../themes/lib/types';
import { PLAYER_COLOR_IDS } from '../../session/playerColors';
import { teleporterOn } from '../../engine/rules/teleporters';
import { BUFFER_MATERIAL_SCALE, TILE_TOP, BELT_THICKNESS, modelToWorld, piecePlacement, worldToAxial, worldToModel, type XZ } from '../layout';
import type { LiftProfile } from '../beltLift';
import type { FlowPoint } from '../flowPath';
import { pieceAt } from '../pick';
import { PRINTED_PLACES, type Places, type PlannedBelt } from '../places';

type Game = Pick<GameState, 'board' | 'belts'>;

/** The belts of a game as the design sees them, worked out once per state. */
export class DesignBelts {
  /** The players' colours, by engine id. */
  colors: readonly PlayerColor[] = PLAYER_COLOR_IDS;
  private last: { game: Game; colors: readonly PlayerColor[]; belts: BoardBelts }[] = [];
  constructor(private readonly design: SolidDesign) {}

  of(game: Game): BoardBelts {
    const hit = this.last.find(l => l.game.belts === game.belts && l.game.board === game.board && l.colors === this.colors);
    if (hit) return hit.belts;
    const belts = boardBelts(game.board, game.belts, this.colors, this.design, 0);
    // The state shown and the one before it (a transition draws from both), and a planned route or two.
    this.last = [{ game, colors: this.colors, belts }, ...this.last].slice(0, 4);
    return belts;
  }

  /** The state with belts not laid yet, each the newest on its piece. They are the last ones in the result. */
  planned(game: Game | null, segs: readonly PlannedBelt[]): (BoardBelt | null)[] {
    if (!game || segs.length === 0) return segs.map(() => null);
    const laid: Belt[] = [], at: (number | null)[] = segs.map((s, i) => {
      if (!game.board.some(p => p.id === s.pieceId)) return null;
      laid.push({ id: `\u0000plan-${i}`, ownerId: 0 as PlayerId, pieceId: s.pieceId, fromPoint: s.from, toPoint: s.to });
      return game.belts.length + laid.length - 1;
    });
    // Only the pieces concerned: their belts and arches; what a planned belt meets does not matter here.
    const all = this.of(this.withPlan(game, laid));
    return at.map(i => (i === null ? null : all.all[i]!));
  }

  private plan: { game: Game; key: string; made: Game } | null = null;
  private withPlan(game: Game, laid: readonly Belt[]): Game {
    const key = laid.map(b => `${b.pieceId}/${b.fromPoint}/${b.toPoint}`).join('|');
    if (this.plan?.game.belts !== game.belts || this.plan.game.board !== game.board || this.plan.key !== key) this.plan = { game, key, made: { board: game.board, belts: [...game.belts, ...laid] } };
    return this.plan.made;
  }
}

/** A design's lift samples (from where the material comes to where it goes) as a profile read from point `from`. */
export function profileOf(b: Pick<BoardBelt, 'lift' | 'length' | 'from'>, from: number): LiftProfile {
  const max = Math.max(...b.lift);
  if (!(max > 1e-6)) return { len: b.length, max: 0, lift: [], slope: [] };
  const lift = b.from === from ? b.lift : [...b.lift].reverse(), n = lift.length - 1, step = b.length / n;
  const slope = lift.map((_, i) => { const a = Math.max(0, i - 1), z = Math.min(n, i + 1); return (lift[z]! - lift[a]!) / ((z - a) * step); });
  return { len: b.length, max, lift, slope };
}

export function solidPlaces(design: SolidDesign, belts: DesignBelts): Places {
  const size = design.beltSize ?? DEFAULT_BELT_SIZE, own = !!design.parts?.belt;
  const beltTop = own ? design.beltSurface ?? size.height : PRINTED_PLACES.beltTop;
  const teleY = design.teleporterY ?? TILE_TOP;
  const lifts = new WeakMap<BoardBelts, ReadonlyMap<string, LiftProfile>>();

  const places: Places = {
    seated: !!design.moduleSeats,
    module(game, piece, index, az, n = piece.claims.length) {
      const info = pieceInfo(kindOf(piece)), seat = info.moduleSquare ? design.moduleSeats?.(info, n)[index] : undefined;
      if (!seat) return PRINTED_PLACES.module(game, piece, index, az, n);
      const pl = piecePlacement(piece), w = modelToWorld(pl, seat.x, seat.z);
      return { x: w.x, y: seat.y, z: w.z, s: seat.scale ?? 1, yaw: (seat.faces === 'viewer' ? az : pl.yaw) + (seat.yaw ?? 0), tilt: seat.tilt ?? 0, seat };
    },
    material(piece, buffer, slot) {
      const printed = PRINTED_PLACES.material(piece, buffer, slot);
      const info = pieceInfo(kindOf(piece)), stub = info.stubs.find(s => s.kind === buffer && s.slot === slot), spot = stub && design.materialSpot?.(info, stub);
      if (!spot) return printed;
      const s = spot.scale ?? BUFFER_MATERIAL_SCALE, y = spot.y + 0.05;
      // With a Teleporter on the stub it lies beside it, as printed.
      if (teleporterOn(buffer === 'input' ? piece.input : piece.output, slot) !== null) return { x: printed.x, y, z: printed.z, s };
      const w = modelToWorld(piecePlacement(piece), spot.x, spot.z);
      return { x: w.x, y, z: w.z, s };
    },
    meeple(piece, slot) {
      const spot = design.meepleSpot?.(pieceInfo(kindOf(piece)), slot ?? 0);
      if (!spot) return PRINTED_PLACES.meeple(piece, slot);
      const w = modelToWorld(piecePlacement(piece), spot.x, spot.z);
      return { x: w.x, y: spot.y + 0.05, z: w.z };
    },
    teleporter: (piece, buffer, slot) => ({ ...PRINTED_PLACES.teleporter(piece, buffer, slot), y: teleY }),
    portal(piece, buffer, slot) {
      const p = PRINTED_PLACES.portal(piece, buffer, slot);
      return { x: p.x, y: p.y + teleY - TILE_TOP, z: p.z };
    },
    lifts(game) {
      if (!own) return PRINTED_PLACES.lifts(game);
      const all = belts.of(game);
      let m = lifts.get(all);
      if (!m) lifts.set(all, m = new Map(game.belts.map((b, i) => [b.id, profileOf(all.all[i]!, b.fromPoint)])));
      return m;
    },
    planned(game, segs) {
      if (!own) return PRINTED_PLACES.planned(game, segs);
      return belts.planned(game, segs).map((b, i) => (b ? profileOf(b, segs[i]!.from) : { len: 1, max: 0, lift: [], slope: [] }));
    },
    beltWidth: own ? size.width : PRINTED_PLACES.beltWidth,
    beltTop,
    flow: (game, path) => wayOver(places, belts.of(game), game, path),
    top(piece) {
      const info = pieceInfo(kindOf(piece)), seat = info.moduleSquare ? design.moduleSeats?.(info, 1)[0] : undefined;
      return Math.max(TILE_TOP, seat?.y ?? 0);
    },
  };
  return places;
}

/** Points no further apart than this carry a travelling material over a design's humps and ramps (mm). */
const STEP = 2.5;

/** The way of a travelling material (flowPath.ts, on the printed places) on a design's own belts and spots. */
function wayOver(places: Places, belts: BoardBelts, game: Game, path: readonly XZ[]): FlowPoint[] {
  const height = (p: XZ): number => {
    const cell = worldToAxial(p.x, p.z), piece = pieceAt(game.board, cell.q, cell.r);
    let best = 1.2, y = TILE_TOP;
    for (const b of (piece && belts.byPiece.get(piece.id)) || []) {
      const m = worldToModel(piecePlacement(piece!), p.x, p.z);
      for (let s = b.s0; s <= b.s1 + 1; s += 1) {
        const f = b.at(s), d = Math.hypot(f.x - m.x, f.z - m.z);
        if (d < best) { best = d; y = f.y; }
      }
    }
    return y + places.beltTop - TILE_TOP - BELT_THICKNESS;
  };
  const line: XZ[] = [];
  path.forEach((p, i) => {
    const a = path[i - 1];
    if (a) { const n = Math.floor(Math.hypot(p.x - a.x, p.z - a.z) / STEP); for (let k = 1; k <= n; k++) line.push({ x: a.x + ((p.x - a.x) * k) / (n + 1), z: a.z + ((p.z - a.z) * k) / (n + 1) }); }
    line.push(p);
  });
  const out = line.map((p): FlowPoint => ({ x: p.x, z: p.z, lift: height(p) }));
  // It starts and ends in a buffer (or a Mine): at the design's own place for it.
  for (const i of [0, out.length - 1]) {
    const at = out[i];
    if (!at) continue;
    const cell = worldToAxial(at.x, at.z), piece = pieceAt(game.board, cell.q, cell.r);
    const spot = piece && nearestSlot(piece, at);
    if (spot) { const m = places.material(piece, spot.buffer, spot.slot); out[i] = { x: m.x, z: m.z, lift: m.y - TILE_TOP - BELT_THICKNESS }; }
  }
  return out;
}

function nearestSlot(piece: BoardPiece, at: XZ): { buffer: 'input' | 'output'; slot: number } | null {
  for (const buffer of ['input', 'output'] as const) for (let slot = 0; slot < ((buffer === 'input' ? piece.input : piece.output)?.slots.length ?? 0); slot++) {
    const p = PRINTED_PLACES.material(piece, buffer, slot);
    if (Math.hypot(p.x - at.x, p.z - at.z) < 0.5) return { buffer, slot };
  }
  return null;
}
