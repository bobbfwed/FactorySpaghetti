// All tunables live here as data. Logic in rules/ never hardcodes these values.

// ── Rules version ────────────────────────────────────────────────────────────

/**
 * The version of the rules this engine plays. The printed rulebook is v0.61 (PRINTED_RULES_VERSION);
 * the rules played today, with every change recorded in RULES_CHANGES.md, are called v0.72. It goes up
 * only when the owner says a change is a new rule, never for a clarification. It is separate from the
 * app version (`version` in package.json, which tracks the digital game) and from RULES_REVISION in
 * session/save.ts (an internal counter for the saved-game rules fingerprint, which changes whenever
 * rule behaviour changes in code). It is not part of saves, the fingerprint or the network protocol.
 */
export const RULES_VERSION = '0.72';

/** The rules version in the footer of the paper rulebook ("Rules v0.61, 10/20/2025"). */
export const PRINTED_RULES_VERSION = '0.61';

// ── Domain types (define what the game has) ──────────────────────────────────

export type PieceType =
  | 'mine'
  | 'plateFact'
  | 'sphereFact'
  | 'tesseractFact'
  | 'powerPlant'
  | 'blank';

export type Material = 'ore' | 'plate' | 'sphere' | 'tesseract';

// The materials in their fixed order (Ore, Plate, Sphere, Tesseract): the canonical order of a
// material list in a move, such as the supply of OPERATE_BUILDING.
export const MATERIAL_ORDER: readonly Material[] = ['ore', 'plate', 'sphere', 'tesseract'];

export type CardType =
  | 'scoutingDrone'
  | 'shortSale'
  | 'embezzlement'
  | 'sinkHole'
  | 'overstockSupplies'
  | 'netSurplusSellOff'
  | 'changingPriorities'
  | 'productionIncrease'
  | 'mineInspection'
  | 'personalJetPack'
  | 'assetForfeiture'
  | 'rdTaxWriteOff'
  | 'solarFlare';

// ── Player counts ─────────────────────────────────────────────────────────────

// A game has 2 to 6 players (RULES_CHANGES.md #64; the printed game is for 2 to 4).
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const PLAYER_COUNTS = [2, 3, 4, 5, 6] as const;
export type PlayerCount = typeof PLAYER_COUNTS[number];

/** True for a supported number of players (2 to 6). */
export function isPlayerCount(n: unknown): n is PlayerCount {
  return (PLAYER_COUNTS as readonly unknown[]).includes(n);
}

// ── Board piece counts ────────────────────────────────────────────────────────

// The whole pool: what the largest game (6 players) uses, plus the 3 Mines. That is the printed
// game's 96 board pieces plus 4 Power Plants and 20 blanks (RULES_CHANGES.md #67).
export const TOTAL_PIECES = 123;
export const MINE_COUNT = 3;

export const PIECE_COUNTS: Record<PieceType, number> = {
  mine: 3,
  plateFact: 19,
  sphereFact: 13,
  tesseractFact: 9,
  powerPlant: 16,
  blank: 63,
};

// Non-mine pieces distributed across 3 stacks, per player count (RULES_CHANGES.md #67; 3 players as
// in the rulebook). Stacks 1 and 2 (indices 1, 2) are blocked until their respective mine drops.
// The pool scales with player count (2p: 51, 3p: 81, 4p: 102, 5p: 102, 6p: 120), chosen in a
// simulator study so that the board runs out in about 10-20% of games without longer games; with 5
// or 6 players 3 Tesseracts win (#66), so those games are shorter and need no bigger board.
export interface StackComposition {
  plateFact: number;
  sphereFact: number;
  tesseractFact: number;
  powerPlant: number;
  blank: number;
}

