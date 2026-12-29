// The interface between a design (a theme of the game, ../<id>/, or one of the viewer's own in
// dev/designs/designs/<id>/) and what draws it: the game's table (src/table/themed/) and the design
// viewer (/dev/designs.html). Read dev/designs/README.md first: it is the one-page guide.
//
// THE MODEL FRAME, used everywhere below: millimetres; x right and z down as seen from above, y up;
// the origin is the piece's centre (a mine: midway between its two hexes, the rayed hex at
// x = -34.4245). The table is y = 0, the usual top face of a piece (where belts lie) is y = 3.

import type * as THREE from 'three';
import type { Material } from '../../engine/config';
import type { PointRole } from '../../engine/config';
import type { PlayerColor } from '../../session/playerColors';
import type { BeltCurve } from '../../table/layout';

export type { Material, PointRole, PlayerColor, BeltCurve };

export type PieceKind = 'blank' | 'plateFact' | 'sphereFact' | 'tesseractFact' | 'powerPlant' | 'mine-1' | 'mine-2' | 'mine-3';
export const PIECE_KINDS: readonly PieceKind[] = ['blank', 'plateFact', 'sphereFact', 'tesseractFact', 'powerPlant', 'mine-1', 'mine-2', 'mine-3'];

/**
 * How much of a thing to build. 'far' is for the zoomed-out board, where a tile is under about 115 px
 * wide: the same silhouette, colours, signs and numbers with far fewer triangles (at most about 1,500
 * a building, 2,500 a Tesseract Factory or Mine, 150 a blank, 120 a belt, 100 any small part), and no
 * tunnelMaterial (a simple dark opening is enough). Missing: 'near'.
 */
export type Detail = 'near' | 'far';

export interface P2 { readonly x: number; readonly z: number }

/** A connection position on the outside of a piece. */
export interface Port {
  /** Engine position: 0-11, on a mine 0-23. */
  readonly pos: number;
  /** 'belt': a belt may end here; 'input_buffer' / 'output_buffer' / 'ore_output': material passes; 'disabled': nothing here. */
  readonly role: PointRole;
  /** On the tile's edge. */
  readonly x: number; readonly z: number;
  /** Where a belt's end is centred: 4.65 mm in from the edge. */
  readonly hole: P2;
  /** Outward unit normal of the edge. */
  readonly nx: number; readonly nz: number;
  /** Index into PieceInfo.edges, and which of its two points this is (0 at 0.27, 1 at 0.73 along it). */
  readonly edge: number; readonly w: 0 | 1;
}

/** One outer edge of a piece, from corner `a` to corner `b`, clockwise as seen from above. */
export interface Edge { readonly a: P2; readonly b: P2; readonly nx: number; readonly nz: number; readonly hex: 0 | 1 }

/** An input or the output of a building: today's printed black bar and arrow, and what stands on it. */
export interface Stub {
  readonly kind: 'input' | 'output';
  /** Input 0, 1 or 2; the output is slot 0. */
  readonly slot: number;
  readonly pos: number;
  /** The bar's centre line: it starts here (2.17 mm in from the edge) ... */
  readonly start: P2;
  /** ... and runs inwards along this unit vector ... */
  readonly dir: P2;
  /** ... for this many mm, until it meets the module square. */
  readonly length: number;
  /**
   * The way the stub should be drawn: from the connection point on the tile's edge inwards to the module
   * square, a curve of the same family as the belts. It crosses the edge square to it, exactly at the
   * point, and runs straight for the first JOIN_STRAIGHT mm, so it goes on into whatever lies across the
   * edge (a belt, a Mine's exit, another building) as one belt goes on into the next. A design whose
   * building has walls elsewhere makes its own with stubWay (pieceInfo.ts).
   */
  readonly path: readonly P2[];
  /** Where its material lies (centre). Keep it readable: 13 mm wide, 11 mm deep. */
  readonly material: P2;
  /** Where a Teleporter stands on it: centre and yaw (rotation.y), about 11.3 x 7.8 mm, 8.9 mm tall: on the straight part of the way, square to the edge. */
  readonly teleporter: { readonly x: number; readonly z: number; readonly yaw: number };
}

