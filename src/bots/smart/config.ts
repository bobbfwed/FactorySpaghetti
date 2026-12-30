// The priorities and switches of the Hard Bot (the Smart Bot until 2026-11-28) and of the Medium
// and Easy Bots built on the same procedure. Starts from the balanced play style (styles/style.ts
// BASE_STYLE); every change from it is a measured step in docs/SMART_BOT_LOG.md. The switches
// exist so a candidate change can be measured against the current bot in the simulator
// (an --import file builds the candidate with makeSmartBot({ ...SMART_STYLE, switch: true })).

import type { Style } from '../styles/style';
import { BASE_STYLE } from '../styles/style';

export interface SmartConfig extends Style {
  /** Spend nothing on long-term investments (belts, teleporters, cards, Mines) when the board is about to run out. */
  readonly endgameThrift: boolean;
  /** Extra worth (× a real Tesseract) of taking a Bonus Tesseract away from another player; 0 = off. */
  readonly denyWeight: number;
  /** Value Power Tokens less as the board runs out (they score no points). */
  readonly endgamePower: boolean;
  /** Empty the shortest stack (end the game sooner) when ahead on points. */
  readonly hurryWhenAhead: boolean;
  /** Spend the Mine upgrade point's credits as one plan (a claim together with the upgrades left over). */
  readonly planCredits: boolean;
  /** Weight of keeping a drawn building away from where it would fit another player (0 = off). */
  readonly placeDeny: number;
  /** In the last round, value materials at their points only (no premium for the next recipe). */
  readonly endgamePoints: boolean;
  /** One Tesseract from the win: value the power and inputs of the last run much more. */
  readonly closer: boolean;
  /** Extra worth (× the Investor's worth) of locking The Investor at module 18. */
  readonly lockBonus: number;
  /** Most search steps for one Belt Weaver route (a node budget, never the clock: speed on phones). */
  readonly weaveBudget: number;
  /** Measurement only: turn one feature off to see what it is worth (never set in play). */
  readonly ablate?: { readonly dice?: boolean; readonly supply?: boolean; readonly power?: boolean };
  /**
   * How Leverage cards are judged (docs/SMART_BOT_LOG.md, "Leverage cards from the position").
   * 'position': what a card does for the bot in this position, now and over its next turn or two,
   * used for every card decision (play, buy, discard, and the simulator's card-or-Ore choice).
   * 'table': a fixed worth per card kind and a play threshold (the Hard Bot until 2026-12-16; the
   * simulator keeps it as 'greedy-table' to measure against).
   */
  readonly cardValuation: 'position' | 'table';
  /** Measurement only: with 'position', take these card decisions the 'table' way (never set in play). */
  readonly tableFor?: { readonly play?: boolean; readonly buy?: boolean; readonly discard?: boolean; readonly ore?: boolean; readonly preRoll?: boolean };

  /**
   * One amount of upgrades at the round end (RULES_CHANGES.md #74; without it neither switch does
   * anything). 'plan': the claim and the upgrades are chosen together (../roundEndPlan.ts); 'steps':
   * the best claim first, then the best upgrade, one at a time.
   */
  readonly roundEndUpgrades: 'plan' | 'steps';
  /** What a Mine's upgrade point is worth to the meeple. 'plan': what it adds to the best plan; 'single': the best single claim or upgrade its 2, 3 or 4 pay for. */
  readonly upgradePoint: 'plan' | 'single';

  // ── Level switches (Medium and Easy Bots; docs/SMART_BOT_LOG.md "Hard, Medium and Easy"). With
  // the Hard Bot's values (HARD_LEVEL below) they change nothing.

  /**
   * The Investor climb, 0–1. At 1 (Hard) The Investor is worth something on the way up to
   * Control Module 18 even before the bot leads, and most at 18 (where it is kept for good). At 0
   * it counts only while the bot holds the highest module: it races the leader by one but does
   * not climb towards 18 for its own sake. Between, a blend of the two.
   */
  readonly investorClimb: number;
  /**
   * A narrow view of the board: buildings farther than `radius` (hex distance) from its two
   * starting buildings count `outside` times their worth (claims, belts, Teleporters). null = the
   * whole board.
   */
  readonly home: { readonly radius: number; readonly outside: number } | null;
  /**
   * Imperfect choices: at this rate a choice among scored options (where to place, what to draw,
   * what to claim or upgrade, where the meeple goes) takes a good-but-not-best option instead, one
   * within `mistakeMargin` × the best score. Decided by a hash of the state, never Math.random.
   */
  readonly mistakeRate: number;
  readonly mistakeMargin: number;
  /** At this rate an optional purchase or play is overlooked for now (a Mine, a Teleporter, a belt, a card). */
  readonly forgetRate: number;
  /** How sharply Control Modules are judged by the dice odds: 1 = the true odds, 0 = every reachable sum equally likely. */
  readonly diceSharpness: number;
  /** Plan recipes: keep the materials of the next recipe back and value its inputs fully (false: neither). */
  readonly saveForRecipes: boolean;
  /** At this rate a roll of its Plate or Sphere Factory or Power Plant on another player's turn is let pass (never a Tesseract run). */
  readonly missRunRate: number;
}