export const STACK_COMPOSITION: Record<PlayerCount, [StackComposition, StackComposition, StackComposition]> = {
  2: [
    { plateFact: 6, sphereFact: 3, tesseractFact: 0, powerPlant: 3, blank: 5 },  // 17 pieces
    { plateFact: 4, sphereFact: 3, tesseractFact: 3, powerPlant: 3, blank: 4 },  // 17
    { plateFact: 3, sphereFact: 3, tesseractFact: 3, powerPlant: 2, blank: 6 },  // 17
  ],
  3: [
    { plateFact: 8, sphereFact: 3, tesseractFact: 0, powerPlant: 4, blank: 12 }, // 27 pieces
    { plateFact: 5, sphereFact: 4, tesseractFact: 3, powerPlant: 3, blank: 12 }, // 27
    { plateFact: 3, sphereFact: 3, tesseractFact: 4, powerPlant: 3, blank: 14 }, // 27
  ],
  4: [
    { plateFact: 9, sphereFact: 4, tesseractFact: 0, powerPlant: 5, blank: 16 }, // 34 pieces
    { plateFact: 6, sphereFact: 5, tesseractFact: 4, powerPlant: 4, blank: 15 }, // 34
    { plateFact: 4, sphereFact: 4, tesseractFact: 5, powerPlant: 3, blank: 18 }, // 34
  ],
  5: [
    { plateFact: 9, sphereFact: 4, tesseractFact: 0, powerPlant: 6, blank: 15 }, // 34 pieces
    { plateFact: 6, sphereFact: 5, tesseractFact: 4, powerPlant: 5, blank: 14 }, // 34
    { plateFact: 4, sphereFact: 4, tesseractFact: 5, powerPlant: 4, blank: 17 }, // 34
  ],
  6: [
    { plateFact: 9, sphereFact: 4, tesseractFact: 0, powerPlant: 7, blank: 20 }, // 40 pieces
    { plateFact: 6, sphereFact: 5, tesseractFact: 4, powerPlant: 5, blank: 20 }, // 40
    { plateFact: 4, sphereFact: 4, tesseractFact: 5, powerPlant: 4, blank: 23 }, // 40
  ],
};

// ── Material values & caps ────────────────────────────────────────────────────

export const MATERIAL_VALUES: Record<Material, number> = {
  ore: 1,
  plate: 3,
  sphere: 7,
  tesseract: 23,
};

export const INVENTORY_CAP = 6;
export const POWER_TOKEN_CAP = 10;

// When a roll activates a player's factory, they're prompted to operate or skip. If they
// don't decide within this window (multiplayer courtesy so one player can't stall the table),
// the choice defaults to OPERATE (when affordable). One timer for every building kind (Power
// Plants and factories). Host-adjustable; default 16 seconds.
export const FACTORY_OP_TIMEOUT_MS = 16000;

// A player's round-end turn (claiming buildings / upgrading Control Modules) is time-limited
// so an idle player can't stall the table; on expiry their round-end turn auto-ends. This is
// the time before the player's first move of the turn (host-adjustable; default 40 s). A move
// never takes time away: the player keeps what is left, and has at least ROUND_END_FOLLOW_UP_MS
// (20 s; never longer than the host's setting) after each move, so an actively-playing player is never cut off.
// The same setting (its full time) is the time a player over the Leverage hand limit has to choose
// the card to discard (RULES_CHANGES.md #62): the host then discards a card drawn at random.
export const ROUND_END_TIMEOUT_MS = 40000;
export const ROUND_END_FOLLOW_UP_MS = 20000;

// Every other step a person owes (the setup claims, the roll, placing a piece, the actions, the
// meeple) has a time limit too, the "Time limit for each step" (host-adjustable; default 90 s; 0 is off).
// When it runs out the host makes the simplest legal move for the player; after that, the player's
// next steps in the same turn get ROUND_END_FOLLOW_UP_MS until they move again, except the actions,
// which always start with the full time. A feature of the online game, not a rule (session/hostSession.ts).
export const STEP_TIMEOUT_MS = 90000;

// ── Starting per-player components ───────────────────────────────────────────

export const STARTING_POWER_TOKENS = 3;
export const BELT_COUNT = 5;
export const TELEPORTER_COUNT = 4;
export const CONTROL_MODULE_MAX = 18; // modules numbered 1–18