/** Mines: the way ore takes from the disc in the rayed hex (radius 15 mm) to one exit, as printed today. */
export interface Track { readonly pos: number; /** A smooth line, from the disc's rim to the tile's edge. On mine 1 three of them wind through the second hex, clear of the two mine slots. */ readonly points: readonly P2[] }

export interface MineSlot { readonly x: number; readonly z: number; readonly what: 'resource' | 'upgrade'; readonly material?: Material; readonly squares?: number }

/** Everything a design needs to know about a piece, in the model frame. */
export interface PieceInfo {
  readonly kind: PieceKind;
  /** 1, or 2 for a mine (the first is the rayed hex). */
  readonly hexCentres: readonly P2[];
  /** The outer corners in order (6, or 10 for a mine), real size, clockwise from above. */
  readonly outline: readonly P2[];
  /** The outer edges: edges[i] runs from outline[i] to outline[i + 1]. */
  readonly edges: readonly Edge[];
  /** Every connection position on an outer edge, whatever its role. */
  readonly ports: readonly Port[];
  readonly stubs: readonly Stub[];
  /** Where Control Modules lie today: |x| <= 15, |z| <= 13. Null on blanks and mines. */
  readonly moduleSquare: { readonly halfX: 15; readonly halfZ: 13 } | null;
  /** Where a meeple stands today on a building (it takes up an 11.5 mm radius). Null on blanks and mines. */
  readonly meeple: P2 | null;
  /** Mines: where a meeple is set for the resource (mine 1 ore, 2 plate, 3 sphere) and for the upgrade (2, 3, 4 squares). */
  readonly mineSlots: readonly MineSlot[];
  readonly tracks: readonly Track[];
  /** Power Tokens a factory costs to run (0 on everything else; a Power Plant makes power). */
  readonly power: 0 | 1 | 2 | 3;
  readonly recipe: { readonly inputs: readonly (readonly Material[])[]; readonly product: Material } | null;
}

// ── Belts ───────────────────────────────────────────────────────────────────────────────────────

/** What an end of a belt meets across the edge. */
export interface BeltEnd {
  readonly pos: number;
  /**
   * What it is joined to, by the game's rules (belts.ts): 'belt': a belt of the same player; 'input' /
   * 'output' of a building its owner may use (their own, or one nobody has claimed); 'ore': a Mine's
   * exit. 'none': an end that connects to nothing, whatever lies there: no piece, a point where nothing
   * attaches, another player's belt, a building only others have claimed. Only a 'none' end is closed off.
   */
  readonly joins: 'belt' | 'input' | 'output' | 'ore' | 'none';
}

export interface BeltFrame {
  readonly x: number; readonly z: number;
  /** Unit direction of travel (level). */
  readonly tx: number; readonly tz: number;
  /** Height of the belt's UNDERSIDE (3 on a flat belt), with its arch over other belts and beltLift. */
  readonly y: number;
  /** Rise per mm of travel. */
  readonly slope: number;
}

/**
 * A belt lying on this piece. Material runs from `from` to `to` (worked out by the engine from what
 * the chain joins). `s` is the distance along the belt in mm: 0 at the `from` hole, `length` at the
 * `to` hole. The holes are 4.65 mm in from the edge, so a belt drawn from `s0` to `s1` reaches
 * exactly from edge to edge and meets the next belt without a gap.
 */
