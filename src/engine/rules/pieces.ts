// DRAW_PIECE and PLACE_PIECE action handlers (the place-a-piece step) + hex-grid utilities.

import type { GameState, BoardPiece, HexCoord, Buffer, PieceStack } from '../state';
import type { DrawPieceAction, PlacePieceAction, RulesError } from '../actions';
import type { PieceType, Material } from '../config';

export type ActionResult =
  | { ok: true; state: GameState }
  | { ok: false; error: RulesError };

// ── Hex-grid helpers ──────────────────────────────────────────────────────────

const HEX_DIRECTIONS: ReadonlyArray<HexCoord> = [
  { q: 1, r: 0 }, { q: -1, r: 0 },
  { q: 0, r: 1 }, { q: 0, r: -1 },
  { q: 1, r: -1 }, { q: -1, r: 1 },
];

export function hexNeighbours(coord: HexCoord): HexCoord[] {
  return HEX_DIRECTIONS.map(d => ({ q: coord.q + d.q, r: coord.r + d.r }));
}

// A placement rotation: omitted (read as 0) or a whole number of 60° steps, 0–5.
export function validRotation(rotation: number | undefined): boolean {
  return rotation === undefined || (Number.isInteger(rotation) && rotation >= 0 && rotation <= 5);
}

export function hexEqual(a: HexCoord, b: HexCoord): boolean {
  return a.q === b.q && a.r === b.r;
}

// Secondary hex of a 2-hex mine: primary + HEX_DIRECTIONS[rotation % 6].
export function mineSecondaryCoord(primary: HexCoord, rotation: number): HexCoord {
  const dir = HEX_DIRECTIONS[rotation % HEX_DIRECTIONS.length]!;
  return { q: primary.q + dir.q, r: primary.r + dir.r };
}

// All hexes considered "occupied": primary coords + secondary hexes of placed mines.
function allOccupiedCoords(board: ReadonlyArray<BoardPiece>): ReadonlyArray<HexCoord> {
  const coords: HexCoord[] = [];
  for (const p of board) {
    coords.push(p.coord);
    if (p.type === 'mine') coords.push(mineSecondaryCoord(p.coord, p.rotation ?? 0));
  }
  return coords;
}

export function isCoordsOccupied(coord: HexCoord, board: ReadonlyArray<BoardPiece>): boolean {
  return allOccupiedCoords(board).some(c => hexEqual(c, coord));
}

export function isAdjacentToBoard(coord: HexCoord, board: ReadonlyArray<BoardPiece>): boolean {
  const occupied = allOccupiedCoords(board);
  return HEX_DIRECTIONS.some(d =>
    occupied.some(c => c.q === coord.q - d.q && c.r === coord.r - d.r),
  );
}

// ── Buffer factory ────────────────────────────────────────────────────────────

function makeBuffer(slotCount: number): Buffer {
  return {
    slots: new Array<Material | null>(slotCount).fill(null),
    teleporters: [],
  };
}

export function makeBuffers(type: PieceType): { input: Buffer | null; output: Buffer | null } {
  switch (type) {
    case 'mine':          return { input: null,          output: makeBuffer(1) };
    case 'plateFact':     return { input: makeBuffer(1), output: makeBuffer(1) };
    case 'sphereFact':    return { input: makeBuffer(2), output: makeBuffer(1) };
    case 'tesseractFact': return { input: makeBuffer(3), output: makeBuffer(1) };
    case 'powerPlant':    return { input: makeBuffer(1), output: null };
    case 'blank':         return { input: null,          output: null };
  }
}

// ── Steps of a turn ───────────────────────────────────────────────────────────

// The steps of a player's own turn: place a piece, roll, actions, place the meeple. Leverage
// cards may be played, and a Production Increase spent, in any of them (RULES_CHANGES.md #50);
// not in the setup claims and not in the round-end turns.
export const OWN_TURN_STEPS: ReadonlySet<GameState['phase']> = new Set(['placePiece', 'roll', 'actions', 'placeMeeple']);

// ── Drawing from the stacks ───────────────────────────────────────────────────

// Stacks a piece may be drawn from right now: unlocked and not empty (ascending index).
export function openStacks(state: GameState): Array<0 | 1 | 2> {
  return ([0, 1, 2] as const).filter(i => state.stacks[i].available && state.stacks[i].pieces.length > 0);
}

// The stack drawn from in this place-a-piece step, or null (older saves have no field).
export function drawnStack(state: GameState): 0 | 1 | 2 | null {
  return state.drawnStackIndex ?? null;
}