// ── Limits and goal ───────────────────────────────────────────────────────────

export const MAX_CARDS_PLAYED_PER_TURN = 2;  // Leverage cards played per turn (see PLAY_ON_DRAW_COUNTS_TOWARD_LIMIT)
// The most Leverage cards a player may hold (RULES_CHANGES.md #62): a player given one more sees it,
// then discards one of their cards, the new one included (rules/handLimit.ts). An object so a
// simulator variant (`npm run sim -- --import`) can change it for one run; read it at call time.
export const LEVERAGE_HAND: { limit: number } = { limit: 5 };

// The free Leverage card at the end of each round (RULES_CHANGES.md #63; rules/cardDeal.ts): after
// every player has finished the round-end steps (and the game has not ended), each player in the
// new round's turn order takes the top card of the deck. An object so a simulator variant
// (`npm run sim -- --import`) can change it for one run; read it at call time.
export const ROUND_END_CARD: {
  /** Every player gets a free Leverage card at the end of each round (rules v0.71). Off: as in v0.70. */
  enabled: boolean;
  /**
   * Ore instead of the free card (RULES_CHANGES.md #68): with their round-end Done a player may
   * decline the free card and take Ore from the bank instead, chosen before the card is drawn.
   * 'minesPlusOne' (the rule, rules v0.71) = 1 Ore plus 1 per Mine in play (2, 3, 4: the price of
   * buying a card). Simulator variants: 'none' = no choice (the free card only, as first released
   * in 0.2.0); 'one' = 1 Ore; 'perMine' = 1 Ore per Mine in play.
   */
  oreInstead: 'none' | 'one' | 'perMine' | 'minesPlusOne';
} = { enabled: true, oreInstead: 'minesPlusOne' };

// The upgrades of the round end (RULES_CHANGES.md #74; rules/roundEndUpgrades.ts). An object so a
// simulator variant (`npm run sim -- --import`) can change it for one run, and a test in place; read
// it at call time.
export const ROUND_END_UPGRADES: {
  /**
   * One amount (rules v0.72): 1 upgrade per Mine in play plus the 2, 3 or 4 of the Mine's upgrade
   * point the meeple stands on, spent on any of the player's buildings and, only with a meeple on an
   * upgrade point, on one claim. Off, as in v0.71: the 1 per Mine all go to one building and never pay
   * for a claim, and the Mine's 2, 3 or 4 are a separate amount.
   */
  oneBucket: boolean;
} = { oneBucket: true };
export const MAX_CLAIMS_PER_BUILDING = 3;   // Control Modules on one building (all of its one owner's, #57)

// The Tesseracts (Bonus Tesseracts count) a player must show on their own turn to win, per player
// count: 4, and 3 with 5 or 6 players (RULES_CHANGES.md #66). Read it with tesseractsToWin, never
// directly and never as a literal.
export const TESSERACTS_TO_WIN: Readonly<Record<PlayerCount, number>> = { 2: 4, 3: 4, 4: 4, 5: 3, 6: 3 };

/** The Tesseracts to win a game of `playerCount` players (TESSERACTS_TO_WIN; a count outside 2-6 reads as the nearest). */
export function tesseractsToWin(playerCount: number): number {
  const n = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(playerCount))) as PlayerCount;
  return TESSERACTS_TO_WIN[n];
}

// Pieces pulled from stack 0 for each player during S5 of setup.
export const STARTING_PIECES_PER_PLAYER: Partial<Record<PieceType, number>> = {
  powerPlant: 1,
  plateFact: 1,
  blank: 2,
};

// ── Prices ────────────────────────────────────────────────────────────────────

// Mine purchase costs; index 0 = 2nd mine, index 1 = 3rd mine.
export const MINE_COSTS: [number, number] = [6, 18];
export const BELT_COST = 1;

// Card price: #mines currently on board + 1 (formula tunable — RULES_CHANGES.md #14).
export const cardCost = (mineCount: number): number => mineCount + 1;