export interface PieceBelt {
  readonly id: string;
  /** Laying order on this piece: a later belt passes over an earlier one it crosses. */
  readonly index: number;
  readonly from: number; readonly to: number;
  readonly owner: PlayerColor;
  /** The owner's colour as '#rrggbb'. */
  readonly color: string;
  /** Hole to hole. */
  readonly curve: BeltCurve;
  readonly length: number;
  readonly s0: number; readonly s1: number;
  /** Anywhere from s0 to s1 (beyond them: held at the ends). */
  at(s: number): BeltFrame;
  readonly prev: BeltEnd; readonly next: BeltEnd;
  /** How far along its whole chain this belt's s = s0 is: use `chainStart + (s - s0)` so patterns run on from belt to belt. */
  readonly chainStart: number;
  /**
   * The length of its whole chain when it ends at an input, else 0: an input's own pattern begins at the
   * tile's edge, so stretch the belts' pattern a little to end on a whole repeat there (`fitted`).
   */
  readonly chainLength: number;
  /** Width and height of the design's belts (SolidDesign.beltSize), for the corridor helpers. */
  readonly size: BeltSize;
  /** On a piece with a building, in a theme with `underground`: the stretch where it runs out of sight under the ground (underground.ts), else null. `at` gives its own height there, below the ground. */
  readonly buried: { readonly from: number; readonly to: number } | null;
  /** Not laid yet: part of a planned route (drawn see-through as a whole). */
  readonly planned?: boolean;
  /** Material riding on it at the start (the viewer draws and moves it, see beltSpeed). */
  readonly cargo: readonly { readonly material: Material; readonly s: number }[];
}
export interface BeltSize { readonly width: number; readonly height: number }

// ── Looks ───────────────────────────────────────────────────────────────────────────────────────

/** Table, light and colour handling. Everything optional; see DEFAULT_LOOK in stage.ts. */
export interface Look {
  /** Flat designs: the cut edge of the chit board. */
  core?: string;
  /** What a player may touch: 'rim' (default) puts a light line and a dark edge round the player's colour, which shows on any ground; 'soft' only lays the colour over it, for plain light pieces. */
  glow?: 'rim' | 'soft';
  /** Flat designs: how dark the cut line round the face is, 0 to 1 (default 0.35). */
  cutLine?: number;
  /** Flat designs: 1 matt .. 0 glossy (default 0.62). */
  faceRoughness?: number;
  /** The table: a colour, or a picture painted by you, repeated every `size` mm. */
  table?: { color?: string; paint?: (ctx: CanvasRenderingContext2D, px: number) => void; size?: number; roughness?: number; metalness?: number; hidden?: boolean };
  /** Solid designs: the colour of a face-down piece in the piles beside the board (default a neutral grey). */
  underside?: string;
  /** What shows where there is no table. */
  background?: string;
  /** 'none' gives painted colours back exactly (default for flat designs); 'neutral' is the default for solid ones. */
  toneMapping?: 'none' | 'neutral' | 'aces' | 'agx';
  exposure?: number;
  /** The light that casts shadows. az, el in degrees: az 0 = from the front (+z), 90 = from the right. Colours as painted need sun * sin(el) + sky = pi. */
  sun?: { color?: string; intensity?: number; az?: number; el?: number };
  sky?: { color?: string; ground?: string; intensity?: number };
  fill?: { color?: string; intensity?: number; az?: number; el?: number };
  /** Reflections for metal and gloss: a neutral studio room, 0 = none. */
  environment?: number;
  /** Distances in mm behind (positive) the middle of the view. */
  fog?: { color: string; from: number; to: number };
  /** Add anything else to the scene, once (stars, a ground plane, more lights). */
  scenery?(scene: THREE.Scene): void;
}

// ── Designs ─────────────────────────────────────────────────────────────────────────────────────

interface DesignBase {
  /** The folder's name. */
  readonly id: string;
  readonly name: string;
  /** One or two sentences for the owner. */
  readonly blurb: string;
  readonly group: 'planet' | 'other';
  /** How many different versions of a kind there are (default 1). Which one a tile shows follows from its place on the board. */
  readonly variants: Partial<Record<PieceKind, number>>;
  readonly look?: Look;
}

export interface FlatDesign extends DesignBase {
  readonly type: 'flat';
  /**
   * Paint the face. ctx is scaled so 1 unit = 1 mm (x right, y = the model frame's z), the origin
   * at the piece's centre, and clipped to the outline grown by 3 mm of bleed: paint past the edge.
   * Called with different scales (screen, 300 dpi print): never use pixel sizes. `rng` starts the
   * same every time.
   */
  draw(ctx: CanvasRenderingContext2D, p: PieceInfo, variant: number, rng: () => number): void;
}

