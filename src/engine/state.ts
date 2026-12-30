// GameState and all supporting types.
// All interfaces use readonly fields — applyAction() returns new state, never mutates.

import type { PieceType, Material, CardType, PlayerCount } from './config';
import type { RngState } from './rng';
import type { ActionsUndo, PlacementUndo } from './rules/goBack';

export type { PieceType, Material, CardType, PlayerCount, RngState };

export type PlayerId = 0 | 1 | 2 | 3 | 4 | 5;

// Axial hex coordinates (flat-top or pointy-top — renderer decides orientation).
export interface HexCoord {
  readonly q: number;
  readonly r: number;
}

// A single buffer (input or output) on a board piece.
// slots.length = number of material slots (e.g., 2 for Sphere factory input).
// null in a slot means the slot is empty.
export interface Buffer {
  readonly slots: ReadonlyArray<Material | null>;
  // The Teleporters on this buffer, by slot (RULES_CHANGES.md #55): entry i is the owner of the
  // Teleporter on input i (an output has one slot, entry 0). A missing or null entry means none;
  // kept without trailing nulls, so [] means no Teleporter. Read it through rules/teleporters.ts.
  readonly teleporters: ReadonlyArray<PlayerId | null>;
}

// A piece that has not yet been placed on the board (sits in a stack or mine pool).
// Rotation is not tracked here — players freely choose orientation when placing.
export interface UnplacedPiece {
  readonly id: string;
  readonly type: PieceType;
}

// A piece sitting on the hex grid.
// claims: each entry is one Control Module placed on this building (≤3 per player).
// input: null for mines (no input) and blanks (no buffers).
// output: null for power plants (tokens go to inventory) and blanks.
// rotation: 0–5 (60° steps clockwise). For single-hex pieces, maps edge 0 to this
//   hex direction. For mines (2-hex), the secondary hex occupies this neighbour.
//   Absent means 0.
export interface BoardPiece {
  readonly id: string;
  readonly type: PieceType;
  readonly coord: HexCoord;
  readonly rotation?: number;
  readonly claims: ReadonlyArray<{
    readonly ownerId: PlayerId;
    readonly controlModule: number;
  }>;
  readonly input: Buffer | null;
  readonly output: Buffer | null;
}

// One of the three face-down stacks.
// Stack 0 is available from game start.
// Stacks 1 and 2 unlock when mines 2 and 3 respectively enter play.
export interface PieceStack {
  readonly index: 0 | 1 | 2;
  readonly available: boolean;
  readonly pieces: ReadonlyArray<UnplacedPiece>; // index 0 = top of stack
}

export interface Player {
  readonly id: PlayerId;
  readonly controlModules: ReadonlyArray<number>; // unplaced modules (1–18 at game start)
  readonly meepleOnPieceId: string | null;        // null = not yet placed this round
  readonly meepleSlotIndex: number | null;        // 0=resource,1=upgrade for mines; null otherwise
  readonly powerTokens: number;
  readonly inventory: Readonly<Record<Material, number>>;
  readonly beltsRemaining: number;
  readonly teleportersRemaining: number;
  readonly hand: ReadonlyArray<CardType>;
  readonly bonusTesseracts: Readonly<{
    investor: boolean;
    beltWeaver: boolean;
    factoryEmpire: boolean;
  }>;
  // The upgrades left this round end (RULES_CHANGES.md #74, rules/roundEndUpgrades.ts): 1 per Mine in
  // play plus the 2 / 3 / 4 of a Mine's upgrade point (slot 1) under the meeple. Spent on upgrades
  // (1 per module step, any own building) and on one claim (controlModule − mineCount + 1).
  // With ROUND_END_UPGRADES.oneBucket off (v0.71) only the 1 per Mine, for upgrades of one building.
  readonly freeUpgradesRemaining: number;
  // v0.71 only (always null with one bucket): the building the end-of-round upgrades are locked to.
  readonly freeUpgradePieceId: string | null;
  // v0.71 only (always 0 with one bucket): the separate credits from a Mine's upgrade point.
  readonly freeActionCredits: number;
  // True when the player may not claim (any more) this round end: the claim is made, or, with one
  // bucket, the meeple did not stand on an upgrade point. False outside the round end. Ask
  // mayStillClaim (rules/roundEndUpgrades.ts) instead of reading it.
  readonly freeClaimUsed: boolean;
  // True once this player has operated their meeple building during the current
  // roundEnd phase — a building may be operated at most once per round end.
  readonly meepleOperatedThisRound: boolean;
  // Cumulative per-game tallies for the end-of-game stats screen (not used by any rule).
  // Everything else on the stats screen is derived from live state; these three count events
  // that leave no trace (cards leave the hand, upgrades overwrite the module).
  readonly stats: {
    readonly cardsPurchased: number; // BUY_CARD draws
    readonly cardsPlayed: number;    // cards resolved (explicit PLAY_CARD + play-on-draw)
    readonly modulesUpgraded: number; // UPGRADE_BUILDING actions
  };
}