// Teleporter price: teleporters currently on the board (all players) + 1, paid like any other
// purchase (change given back).
export const teleporterCost = (onBoard: number): number => onBoard + 1;

// Production Increase grants this many Control Module upgrade-units to spend this turn
// (claims and upgrades draw from this budget; never paid with materials). Tunable.
export const PRODUCTION_INCREASE_BUDGET = 4;

// Cards that resolve immediately on purchase (never enter the hand).
export const PLAY_ON_DRAW_CARDS: ReadonlySet<CardType> = new Set<CardType>([
  'overstockSupplies',
  'mineInspection',
  'solarFlare',
]);

// Whether a play-on-draw card counts toward the cards-played-per-turn limit (designer's
// decision: yes). When on, a play-on-draw card uses up one of the turn's plays if any are left,
// and still resolves when none are left; buying cards is never blocked by the limit.
export const PLAY_ON_DRAW_COUNTS_TOWARD_LIMIT = true;

// Digital-game allowance (RULES_CHANGES.md #59): after Done with actions, while the meeple is not
// placed yet, the player may go back to their actions step exactly as it was, with the material
// that moved back where it was (UNDO_END_ACTIONS, rules/goBack.ts). Only one step back. Not a rule
// of the printed game, so it is not part of the rules fingerprint; off removes the option.
export const GO_BACK_AFTER_ACTIONS = true;

// Digital-game allowance (RULES_CHANGES.md #69): after placing the turn's board piece (or a dropped
// Mine), until the dice are rolled, the player may take it back and place it again
// (UNDO_PLACE_PIECE, rules/goBack.ts). Not a rule of the printed game, so it is not part of the
// rules fingerprint; off removes the option.
export const GO_BACK_TO_PLACEMENT = true;

// Digital-game allowance (RULES_CHANGES.md #75): after placing the meeple, until the turn ends, the
// player may take it back and place it again (UNDO_PLACE_MEEPLE, rules/goBack.ts). Not a rule of the
// printed game, so it is not part of the rules fingerprint; off removes the option.
export const GO_BACK_TO_MEEPLE = true;

// Digital-game procedure (RULES_CHANGES.md #61): the round-end steps are taken by all players at the
// same time ("together"), with the results of one-at-a-time play: a free claim waits for the earlier
// players who may still claim, a Tesseract is broken down only in turn, and Bonus Tesseracts and the
// Tesseract victory are settled in round-end order (rules/roundEndTogether.ts). Off: one player
// after another, as before. Not a rule change, so it is not part of the rules fingerprint. An object
// so a simulator variant (`npm run sim -- --import`) can switch it for one run, and a test in place;
// read it at call time.
export const ROUND_END_PROCEDURE: { together: boolean } = { together: true };

// ── Leverage card counts ──────────────────────────────────────────────────────

export const CARD_COUNTS: Record<CardType, number> = {
  scoutingDrone: 6,
  shortSale: 4,
  embezzlement: 2,
  sinkHole: 6,
  overstockSupplies: 6,
  netSurplusSellOff: 4,
  changingPriorities: 6,
  productionIncrease: 6,
  mineInspection: 6,
  personalJetPack: 4,
  assetForfeiture: 4,
  rdTaxWriteOff: 4,
  solarFlare: 4,
};

// ── Production ────────────────────────────────────────────────────────────────

// Power Plant yield — the TOTAL tokens produced per the 1/2/5/10 chart in RULES.md.
// Tesseract may NOT be used in a Power Plant.
export const POWER_PLANT_BASE_YIELD = 1;                    // no material consumed
export const POWER_PLANT_MATERIAL_YIELD: Record<Exclude<Material, 'tesseract'>, number> = {
  ore: 2,   // chart row 2
  plate: 5, // chart row 5
  sphere: 10, // chart row 10
};

// Factory power cost per input consumed (Plate=1, Sphere=2, Tesseract=3).
export const FACTORY_POWER_COST: Record<Exclude<Material, 'ore'>, number> = {
  plate: 1,
  sphere: 2,
  tesseract: 3,
};