/** Where one Control Module goes on a building. */
export interface Seat {
  readonly x: number; readonly y: number; readonly z: number;
  /** Turn about the upright axis (radians, rotation.y). With faces 'viewer' it is added to the turn towards the viewer. */
  readonly yaw?: number;
  /** Lean of the module's top towards the viewer ('viewer') or towards its own +z ('fixed'), in radians. */
  readonly tilt?: number;
  readonly scale?: number;
  /** 'viewer': it keeps turning to face the camera, as in today's game. 'fixed': it turns with the building. */
  readonly faces: 'viewer' | 'fixed';
}

export interface ModuleFace { readonly n: number; readonly color: string; readonly owner: PlayerColor }

/**
 * New looks for the loose parts (each optional; missing = today's part). All in mm, y up, standing
 * on y = 0. Return the same thing for the same arguments: results are kept and drawn many times
 * over. Today's sizes are given for scale.
 */
export interface Parts {
  /** The belt itself, in the piece's model frame: follow b.at(s) from b.s0 to b.s1. Today: 6.6 wide, 1.5 high. */
  belt?(b: PieceBelt, p: PieceInfo, detail?: Detail): THREE.Object3D;
  /**
   * What closes off a belt's end, an input or an output that connects to nothing (connect.ts). Origin
   * at the connection point: on the tile's edge, on its top; +z out over the edge. Keep it on this side
   * of the edge: the one across the way may have its own. With it, `belt` draws nothing for such an end.
   */
  barrier?(detail?: Detail): THREE.Object3D;
  /**
   * The conveyor of an input or output, in the piece's model frame, so that it can change without the
   * piece being built again: `build` then draws none, only the door it goes through. `teleporter`: it
   * carries one, which stands where `teleporterSpot` says. Then it runs only between that one's portal and
   * the building; from there to the tile's edge the ground is bare.
   */
  way?(p: PieceInfo, stub: Stub, teleporter: boolean, detail?: Detail): THREE.Object3D;
  /** Origin at the seat; +z towards the reader, so the number's top is at -z (lying) or +y (standing). seat null: lying loose or in the tray. Today: 16 x 16 x 2. */
  controlModule?(m: ModuleFace, seat: Seat | null, detail?: Detail): THREE.Object3D;
  /** Origin at the feet, facing +z. Today: 18 x 18, 6 high (lying flat). */
  meeple?(color: string, detail?: Detail): THREE.Object3D;
  /** Origin at the middle of its foot on the stub, +x towards the building. Today: 11.3 x 7.8, 8.9 high. */
  teleporter?(color: string, buffer: 'input' | 'output', detail?: Detail): THREE.Object3D;
  /** Origin at the bottom centre. Drawn at 0.8 on stubs and belts, so draw it at the printed size: about 12 to 16 across, 4 high (Tesseract 9.5 across, 11.5 high). */
  material?(m: Material, detail?: Detail): THREE.Object3D;
  /** Material that travels under the ground (`underground`), as it is seen through it: flat, faint, on y = 0, its top at -z. */
  buried?(m: Material, detail?: Detail): THREE.Object3D;
  /** Today: 22 across, 2.4 high. */
  powerToken?(detail?: Detail): THREE.Object3D;
  /** Today: 33 x 33, 41 high. */
  startingPlayer?(detail?: Detail): THREE.Object3D;
  /** A player's 18 places, empty ones visible, with the modules `inTray` in it. Missing: today's tray, holding your modules. Today: 81 x 142, 10 high. */
  moduleTray?(color: string, inTray: readonly number[], detail?: Detail): THREE.Object3D;
  /** 16 mm cube, `value` up. */
  die?(value: number, detail?: Detail): THREE.Object3D;
  /** The back of a Leverage card, 63 x 88 mm: w x h pixels. */
  cardBack?(ctx: CanvasRenderingContext2D, w: number, h: number): void;
}

/** What `update` is being given: a board piece, or one of the parts. */
export type Animated = 'piece' | Exclude<keyof Parts, 'cardBack'>;

