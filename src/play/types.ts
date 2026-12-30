// Public types of the play controller.

import type { CardType, Material } from '../engine/config';
import type { PieceType, PlayerId } from '../engine/state';
import type { Ghost, Target } from '../table/types';
import type { TileSymbol, TileSymbolRow } from './tileSymbols';

/** The steps whose big button the device presses by itself after a countdown (autoContinue.ts). */
export type AutoStep = 'roll' | 'endTurn';

export interface Item {
  id: string;
  label: string;
  detail?: string;
  enabled: boolean;
  reason?: string;
  danger?: boolean;
  /** Bank items: the price in material value, as the engine charges it (absent when there is none, e.g. all Mines are in). */
  price?: number;
  /** Hand items: how many copies of this Leverage card are in the hand. */
  count?: number;
  /** Running a building: the materials this choice hands over from my inventory (none for a plain run). */
  materials?: Material[];
  /** At the end of the round: the symbol of this entry, the same as on the lit tile (tileSymbols.ts). */
  symbol?: TileSymbol;
}

/**
 * Running a building that has my teleporter on its input and an empty input slot: what it holds,
 * what it needs, and my materials. The ways to run it are the items beside it (one per listed move).
 */
export interface SupplyView {
  /** "The Tesseract Factory needs a Sphere and a Plate to run." */
  heading: string;
  /** Its input slots: what lies there now (null = empty). */
  slots: (Material | null)[];
  /** My materials now. */
  have: Record<Material, number>;
  /** When no supplied run is offered: why, in words; null otherwise. */
  missing: string | null;
}

/** What is currently "picked up". */
export interface Selection {
  kind: 'tile' | 'mine' | 'overstock' | 'drone' | 'building' | 'belt' | 'card' | 'teleporter' | 'meeple' | 'module' | 'exchange';
  label: string;
}

export interface TrayEntry {
  module: number;
  /**
   * 'skipped': in the tray but below the number of Mines in play, so it can never be rolled and
   * can no longer be placed (shown greyed out, never lit; a tap says why).
   */
  state: 'onBoard' | 'inTray' | 'lit' | 'skipped';
  cost?: string;
  /** A skipped module: its label for screen readers (why it is skipped). */
  label?: string;
  /** A lit module: what using it costs, in upgrades (0 = free). */
  upgradeCost?: number;
}

export interface Prompt {
  id: string;
  anchor: Target;
  title: string;
  detail: string;
  options: Item[];
  /** The supply chooser, when my teleporter is on the building's input and a slot is empty. */
  supply: SupplyView | null;
  /** On another player's turn: what happens when the time runs out. */
  timeout: string | null;
}

/**
 * I hold more Leverage cards than the limit and must discard one (RULES_CHANGES.md #62): a prompt
 * that cannot be dismissed. Two steps: tap a card (choose(`discard:<card>`)), then the confirm
 * button (choose(`discard:confirm`)). The cards offered are the discards legalActions lists.
 */
export interface DiscardView {
  /** "Too many Leverage cards". */
  title: string;
  /** "You hold 6 Leverage cards and may keep 5. Choose one to discard." */
  text: string;
  /** One entry per card kind in my hand, in hand order (`count` copies); `isNew`: the card received last is of this kind. */
  cards: (Item & { card: CardType; text: string; isNew: boolean; selected: boolean })[];
  /** "Discard Sink Hole" once a card is chosen; disabled (with the reason) before. */
  confirm: Item;
  /** Others who must discard too, in words, or null. */
  also: string | null;
}