// The stack whose top piece is face-up for everyone right now: in the placePiece phase with
// no mine waiting to be placed, the stack just drawn from, or else the only open stack if
// exactly one is open (no draw needed); null otherwise and in every other phase.
export function revealedStack(state: GameState): 0 | 1 | 2 | null {
  if (state.phase !== 'placePiece' || state.pendingMineIds.length > 0) return null;
  const drawn = drawnStack(state);
  if (drawn !== null) return drawn;
  const open = openStacks(state);
  return open.length === 1 ? open[0]! : null;
}

// The stack a board piece was drawn from, read from its id (`s1-blank-3` is a piece of stack 2,
// rules/setup.ts); null for a Mine or an id of another form (a hand-made board).
export function stackOfPiece(id: string): 0 | 1 | 2 | null {
  const m = /^s([012])-/.exec(id);
  return m ? (Number(m[1]) as 0 | 1 | 2) : null;
}

// The number of the stack (0-based) whose last piece brings the next Mine: Mine 2 drops when stack 1
// runs out, Mine 3 when stack 2 runs out (RULES_CHANGES.md #73). Null when every Mine has come.
export function stackBeforeNextMine(state: Pick<GameState, 'unplacedMines'>): 0 | 1 | null {
  const id = state.unplacedMines[0]?.id;
  return id === 'mine-2' ? 0 : id === 'mine-3' ? 1 : null;
}

export type MineDrop = Pick<GameState, 'stacks' | 'unplacedMines' | 'pendingMineIds'>;

// The last piece of stack `emptied` has been taken: the Mine that follows it drops (it waits in
// pendingMineIds) and the stack under it opens. Nothing happens when that Mine is in play already,
// because it was bought: then the later Mine keeps lying on its own stack (#73). The one place that
// drops a Mine, for a piece placed, Overstock Supplies and Scouting Drone.
export function dropMineAfter(emptied: number, s: MineDrop): MineDrop {
  const mine = s.unplacedMines[0];
  if (!mine || stackBeforeNextMine(s) !== emptied) return s;
  const open = (i: 0 | 1 | 2): PieceStack => (i === emptied + 1 ? { ...s.stacks[i], available: true } : s.stacks[i]);
  return { stacks: [open(0), open(1), open(2)], unplacedMines: s.unplacedMines.slice(1), pendingMineIds: [...s.pendingMineIds, mine.id] };
}

// Whether a dropped Mine that is still waiting to be placed lies on this stack (Mine 2 on stack 2,
// Mine 3 on stack 3). Nothing comes off such a stack until its Mine is on the board (RULES_CHANGES.md
// #70), although dropping the Mine has already opened it: no draw, no Overstock Supplies piece, no
// Scouting Drone; and the interface shows nobody what is in it.
export function coveredByWaitingMine(state: Pick<GameState, 'pendingMineIds'>, stackIndex: number): boolean {
  return state.pendingMineIds.includes(`mine-${stackIndex + 1}`);
}

// Whether a dropped Mine must be placed before the next Overstock Supplies piece
// (RULES_CHANGES.md #70): that piece comes from the stack the waiting Mine lies on. Then the player placing the pieces places the Mine first
// (PLACE_MINE, in the actions step or between the rounds), and the interface shows nobody the
// pieces from under it before that. False while the next piece comes from the stack that has just
// run out: the Mine follows it. The Mine placed is always the first one waiting (pendingMineIds[0]).
export function mineBeforeOverstock(state: Pick<GameState, 'overstockPieces' | 'pendingMineIds'>): boolean {
  const next = state.overstockPieces[0];
  if (next === undefined || state.pendingMineIds.length === 0) return false;
  const stack = stackOfPiece(next.id);
  return stack !== null && coveredByWaitingMine(state, stack);
}

// True when no board piece is left to draw and no Mine is waiting to be placed: the end of the
// game is near — the current round is finished, and then the game ends on points
// (RULES_CHANGES.md #44; scoring.ts checkBoardExhaustion).
export function piecesExhausted(state: Pick<GameState, 'stacks' | 'pendingMineIds' | 'overstockPieces'>): boolean {
  return state.stacks.every(s => s.pieces.length === 0) && state.pendingMineIds.length === 0 &&
    state.overstockPieces.length === 0;
}

// A place-a-piece step with nothing to place (every stack empty, no Mine waiting) is skipped:
// the turn goes straight on to the roll, so the player who must act is never left without a
// move (RULES_CHANGES.md #44). Returns the state unchanged in every other case. Run after every
// move (reducer), so any way a turn reaches this step is covered.
export function skipEmptyPlacePiece(state: GameState): GameState {
  if (state.gameOver || state.phase !== 'placePiece' || state.pendingMineIds.length > 0) return state;
  if (openStacks(state).length > 0) return state;
  return { ...state, phase: 'roll', drawnStackIndex: null };
}