// A belt token placed by a player on a board piece, linking two perimeter
// connection points. fromPoint and toPoint are 0-indexed positions on the
// piece's 12-point grid (doc #N → index N-1).
export interface Belt {
  readonly id: string;
  readonly ownerId: PlayerId;
  readonly pieceId: string;
  readonly fromPoint: number;
  readonly toPoint: number;
}

// A factory activated by a roll and awaiting its OWNER's decision to operate or skip.
// Every player whose factory matched the roll gets an entry (not just the active player),
// so a roll on anyone's turn never spends your power/materials without your consent.
export interface PendingFactoryOp {
  readonly pieceId: string;
  readonly ownerId: PlayerId;
}

// The three Bonus Tesseract measures of one player: highest Control Module in play (Investor),
// buildings owned (Factory Empire), longest belt chain (Belt Weaver; 0 below the bonus threshold's
// belt count). See rules/scoring.ts bonusMeasures.
export interface BonusMeasures {
  readonly investor: number;
  readonly empire: number;
  readonly chain: number;
}

// The round end taken together (GameState.roundEnd). Plain JSON, kept small for the save link.
export interface RoundEndTogether {
  // Players who have finished their round-end steps (END_ACTIONS), in the order they finished.
  readonly done: ReadonlyArray<PlayerId>;
  // Per player id: the bonus measures at the start of this round end. Bonuses are worked out with
  // these for the players after the pointer, so what they did in parallel counts only in turn.
  readonly base: ReadonlyArray<BonusMeasures>;
}

export type TurnPhase =
  | 'setupClaimPF'  // setup S7a: each player claims a Plate Factory (round-robin)
  | 'setupClaimPP'  // setup S7b: each player claims a Power Plant (reverse round-robin)
  | 'placePiece'    // step 1: place a board piece from an available stack
  | 'roll'          // step 2: roll dice (N dice = N mines), resolve production
  | 'actions'       // step 3: buy/place belts, cards, mines, teleporters, exchange
  | 'placeMeeple'   // step 4: place meeple on owned building or mine upgrade point
  | 'roundEnd'      // end-of-round: free upgrades, rotate start player
  | 'cardDeal';     // after the round end, before the next round: the free Leverage cards are out
                    // and a discard or a free Overstock Supplies is still open (#63, rules/cardDeal.ts)

/** One player's share of the free Leverage cards at the end of a round (#63). */
export interface FreeCard {
  readonly player: PlayerId;
  /** The card taken (into the hand, or played at once when it is played as soon as drawn); null: none (deck and discard pile empty, or Ore taken instead). */
  readonly card: CardType | null;
  /** Ore received instead of the card (#68, ROUND_END_CARD.oreInstead); 0 otherwise. */
  readonly ore: number;
}

/** The last hand-out of free Leverage cards (#63): kept until the next one. */
export interface FreeCardDeal {
  /** The round that began after it (GameState.round at the hand-out). */
  readonly round: number;
  /** In dealing order (the new round's turn order). */
  readonly dealt: ReadonlyArray<FreeCard>;
}