// ── Factory recipes (the single source of truth for inputs & products) ─────────
// Each factory's valid input sets, listed exactly (rulebook). `inputs` entries are
// sorted ascending by material value so they can be compared as multisets. This table
// governs BOTH what may be loaded into an input buffer and what allows a factory to
// operate — see production.ts (factoryProduct / canLoadMaterial). Power Plants are not
// here: they consume at most one ore/plate/sphere for tokens (POWER_PLANT_MATERIAL_YIELD)
// and can also run with no input, so their "recipe" is any single valid material.
export interface FactoryRecipeSet {
  readonly product: Material;
  readonly inputs: ReadonlyArray<ReadonlyArray<Material>>;
}
export const FACTORY_RECIPES: Partial<Record<PieceType, FactoryRecipeSet>> = {
  plateFact: {
    product: 'plate',
    inputs: [['ore']],
  },
  sphereFact: {
    product: 'sphere',
    inputs: [
      ['ore', 'plate'],
      ['plate', 'plate'],
    ],
  },
  tesseractFact: {
    product: 'tesseract',
    inputs: [
      ['ore', 'plate', 'sphere'],
      ['ore', 'sphere', 'sphere'],
      ['plate', 'sphere', 'sphere'],
      ['sphere', 'sphere', 'sphere'],
      ['plate', 'plate', 'sphere'],
    ],
  },
};

// Materials a Power Plant may consume (each on its own) for extra tokens.
export const POWER_PLANT_INPUTS: ReadonlyArray<Material> = ['ore', 'plate', 'sphere'];

// ── Bonus Tesseracts ──────────────────────────────────────────────────────────

export const bonusesEnabled = true;

// The three Bonus Tesseracts, in the order the rulebook lists them.
export type BonusKind = 'investor' | 'beltWeaver' | 'factoryEmpire';
export const BONUS_KINDS: readonly BonusKind[] = ['investor', 'beltWeaver', 'factoryEmpire'];

// The Bonus Tesseracts not used, per player count (RULES_CHANGES.md #66): Belt Weaver is not used
// with 5 or 6 players, so nobody can hold it. Read it with bonusInPlay.
export const BONUS_TESSERACTS_NOT_USED: Readonly<Record<PlayerCount, readonly BonusKind[]>> = {
  2: [],
  3: [],
  4: [],
  5: ['beltWeaver'],
  6: ['beltWeaver'],
};

/** Whether a Bonus Tesseract can be held in a game of `playerCount` players (bonuses on, and not on BONUS_TESSERACTS_NOT_USED). */
export function bonusInPlay(playerCount: number, kind: BonusKind): boolean {
  if (!bonusesEnabled) return false;
  const n = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(playerCount))) as PlayerCount;
  return !BONUS_TESSERACTS_NOT_USED[n].includes(kind);
}

export const BONUS_THRESHOLDS = {
  investor: 10,     // highest claiming Control Module must be ≥ this
  beltWeaver: 8,    // longest valid belt chain must have ≥ this many belts
  factoryEmpire: 6, // most distinct claimed buildings must be ≥ this
} as const;