export interface SolidDesign extends DesignBase {
  readonly type: 'solid';
  /**
   * Build the piece in the model frame. `belts` are the belts lying on it now, in laying order.
   * `filled`: how many Control Modules stand on it (0-3), so slots can be drawn empty or lit.
   * `owner`: the colour ('#rrggbb') of the player whose Control Modules stand on it, the same as on
   * that player's belts and Control Modules; null or missing while nobody has claimed it (also a piece
   * that is only tried somewhere). A building has one owner. Show it on the building itself, in one
   * plain colour, on a part that cannot be taken for a belt or for the rim round what may be touched.
   * The result is kept and reused for every piece with the same of all these, so it must depend on
   * nothing else (of the belts: not on `cargo`, `chainStart` or `id`). A piece whose build never
   * looks at `belts` (a blank should not) is shared by all pieces of its kind and variant.
   */
  build(p: PieceInfo, variant: number, rng: () => number, belts: readonly PieceBelt[], filled: number, detail?: Detail, owner?: string | null): THREE.Object3D;
  readonly parts?: Parts;
  /** Size of the design's belts (default 6.6 x 1.5): sets how high a belt arches over one it crosses, and the corridor of tunnelMaterial. */
  readonly beltSize?: BeltSize;
  /** Height of the surface material rides on, above the belt's underside (default: beltSize.height). */
  readonly beltSurface?: number;
  /** How fast belts run, mm per second (default 0): the viewer moves the cargo at this speed; move your belt's pattern to match in `update`. */
  readonly beltSpeed?: number;
  /**
   * The Control Module places of a building, always 3, given how many are taken (they fill from the
   * first). Draw the empty ones in `build`. Missing: today's places flat on the tile.
   */
  moduleSeats?(p: PieceInfo, filled: number): readonly Seat[];
  /** Where a meeple stands (feet). `slot`: mines, 0 resource / 1 upgrade. Missing: today's place on y = 3. */
  meepleSpot?(p: PieceInfo, slot: number): { x: number; z: number; y: number };
  /** Where a stub's material lies. Missing: stub.material on y = 3. (With a Teleporter on the stub the viewer uses today's place beside it, at height `beside`, or at this height.) */
  materialSpot?(p: PieceInfo, stub: Stub): { x: number; z: number; y: number; scale?: number; beside?: number };
  /** Where a Teleporter stands on a stub: centre of its foot, yaw (+x towards the building), and how far in front of that centre material comes out of it (mm). Missing: Stub.teleporter, with the portal of the printed one. */
  teleporterSpot?(p: PieceInfo, stub: Stub): { readonly x: number; readonly z: number; readonly yaw: number; readonly portal: number };
  /** Foot height of a Teleporter (default 3). */
  readonly teleporterY?: number;
  /** Belts on a piece with a building run under the ground, from slot to slot (underground.ts): draw the slots in `build` and the belt's two ends and its path on the ground in `parts.belt`. No arches there. */
  readonly underground?: boolean;
  /**
   * Extra height of a belt above its usual place at distance s (0 .. belt.length): ramps, trestles,
   * bridges. Must be 0 near both ends: the viewer fades it in over the first and last few mm. Belts
   * that cross are still kept apart on top of it. Here belt.at() gives the plain flat belt.
   */
  beltLift?(p: PieceInfo, belt: PieceBelt, s: number): number;
  /**
   * Optional animation: `root` is one object returned by build or by a part, t in seconds. Called
   * for each different object once a frame; every copy on the table follows. Find things by name.
   */
  update?(root: THREE.Object3D, t: number, what: Animated): void;
  /**
   * Optional, the cheap way to move things: called once for every drawn frame in which things move,
   * with the time in seconds, to set uniforms or texture offsets of shared materials (running belts,
   * light). The game slows t to a stop when nothing happens for a while, so every t must look right.
   */
  tick?(t: number): void;
}

export type Design = FlatDesign | SolidDesign;

/** Give this name to a part of a Control Module (its numeral, say) that should keep turning to face the viewer while the rest turns with the building (seat.faces 'fixed'). It turns about its own origin. */
export const FACE_VIEWER = 'faceViewer';