export interface GameState {
  readonly seed: number;
  // The seeded RNG as setup left it; advanced only when the discard pile is shuffled into a new
  // Leverage deck (cards.ts withDrawableDeck, RULES_CHANGES.md #48). Dice are not drawn from it.
  readonly rng: RngState;
  readonly playerCount: PlayerCount;
  readonly players: ReadonlyArray<Player>;
  readonly board: ReadonlyArray<BoardPiece>;
  readonly stacks: readonly [PieceStack, PieceStack, PieceStack];
  // Mines 2 and 3 before they are placed (either auto-drop or purchased).
  readonly unplacedMines: ReadonlyArray<UnplacedPiece>;
  readonly mineCount: number;             // mines currently on the board (starts at 1)
  readonly globalTeleporterCount: number; // teleporters currently on the board, all players (for pricing)
  readonly cardDeck: ReadonlyArray<CardType>;
  readonly cardDiscard: ReadonlyArray<CardType>;
  readonly turnOrder: ReadonlyArray<PlayerId>;
  readonly activePlayerIndex: number; // index into turnOrder
  readonly round: number;             // 1-indexed
  readonly phase: TurnPhase;
  readonly lastRoll: ReadonlyArray<number> | null; // dice values from most recent ROLL_DICE
  readonly belts: ReadonlyArray<Belt>;
  // True once a belt with an end facing a Mine ore exit is placed this turn; resets at turn start.
  readonly mineBeltPlacedThisTurn: boolean;
  // IDs of belts placed during the current actions phase (enables bulk undo).
  readonly beltsPlacedThisTurn: ReadonlyArray<string>;
  // Mines that have been auto-dropped but not yet physically placed on the board.
  // When non-empty, the player must use PLACE_MINE (not PLACE_PIECE) in the placePiece phase; it is
  // also placed before an Overstock Supplies piece from the stack it lies on (RULES_CHANGES.md #70).
  readonly pendingMineIds: ReadonlyArray<string>;
  // The stack the active player drew from in this place-a-piece step (DRAW_PIECE), whose top
  // piece they must now place; null before the draw. Only set in the placePiece phase, and
  // only when more than one stack was open. Saves from before the draw step have no field:
  // read it as `state.drawnStackIndex ?? null` (rules/pieces.ts drawnStack).
  readonly drawnStackIndex?: 0 | 1 | 2 | null;
  // Factories (any owner) that matched the roll and await their owner's operate/skip choice.
  // Populated on ROLL_DICE; must be emptied (each entry OPERATEd or SKIPped, by its owner)
  // before the active player may END_ACTIONS. Power Plants auto-operate, except one with its
  // owner's teleporter on an empty input: the owner chooses what to supply (operate only; skip
  // only once it cannot run — RULES_CHANGES.md #45).
  readonly pendingFactoryOps: ReadonlyArray<PendingFactoryOp>;
  // ── Per-turn card tracking ────────────────────────────────────────────────────
  // Leverage cards played this turn (max MAX_CARDS_PLAYED_PER_TURN); a play-on-draw card counts
  // when there is a play left (PLAY_ON_DRAW_COUNTS_TOWARD_LIMIT).
  readonly cardsPlayedThisTurn: number;
  // Pieces drawn by Overstock Supplies (play-on-draw) awaiting placement via PLACE_OVERSTOCK_PIECE,
  // in order: 3 a card, more when another one is bought while some wait (RULES_CHANGES.md #71).
  readonly overstockPieces: ReadonlyArray<UnplacedPiece>;
  // Remaining Control Module upgrade-units from Production Increase this turn (0 = card not
  // active). Claims cost (module − mineCount + 1) and upgrades cost (new − old), drawn from
  // this budget; never paid with materials.
  readonly productionIncreaseBudget: number;
  // Production Increase allows at most 1 CLAIM regardless of remaining budget.
  readonly productionIncreaseClaimedThisTurn: boolean;
  // Set by END_ACTIONS when it leads to the meeple step: what the move changed, so the player may
  // go back to their actions exactly as they were (UNDO_END_ACTIONS, rules/goBack.ts; a digital-game
  // allowance, RULES_CHANGES.md #59). Dropped by every other move, and when a room is saved or
  // taken over (session/save.ts toSave, the host's start): absent in older saves.
  readonly actionsUndo?: ActionsUndo;
  // Set by the turn's PLACE_PIECE or PLACE_MINE when it leads to the roll: how to take the piece back,
  // so the player may place it again until the roll (UNDO_PLACE_PIECE, rules/goBack.ts; a digital-game
  // allowance, RULES_CHANGES.md #69). Dropped by every other move, and wherever actionsUndo is.
  readonly placementUndo?: PlacementUndo;
  // The round end taken together (RULES_CHANGES.md #61, ROUND_END_PROCEDURE.together): present only
  // in the roundEnd phase. While it is, `activePlayerIndex` is the POINTER: the first player in
  // `turnOrder` who has not finished; the players after it may already act. Absent in a roundEnd
  // state from an older save or with the procedure off: then the players before the pointer count
  // as finished and the base measures are read from the board as it is (rules/roundEndTogether.ts).
  readonly roundEnd?: RoundEndTogether | null;
  // ── The free Leverage card at the end of a round (RULES_CHANGES.md #63, rules/cardDeal.ts) ──
  // Phase cardDeal only: the players whose free Overstock Supplies is still to be drawn and placed,
  // in turn order (the one placing now has left the list; `activePlayerIndex` names them while
  // `overstockPieces` holds their pieces).
  readonly cardDeal?: { readonly overstock: ReadonlyArray<PlayerId> };
  // The last hand-out (who got which card, or Ore): set by it, kept until the next one.
  readonly freeCards?: FreeCardDeal;
  // Ore instead of the free card (#68, ROUND_END_CARD.oreInstead): the players who chose it with
  // their round-end Done (END_ACTIONS take 'ore'); cleared by the hand-out.
  readonly oreInstead?: ReadonlyArray<PlayerId>;
  // ── End-game ──────────────────────────────────────────────────────────────────
  // gameOver: true once the game has ended (either win condition).
  // winner: set to the winning PlayerId on an outright win; null if tied or ongoing.
  // tiedWinners: populated on a shared-win board-exhaustion result.
  // gameOverReason: 'tesseracts' = 4-Tesseract win; 'boardExhausted' = point win.
  readonly gameOver: boolean;
  readonly winner: PlayerId | null;
  readonly tiedWinners: ReadonlyArray<PlayerId>;
  readonly gameOverReason: 'tesseracts' | 'boardExhausted' | null;
}