/** The level switches at the Hard Bot's values: the procedure exactly as measured in the log. */
export const HARD_LEVEL = {
  investorClimb: 1,
  home: null,
  mistakeRate: 0,
  mistakeMargin: 0,
  forgetRate: 0,
  diceSharpness: 1,
  saveForRecipes: true,
  missRunRate: 0,
} as const satisfies Partial<SmartConfig>;

export const SMART_STYLE: SmartConfig = {
  ...BASE_STYLE,
  id: 'greedy',
  label: 'Hard Bot',
  // Go for the Bonus Tesseracts: each is weighed above a real Tesseract (attempt 3e took the Bonus
  // Hunter's weights; 5a raised The Investor to 2.0 and Factory Empire to 1.7 Tesseracts; the
  // sweep brought Factory Empire back to 1.4 in 11e). Belt Weaver at 1.2 (≥ 1) means the bot lays
  // deliberately long chains for it. One more claimed building is worth 5 (5a).
  bonusWeight: { investor: 2, beltWeaver: 1.2, factoryEmpire: 1.4 },
  breadth: 5,
  // Attempt 8f (kept, weight sweep): a smaller bias for the Mine upgrade point (3 -> 1).
  meepleUpgrade: 1,
  // Attempt 6d (kept, weight sweep): buy teleporters more reluctantly (appetite 0.5 -> 0.2).
  teleporterAppetite: 0.2,
  // Attempt 9c (kept, weight sweep): a Power Token is worth 1.6 in material value, not 1.2.
  powerValue: 1.6,
  // Attempt 7b (kept, weight sweep): buy a Leverage card only when the cards left are worth well
  // over the price on average (appetite 0.35 -> 0).
  cardAppetite: 0,
  maxRouteBelts: 4, // attempt 10c (kept, weight sweep): back to routes of at most 4 belts
  endgameThrift: false,
  denyWeight: 0,
  endgamePower: false,
  hurryWhenAhead: false,
  planCredits: false,
  placeDeny: 0,
  endgamePoints: false,
  closer: true, // attempt 4d (kept)
  lockBonus: 0,
  weaveBudget: 1500, // attempt 5e (kept for speed: no measurable loss, worst decision far lower)
  cardValuation: 'position',
  roundEndUpgrades: 'plan',
  upgradePoint: 'plan',
  ...HARD_LEVEL,
};

/** The Hard Bot with the fixed card table it used until 2026-12-16 (simulator only, 'greedy-table'). */
export const TABLE_STYLE: SmartConfig = {
  ...SMART_STYLE,
  id: 'greedy-table',
  label: 'Hard Bot (card table)',
  cardValuation: 'table',
};

/**
 * The Medium Bot: the same procedure, a steady all-round player. Values the Bonus Tesseracts a
 * little below a real one and does not chase them (no long Belt Weaver chain, no climb towards
 * Control Module 18: it races the leader for The Investor but does not climb for its own sake),
 * looks mostly at the buildings around its start, plans belt routes of at most 3 belts, judges the
 * dice a little less sharply, and now and then takes a good-but-not-best move or overlooks a
 * purchase. Its other priorities are the Hard Bot's. Every value
 * was set by measurement (docs/SMART_BOT_LOG.md, "Hard, Medium and Easy").
 */
export const MEDIUM_STYLE: SmartConfig = {
  ...SMART_STYLE,
  id: 'medium',
  label: 'Medium Bot',
  // A real Tesseract is worth 37 + 6 per Tesseract held to the bot (23 points + its plan
  // premium); a Bonus Tesseract at weight w is worth 23 × w: The Investor 34.5, Factory Empire
  // 32 — a little below a real one. Belt Weaver below 1: no deliberate long chain.
  bonusWeight: { investor: 1.5, beltWeaver: 0.6, factoryEmpire: 1.4 },
  investorClimb: 0,
  maxRouteBelts: 3,
  diceSharpness: 0.9,
  home: { radius: 6, outside: 0.8 },
  mistakeRate: 0.1,
  mistakeMargin: 0.15,
  forgetRate: 0.05,
};

/**
 * The Easy Bot: the same procedure with a casual player's shortcomings. It plays a small corner
 * of the board (its starting buildings and the few near them), mostly ignores the Bonus
 * Tesseracts, lays only short belt routes, judges Control Modules by the dice only roughly,
 * does not plan its recipes or save up for the last Tesseract run, lets some rolls of its
 * factories pass, often takes a worse-but-reasonable move or overlooks a Mine, a Teleporter,
 * a belt or a card, and judges its Leverage cards by a fixed table, not by the position.
 */
export const EASY_STYLE: SmartConfig = {
  ...SMART_STYLE,
  id: 'easy',
  label: 'Easy Bot',
  bonusWeight: { investor: 0.25, beltWeaver: 0.2, factoryEmpire: 0.25 },
  investorClimb: 0,
  breadth: 1.5,
  maxRouteBelts: 2,
  lookAheadDice: 0,
  diceSharpness: 0.4,
  closer: false,
  home: { radius: 2, outside: 0.25 },
  mistakeRate: 0.65,
  mistakeMargin: 0.7,
  forgetRate: 0.2,
  saveForRecipes: false,
  missRunRate: 0.3,
  // A casual player does not read the position for its Leverage cards: the fixed table (2026-12-16).
  cardValuation: 'table',
  // Nor does it plan its round-end upgrades: the claim first, then the best upgrade left (2026-12-30).
  roundEndUpgrades: 'steps',
  upgradePoint: 'single',
};