// ── Smart-bot evaluation weights (bots/evaluateState.ts) ──────────────────────
// Importance multipliers for the state-evaluation features the smart bot scores
// candidate moves with. Tuning the bot = changing these numbers and re-running
// the simulator, never rewriting logic. Features are added one milestone at a
// time (see CLAUDE.md "Smart Bot Creation"); only the implemented ones appear.
export const BOT_WEIGHTS = {
  // Tesseracts toward the 4-Tesseract win. Non-linear and dominant: closing the
  // last gap matters far more than the first Tesseract.
  winProgress: 100,
  // Expected per-roll output value of owned buildings: P(module rolled | dice
  // count) × value produced, summed over claims. Rewards claiming/upgrading
  // buildings whose module fits the current dice-sum distribution.
  production: 6,
  // Value of material sitting in my output buffers (collectable next round). Below
  // inventoryValue so OPERATE_BUILDING pays off yet COLLECT stays a net gain.
  bufferedOutput: 0.06,
  // Value my meeple is positioned to harvest this round (collect + operate-then-
  // collect, or a mine resource). Steers meeple placement; kept small (with
  // bufferedOutput, the sum stays under inventoryValue so collecting is positive).
  meepleHarvest: 0.03,
  // Value of retained cheap-claim capacity (low control modules). Makes the bot claim
  // selectively — fewer, stronger buildings — and save cheap modules for the late,
  // high-value Tesseract-factory claim instead of burning them on early buildings.
  // Weight 4 chosen by sweep: ~80% vs the prior bot (same-seed control ~43%); 6 adds nothing.
  claimReserve: 4,
  // Power income of the best owned power plant. The bot is chronically power-starved
  // (can't run Tesseract conversions), so this drives it to upgrade its power plant onto
  // a hittable number. Weight 22 from a multi-seed sweep (step-function: ~91% vs prior
  // bot, control ~36%); the curve plateaus past ~20, so 22 sits safely on the peak.
  power: 22,
  // Inventory value — materials are fuel, not the goal, so a small weight
  // discounts it. Mirrors the board-exhaustion tiebreak's resource metric.
  inventoryValue: 0.1,
} as const;

// ── Piece connection-point geometry ──────────────────────────────────────────
//
// Every single-hex piece shares a 12-position perimeter grid: 2 equidistant
// points per edge, 6 edges → 12 positions (clockwise from position 0).
// Double-hex pieces (mine) use positions 0–11 for hex 0 and 12–23 for hex 1.
//
// When two adjacent hexes share an edge their 2 positions on that edge align
// with the neighbour's 2 positions on the opposite-facing edge (reversed order)
// — this is how material moves between pieces without explicit "bridge" logic.
//
// Piece types differ only by which positions are active and what role each plays.
// All 12 (or 24) positions are always present; disabled means nothing attaches.

// Role of each position on a piece's perimeter grid.
export type PointRole =
  | 'belt'          // belt connection point — belts may start/end here
  | 'input_buffer'  // material intake for a building (one per input slot)
  | 'output_buffer' // material output for a building (one per output slot)
  | 'ore_output'    // mine ore exit point (material flows to aligned belt/input)
  | 'disabled';     // grid position exists but nothing attaches here

export interface PointDef {
  readonly position: number; // 0–11 for single hex; 0–11 hex 0, 12–23 hex 1 for mine
  readonly role: PointRole;
  // Flip enabled: false to deactivate a point during playtesting — no code change needed.
  readonly enabled: boolean;
}

export interface MeepleSlot {
  readonly type: 'resource' | 'upgrade';
}

// Full layout descriptor for one piece type. Rules code reads a placed piece's layout with
// pieceTemplate(piece) (PIECE_TEMPLATES by type; each mine by id, MINE_TEMPLATES);
// nothing in rules/ hardcodes positions or roles.
export interface PieceTemplate {
  readonly kind: PieceType;
  readonly hexCount: 1 | 2;
  readonly points: ReadonlyArray<PointDef>;
  readonly meepleSlots?: ReadonlyArray<MeepleSlot>;
}


// Build all 12 PointDefs for a single-hex piece from individual position roles.
// Confirmed physical geometry — pointy-top hex (left/right edges are vertical):
//   Position 0 (#1 in game docs) = left edge, lower point; clockwise, 2 per edge.
//   Edges in order: left(0-1) → upper-left(2-3) → upper-right(4-5)
//                 → right(6-7) → lower-right(8-9) → lower-left(10-11)
//   Game docs use 1-indexed #1–#12; code uses 0-indexed (doc #N → index N-1).
function points12(
  r: readonly [PointRole, PointRole, PointRole, PointRole, PointRole, PointRole,
               PointRole, PointRole, PointRole, PointRole, PointRole, PointRole],
): ReadonlyArray<PointDef> {
  return r.map((role, i) => ({ position: i, role, enabled: role !== 'disabled' }));
}