// ── DRAW_PIECE ────────────────────────────────────────────────────────────────

export function applyDrawPiece(state: GameState, action: DrawPieceAction): ActionResult {
  if (state.phase !== 'placePiece') {
    return err('WRONG_PHASE', `Expected placePiece phase, got ${state.phase}`);
  }
  if (state.pendingMineIds.length > 0) {
    return err('PENDING_MINE', 'Place the auto-dropped mine before drawing a board piece');
  }
  if (drawnStack(state) !== null) {
    return err('ALREADY_DRAWN', 'You have already drawn a piece this turn; place it');
  }
  const { stackIndex } = action;
  const stack = state.stacks[stackIndex];
  if (!stack) return err('INVALID_STACK', `There is no stack ${String(stackIndex)}`);
  if (!stack.available) return err('STACK_LOCKED', `Stack ${stackIndex} is not yet available`);
  if (stack.pieces.length === 0) return err('STACK_EMPTY', `Stack ${stackIndex} is empty`);
  if (openStacks(state).length < 2) {
    return err('NO_DRAW_NEEDED', 'Only one stack is open; place its top piece directly');
  }
  return { ok: true, state: { ...state, drawnStackIndex: stackIndex } };
}

// ── PLACE_PIECE ───────────────────────────────────────────────────────────────

export function applyPlacePiece(state: GameState, action: PlacePieceAction): ActionResult {
  if (state.phase !== 'placePiece') {
    return err('WRONG_PHASE', `Expected placePiece phase, got ${state.phase}`);
  }

  // A pending auto-dropped mine must be placed first (PLACE_MINE action).
  if (state.pendingMineIds.length > 0) {
    return err('PENDING_MINE', 'Place the auto-dropped mine before placing a board piece');
  }

  const { stackIndex, coord } = action;
  const stack = state.stacks[stackIndex];
  if (!stack) return err('INVALID_STACK', `There is no stack ${String(stackIndex)}`);

  if (!stack.available) {
    return err('STACK_LOCKED', `Stack ${stackIndex} is not yet available`);
  }

  if (stack.pieces.length === 0) {
    return err('STACK_EMPTY', `Stack ${stackIndex} is empty`);
  }

  // The draw step: with more than one open stack the player first draws (DRAW_PIECE) and
  // must then place the piece from the stack they drew from.
  const drawn = drawnStack(state);
  if (drawn !== null && drawn !== stackIndex) {
    return err('NOT_DRAWN_STACK', `You drew from stack ${drawn}; place that piece`);
  }
  if (drawn === null && openStacks(state).length > 1) {
    return err('MUST_DRAW', 'More than one stack is open; draw from one before placing');
  }
  if (!validRotation(action.rotation)) {
    return err('INVALID_ROTATION', `Rotation ${String(action.rotation)} is not 0–5`);
  }

  if (isCoordsOccupied(coord, state.board)) {
    return err('COORD_OCCUPIED', `${coord.q},${coord.r} is already occupied`);
  }

  if (!isAdjacentToBoard(coord, state.board)) {
    return err('NOT_ADJACENT', `${coord.q},${coord.r} is not adjacent to any board piece`);
  }

  const unplaced = stack.pieces[0]!; // stack.pieces.length > 0 checked above
  const { input, output } = makeBuffers(unplaced.type);

  const newPiece: BoardPiece = {
    id: unplaced.id,
    type: unplaced.type,
    coord,
    rotation: action.rotation ?? 0, // player freely chooses orientation at placement
    claims: [],
    input,
    output,
  };

  const newStack: PieceStack = {
    ...stack,
    pieces: stack.pieces.slice(1), // ReadonlyArray<UnplacedPiece> accepts UnplacedPiece[]
  };

  const updatedStacks: readonly [PieceStack, PieceStack, PieceStack] = [
    stackIndex === 0 ? newStack : state.stacks[0],
    stackIndex === 1 ? newStack : state.stacks[1],
    stackIndex === 2 ? newStack : state.stacks[2],
  ];

  // The stack just ran out: the Mine that follows it drops, unless it was bought before (#73).
  const taken: MineDrop = { stacks: updatedStacks, unplacedMines: state.unplacedMines, pendingMineIds: state.pendingMineIds };
  const drop = newStack.pieces.length === 0 ? dropMineAfter(stackIndex, taken) : taken;

  const newState: GameState = {
    ...state,
    board: [...state.board, newPiece],
    ...drop,
    drawnStackIndex: null,
    phase: 'roll',
  };

  return { ok: true, state: newState };
}

function err(code: string, message: string): { ok: false; error: RulesError } {
  return { ok: false, error: { code, message } };
}