export interface PlayView {
  step: 'setup' | 'place' | 'roll' | 'actions' | 'meeple' | 'roundEnd' | 'waiting' | 'over';
  /** The rulebook's four steps (of the active player's turn); null outside them. */
  stepIndex: 1 | 2 | 3 | 4 | null;
  myTurn: boolean;
  activePlayer: PlayerId | null;
  /** One sentence telling the player what to do now. */
  instruction: string;
  /**
   * Standing remarks beside the instruction, at a round end taken together (#61): a claim that
   * waits, upgrades that do not count for the Bonus Tesseracts yet, a win that waits, a module that
   * cannot be rolled but can be upgraded now. Empty otherwise.
   */
  notes: string[];
  /**
   * My round-end steps: what can be done at each lit tile, as rows of symbols (tileSymbols.ts).
   * Absent outside them.
   */
  tileSymbols?: TileSymbolRow[];
  /** The big button. `ends`: pressing it ends the step (Done with actions, End turn, the round-end Finish). */
  primary: { label: string; enabled: boolean; hint?: string; ends?: true } | null;
  /**
   * My roll step or my end of turn with nothing picked up: the big button is the only thing left to
   * press, so the device may press it after a countdown (autoContinue.ts). `key` names this step of
   * this turn (a new key starts a new countdown). Absent otherwise.
   */
  autoStep?: { step: AutoStep; key: string } | null;
  /** Everything that should glow on the table. */
  targets: Target[];
  /**
   * Things that answer a tap without glowing (another belt beside the chosen one): where a tap is
   * nearer one of these than a glowing target, the table picks it.
   */
  quietTargets?: Target[];
  /** Preview tile or mine awaiting confirm. */
  ghost: Ghost | null;
  /** The piece (or Mine) this player is placing now and the rotation selected for it; absent when nothing is being placed. `pieceId`: which one it is (its look follows from that), when known. */
  placing?: { pieceType: PieceType; rotation: number; pieceId?: string } | null;
  /**
   * `label`: what confirming does, when the generic wording would not say it ("Remove this belt").
   * `cancelLabel`: what the ✕ does, when "Cancel" would not say it ("Drop the rest of the route");
   * its name and title. `note`: one short line beside the ✕ that the player should know before
   * pressing it ("Belts already laid stay"). A planned belt route shows its ✕ beside the choices
   * on a phone (turnBar.ts confirmBar).
   */
  confirmBar: { confirm: boolean; rotate: boolean; cancel: boolean; label?: string; cancelLabel?: string; note?: string } | null;
  selection: Selection | null;
  /** Building (or belt) menu. */
  menu: {
    anchor: Target; title: string; subtitle?: string; items: Item[]; supply?: SupplyView | null;
    /** A line about the building itself, e.g. that my Control Module on it cannot be rolled. */
    note?: string;
  } | null;
  /** My 18 Control Modules. A lit module is chosen with choose(`module:<n>`). */
  tray: TrayEntry[];
  /**
   * Claiming or upgrading: the step is "tap a glowing Control Module in the tray" (each lit module
   * sends the move at once), so the table view shows the tray as a chooser in the middle of the
   * screen. Absent (false) in every other step, also where a module is lit for another reason.
   */
  trayChooser?: boolean;
  /** Belt, Leverage card, Mine, teleporter, exchange: price, enabled, reason when not. */
  bank: Item[];
  /**
   * Plate, Sphere and Tesseract in my materials (ids `inv:<material>`): pressing one offers to
   * break it down into smaller materials; disabled ones carry the reason. Empty when not seated.
   */
  inventory: Item[];
  /** The total value of my materials (each material at its value), null when not seated. */
  totalValue: number | null;
  hand: (Item & { card: CardType; text: string })[];
  /** Operate-or-skip decisions I owe, even on other players' turns. */
  prompts: Prompt[];
  /** My discard over the hand limit (#62), in any step and on any turn; absent or null when none is due. */
  discard?: DiscardView | null;
  /** A list the current flow needs (Scouting Drone's pile, exchange options, ...). */
  choices: { title: string; items: Item[] } | null;
  /**
   * A planned belt route (Lay a belt), in order from its first point: each belt with its tier,
   * own = from the supply, buy = can be bought now, cant = not yet. null when no route is planned.
   */
  route: { pieceId: string; from: number; to: number; tier: 'own' | 'buy' | 'cant' }[] | null;
  /** Lay a belt: the start point chosen, waiting for the end point (null otherwise). */
  beltStart: { pieceId: string; point: number } | null;
  /**
   * Lay a belt, start chosen: the route to the lit end point under the mouse or pen (hover(), never
   * touch), as `route` would show it after a tap there. Only a look: a tap still plans it. null when
   * no end point is hovered.
   */
  hoverRoute: { pieceId: string; from: number; to: number; tier: 'own' | 'buy' | 'cant' }[] | null;
  /**
   * Going back one step (chosen with choose(id)); absent when the engine does not list it: "Back to
   * actions" in my meeple step, right after Done with actions (UNDO_END_ACTIONS, #59), or "Move the
   * piece" in my roll step, right after placing it (UNDO_PLACE_PIECE, #69), or "Move meeple" once my
   * meeple is down, beside End turn (UNDO_PLACE_MEEPLE, #75).
   */
  back?: Item | null;
  /**
   * My round-end steps, when the engine lists Ore instead of the free Leverage card for me (#68):
   * the second way to finish (chosen with choose(id)), beside the big button, which then finishes
   * taking the card. `ore`: the Ore I would receive. Absent or null otherwise.
   */
  oreInstead?: (Item & { ore: number }) | null;
  /** The spot chosen for my meeple, awaiting confirmation (a building: slot null; a Mine point: 0 or 1). */
  meeplePick: { pieceId: string; slot: 0 | 1 | null } | null;
  /** Short "why not" after touching something unlit, or the last refusal. */
  hint: string | null;
}