// Per-edge builder used only for mine helpers where both positions on an edge share a role.
function singleHexPoints(
  roles: readonly [PointRole, PointRole, PointRole, PointRole, PointRole, PointRole],
): PointDef[] {
  return roles.flatMap((role, edge) => [
    { position: edge * 2,     role, enabled: true },
    { position: edge * 2 + 1, role, enabled: true },
  ]);
}

// Mine hex 0: rich side.  Internal edge 0 disabled; 5 external edges × 2 ore_output.
function mineHex0Points(): PointDef[] {
  return singleHexPoints([
    'disabled',
    'ore_output', 'ore_output', 'ore_output', 'ore_output', 'ore_output',
  ]);
}

// Mine hex 1: lean side.  Position IDs 12–23. Only the listed positions are ore outputs;
// every other lean-hex position is disabled. Edge 3 (positions 18, 19) is internal (toward
// hex 0) and is always disabled. (adjAt uses the matching mine edge convention so flow
// lines up with the drawn points.)
function mineHex1Points(oreOutputs: ReadonlyArray<number>): PointDef[] {
  return Array.from({ length: 12 }, (_, i) => {
    const position = 12 + i;
    const role: PointRole = oreOutputs.includes(position) ? 'ore_output' : 'disabled';
    return { position, role, enabled: role !== 'disabled' };
  });
}

// Which mine is which: setup gives the three mines these ids (mine 1 starts on the board,
// mines 2 and 3 cover stacks 2 and 3).
export type MineId = 'mine-1' | 'mine-2' | 'mine-3';

// Ore outputs on each mine's LEAN (second) hex, per the printed pieces (RULES_CHANGES.md #32).
// Mine 1's lean hex has the two curved tracks ending at 15, 17, 23 — in the designer's
// numbering (counting from the shared edge) positions #4, #8, #12, every-other external
// edge. Mines 2 and 3 have nothing printed on their lean hex, so ore leaves them only from
// the rich hex. Tunable: list positions 12–23 (never 18 or 19, the shared edge).
export const MINE_LEAN_ORE_OUTPUTS: Readonly<Record<MineId, ReadonlyArray<number>>> = {
  'mine-1': [15, 17, 23],
  'mine-2': [],
  'mine-3': [],
};

// ── PIECE_TEMPLATES ───────────────────────────────────────────────────────────
// Single source of truth for all piece geometry.
// Position numbering: see points12() above.
// Rotation maps the position-0 edge to an absolute hex direction at placement time.

