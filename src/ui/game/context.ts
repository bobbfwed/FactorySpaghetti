// What every part of the table game screen reads while it draws: the app controller, the room as
// this device last saw it, the play controller's view, and the screen's own small UI state
// (which panels are open). Parts are plain functions from this context to elements.

import type { AppController } from '../../app/controller';
import type { CardType } from '../../engine/config';
import type { GameState, PlayerId } from '../../engine/state';
import type { PlayController, PlayView } from '../../play';
import type { AutoView } from '../../play/autoContinue';
import type { Room, SeatColor } from '../../session/room';
import type { Target } from '../../table/types';
import { COLORS } from '../icons';
import type { Feel } from './feel';
import type { BonusKey } from './bonusInfo';
import type { LockReason } from './lockedView';

export type SheetTab = 'tray' | 'cards' | 'log' | 'rules';
export type SideTab = 'log' | 'rules' | 'bonuses';

/** A notice in the strip over the table (closes by itself). `mine`: it only says that a Mine dropped. */
export interface Announcement { seq: number; seat: number; text: string; mine?: boolean }

export interface UiState {
  menuOpen: boolean;
  /** Desktop: the right-hand panel. */
  side: SideTab | null;
  /** Phone: the bottom sheet is pulled up. */
  sheetOpen: boolean;
  /** Phone: the bottom bar (upright) or the side panel (sideways) is hidden to a slim strip; one flag for both, so turning the phone keeps it (sheetDrag.ts). */
  sheetHidden: boolean;
  /** Phone: a finger is dragging the bar now (it shows its content, not the hidden strip, meanwhile). */
  sheetDragging: boolean;
  sheetTab: SheetTab;
  /** The hand card shown large. */
  card: CardType | null;
  /** The opponent whose details are open. */
  seat: number | null;
  /** The game-over card is put away to look at the table. */
  overHidden: boolean;
  topDown: boolean;
  /** Dice are still tumbling on the table: the "Rolled N" chip waits for them to land. */
  diceRolling: boolean;
  /** The player just closed the phone sheet themselves (the screen then leaves it closed for the current choice). */
  sheetUserClosed: boolean;
  /** The player put away the "cannot store the game" strip (shown again if storage recovers and fails again). */
  storeDismissed: boolean;
  /** What the last roll produced (shown on the roll chip until the next roll). */
  rollOutcome: { seq: number; roller: number; total: number; dice: number[]; text: string } | null;
  /** The same lines for the log, by move number. */
  rollNotes: Record<number, string>;
  /** Phone: the full turn order is open. */
  queueOpen: boolean;
  /** Desktop on a narrow touch screen: the hand panel is open. */
  handOpen: boolean;
  /** A Leverage card that was played as soon as it was drawn, or a Mine that dropped: said on the table for everyone. */
  announce: Announcement | null;
  /** The roll outcome is shown in full (after a roll, or when its chip is tapped); otherwise the small chip. */
  rollOpen: boolean;
  /** The Bonus Tesseract details open (bonusUi.ts): the bonuses shown, or null. */
  bonus: readonly BonusKey[] | null;
  /** The Leverage cards played are shown (cardPlaysPanel.ts): the play shown by its move number, or null for the card on top of the discard pile. */
  plays: { seq: number | null } | null;
  /** The information card shown (aboutCard.ts): the part, the reason a tap there gave, and whether the player asked for it (a menu's "About" entry) rather than tapped. */
  about: { target: Target; reason: string | null; asked: boolean } | null;
  /** Information cards opened by a tap are off for the game with this seed (this page only, never stored), or null. */
  aboutOffSeed: number | null;
  /** The player has been told once where to turn the cards back on. */
  aboutOffTold: boolean;
  /** Phone held sideways on a short screen: the instruction is shown in full (a tap on its one line). */
  instrOpen: boolean;
}

export function initialUi(): UiState {
  return { menuOpen: false, side: null, sheetOpen: false, sheetHidden: false, sheetDragging: false, sheetTab: 'tray', card: null, seat: null, overHidden: false, topDown: false, diceRolling: false, sheetUserClosed: false, storeDismissed: false, rollOutcome: null, rollNotes: {}, queueOpen: false, handOpen: false, announce: null, rollOpen: false, bonus: null, plays: null, about: null, aboutOffSeed: null, aboutOffTold: false, instrOpen: false };
}

/** What the interface may ask of the play controller (the moves a player makes). */
export type PlayInput = Pick<PlayController, 'tap' | 'choose' | 'primary' | 'confirm' | 'cancel' | 'rotate'>;

/** Animation speed, sound and vibration settings, and whether this device can vibrate. */
export interface FeelCtl {
  readonly settings: Feel;
  set(patch: Partial<Feel>): void;
  readonly canVibrate: boolean;
}

export interface Ctx {
  ctrl: AppController;
  room: Room;
  game: GameState;
  /** My seat (= engine player id), or null when watching. */
  me: number | null;
  /** The play controller's view of the displayed state; nothing is lit while the picture lags the newest state. */
  view: PlayView;
  /** Moves. While the picture lags the newest state, any of these just catches the picture up. */
  play: PlayInput;
  feel: FeelCtl;
  /** The picture is still catching up with the newest state (animations playing or waiting). */
  busy: boolean;
  /** Why input is locked now (lockedView.ts); null or absent: unlocked. */
  lock?: LockReason;
  /** Jump straight to the newest state. */
  skip(): void;
  /** The next round's turn order from the engine, when known (for "Round N+1: X starts"). */
  upcomingOrder?: readonly PlayerId[] | null;
  ui: UiState;
  phone: boolean;
  /** Phone layout on a window wider than tall: the sheet becomes a panel on the right. */
  landscape: boolean;
  /** Redraw the interface after a change to `ui`. */
  redraw(): void;
  /** Camera controls (no-ops until the table has loaded). */
  camera: { rotate(steps: 1 | -1): void; recenter(): void; topDown(on: boolean): void };
  /** The table's short notice (a tap on a Control Module or the Power Tokens in the tray says what it is for); absent where none is shown. */
  notice?: (text: string) => void;
  /** Set while this device could not load the look of the board (the table shows another one): try again now. */
  themeFailed?: (() => void) | null;
  /** The countdown that presses the big button by itself (autoContinueUi.ts); absent where none runs. */
  auto?: { view: AutoView | null; wait(): void } | null;
  /** The big button (and Finish with Ore beside it) has just taken another meaning: shown greyed, takes no press yet (pressGuard.ts StepWatch). */
  bigPaused?: boolean;
}

export function seatColor(room: Room, seat: number | null | undefined): SeatColor {
  return (seat !== null && seat !== undefined ? room.seats[seat]?.color : undefined) ?? 'blue';
}

export function seatHex(room: Room, seat: number | null | undefined): string {
  return COLORS[seatColor(room, seat)];
}

export function seatName(room: Room, seat: number | null | undefined): string {
  if (seat === null || seat === undefined) return '';
  return room.seats[seat]?.name || `Player ${seat + 1}`;
}

export function activePlayer(game: GameState): PlayerId | null {
  return game.turnOrder[game.activePlayerIndex] ?? null;
}

/** "8 s" / "1:05" for a countdown. */
export function clock(ms: number | null): string {
  if (ms === null) return '';
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`;
}