export const PIECE_TEMPLATES: Record<PieceType, PieceTemplate> = {

  // ── Blank ───────────────────────────────────────────────────────────────────
  // All 12 positions are belt points — pure routing piece.
  blank: {
    kind: 'blank', hexCount: 1,
    points: points12(['belt','belt','belt','belt','belt','belt','belt','belt','belt','belt','belt','belt']),
  },

  // Building pieces: every hole on the printed piece that is not an input or output is a
  // belt point any player may use, whoever has claimed the building (RULES_CHANGES.md #30).
  // Hole positions measured from the models (public/models, converted from the designer's
  // AMS print file); src/engine/__tests__/pieceModels.test.ts fails if they ever disagree.

  // ── Plate Factory ───────────────────────────────────────────────────────────
  // #1=input · #8=output · #3,#4,#5,#6,#9,#10,#11,#12=belt · #2,#7 no hole
  plateFact: {
    kind: 'plateFact', hexCount: 1,
    points: points12([
      'input_buffer', 'disabled',      // #1, #2  (left edge)
      'belt',         'belt',           // #3, #4  (upper-left edge)
      'belt',         'belt',           // #5, #6  (upper-right edge)
      'disabled',     'output_buffer',  // #7, #8  (right edge)
      'belt',         'belt',           // #9, #10 (lower-right edge)
      'belt',         'belt',           // #11, #12 (lower-left edge)
    ]),
  },

  // ── Sphere Factory ──────────────────────────────────────────────────────────
  // #1,#3=input · #8=output · #4,#5,#6,#10,#11,#12=belt · #2,#7,#9 no hole
  sphereFact: {
    kind: 'sphereFact', hexCount: 1,
    points: points12([
      'input_buffer', 'disabled',      // #1, #2  (left edge)
      'input_buffer', 'belt',           // #3, #4  (upper-left edge)
      'belt',         'belt',           // #5, #6  (upper-right edge)
      'disabled',     'output_buffer',  // #7, #8  (right edge)
      'disabled',     'belt',           // #9, #10 (lower-right edge)
      'belt',         'belt',           // #11, #12 (lower-left edge)
    ]),
  },

  // ── Tesseract Factory ───────────────────────────────────────────────────────
  // #1,#3,#12=input · #8=output · #4,#5,#10,#11=belt · #2,#6,#7,#9 no hole
  tesseractFact: {
    kind: 'tesseractFact', hexCount: 1,
    points: points12([
      'input_buffer', 'disabled',      // #1, #2  (left edge)
      'input_buffer', 'belt',           // #3, #4  (upper-left edge)
      'belt',         'disabled',       // #5, #6  (upper-right edge)
      'disabled',     'output_buffer',  // #7, #8  (right edge)
      'disabled',     'belt',           // #9, #10 (lower-right edge)
      'belt',         'input_buffer',   // #11, #12 (lower-left edge)
    ]),
  },

  // ── Power Plant ─────────────────────────────────────────────────────────────
  // #1=input · no output buffer (power tokens go to inventory) · #3,#4,#5,#6,#9,#10,#11,#12=belt
  // · #2,#7,#8 no hole
  powerPlant: {
    kind: 'powerPlant', hexCount: 1,
    points: points12([
      'input_buffer', 'disabled',      // #1, #2  (left edge)
      'belt',         'belt',           // #3, #4  (upper-left edge)
      'belt',         'belt',           // #5, #6  (upper-right edge)
      'disabled',     'disabled',       // #7, #8  (right edge — no output)
      'belt',         'belt',           // #9, #10 (lower-right edge)
      'belt',         'belt',           // #11, #12 (lower-left edge)
    ]),
  },

  // ── Mine ────────────────────────────────────────────────────────────────────
  // Double-hex piece. NO belt connection points — belts never touch a mine directly.
  // Hex 0 (rich, positions 0–11):   internal edge 0 disabled; 5 external × 2 ore_output.
  // Hex 1 (lean, positions 12–23):  internal edge 3 disabled; ore outputs per mine
  //   (MINE_LEAN_ORE_OUTPUTS). This entry is MINE 1's layout; mines 2 and 3 differ only on
  //   the lean hex — always read a placed piece's layout with pieceTemplate(piece).
  // Which hex is rich vs lean is set by the mine's rotation at placement.
  // Meeple slots: 1 resource point + 1 upgrade point (separate from connection points).
  mine: mineTemplate('mine-1'),
};

function mineTemplate(id: MineId): PieceTemplate {
  return {
    kind: 'mine', hexCount: 2,
    points: [...mineHex0Points(), ...mineHex1Points(MINE_LEAN_ORE_OUTPUTS[id])],
    meepleSlots: [{ type: 'resource' }, { type: 'upgrade' }],
  };
}

// Each mine's own layout (they differ on the lean hex).
export const MINE_TEMPLATES: Readonly<Record<MineId, PieceTemplate>> = {
  'mine-1': PIECE_TEMPLATES.mine,
  'mine-2': mineTemplate('mine-2'),
  'mine-3': mineTemplate('mine-3'),
};

// The layout of one piece: by type, except that each mine has its own (by id). A mine with
// an unknown id (hand-built test boards) uses mine 1's layout.
export function pieceTemplate(piece: { readonly type: PieceType; readonly id: string }): PieceTemplate {
  if (piece.type === 'mine') return MINE_TEMPLATES[piece.id as MineId] ?? PIECE_TEMPLATES.mine;
  return PIECE_TEMPLATES[piece.type];
}
