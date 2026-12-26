// The game screen: the 3D table filling the window with the HTML interface over it.
//
// Wiring: every room update goes to the table (setGame, seat colours) and to the play controller
// (update); every change of the play controller's view goes to the table (glowing targets, the
// ghost tile) and redraws the HTML in place; a tap on the table goes to the play controller; the
// play controller's moves go to the session, and a refusal comes back as play.refused(...).
// HTML anchored to pieces (building menu, prompts, confirm bar) is positioned from
// table.screenPosition() after each redraw and after each table frame (camera moves).
// The 3D table is the page's one table (../tableHost.ts), borrowed when this screen opens (the 3D
// library is a separate chunk, loaded on the first borrow).
//
// N8: room updates pass through the stage (./stage.ts, the playback queue). The table and the
// panels show the *displayed* room, which lags the newest while moves are animated; lit targets,
// the primary button, menus, prompts and the confirm bar come from the newest state and are only
// offered once the picture has caught up (any input before that just catches it up).

import './game.css';
import type { AppController, AppState } from '../../app/controller';
import type { Action } from '../../engine/actions';
import type { GameState, PieceType, PlayerId } from '../../engine/state';
import { PlayController, reshuffledBy, targetKey } from '../../play';
import type { Room } from '../../session/room';
import { withStepDeadlineOf, withoutIntroWait } from '../../session/room';
import { busyView, introWaitView, lockReasonOf, pausedView, type LockReason } from './lockedView';
import { pausePanel } from './pausePanel';
import type { PlayerColor, RouteSegment, Table, Target, ViewInsets } from '../../table/types';
import { BELT_SNAP_MOUSE_PX, BELT_SNAP_TOUCH_PX } from '../../table/pick';
import { connectionBanner } from '../common';
import type { Child } from '../dom';
import { h, morph } from '../dom';
import type { View } from '../menuView';
import { tableFailed } from '../viewPref';
import { borrowTable } from '../tableHost';
import { ThemeKeeper, warmTheme } from '../tableTheme';
import { DEFAULT_THEME, themeOf, type ThemeId } from '../../themes';
import { takeBackdrop } from '../backdrop/backdropMount';
import { gameEntry } from '../backdrop/backdrop';
import { bankPanel } from './bank';
import type { Announcement, Ctx, FeelCtl, PlayInput } from './context';
import { activePlayer, clock, initialUi, seatColor, seatHex, seatName } from './context';
import type { Flash } from './feedback';
import { errorStrip, flashMarkers, rollChip, skipButton, storageStrip } from './feedback';
import { appliedSince, refusalIsStale, type SentMove } from './refusals';
import { outcomesOf, outcomeText, rollSeqsIn, update as updateOutcome, type RollOutcome } from './rollOutcome';
import { journalFrom } from '../../session/journal';
import { planTransition } from '../../table/transition';
import { tableSeat } from '../../table/seat';
import type { Feel, Haptic } from './feel';
import { canVibrate, deviceStorage, loadFeel, onFeelChange, prefersReducedMotion, saveFeel, vibrate } from './feel';
import { pageVoice } from '../voice/voice';
import { GameVoiceTracker, cuedLine } from '../voice/gameEvents';
import { isHumanControlled } from '../../session/room';
import { movingPortals, onPortalMotionChange } from '../portalPref';
import { isGuideOpen, onGuideOpen } from '../guide/open';
import { isIntroOpen, onIntroOpen } from '../intro/open';
import { FxLayer } from './fx';
import { pageSound } from './sound';
import { HANDOVER_TIMES, Stage, type Shown, type StageHost } from './stage';
import { SPEED_FACTOR } from '../../table/playback';
import { StepWatch, clickCounts, observe, type Control, type Press, type PressStart, type Seen } from './pressGuard';
import { placeAll, type AnchorItem, type Pt } from './anchors';
import { refusalText } from '../../app/gameText';
import { DUR } from '../../table/transition';
import { cameraButtons, gameMenu, menuButton } from './gameMenu';
import { queueView } from './queueView';
import { mineBeforeOverstock, revealedStack, togetherActive, upcomingTurnOrder } from '../../engine';
import { mineDropText, waitingMineLabel } from '../../session/mineDrop';
import { liveDuringLag, togetherStarts } from './roundEndLive';
import type { Preview as TablePreview } from '../../table/types';
import type { Preview as WirePreview } from '../../session/preview';
import { gameOverCard } from './gameOver';
import { ringDash } from './pieces';
import { buildingMenu, cardModal, choicesPanel } from './popovers';
import { askCard, placeAskCard, promptCards } from './prompts';
import { BAR_HIDDEN, attachSheetDrag, barNeeds, comesBack, contentHeight, insetsReframe, naturalSheetHeight, settledInset, type BarNeeds } from './sheetDrag';
import { keepTurnChipInView, seatChips, seatDetails, seatPlates } from './seats';
import { edgeTabs, sidePanel } from './sidePanel';
import { bigButtonOf, confirmBar, turnBar } from './turnBar';
import { handPopover, phoneSheet, yourPanel } from './yourArea';
import { bonusClosed, bonusPopover, bonusStrip } from './bonusUi';
import { celebrations, createFanfare } from './tesseractFanfare';
import { fitHand } from './handFit';
import { syncMarquees } from './marquee';
import { carve } from './freeArea';
import { icon } from '../icons';
import { applyTutorMarks, foldPhoneTip, placeTipEdges, placeTutorCard, tutorCard, tutorMarkers, tutorNow, tutorRoute, type TutorNow } from './tutor';
import { onTutorModeChange, tutorMode } from '../tutorPref';
import { AutoContinue, type AutoFacts } from '../../play/autoContinue';
import { autoFacts } from './autoContinueUi';
import { lineBottoms, snapToWholeLines, syncScrollFades, watchScrollFades, wholeLines } from './scrollFade';
import { W } from '../../play/words';
import { PlacePreview, litBoxes } from './placePreview';
import { beltWire, routeFromWire } from './beltPreview';
import { hoverFor, liveOther, ownWireStep, resendAfter } from './previewSync';
import { chatSlot } from '../chat/chatDock';
import { chooserEffects, chooserOpen, moduleChooser } from './moduleChooser';
import { discardPrompt, syncDiscardFocus } from './discardPrompt';
import { freeCardNotice } from './freeCardNotice';
import { rowAt, rowBoxes, symbolPills } from './symbolPills';
import { EdgeHints, edgeFeed, glideTime, glowColor, plainArea, withoutPointGlows, type FreeArea } from './edgeHints';
import { TrayHints } from './trayHints';
import { cardPlaysPanel, openPlays, playNotice, syncPlaysFocus } from './cardPlaysPanel';
import { aboutGlideTo, aboutPanel, aboutTap, askAbout, hurriedBetweenRounds, phoneCardPlace, syncAboutFocus } from './aboutCard';

/** Phone layout below this width, or when the window is portrait and narrow. */
const PHONE_MAX_W = 760;
const FLASH_MS = 2600;
const TOAST_MS = 4500;
/** A card played as soon as it was drawn stays announced this long (or until closed). */
const ANNOUNCE_MS = 10_000;
/** The roll outcome stays open this long after it appears (or until the first tap on the table). */
const ROLL_OPEN_MS = 6000;
/** Floating panels the board is framed clear of (desktop, phone). The notices at the top are not: each closes with one tap on its ✕ ([data-dismiss]). */
const DESK_PANELS = '.tg-roll.has-line, .tg-bank, .tg-choices, .tg-confirm.docked, .tg-tutor, .tg-bstrip';
// On the phone the column of camera buttons is cut away too, so no lit target ends up under one.
// The phone's Tip card is not: folded, it moves clear of what it marks (tutor.ts placePhoneTip),
// and unfolded it may cover the board for a moment, so it never makes the board move.
const PHONE_PANELS = '.tg-roll.has-line, .tg-choices, .tg-confirm.docked, .tg-hud.phone .tg-cam';
/** Besides those panels, the hints at the edge for lit things out of view keep clear of these (edgeHints.ts). */
const EDGE_KEEP_CLEAR = '.tg-edgetabs, .tg-queue.desk .tg-qlist, .tg-hud.phone .tg-tutor, .tg-hud.phone .tg-roll';
/** Below this room (px) a desktop information card takes its compact form (one-row footer, small picture). */
const ABOUT_TIGHT_PX = 360;
/** Smallest tile size when framing on a phone, so tiles stay comfortable to tap (pinch out for more). */
const PHONE_MIN_TILE_PX = 64;

/** Below this height the desktop panels leave too little table, so the phone layout is used. */
const PHONE_MAX_H = 560;

/** The phone's closed bottom bar is as tall as its content, at most this (px, and share of the window's height). */
const SHEET_REST_MAX = { px: 350, share: 0.47 } as const;
/** The camera frames the board again for the closed bar only when its height changed by more than this (px). */
const SHEET_REFRAME_PX = 24;

/** The order the end of the round and the next round use (engine), or null if it cannot be worked out. */
function safeUpcoming(g: GameState): readonly PlayerId[] | null {
  try { return upcomingTurnOrder(g); } catch { return null; }
}

/** A pressed move control shows "Sending…" when the host has not answered after this long. */
const SENDING_AFTER_MS = 400;

/** The page exposes window.__game (for scripted checks) only in development or with ?debug. */
function debugWanted(): boolean {
  try { return import.meta.env.DEV || new URLSearchParams(location.search).has('debug'); } catch { return false; }
}

export function isPhoneLayout(): boolean {
  const w = window.innerWidth, hgt = window.innerHeight;
  return w < PHONE_MAX_W || hgt < PHONE_MAX_H || (hgt > w * 1.2 && w < 900);
}

function isLandscapePhone(): boolean {
  return isPhoneLayout() && window.innerWidth > window.innerHeight;
}

interface Rect { left: number; top: number; right: number; bottom: number }

export interface GameDebug {
  readonly table: Table | null;
  readonly play: PlayController;
  /** What the interface offers now (nothing lit while the picture is catching up). */
  readonly view: PlayController['view'];
  /** The picture shows the newest state (no animation playing or waiting). */
  readonly drained: boolean;
  /** Moves can be made now (drained, or a round end taken together: roundEndLive.ts). */
  readonly live: boolean;
  /** Milliseconds until the newest state is fully shown. */
  readonly lag: number;
  /** seq of the room on screen. */
  readonly shownSeq: number;
  /** Inputs that arrived while the picture lagged (each only caught the picture up). */
  readonly blocked: number;
  /** Refusals not shown because the room already showed the move made. */
  readonly staleRefusals: number;
  /** Other players' previews on this table now, by seat (null: none). */
  readonly previews: Record<number, unknown>;
  /** Other players' belts being planned, as drawn on this table now, by seat (null: none). */
  readonly routePreviews: Record<number, unknown>;
  readonly stage: Stage;
  readonly feel: FeelCtl;
  readonly ui: ReturnType<typeof initialUi>;
  /** Page (client) coordinates of a table target, or null when it is not on screen. */
  point(t: Target): { x: number; y: number } | null;
  redraw(): void;
  free(): Rect;
}

export function tableGameView(ctrl: AppController): View {
  const root = h('div', { class: 'tg' });
  // The page's 3D table (tableHost.ts) is borrowed into this element; input on it bubbles here.
  const canvas = h('div', { class: 'tg-canvas' });
  const hud = h('div', { class: 'tg-hud' });
  const toast = h('div', { class: 'tg-toast', attrs: { role: 'status', 'aria-live': 'polite' }, hidden: true });
  const loading = h('div', { class: 'tg-loading' }, h('span', { class: 'spinner' }), 'Setting up the table…');
  const fx = new FxLayer();
  root.append(canvas, hud, fx.el, toast, loading);

  // ── Feel: animation speed, sound, vibration ─────────────────────────────────
  let feelState: Feel = loadFeel(deviceStorage(), prefersReducedMotion());
  // The page's one sound (sound.ts), shared with the turn reminder; it outlives this view.
  const sound = pageSound();
  sound.enabled = feelState.sound;
  const feel: FeelCtl = {
    get settings() { return feelState; },
    set(patch) {
      const before = feelState;
      feelState = { ...feelState, ...patch };
      saveFeel(deviceStorage(), feelState);
      sound.enabled = feelState.sound;
      if (feelState.speed !== before.speed) stage.setSpeed(feelState.speed);
      if (patch.vibrate) haptic('confirm');
    },
    canVibrate: canVibrate(),
  };
  const haptic = (kind: Haptic): void => vibrate(kind, feelState);
  const unlockAudio = (): void => sound.unlock();
  // The spoken voice (ui/voice): the same lines as the text view (gameEvents.ts), said when the
  // picture reaches the move; a line that belongs to a cue starts a moment after it. The last round
  // is said with its banner (below).
  const voice = pageVoice();
  const voiceTracker = new GameVoiceTracker({ lastRound: false });
  voice.warmGame();
  /** A bot plays this device's seat ("Autoplay my seat", or the host's autopilot): nothing is said for it. */
  const botPlaysMe = (): boolean => {
    const me = ctrl.mySeat, r = room ?? ctrl.room;
    return ctrl.state.autoplay || (me !== null && !!r && !isHumanControlled(r.seats[me]));
  };
  // Tesseracts and Bonus Tesseracts gained: banner, pips and the bonus card's flight (tesseractFanfare.ts).
  const fanfare = createFanfare({
    hud, me: () => ctrl.mySeat, phone: () => phone, name: p => seatName(room ?? ctrl.room!, p), color: p => seatHex(room ?? ctrl.room!, p),
    reduced: () => feelState.speed === 'off' || prefersReducedMotion(),
    sound: cue => {
      sound.play(cue);
      // A spectator hears only the game over (as on the text view, gameEvents.ts).
      try {
        if (cue === 'lastRound' && ctrl.mySeat !== null && !botPlaysMe()) voice.say('round.last', { afterCue: true });
      } catch { /* the voice is optional */ }
    },
  });
  root.append(fanfare.el, fanfare.live);
  // A tap anywhere ends the last-round announcement at once (and still does what it does).
  root.addEventListener('pointerdown', () => fanfare.dismiss(), true);

  const ui = initialUi();
  let table: Table | null = null;
  let disposed = false;
  let room: Room | null = null;
  let lastState: AppState | null = null;
  let gameJson = '';
  let seat: number | null | undefined;
  let colorsKey = '';
  /** The table still shows the start menu's board, which keeps its colours until it is cleared away (stage.ts clearFirst). */
  let colorsHeld = false;
  let targetsKey = '';
  /** Whether the table snaps taps to lit connection points ('belt') or not (''). */
  let snapKey = '';
  let ghostKey = '';
  let lastTap: Target | null = null;
  let flash: Flash | null = null;
  let phone = isPhoneLayout();
  let portrait = window.innerHeight > window.innerWidth;
  let queued = 0;
  let insetsKey = '';
  let free: Rect = { left: 8, top: 80, right: window.innerWidth - 8, bottom: window.innerHeight - 260 };
  /** The information card's room on a desktop (measureFree): the free area, also clear of the side tabs, the bank and the player's panel. */
  let cardFree: Rect = free;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  /** Where the last table tap was (a hint it causes is shown there). */
  let tapToastAt: { x: number; y: number; t: number; target: Target | null } | null = null;
  /** The spot the shown toast stands beside (null: its default place), to place it again after a resize. */
  let toastAnchor: { target: Target | null; x: number; y: number } | null = null;
  let lastHint: string | null = null;
  /** The phone sheet was closed by the player while these modules were lit: do not reopen it for them. */
  let sheetDismissedFor: string | null = null;
  // Double-tap guard (pressGuard.ts): what each move control showed, and when the picture last changed.
  let seenByEl = new WeakMap<Element, Seen>();
  let stateChangedAt = -1e9;
  /** When the big button waits because it has just taken another meaning (pressGuard.ts), and the redraw at the end of that. */
  const stepWatch = new StepWatch();
  let pauseTimer: ReturnType<typeof setTimeout> | null = null;
  // A move in flight: which control was pressed and when, to show "Sending…" after a moment.
  let pressedEl: Element | null = null;
  let sendStartedAt = 0;
  let sendingTimer: ReturnType<typeof setTimeout> | null = null;
  let lastPending = false;
  const anchorCache = new Map<string, Target | null>();
  let litCache: { view: unknown; list: { key: string; t: Target }[] } = { view: null, list: [] };
  let autoOpened = false;
  /** The tray chooser's pop, focus and nudge (moduleChooser.ts). */
  const chooserFx = chooserEffects();
  let boardSize = 0;
  /** The room on screen (from the stage) and the controller that describes it while it lags. */
  let shownRoom: Room | null = null;
  const displayPlay = new PlayController({ send: (): void => undefined, names: (id): string => seatName(room ?? ctrl.room!, id) });
  let displayGame: GameState | null = null;
  let displaySeat: number | null = null;
  let blocked = 0;
  /** Refusals dropped because the move had been made anyway (refusals.ts). */
  let staleRefusals = 0;
  let lastCannotStore = false;
  // Previews (unconfirmed choices): mine, as shown and sent; others', with the move number they belong to.
  let routeKey = '';
  /** The tutorial's suggested line on the table now, as JSON ('' for none). */
  let tipLineKey = '';
  let ownPreviewKey = '';
  /** What was last sent of my preview (piece, meeple or belts), as JSON; '' for nothing. */
  let ownWireKey = '';
  const otherPreviews = new Map<number, { p: WirePreview; seq: number }>();
  const shownPreviewKeys = new Map<number, string>();
  /** Other players' belts being planned, as drawn now, by seat (JSON of the table's RoutePreview). */
  const shownRouteKeys = new Map<number, string>();
  /** The last roll's outcome (events of the roll, then runs and skips of what it activated). */
  let outcome: RollOutcome | null = null;
  let promptIds = new Set<string>();
  let flashTimer: ReturnType<typeof setTimeout> | null = null;
  let announceTimer: ReturnType<typeof setTimeout> | null = null;
  /** The move number of the last card play announced (each is announced once). */
  let lastPlayNotice = -1;
  let rollTimer: ReturnType<typeof setTimeout> | null = null;
  /** The player has dragged or zoomed the table (until they press Re-centre). */
  let userCamera = false;
  /** The phone's information card whose part was last slid into view (placeAboutPhone), so it slides once per card. */
  let aboutGlidedFor: string | null = null;
  const offs: (() => void)[] = [];
  /** Keeps the table at the room's look, and tries again when it could not be loaded. */
  const themes = new ThemeKeeper(() => schedule());
  offs.push(() => themes.dispose());
  let downAt: { x: number; y: number } | null = null;
  /** Where the last tap on the table ended (page coordinates), to match it with a symbol row. */
  let lastUpAt: { x: number; y: number; t: number } | null = null;
  /** The tap hit a glowing target (or a part of a glowing piece): it keeps its meaning. */
  const isLitHit = (hit: Target | null): boolean => {
    if (!hit) return false;
    const keys = new Set(play.view.targets.map(targetKey));
    return keys.has(targetKey(hit)) || ('pieceId' in hit && keys.has(targetKey({ kind: 'piece', pieceId: hit.pieceId })));
  };
  canvas.addEventListener('pointerdown', (e) => {
    downAt = { x: e.clientX, y: e.clientY };
    // The first tap on the table puts away what floats over it for reading: the roll outcome and,
    // on the phone, the opened turn order.
    if (ui.rollOpen || ui.queueOpen) { ui.rollOpen = false; ui.queueOpen = false; schedule(); }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (downAt && e.buttons && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 8) userCamera = true;
  });
  canvas.addEventListener('pointerup', (e) => { downAt = null; lastUpAt = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('wheel', () => { userCamera = true; }, { passive: true });

  // ── Play controller ─────────────────────────────────────────────────────────
  const send = (action: Action): void => {
    const client = ctrl.state.online?.client;
    if (!client) { refuse('Not connected to the game.'); return; }
    if (client.pending) return; // input is locked while a move is in flight; never a refusal
    sendStartedAt = performance.now();
    // A move made: the opened turn order (phone) gives the table back.
    if (ui.queueOpen) ui.queueOpen = false;
    if (sendingTimer) clearTimeout(sendingTimer);
    sendingTimer = setTimeout(() => { sendingTimer = null; schedule(); }, SENDING_AFTER_MS + 10);
    const me = ctrl.mySeat;
    const sent: SentMove | null = me === null ? null : { action, seat: me, seq: ctrl.room?.seq ?? 0 };
    client.act(action).then(
      (res) => {
        if (disposed) return;
        schedule();
        // BUSY only means another move was still in flight: ignore it (the selection stays).
        if (res.ok || res.error.code === 'BUSY') return;
        // During a host change the same move can be applied and then refused as a second copy
        // (refusals.ts): when the room already shows it made, the refusal is not shown.
        const now = ctrl.state.online?.client;
        if (sent && now?.room && refusalIsStale(res.error.code, sent, appliedSince(now.journal, now.room.log, sent.seq))) { staleRefusals++; return; }
        refuse(refusalText(res.error));
      },
      () => { if (!disposed) { schedule(); refuse('The move could not be sent.'); } },
    );
  };
  const refuse = (message: string): void => {
    play.refused(message);
    sound.play('refuse');
    haptic('refuse');
  };
  // A menu's "About the …" entry opens the part's information card (aboutCard.ts).
  const play = new PlayController({ send, names: (id): string => seatName(room ?? ctrl.room!, id), about: (t): void => { askAbout(ui, t); schedule(); } });
  offs.push(play.subscribe(() => { onPlayChange(); schedule(); }));
  // Tutorial mode switched on or off (here or on another screen): the tip appears or goes at once.
  offs.push(onTutorModeChange(() => schedule()));
  // The countdown that rolls the dice or ends the turn by itself (autoContinue.ts): looked at on
  // every redraw and when the page is hidden or shown; it presses the big button as a tap would.
  const auto = new AutoContinue({
    facts: (): AutoFacts => autoFacts({
      view: play.view, room: room ?? { hold: false }, gameOver: !!room?.game?.gameOver, ui,
      uprightPhone: phone && !isLandscapePhone(), busy: !inputOpen(), locked: lockReason() !== null,
      tutor: tutorMode(), hidden: document.hidden, covered: isGuideOpen() || isIntroOpen(),
    }),
    press: (): void => context()?.play.primary(),
    changed: (): void => schedule(),
  });
  offs.push(() => auto.dispose());
  // The piece to place, pictured in the bottom-right corner (placePreview.ts).
  const placePreview = new PlacePreview({
    azimuth: (): number => table?.azimuth?.() ?? 0,
    look: (): ThemeId => table?.theme?.() ?? DEFAULT_THEME,
    lookPicture: (job): Promise<string | null> => table?.pictureOf?.({ type: job.type, id: job.id, rotation: job.rotation }, { azimuth: -job.turn * Math.PI / 3, w: job.w, h: job.h }) ?? Promise.resolve(null),
    point: (t): { x: number; y: number } | null => debug.point(t),
    redraw: (): void => schedule(),
  });
  offs.push(() => placePreview.dispose());
  // Hints at the screen's edge for lit things out of view (edgeHints.ts), under the interface panels.
  /** Where the canvas (and the hints' layer) starts on the page, measured on each redraw. */
  let canvasAt = { x: 0, y: 0 };
  /** The free area as measured (measureFree): between the bars, its floating panels, and both carved. */
  let freeArea: FreeArea = plainArea(free);
  const edge = new EdgeHints({
    point: (t): { x: number; y: number } | null => { const p = table?.screenPosition(t); return p ? { x: p.x + canvasAt.x, y: p.y + canvasAt.y } : null; },
    glide: (t, to, ms): number => {
      // The player asked to look there: the camera is theirs now (no automatic re-framing).
      if (!table?.pinView({ at: t, screen: { x: to.x - canvasAt.x, y: to.y - canvasAt.y }, glideMs: ms })) return 0;
      userCamera = true;
      return ms;
    },
    still: (): boolean => feelState.speed === 'off' || prefersReducedMotion(),
    // The glide has ended: the piece panel (placePreview.ts) finds its spot again, clear of the place shown.
    settled: (): void => schedule(),
  });
  hud.before(edge.el);
  offs.push(() => edge.dispose());
  // Phone: the Control Module tray scrolls to lit modules and glows at its ends for those out of view (trayHints.ts).
  const trayHints = new TrayHints();
  // The fade at the bottom of the bar's scrolling text follows the player's scrolling (scrollFade.ts).
  offs.push(watchScrollFades(hud));
  offs.push(() => trayHints.dispose());

  function onPlayChange(): void {
    const v = play.view;
    // The same hint is shown once, not again on every redraw (each rotate, each tap that changes nothing).
    if (v.hint && v.hint !== lastHint) showToast(v.hint);
    lastHint = v.hint;
    if (!v.confirmBar) lastTap = null;
    // Panels follow the newest state only once the picture has caught up with it (or while it
    // plays only other players' moves of a round end taken together).
    if (!inputOpen()) return;
    // Claiming or upgrading: the tray comes to the middle of the screen (moduleChooser.ts); the
    // sheet stays as the player left it.
    if (chooserOpen(v)) return;
    // Phone: the module tray lives in the sheet, so open it when a module must be chosen there.
    const lit = v.tray.some(t => t.state === 'lit') && (v.step === 'actions' || v.step === 'roundEnd');
    const litKey = lit ? `${v.instruction}|${v.tray.filter(t => t.state === 'lit').map(t => t.module).join(',')}` : null;
    // The player closed the sheet while modules were lit: leave it closed for this choice.
    if (ui.sheetUserClosed) { ui.sheetUserClosed = false; sheetDismissedFor = litKey; autoOpened = false; }
    if (litKey === null) sheetDismissedFor = null;
    if (phone && lit && !ui.sheetOpen && litKey !== sheetDismissedFor) { ui.sheetOpen = true; ui.sheetTab = 'tray'; autoOpened = true; }
    else if (phone && !lit && autoOpened) { ui.sheetOpen = false; autoOpened = false; }
    // A flow that needs the table closes the sheet so the glowing targets can be seen.
    if (phone && ui.sheetOpen && !lit && (v.ghost || (v.selection && v.targets.length > 0 && !v.menu && !v.choices))) ui.sheetOpen = false;
    // The question before finishing the round end floats over the table: the sheet makes way for it.
    if (phone && ui.sheetOpen && v.choices?.items.some(i => i.id === 'finish:yes')) { ui.sheetOpen = false; autoOpened = false; }
  }

  function showToast(text: string): void {
    toast.textContent = text;
    toast.hidden = false;
    toast.classList.remove('show');
    // Right after a tap on the table: beside the tapped spot (above it, or below near the top).
    const at = tapToastAt && performance.now() - tapToastAt.t < 600 ? tapToastAt : null;
    tapToastAt = null;
    toastAnchor = at ? { target: at.target, x: at.x, y: at.y } : null;
    toast.hidden = false;
    placeToast();
    void toast.offsetWidth; // restart the fade
    toast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; toast.classList.remove('show'); }, TOAST_MS);
  }

  /**
   * Where the toast stands: beside the tapped spot (above it, or below it when there is no room),
   * else its default place. Always inside the window and clear of the side tabs, the side panel,
   * the bank and the player's own panel; placed again after a resize or rotation.
   */
  function placeToast(): void {
    if (toast.hidden) return;
    const at = toastAnchor;
    const rr = root.getBoundingClientRect();
    toast.classList.toggle('at-tap', !!at);
    toast.style.width = '';
    // Beside a spot the toast is placed by its top only (a sideways phone's rule anchors its default
    // place to the bottom, which would stretch it to the window's foot).
    toast.style.bottom = at ? 'auto' : '';
    if (!at) {
      if (phone && !isLandscapePhone()) {
        // Phone: below everything in the top-left corner (top row, turn order, the roll chip, notices),
        // so the toast never covers the "Rolled" chip.
        toast.style.left = '';
        toast.style.top = `${Math.round(Math.max(122, bottomOf('.tg-toprow, .tg-queue.phone .tg-qbtn, .tg-roll, .tg-notes') - rr.top + 8))}px`;
      } else {
        toast.style.left = '';
        toast.style.top = '';
      }
      return;
    }
    // The tapped spot now (it moves with a resize), else where it was.
    const p = at.target && table ? table.screenPosition(at.target) : null;
    const ax = (p ? p.x : at.x) - rr.left, ay = (p ? p.y : at.y) - rr.top;
    // The room the toast may use across: the window, less a side sheet (phone held sideways) or an
    // open side panel. Its width is fixed from that room before it is moved, because an absolutely
    // placed box narrows as it moves right (it would wrap into a tall, thin column).
    let lo = 12, hi = rr.width - 12;
    const side = hud.querySelector<HTMLElement>(phone && isLandscapePhone() ? '.tg-sheet' : '.tg-side');
    const sb = side?.getBoundingClientRect();
    if (sb && sb.width > 0 && sb.left - rr.left > rr.width / 2) hi = Math.min(hi, sb.left - rr.left - 8);
    toast.style.width = '';
    toast.style.left = '0px';
    toast.style.top = '0px';
    const w = Math.min(toast.offsetWidth, hi - lo);
    toast.style.width = `${Math.round(w)}px`;
    const hh = toast.offsetHeight;
    // Below: down to the phone's bottom sheet (held upright) or the window's edge.
    const sheet = phone && !isLandscapePhone() ? hud.querySelector<HTMLElement>('.tg-sheet')?.getBoundingClientRect() : undefined;
    const floor = sheet && sheet.height > 0 ? Math.min(rr.height, sheet.top - rr.top) - 8 : rr.height - 8;
    const above = ay - hh - 22;
    let top = above >= 8 ? above : ay + 22;
    top = Math.max(8, Math.min(top, floor - hh));
    // Keep clear of the panels at the sides that the toast would overlap at this height.
    for (const el of hud.querySelectorAll<HTMLElement>('.tg-edgetabs, .tg-side, .tg-bank, .tg-yours')) {
      const b = el.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || b.bottom - rr.top < top || b.top - rr.top > top + hh) continue;
      const l = b.left - rr.left, r = b.right - rr.left;
      if (l > rr.width / 2) hi = Math.min(hi, l - 8);
      else if (r < rr.width / 2) lo = Math.max(lo, r + 8);
    }
    if (hi - lo < w) { lo = 12; hi = rr.width - 12; }
    const x = Math.min(Math.max(ax, lo + w / 2), hi - w / 2);
    toast.style.left = `${Math.round(x)}px`;
    toast.style.top = `${Math.round(top)}px`;
  }

  // ── Room → stage (table + panels) and play ─────────────────────────────────
  function syncRoom(r: Room): void {
    const prev = room;
    room = r;
    // Put on hold or continued: what I am considering may not have left; send it again.
    if (resendAfter(prev, r)) ownWireKey = '';
    const g = r.game!;
    const json = prev?.game === g ? gameJson : JSON.stringify(g);
    const gameChanged = json !== gameJson;
    gameJson = json;
    const colors = r.seats.map(s => s.color as PlayerColor);
    const ck = colors.join(',');
    if (ck !== colorsKey && table && !colorsHeld) { colorsKey = ck; table.setPlayerColors(colors); }
    askTheme(r);
    stage.receive(r);
    const s = ctrl.mySeat;
    if (gameChanged || s !== seat) {
      // A seat taken (or left) mid-game: the default view moves to that player's side of the table.
      if (s !== seat) applyHomeView(g, s);
      seat = s; play.update(g, s as PlayerId | null);
    }
  }

  /** The host chose another look of the board: the table changes to it when it can draw it. */
  function askTheme(r: Room): void {
    if (table && !colorsHeld) void themes.ask(table, themeOf(r.settings.theme));
  }

  /** Look from the player's own side of the table (seat.ts); the table keeps a view the player moved. */
  function applyHomeView(g: GameState, me: number | null): void {
    table?.setHomeView(tableSeat(g.turnOrder, me), g.turnOrder.length);
  }

  /** The stage put a new room on screen (a snap, or the start of its transition). */
  function onShown(info: Shown): void {
    const prev = shownRoom;
    shownRoom = info.room;
    if (!prev || prev.seq !== info.room.seq) {
      // The double-tap guard also waits out a change of the displayed state for its strict
      // controls. At a round end taken together the controls show the newest state
      // (roundEndLive.ts), so the picture catching up changes nothing under the finger; a control
      // whose own meaning changes is still caught by its key (pressGuard.ts).
      if (!liveDuringLag(info.room, room, ctrl.mySeat)) stateChangedAt = performance.now();
      if (ownPreviewKey && ctrl.mySeat !== null) table?.setPreview(ctrl.mySeat, null);
      ownPreviewKey = '';
      // Previews belong to one move number: what I am still considering is sent again for the new one.
      ownWireKey = '';
    }
    const g = info.room.game!;
    if (table) {
      const grew = g.board.length !== boardSize;
      boardSize = g.board.length;
      // Until the player moves the camera, keep the whole (growing) board in view: the camera
      // moves only when something would be out of view, and never zooms in (framing.ts).
      if (grew && !userCamera && prev) table.keepInView();
    }
    noteRollOutcome(prev, info);
    if (prev && info.room.seq !== prev.seq) {
      if (info.room.lastEvents.some(e => e.kind === 'roll')) {
        // The activation markers appear as the dice land.
        const wait = info.plan?.roll ? DUR.dice * info.scale : 0;
        ui.diceRolling = wait > 0;
        const items = info.room.lastEvents.flatMap(e => (e.kind === 'activated' ? [{ pieceId: e.pieceId, seat: e.seat, outcome: e.outcome }] : []));
        const f: Flash = { seq: info.room.seq, items };
        if (flashTimer) clearTimeout(flashTimer);
        flashTimer = setTimeout(() => {
          ui.diceRolling = false;
          flash = f;
          setTimeout(() => { if (flash === f) { flash = null; schedule(); } }, FLASH_MS);
          schedule();
        }, wait);
      }
      cues(prev, info.room);
      // The voice is optional: nothing in it may stop this screen from drawing.
      try {
        for (const id of voiceTracker.lines(prev, info.room, { me: ctrl.mySeat, autoplay: ctrl.state.autoplay })) voice.say(id, { afterCue: cuedLine(id) });
      } catch { /* no voice for this move */ }
      // After the move's own animation (the Tesseract flying out of its factory), at most 2.5 s.
      fanfare.play(celebrations(prev, info.room), Math.min(2500, (info.plan?.baseMs ?? 0) * info.scale));
      announcePlayOnDraw(prev, info.room, prev.game ? reshuffledBy(prev.game, info.room.lastEvents) : 0);
      // The free Leverage cards of a round end (#63): mine, and any played as soon as drawn.
      const free = freeCardNotice(info.room, ctrl.mySeat);
      if (free) setAnnounce({ seq: info.room.seq, ...free });
      // Another player played a Leverage card: say which and how (cardPlaysPanel.ts), once.
      const played = playNotice(prev, info.room, ctrl.mySeat, lastPlayNotice);
      if (played) { lastPlayNotice = played.seq; setAnnounce(played); }
      announceMineDrop(prev, info.room);
    }
    schedule();
  }

  /**
   * A Leverage card played as soon as it was drawn, and a discard pile shuffled into a new deck
   * (a card bought from an empty deck): say so on the table, for the buyer and everyone else.
   */
  function announcePlayOnDraw(prev: Room, r: Room, reshuffled: number): void {
    const bought = r.lastEvents.find(e => e.kind === 'cardBought');
    const ev = r.lastEvents.find(e => e.kind === 'cardBought' && e.playedOnDraw);
    const shuffleText = reshuffled > 0 ? W.reshuffled(reshuffled) : '';
    if (!ev || ev.kind !== 'cardBought' || !ev.card || !r.game) {
      if (!shuffleText || !bought) return;
      setAnnounce({ seq: r.seq, seat: bought.seat, text: shuffleText });
      return;
    }
    const you = ev.seat === ctrl.mySeat;
    // The pieces this card drew (others may be waiting from one bought before, #71).
    const inStacks = (g: GameState | null): number => g?.stacks.reduce((sum, s) => sum + s.pieces.length, 0) ?? 0;
    const n = ev.card === 'overstockSupplies' ? inStacks(prev.game) - inStacks(r.game) : 0;
    // A dropped Mine that was already waiting goes before the pieces from under it (#70).
    const first = ev.card === 'overstockSupplies' && mineBeforeOverstock(r.game) ? ` ${W.mineComesFirst(waitingMineLabel(r.game))}` : '';
    setAnnounce({ seq: r.seq, seat: ev.seat, text: `${shuffleText ? `${shuffleText} ` : ''}${W.playOnDraw(ev.card, seatName(r, ev.seat), n, you)}${first}` });
  }

  /**
   * A Mine dropped and waits to be placed: said on the table for everyone, after this move's own
   * notice when it has one. The notice goes as soon as a waiting Mine is placed or taken back.
   */
  function announceMineDrop(prev: Room, r: Room): void {
    const a = prev.game, b = r.game;
    if (!a || !b) return;
    if (ui.announce?.mine && ui.announce.seq <= prev.seq && a.pendingMineIds.some(id => !b.pendingMineIds.includes(id))) ui.announce = null;
    const text = mineDropText(a, b);
    if (text === null) return;
    const now = ui.announce && ui.announce.seq > prev.seq ? ui.announce : null;
    if (now?.text.includes(text)) return;
    const placed = r.lastEvents.find(e => e.kind === 'piecePlaced');
    setAnnounce(now ? { ...now, text: `${now.text} ${text}` }
      : { seq: r.seq, seat: placed?.kind === 'piecePlaced' ? placed.seat : b.turnOrder[b.activePlayerIndex] ?? 0, text, mine: true });
  }

  function setAnnounce(a: Announcement): void {
    ui.announce = a;
    if (announceTimer) clearTimeout(announceTimer);
    announceTimer = setTimeout(() => { if (ui.announce === a) { ui.announce = null; schedule(); } }, ANNOUNCE_MS);
  }

  function announceStrip(ctx: Ctx): HTMLElement | null {
    const a = ctx.ui.announce;
    if (!a) return null;
    // A tap anywhere on it closes it early (its ✕ too, for a keyboard); it also goes by itself (setAnnounce).
    const close = (): void => { ui.announce = null; schedule(); };
    return h('div', { class: 'tg-announce', style: `--seat:${seatHex(ctx.room, a.seat)}`, title: 'Tap to close', attrs: { role: 'status', 'data-dismiss': 'close', 'data-announce': '1' }, onclick: close },
      icon(a.mine ? 'mine' : 'card'), h('span', { class: 'tx', text: a.text }),
      h('button', { class: 'x round small', title: 'Close', attrs: { 'aria-label': 'Close' }, onclick: close }, icon('cross')));
  }

  /** What the last roll produced, for the roll chip and the log (from the room's events). */
  function noteRollOutcome(prev: Room | null, info: Shown): void {
    const r = info.room;
    if (prev && prev.seq === r.seq) return;
    const events = r.lastEvents;
    if (events.some(e => e.kind === 'roll')) {
      // Ore that flowed out of the Mines on this roll, from the same plan the animation uses.
      let ore = 0;
      try {
        const plan = info.plan ?? (prev?.game && r.game ? planTransition(prev.game, r.game, events) : null);
        ore = plan ? plan.steps.filter(s => s.kind === 'flow' && s.material === 'ore').length : 0;
      } catch { ore = 0; }
      // Each roll's note is filed under the roll's own move number, so the log shows it right after
      // that roll even when one broadcast carries later moves too (an instant bot's whole turn).
      const j = ctrl.state.online?.client.journal ?? null;
      const seqs = rollSeqsIn(prev?.seq ?? r.seq - 1, r.seq, j ? { from: journalFrom(j), moves: j.moves } : null, r.log);
      const all = outcomesOf(r.seq, events, seqs, ore);
      for (const o of all.slice(0, -1)) ui.rollNotes = { ...ui.rollNotes, [o.seq]: outcomeText(o, (seat) => seatName(r, seat), ctrl.mySeat) };
      outcome = all.at(-1) ?? null;
      // A new roll: its outcome opens in full (and shrinks again after a while or the first tap).
      ui.rollOpen = true;
      if (rollTimer) { clearTimeout(rollTimer); rollTimer = null; }
    } else if (outcome) {
      outcome = updateOutcome(outcome, events);
    }
    if (!outcome) { ui.rollOutcome = null; return; }
    const text = outcomeText(outcome, (seat) => seatName(r, seat), ctrl.mySeat);
    ui.rollOutcome = { seq: outcome.seq, roller: outcome.roller, total: outcome.total, dice: outcome.dice, text };
    ui.rollNotes = { ...ui.rollNotes, [outcome.seq]: text };
    const keys = Object.keys(ui.rollNotes).map(Number).sort((a, b) => a - b);
    for (const k of keys.slice(0, Math.max(0, keys.length - 40))) delete ui.rollNotes[k];
  }

  /** Your turn, game over: sound, vibration and the banner, when the picture reaches them. */
  function cues(prev: Room, next: Room): void {
    const a = prev.game, b = next.game;
    const me = ctrl.mySeat;
    if (!a || !b) return;
    if (!a.gameOver && b.gameOver) {
      // Nothing may stay open over the game-over card.
      ui.menuOpen = false; ui.seat = null; ui.card = null; ui.sheetOpen = false; ui.side = null; ui.plays = null;
      sound.play('over');
      return;
    }
    if (me === null || b.gameOver) return;
    // A round end taken together starts: every player may act, so every player gets the cue, once
    // (not again each time the engine's pointer moves on).
    if (togetherStarts(a, b)) {
      if (!b.turnOrder.includes(me as PlayerId)) return;
      fx.yourTurn(seatHex(next, me), W.roundEndBanner, feelState.speed === 'off');
      sound.play('turn');
      haptic('turn');
      return;
    }
    if (togetherActive(b)) return;
    if (activePlayer(a) !== me && activePlayer(b) === me) {
      fx.yourTurn(seatHex(next, me), 'Your turn', feelState.speed === 'off');
      sound.play('turn');
      haptic('turn');
    }
  }

  const stageHost: StageHost = {
    table: () => table,
    me: () => ctrl.mySeat,
    feel: () => feelState,
    sound,
    fx,
    point: (t) => (t ? debug.point(t) : null),
    seatPoint: (player) => {
      const mine = player === ctrl.mySeat;
      const el = hud.querySelector<HTMLElement>(mine ? (phone ? '.tg-sheet' : '.tg-yours') : `[data-seat="${player}"]`);
      const r = el?.getBoundingClientRect();
      if (!r || r.width === 0) return { x: window.innerWidth / 2, y: mine ? window.innerHeight - 40 : 40 };
      return mine ? { x: r.left + Math.min(r.width / 2, 160), y: r.top + 28 } : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    },
    seatColor: (player) => seatHex(room ?? ctrl.room!, player),
    centre: () => ({ x: (free.left + free.right) / 2, y: (free.top + free.bottom) / 2 }),
    shown: onShown,
    drained: () => { onPlayChange(); schedule(); },
    // The start menu's board has been cleared away: the table is this game's, in its colours.
    cleared: () => {
      colorsHeld = false;
      const r = room;
      if (!r || !table) return;
      const colors = r.seats.map(s => s.color as PlayerColor);
      colorsKey = colors.join(',');
      table.setPlayerColors(colors);
      askTheme(r);
    },
  };
  // The setup of the board is shown when this screen opens on a new game (stage.ts).
  const stage = new Stage(stageHost, { setup: true });
  // The settings changed elsewhere (the voice notice's "Don't say this again", the introduction's
  // speaker button): this screen's copy follows, so its own menu never writes back an old one.
  offs.push(onFeelChange((f) => {
    if (f === feelState) return;
    const before = feelState;
    feelState = f;
    sound.enabled = f.sound;
    if (f.speed !== before.speed) stage.setSpeed(f.speed);
    schedule();
  }));

  /**
   * Moves can be made now: the picture shows the newest state, or (a round end taken together) it
   * is still playing other players' moves only (roundEndLive.ts), which never hold up my own steps;
   * so too in my actions step while others answer about the buildings my roll activated.
   */
  function inputOpen(): boolean {
    return stage.drained || liveDuringLag(stage.room, stage.newest, ctrl.mySeat);
  }

  /** Any input while the picture lags only catches the picture up. */
  const catchUp = (): void => { blocked++; stage.skip(); };
  const busyInput: PlayInput = { tap: catchUp, choose: catchUp, primary: catchUp, confirm: catchUp, cancel: catchUp, rotate: catchUp };
  /** While a move is in flight, or a bot plays this seat: input does nothing. */
  const ignore = (): void => { blocked++; };
  const lockedInput: PlayInput = { tap: ignore, choose: ignore, primary: ignore, confirm: ignore, cancel: ignore, rotate: ignore };

  /** Why input is locked now (lockedView.ts): closed, the introduction wait, a bot, a move in flight. */
  function lockReason(): LockReason {
    return lockReasonOf({
      closed: ctrl.state.connection === 'closed', room: ctrl.room, mySeat: ctrl.mySeat,
      autoplay: ctrl.state.autoplay, sending: !!ctrl.state.online?.client.pending,
    });
  }
  const liveInput: PlayInput = {
    tap: (t) => play.tap(t),
    choose: (id) => play.choose(id),
    primary: () => { if (play.view.primary?.enabled) haptic('confirm'); play.primary(); },
    confirm: () => { haptic('confirm'); play.confirm(); },
    cancel: () => play.cancel(),
    rotate: (n) => play.rotate(n),
  };

  // ── Drawing ─────────────────────────────────────────────────────────────────
  function schedule(): void {
    if (queued || disposed) return;
    queued = requestAnimationFrame(render);
  }

  const slot = (name: string, ...c: Child[]): HTMLElement => h('div', { class: `tg-slot ${name}` }, ...c);

  function context(): Ctx | null {
    const newest = room;
    const shown = shownRoom ?? newest;
    if (!newest || !shown || !shown.game) return null;
    const busy = !inputOpen();
    const me = ctrl.mySeat;
    // A round end taken together while the picture lags (roundEndLive.ts): the panels, menus,
    // counters and lit targets describe the newest state; only the 3D picture catches up behind.
    const ahead = !busy && !stage.drained && !!newest.game;
    // The displayed room, with the newest seats, settings and deadlines (the per-seat round-end
    // deadlines too, when the host sends them).
    const perSeat = (newest as Room & { roundEndDeadlines?: ReadonlyArray<number | null> }).roundEndDeadlines;
    const r0: Room = shown === newest || ahead ? newest : withStepDeadlineOf({
      ...shown, seats: newest.seats, hostSeat: newest.hostSeat, waiting: newest.waiting, settings: newest.settings,
      opDeadline: newest.opDeadline, roundEndDeadline: newest.roundEndDeadline, hold: newest.hold,
      ...(perSeat ? { roundEndDeadlines: perSeat } : {}),
      // The discard deadlines (#62), the newest room's too.
      ...(newest.discardDeadlines ? { discardDeadlines: newest.discardDeadlines } : {}),
    }, newest); // and the newest time limit for each step (or none)
    // Whether the game waits for the introduction is always the newest room's word.
    const r: Room = newest.introWait ? { ...r0, introWait: newest.introWait } : withoutIntroWait(r0);
    const lock = lockReason();
    // A bot plays this seat, or the game waits for the introduction: nothing to press. A move in
    // flight: nothing lit, and the controls stay where they are (inert) so the pressed one can say it is sending.
    let view = lock === 'bot' || lock === 'closed' || lock === 'intro' ? busyView(play.view) : lock === 'sending' ? { ...play.view, targets: [], quietTargets: [] } : play.view;
    if (busy) {
      if (displayGame !== shown.game || displaySeat !== me) {
        displayGame = shown.game;
        displaySeat = me;
        displayPlay.update(shown.game, me as PlayerId | null);
      }
      view = busyView(displayPlay.view);
    }
    // The table shows the setup of the board: say so (nothing else can be done meanwhile).
    if (stage.settingUp) view = { ...view, instruction: W.settingUp, notes: [] };
    // The game waits for the introduction (Room.introWait): say so instead.
    if (lock === 'intro') view = introWaitView(view);
    // A solo game is paused (Room.paused): nothing to press (the panel has Resume: pausePanel.ts).
    if (lock === 'paused') view = pausedView(view);
    const game = ahead ? newest.game! : shown.game;
    return {
      ctrl, room: r, game, me, view, play: lock ? lockedInput : busy ? busyInput : liveInput, ui, phone, landscape: phone && isLandscapePhone(),
      feel, busy, lock, skip: () => stage.skip(),
      upcomingOrder: safeUpcoming(game),
      redraw: schedule,
      notice: showToast,
      themeFailed: themes.failed ? (): void => themes.again() : null,
      camera: {
        rotate: (steps) => table?.rotateBy(steps),
        recenter: (): void => { userCamera = false; table?.recenter(); },
        topDown: (on) => table?.setTopDown(on),
      },
    };
  }

  /** Notices at the top of the table: a failed menu command, and the storage warning. */
  function notes(ctx: Ctx): HTMLElement | null {
    // On the phone the storage notice sits at the top of the bottom sheet instead (yourArea.ts).
    const a = errorStrip(ctx), b = ctx.phone ? null : storageStrip(ctx), c = announceStrip(ctx);
    return a || b || c ? h('div', { class: 'tg-notes' }, a, b, c) : null;
  }

  function confirmAnchor(ctx: Ctx): string | null {
    const v = ctx.view;
    if (v.ghost) return JSON.stringify({ kind: 'cell', q: v.ghost.q, r: v.ghost.r });
    // A bar with only "cancel" stays docked, so it never covers the next point to tap.
    if (v.confirmBar?.confirm && lastTap) return JSON.stringify(lastTap);
    return null;
  }

  /**
   * The last target the table reported under the mouse or pen, given to the play controller only
   * while moves can be made; applied again on every redraw, so a pointer resting on an end point
   * shows its route once the picture has caught up or the move in flight is answered.
   */
  let lastHover: Target | null = null;
  function applyHover(): void {
    play.hover(hoverFor(lastHover, { drained: inputOpen(), locked: lockReason() !== null }));
  }

  function render(): void {
    queued = 0;
    if (disposed) return;
    applyHover();
    // The layout first: the context below carries it (ctx.phone) to every part.
    phone = isPhoneLayout();
    const ctx = context();
    if (!ctx) return;
    auto.sync();
    ctx.auto = auto;
    ctx.bigPaused = syncBigPause(ctx);
    if (phone) syncBarHidden(ctx);
    // The connection was closed by the host (this player was removed, the room ended, ...): the
    // table stays as a still picture behind a panel that says why, with the ways on. No turn
    // bar, prompts or controls: nothing here is live any more.
    const ended = lockReason() === 'closed';
    // Tutorial mode: the suggestion for this seat and where it is marked (tutor.ts).
    const tut = ended ? null : tutorNow(ctx, play.gesture, play.layingBelts);
    // Laying a belt: an information card opened before goes away (aboutCard.ts).
    if (play.beltMode && ui.about) ui.about = null;
    const parts: Child[] = ended
      ? [slot('ended', h('div', { class: 'tg-ended' }, connectionBanner(ctrl)))]
      : phone
      ? [
        slot('banner', connectionBanner(ctrl)), slot('err', notes(ctx)),
        slot('top', h('div', { class: 'tg-toprow' }, menuButton(ctx), seatChips(ctx), ctrl.chatAvailable ? chatSlot('row') : null)), slot('queue', queueView(ctx)),
        slot('menu', gameMenu(ctx)), slot('seatpop', seatDetails(ctx)), slot('bonuspop', bonusPopover(ctx)),
        slot('cam', cameraButtons(ctx)), slot('roll', rollChip(ctx)), slot('skip', skipButton(ctx)),
        slot('flash', flashMarkers(ctx, flash)), slot('deciding', previewLabels(ctx)), slot('syms', symbolPills(ctx)), slot('prompts', ctx.ui.sheetOpen && !ctx.landscape ? null : promptCards(ctx)),
        slot('bmenu', buildingMenu(ctx)), slot('confirm', confirmBar(ctx, confirmAnchor(ctx))),
        slot('choices', choicesPanel(ctx)), slot('chooser', moduleChooser(ctx)), slot('tutor', tut && tutorCard(ctx, tut)), slot('tipmarks', tut && tutorMarkers(tut)), slot('sheet', phoneSheet(ctx)),
        slot('ask', askCard(ctx)),
        slot('over', gameOverCard(ctx)), slot('discard', discardPrompt(ctx)), slot('modal', cardModal(ctx)), slot('plays', cardPlaysPanel(ctx)), slot('about', aboutPanel(ctx, showToast)),
        slot('place', placePreview.view(ctx)), slot('paused', pausePanel(ctrl, 'table')),
      ]
      : [
        slot('banner', connectionBanner(ctrl)), slot('err', notes(ctx)),
        slot('menubtn', menuButton(ctx)), slot('queue', queueView(ctx)), slot('menu', gameMenu(ctx)),
        slot('seats', seatPlates(ctx)), slot('bstrip', bonusStrip(ctx)), slot('seatpop', seatDetails(ctx)), slot('bonuspop', bonusPopover(ctx)),
        slot('cam', cameraButtons(ctx)), slot('bank', bankPanel(ctx)),
        slot('tabs', edgeTabs(ctx)), slot('side', sidePanel(ctx)),
        slot('roll', rollChip(ctx)), slot('skip', skipButton(ctx)), slot('flash', flashMarkers(ctx, flash)), slot('deciding', previewLabels(ctx)), slot('syms', symbolPills(ctx)),
        slot('prompts', promptCards(ctx)), slot('bmenu', buildingMenu(ctx)),
        slot('confirm', confirmBar(ctx, confirmAnchor(ctx))), slot('choices', choicesPanel(ctx)), slot('chooser', moduleChooser(ctx)),
        slot('tutor', tut && tutorCard(ctx, tut)), slot('tipmarks', tut && tutorMarkers(tut)),
        slot('turnbar', turnBar(ctx)), slot('yours', yourPanel(ctx)), slot('handpop', handPopover(ctx)),
        slot('over', gameOverCard(ctx)), slot('discard', discardPrompt(ctx)), slot('modal', cardModal(ctx)), slot('plays', cardPlaysPanel(ctx)), slot('about', aboutPanel(ctx, showToast)),
        slot('place', placePreview.view(ctx)), slot('paused', pausePanel(ctrl, 'table')),
        // The chat button (chat/chatDock.ts) sits left of the camera buttons.
        slot('chat', ctrl.chatAvailable ? chatSlot('desk') : null),
      ];
    // 'tg-busy', not 'busy': app.css styles a plain .busy (the menu's waiting message) with a bottom
    // margin and padding, which lifted the whole HUD 12 px while the table played moves (0.1.12).
    const fresh = h('div', { class: `tg-hud ${phone ? 'phone' : 'desk'}${ctx.ui.sheetOpen ? ' sheet-open' : ''}${ctx.view.myTurn && !ended ? ' my-turn' : ''}${ctx.busy ? ' tg-busy' : ''}${ended ? ' ended' : ''}` }, ...parts);
    morph(hud, fresh);
    syncPlaysFocus(hud);
    syncDiscardFocus(hud);
    syncAboutFocus(hud);
    if (tut) applyTutorMarks(hud, tut, phone);
    root.classList.toggle('phone', phone);
    root.classList.toggle('landscape', ctx.landscape);
    // No glide of the bottom bar with animation off (reduced motion: game.css).
    root.classList.toggle('tg-still', feelState.speed === 'off');
    // The bar or side panel hidden to a strip (sheetDrag.ts, sheet.css).
    root.classList.toggle('bar-hidden', phone && ui.sheetHidden);
    if (phone && !ctx.landscape) syncSheetRest();
    // Text the bar cuts off ends at a whole line (sideways, the instruction) and fades out at the bottom (scrollFade.ts).
    if (phone && ctx.landscape) for (const el of hud.querySelectorAll<HTMLElement>('.tg-sheet > .tg-instr2')) snapToWholeLines(el);
    if (phone) syncScrollFades(hud);
    if (!phone) fitHand(hud.querySelector<HTMLElement>('.tg-yours'));
    observeControls();
    syncRollTimer();
    // The Tip card first (clear of every panel), then the board's free area, then the piece/dice
    // panel (clear of the card too).
    placeTutorCard(hud, phone, litBoxes(ctx.view.targets, t => debug.point(t)));
    measureFree();
    placeAnchors();
    // Phone: the question card keeps below the top row and clear of the building it asks about where it can.
    if (phone) { const a = ctx.view.prompts[0]?.anchor; placeAskCard(hud, a ? debug.point(a)?.y ?? null : null); }
    syncEdge(ctx, ended, tut);
    trayHints.sync(hud, { still: feelState.speed === 'off' || prefersReducedMotion(), color: glowColor(seatHex(ctx.room, ctx.me)) });
    placePreview.place(hud, phone);
    placeTipEdges(hud);
    // The tray chooser (moduleChooser.ts) keeps clear of the building being claimed or upgraded.
    const gest = play.gesture;
    chooserFx.after(hud, {
      phone, reduced: feelState.speed === 'off' || prefersReducedMotion(), r: tilePx() * 0.6,
      building: gest.k === 'claim' || gest.k === 'upgrade' ? debug.point({ kind: 'piece', pieceId: gest.pieceId }) : null,
    });
    syncTable(ctx, tutorRoute(tut));
    tick();
    promptCue(ctx);
  }

  /**
   * The edge hints follow what is lit now and the free area just measured (edgeHints.ts); while
   * belt points are chosen, only a point the tip marks keeps its hint (withoutPointGlows).
   */
  function syncEdge(ctx: Ctx, ended: boolean, tut: TutorNow | null): void {
    const r = canvas.getBoundingClientRect();
    canvasAt = { x: r.left, y: r.top };
    const k = play.gesture.k;
    const marked = tut?.marks && !tut.marks.offPath ? tut.marks.targets : [];
    const feed = ended || !table ? null : withoutPointGlows(edgeFeed(ctx, seatHex(ctx.room, ctx.me)), k === 'belt' || k === 'route', marked);
    edge.set(feed, freeArea, canvasAt);
  }

  /** Whether the big button waits now; one redraw is asked for when it stops waiting. */
  function syncBigPause(ctx: Ctx): boolean {
    const now = performance.now();
    stepWatch.see(`${ctx.game.round}|${ctx.view.step}|${ctx.view.myTurn}`, bigButtonOf(ctx.view), now);
    const left = stepWatch.left(now);
    if (pauseTimer) { clearTimeout(pauseTimer); pauseTimer = null; }
    if (left > 0) pauseTimer = setTimeout(() => { pauseTimer = null; schedule(); }, left);
    return left > 0;
  }

  /** Record what each move control shows now (double-tap guard) and mark the one sending. */
  function observeControls(): void {
    const now = performance.now();
    for (const el of hud.querySelectorAll<HTMLElement>('[data-act]')) seenByEl.set(el, observe(seenByEl.get(el), el.dataset.act ?? '', now));
    const pending = !!ctrl.state.online?.client.pending;
    const showSending = pending && now - sendStartedAt >= SENDING_AFTER_MS;
    for (const el of hud.querySelectorAll('[data-sending]')) if (el !== pressedEl || !showSending) el.removeAttribute('data-sending');
    if (showSending && pressedEl?.isConnected) pressedEl.setAttribute('data-sending', '1');
    if (!pending) pressedEl = null;
  }

  // A press on a move control that just changed under the finger is dropped (see pressGuard.ts).
  // A tap anywhere outside the opened turn order (phone) closes it.
  hud.addEventListener('pointerdown', (e) => {
    if (ui.queueOpen && !(e.target instanceof Element && e.target.closest('.tg-queue'))) { ui.queueOpen = false; schedule(); }
  }, true);

  // Where the player's presses were (the table and the interface alike): the guard tells a new
  // press on a control that just appeared from a double tap's second tap by them.
  let pressLast: Press | null = null;
  let pressPrev: Press | null = null;
  let pressStart: PressStart | null = null;
  /** The control at an event's target and its name: its action key, else its words (null: no control there). */
  const controlAt = (t: EventTarget | null): Control | null => {
    const el = t instanceof Element ? t.closest<HTMLElement>('[data-act], button, [data-dismiss]') : null;
    if (!el) return null;
    const key = el.dataset.act;
    return { el, name: key ?? `${el.className}|${el.getAttribute('aria-label') ?? el.textContent ?? ''}`, keyed: key !== undefined };
  };
  root.addEventListener('pointerdown', (e) => {
    pressPrev = pressLast;
    pressLast = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (e.isPrimary) pressStart = { control: controlAt(e.target), upAt: null };
  }, true);
  const pressLifted = (e: PointerEvent): void => { if (e.isPrimary && pressStart) pressStart = { ...pressStart, upAt: performance.now() }; };
  window.addEventListener('pointerup', pressLifted, true);
  window.addEventListener('pointercancel', pressLifted, true);
  offs.push(() => { window.removeEventListener('pointerup', pressLifted, true); window.removeEventListener('pointercancel', pressLifted, true); });

  hud.addEventListener('click', (e) => {
    const c = controlAt(e.target);
    if (!c) return;
    const el = (c.el as HTMLElement).closest<HTMLElement>('[data-act]');
    const now = performance.now();
    const ok = clickCounts({
      now, control: c, act: el?.dataset.act ?? null, start: pressStart, keyboard: e.detail === 0,
      big: el?.dataset.primary === '1' || el?.dataset.ends === '1', pauseLeft: stepWatch.left(now),
      seen: el ? seenByEl.get(el) : undefined, strict: el?.dataset.strict === '1', stateChangedAt, at: { x: e.clientX, y: e.clientY }, prev: pressPrev,
    });
    if (!ok) { blocked++; e.stopImmediatePropagation(); e.preventDefault(); return; }
    if (!el) return;
    pressedEl = el;
  }, true);

  /** A new off-turn decision for me, once it is shown: alert sound and vibration. */
  function promptCue(ctx: Ctx): void {
    const ids = new Set(ctx.view.prompts.map(p => p.id));
    // A discard over the hand limit (#62) owed on another player's turn is such a decision too.
    if (ctx.view.discard) ids.add('discard');
    if (!ctx.busy && !ctx.view.myTurn && [...ids].some(id => !promptIds.has(id))) {
      sound.play('alert');
      haptic('prompt');
    }
    if (!ctx.busy) promptIds = ids;
  }

  function syncTable(ctx: Ctx, tipLine: RouteSegment[] | null = null): void {
    if (!table) return;
    const v = ctx.view;
    const color = seatColor(ctx.room, ctx.me) as PlayerColor;
    const tk = JSON.stringify([v.targets, v.quietTargets ?? []]) + color;
    if (tk !== targetsKey) { targetsKey = tk; table.setTargets(v.targets, color, v.quietTargets ?? []); }
    // Laying a belt: a near miss goes to the nearest lit connection point (pick.ts BELT_SNAP_*).
    const sk = play.beltMode ? 'belt' : '';
    if (sk !== snapKey) { snapKey = sk; table.setTapSnap(sk ? { touchPx: BELT_SNAP_TOUCH_PX, mousePx: BELT_SNAP_MOUSE_PX } : null); }
    // My own choice is shown as the same preview the others see (one piece, not two): the local
    // ghost remains only for a space that would not be valid.
    const ghost = v.ghost && !v.ghost.valid ? v.ghost : null;
    const gk = JSON.stringify(ghost);
    if (gk !== ghostKey) { ghostKey = gk; table.setGhost(ghost); }
    // My planned route; or, with a belt's start chosen, the route to the end point under the mouse,
    // lighter (only looked at, not planned yet).
    const ownRoute = v.route ?? v.hoverRoute ?? null;
    const faint = !v.route && !!v.hoverRoute;
    const rk = JSON.stringify(ownRoute) + color + (faint ? '~' : '');
    if (rk !== routeKey) { routeKey = rk; table.setRoute(ownRoute, color, faint); }
    // The tutorial's suggested line, while no route of mine is shown: an outline in the tip's colour, not belts.
    const tip = ownRoute ? null : tipLine;
    const still = feelState.speed === 'off' || prefersReducedMotion();
    const lk = tip ? `${JSON.stringify(tip)}${still ? '=' : ''}` : '';
    if (lk !== tipLineKey) { tipLineKey = lk; table.setTipLine(tip, still); }
    syncOwnPreview(ctx);
    syncOtherPreviews(ctx);
  }

  /**
   * My unconfirmed piece or meeple: on my table and sent to the others; kept through the confirm.
   * My belts being planned (beltPreview.ts): only sent (my table draws them as my route).
   */
  function syncOwnPreview(ctx: Ctx): void {
    const me = ctx.me, v = ctx.view;
    if (!table || me === null || ctx.busy) return;
    let tp: TablePreview | null = null;
    let wire: WirePreview | null = null;
    if (v.ghost && v.ghost.valid) {
      tp = { k: 'piece', pieceType: v.ghost.pieceType, q: v.ghost.q, r: v.ghost.r, rotation: v.ghost.rotation, ...(v.ghost.pieceId ? { pieceId: v.ghost.pieceId } : {}) };
      wire = { k: 'piece', q: v.ghost.q, r: v.ghost.r, rot: ((v.ghost.rotation % 6) + 6) % 6 };
    } else if (v.meeplePick) {
      tp = { k: 'meeple', pieceId: v.meeplePick.pieceId, slot: v.meeplePick.slot };
      wire = tp;
    } else {
      wire = beltWire(ctx.game, v);
    }
    const pending = !!ctrl.state.online?.client.pending;
    const key = JSON.stringify(tp);
    // The choice was just confirmed (move in flight): leave it until the move shows on the table.
    if (key !== ownPreviewKey && !(ownPreviewKey === '' && !tp) && !(!tp && pending)) {
      ownPreviewKey = tp ? key : '';
      table.setPreview(me, tp);
    }
    // Sent when it changes (previewSync.ts); remembered only once the session has taken it, so one
    // it could not take (on hold, in recovery) is offered again on the next redraw.
    const step = ownWireStep(ownWireKey, wire, { busy: ctx.busy, pending });
    if (step && ctrl.sendPreview(wire)) ownWireKey = step.key;
  }

  /** Other players' unconfirmed choices and belts being planned, only for the move number the picture shows. */
  function syncOtherPreviews(ctx: Ctx): void {
    if (!table) return;
    const shownSeq = ctx.room.seq;
    const seats = new Set<number>([...otherPreviews.keys(), ...shownPreviewKeys.keys(), ...shownRouteKeys.keys()]);
    for (const seat of seats) {
      if (seat === ctx.me) continue;
      const live = liveOther(otherPreviews.get(seat), { busy: ctx.busy, shownSeq });
      const tp = live && live.k !== 'belt' ? toTable(ctx.game, live) : null;
      const key = JSON.stringify(tp);
      if ((shownPreviewKeys.get(seat) ?? 'null') !== key) {
        shownPreviewKeys.set(seat, key);
        table.setPreview(seat, tp);
      }
      const tr = live && live.k === 'belt' ? routeFromWire(ctx.game, seat, live) : null;
      const rkey = JSON.stringify(tr);
      if ((shownRouteKeys.get(seat) ?? 'null') !== rkey) {
        shownRouteKeys.set(seat, rkey);
        table.setRoutePreview(seat, tr);
      }
    }
  }

  /** A piece or meeple preview from the wire, completed from the state: which piece it is (the drawn piece or the dropped Mine). */
  function toTable(g: GameState, p: Exclude<WirePreview, { k: 'belt' }>): TablePreview | null {
    if (p.k === 'meeple') return p;
    let type: PieceType;
    if (g.pendingMineIds.length > 0) type = 'mine';
    else {
      const si = revealedStack(g);
      const top = si === null ? undefined : g.stacks[si].pieces[0];
      if (!top) return null;
      type = top.type;
    }
    return { k: 'piece', pieceType: type, q: p.q, r: p.r, rotation: p.rot };
  }

  /** Labels by other players' previewed pieces: "Bea is deciding". */
  function previewLabels(ctx: Ctx): HTMLElement[] {
    if (ctx.busy) return [];
    const out: HTMLElement[] = [];
    for (const [seat, e] of otherPreviews) {
      // Belts being planned need no label: they are drawn in the player's colour.
      if (seat === ctx.me || e.seq !== ctx.room.seq || e.p.k === 'belt') continue;
      const anchor: Target = e.p.k === 'piece' ? { kind: 'cell', q: e.p.q, r: e.p.r }
        : e.p.slot === null ? { kind: 'piece', pieceId: e.p.pieceId } : { kind: 'mineSlot', pieceId: e.p.pieceId, slot: e.p.slot };
      out.push(h('div', {
        class: 'tg-deciding', style: `--seat:${seatHex(ctx.room, seat)}`,
        attrs: { 'data-anchor': JSON.stringify(anchor), 'data-place': 'center', role: 'status' },
      }, h('span', { class: 'lbl' }, h('span', { class: 'sw' }), `${seatName(ctx.room, seat)} is deciding`)));
    }
    return out;
  }

  // ── Layout: the free area between the panels, and HTML anchored to pieces ────
  function bottomOf(sel: string): number {
    let b = 0;
    for (const el of hud.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (r.height > 0) b = Math.max(b, r.bottom);
    }
    return b;
  }

  function topOf(sel: string, fallback: number): number {
    let t = fallback;
    for (const el of hud.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (r.height > 0) t = Math.min(t, r.top);
    }
    return t;
  }

  function measureFree(): void {
    const W = window.innerWidth, H = window.innerHeight;
    const landscape = phone && isLandscapePhone();
    const upright = phone && !landscape;
    const dragging = root.classList.contains('sheet-dragging');
    const top = Math.max(phone ? 60 : 70, bottomOf(phone ? '.tg-toprow, .tg-queue.phone .tg-qbtn' : '.tg-seats, .tg-seats .tg-blabels')) + 8;
    const hb = hud.getBoundingClientRect();
    // Phone held upright: the board is framed above the closed bar (also while it is pulled up, so
    // pulling it up does not move the table), whose height is followed only when it changed by more
    // than SHEET_REFRAME_PX (the bar fits its content, which changes all the time).
    if (upright && !dragging) restInUse = settledInset(restInUse, restPx, SHEET_REFRAME_PX);
    // The bar hidden to a strip (sheetDrag.ts): the board may use the room down to its handle, or
    // sideways up to the handle at the right edge (where it rests, not where a glide has got to).
    const barHidden = phone && ui.sheetHidden;
    const bottom = landscape ? H - 8 : upright ? hb.bottom - (barHidden ? BAR_HIDDEN.handlePx : restInUse ?? restPx) - 8 : topOf('.tg-turnbar', H) - 8;
    const sideLeft = landscape ? sidePanelLeft(barHidden) : phone ? W : topOfLeft('.tg-side', W);
    const base = { left: 8 + Math.max(0, hb.left), top, right: Math.min(hb.right - 8, sideLeft - 8), bottom: Math.max(top + 80, bottom) };
    // Panels that float just above the bottom panel or sheet read its height from here; on a phone
    // they also stay above the question card (prompts.ts askCard), which stands on the bar. Upright,
    // the closed bar's height is its exact target (the bar may still be gliding to it); pulled up,
    // the open bar's top (the stylesheet's calc(100% - 100px) of the HUD; it may still be gliding
    // too). Not while the bar is dragged: nothing else moves meanwhile. Set before the floating
    // panels are measured below, which stand on it (0.2.01: they were measured where the last height
    // had put them, so the edge hints sat behind the belt's chip after the bar changed height).
    if (!dragging) {
      let panelsBottom = upright ? (ui.sheetOpen ? hb.top + 100 : hb.bottom - (barHidden ? BAR_HIDDEN.handlePx : restPx)) - 8 : bottom;
      if (phone) panelsBottom = Math.min(panelsBottom, topOf('.tg-ask:not(.at-top)', H) - 8);
      root.style.setProperty('--bottom-h', `${Math.round(H - panelsBottom - 8)}px`);
    }
    // Opaque panels floating over the board are cut out of its area (freeArea.ts), so the board
    // is framed clear of them and no lit target sits underneath one.
    const panels = panelRects(phone ? PHONE_PANELS : DESK_PANELS);
    free = carve(base, panels);
    // The edge hints tell a target under a panel from one beside it, and keep clear of both (edgeHints.ts).
    freeArea = { base, panels, free, keepClear: panelRects(EDGE_KEEP_CLEAR) };
    // The information card's room (aboutCard.ts): the same area, also clear of the side tabs, the
    // player's own panel and the bank; its height caps the card, whose middle part scrolls beyond it.
    // Not carved like the board's area (that may cut a whole band off the top): the full height
    // between the top row and the turn bar (or the player's panel), left of the bank and the tabs.
    if (phone) cardFree = free;
    else {
      const leftOf = (sel: string): number => { const r = hud.querySelector<HTMLElement>(sel)?.getBoundingClientRect(); return r && r.width > 0 ? r.left - 8 : W; };
      const yoursTop = topOf('.tg-yours', H) - 8;
      cardFree = { left: base.left, top: base.top, right: Math.min(base.right, leftOf('.tg-bank'), leftOf('.tg-edgetabs')), bottom: Math.min(base.bottom, yoursTop) };
    }
    root.style.setProperty('--about-max', `${Math.max(160, Math.round(cardFree.bottom - cardFree.top))}px`);
    // A low desktop window (little room for the card): the card's compact form, as on a phone.
    root.classList.toggle('about-tight', !phone && cardFree.bottom - cardFree.top < ABOUT_TIGHT_PX);
    // Frame the camera to the free area. On the phone, use the collapsed sheet so pulling it up
    // does not move the table.
    if (!table || (upright && (ui.sheetOpen || dragging))) return;
    // The HUD keeps to the safe area (game.css), so its edges are the notch and gesture-bar insets.
    const hr = hud.getBoundingClientRect();
    const safeL = Math.max(0, hr.left), safeR = Math.max(0, W - hr.right);
    const insets: ViewInsets = {
      top: Math.max(top, free.top),
      right: Math.max(landscape ? W - sideLeft + 8 : 12 + safeR, W - free.right),
      bottom: H - free.bottom,
      left: Math.max(12 + safeL, free.left),
    };
    const key = `${phone ? 'p' : 'd'}:${Math.round(insets.top / 4)}:${Math.round(insets.bottom / 4)}:${Math.round(insets.right / 4)}:${Math.round(insets.left / 4)}`;
    if (key !== insetsKey) {
      const prev = insetsKey === '' ? null : framedInsets;
      insetsKey = key;
      framedInsets = insets;
      table.setViewport(insets, { minTilePx: phone ? PHONE_MIN_TILE_PX : 0 });
      // First measure (or the screen turned): frame the table. A panel came or went, or the
      // phone's bar changed its height: move only if the board is now hidden (unless the player
      // has moved the camera), never when there is only more room, and never zoom in, so panels
      // coming and going do not pull the view back and forth (sheetDrag.ts insetsReframe).
      const move = insetsReframe(prev, insets);
      if (move === 'frame') table.recenter();
      else if (move === 'keep' && !userCamera) table.keepInView();
    }
  }

  /** Screen boxes of the visible floating panels matching `sel`. */
  function panelRects(sel: string): Rect[] {
    const out: Rect[] = [];
    for (const el of hud.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || getComputedStyle(el).visibility === 'hidden') continue;
      out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    }
    return out;
  }

  /** Keep the roll outcome open for a few seconds after it appears, then shrink it to the chip. */

  function syncRollTimer(): void {
    const open = ui.rollOpen && !!ui.rollOutcome && !ui.diceRolling;
    if (open && !rollTimer) rollTimer = setTimeout(() => { rollTimer = null; ui.rollOpen = false; schedule(); }, ROLL_OPEN_MS);
    if (!ui.rollOpen && rollTimer) { clearTimeout(rollTimer); rollTimer = null; }
  }

  function topOfLeft(sel: string, fallback: number): number {
    const el = hud.querySelector<HTMLElement>(sel);
    if (!el) return fallback;
    const r = el.getBoundingClientRect();
    return r.width > 0 ? r.left : fallback;
  }

  function tilePx(): number {
    if (!table) return 60;
    const a = table.screenPosition({ kind: 'cell', q: 0, r: 0 });
    const b = table.screenPosition({ kind: 'cell', q: 1, r: 0 });
    if (!a || !b) return 60;
    return Math.max(20, Math.min(240, Math.hypot(a.x - b.x, a.y - b.y)));
  }

  /** The glowing targets with their keys, worked out once per view (not on every frame). */
  function litTargets(): { key: string; t: Target }[] {
    const v = play.view;
    if (litCache.view !== v) litCache = { view: v, list: v.targets.map(t => ({ key: JSON.stringify(t), t })) };
    return litCache.list;
  }

  function anchorOf(raw: string): Target | null {
    let t = anchorCache.get(raw);
    if (t === undefined) {
      try { t = JSON.parse(raw) as Target; } catch { t = null; }
      if (anchorCache.size > 200) anchorCache.clear();
      anchorCache.set(raw, t);
    }
    return t;
  }

  /**
   * The desktop turn queue lets taps through to the table; when a lit target lies under it, it
   * also fades nearly out, so nothing to tap is hidden by it.
   */
  function fadeQueue(): void {
    const q = hud.querySelector<HTMLElement>('.tg-queue.desk');
    const list = q?.querySelector<HTMLElement>('.tg-qlist');
    if (!q || !list || !table) return;
    const r = list.getBoundingClientRect();
    let under = false;
    for (const x of litTargets()) {
      const p = table.screenPosition(x.t);
      if (p && p.x >= r.left - 6 && p.x <= r.right + 6 && p.y >= r.top - 6 && p.y <= r.bottom + 6) { under = true; break; }
    }
    q.classList.toggle('under', under);
  }

  /**
   * Desktop: the turn queue never runs over the turn bar; a list taller than the room above the bar
   * (at least 120 px) wraps into a second column (game.css). In a narrow window the player plates of
   * a 5- or 6-player game wrap onto more lines; the queue then starts below them.
   */
  function limitQueue(): void {
    const list = hud.querySelector<HTMLElement>('.tg-queue.desk .tg-qlist');
    if (!list) return;
    const q = list.parentElement;
    if (q) {
      q.style.top = '';
      const plates = bottomOf('.tg-seats, .tg-seats .tg-blabels');
      const r = q.getBoundingClientRect();
      if (plates + 8 > r.top) q.style.top = `${Math.round(q.offsetTop + plates + 8 - r.top)}px`;
    }
    const bar = hud.querySelector<HTMLElement>('.tg-turnbar');
    if (!bar || bar.offsetHeight === 0) { list.style.maxHeight = ''; return; }
    list.style.maxHeight = `${Math.max(120, Math.round(bar.getBoundingClientRect().top - list.getBoundingClientRect().top - 8))}px`;
  }

  /**
   * Phone: the information card stands just above the sheet (aboutCard.css); when it fits in half
   * the room, it goes to the half that does not hold the part tapped, so that part stays in view.
   * A taller card leaves a strip of board above it; sideways a narrower card stands on the side
   * away from the part (aboutCard.ts phoneCardPlace). If the part is not in that strip, the board
   * slides to bring it there, as an edge hint's arrow does.
   */
  function placeAboutPhone(): void {
    const card = hud.querySelector<HTMLElement>('.tg-about.phone');
    if (!card) { aboutGlidedFor = null; return; }
    const hr = hud.getBoundingClientRect();
    const sideways = isLandscapePhone();
    const sheet = sideways ? null : hud.querySelector<HTMLElement>('.tg-sheet')?.getBoundingClientRect();
    // Sideways the card stands left of the side panel (aboutCard.css); upright, above the bar.
    const sideLeft = sideways ? sidePanelLeft(ui.sheetHidden) : window.innerWidth;
    const room = sideways
      ? { left: Math.max(8, hr.left + 8), right: Math.min(hr.right, sideLeft) - 12, top: free.top, bottom: window.innerHeight - 8 }
      : { left: free.left, right: free.right, top: free.top, bottom: sheet && sheet.height > 0 ? sheet.top - 10 : window.innerHeight - 8 };
    const t = ui.about?.target;
    const p = t ? debug.point(t) : null;
    // Measured as the stylesheet draws it (no earlier placement left on it).
    card.style.top = ''; card.style.bottom = ''; card.style.left = ''; card.style.right = ''; card.style.width = ''; card.style.maxHeight = '';
    const place = phoneCardPlace(room, card.offsetHeight, p, sideways);
    if (place.top !== null) { card.style.top = `${Math.round(place.top - hr.top)}px`; card.style.bottom = 'auto'; }
    if (place.left !== null && place.width !== null) { card.style.left = `${Math.round(place.left - hr.left)}px`; card.style.right = 'auto'; card.style.width = `${Math.round(place.width)}px`; }
    if (place.maxH !== null) card.style.maxHeight = `${Math.round(place.maxH)}px`;
    // The part tapped still under the card or off the strip of board it leaves: slide the board so
    // it shows there, once per card (a board the player moves afterwards is left where they put it).
    const key = t ? `${targetKey(t)}|${card.querySelector('h2')?.textContent ?? ''}` : null;
    if (!t || !p || !place.strip || !table || key === aboutGlidedFor) return;
    aboutGlidedFor = key;
    const strip = { left: Math.max(place.strip.left, free.left), right: Math.min(place.strip.right, free.right), top: Math.max(place.strip.top, free.top), bottom: place.strip.bottom };
    const to = aboutGlideTo(p, strip);
    if (!to) return;
    const still = feelState.speed === 'off' || prefersReducedMotion();
    if (table.pinView({ at: t, screen: { x: to.x - canvasAt.x, y: to.y - canvasAt.y }, glideMs: still ? 0 : glideTime(p, to) })) userCamera = true;
  }

  function placeAnchors(): void {
    placeAboutPhone();
    limitQueue();
    fadeQueue();
    const els = [...hud.querySelectorAll<HTMLElement>('[data-anchor]')];
    if (els.length === 0) return;
    // Read: every size and screen point first …
    const tile = tilePx();
    const items: AnchorItem[] = els.map((el) => {
      const raw = el.dataset.anchor ?? 'null';
      const t = anchorOf(raw);
      const kind = (el.dataset.place ?? 'side') as AnchorItem['kind'];
      const p: Pt | null = table && t ? table.screenPosition(t) : null;
      const lit = kind === 'below' && table
        ? litTargets().filter(x => x.key !== raw).flatMap(x => { const q = table!.screenPosition(x.t); return q ? [q] : []; })
        : undefined;
      return { kind, p, w: el.offsetWidth, h: el.offsetHeight, ...(lit ? { lit } : {}), hasPointer: !!el.querySelector(':scope > .tg-ptr') };
    });
    // On a phone the tags keep clear of the question card too (it is not cut out of the board's
    // area, so the board does not move when it comes).
    const ask = phone ? panelRects('.tg-ask') : [];
    const env = { free: ask.length ? carve(free, ask) : free, W: window.innerWidth, H: window.innerHeight, tile, phone };
    const out = placeAll(items, env);
    // An information card keeps to its own room (clear of the side tabs, the bank and the player's panel).
    const asideIdx = items.map((it, i) => (it.kind === 'aside' ? i : -1)).filter(i => i >= 0);
    if (asideIdx.length > 0) placeAll(asideIdx.map(i => items[i]!), { ...env, free: cardFree }).forEach((pl, k) => { out[asideIdx[k]!] = pl; });
    // A tag that finds no room clear of the question card (a tall card on a short screen) is not
    // shown: it would cover the card's buttons, and the card says the same.
    if (ask.length) {
      els.forEach((el, i) => {
        const o = out[i]!, it = items[i]!;
        if (o.visible && el.classList.contains('tg-asktag') && ask.some(r => o.x < r.right && o.x + it.w > r.left && o.y < r.bottom && o.y + it.h > r.top)) out[i] = { ...o, visible: false };
      });
    }
    // The HUD sits inside the safe area: positions are written relative to it.
    const hr = hud.getBoundingClientRect();
    // … then write every position.
    els.forEach((el, i) => {
      const o = out[i]!;
      el.style.visibility = o.visible ? '' : 'hidden';
      if (!o.visible && !items[i]!.p) return;
      el.style.transform = `translate(${Math.round(o.x - hr.left)}px, ${Math.round(o.y - hr.top)}px)`;
      if (items[i]!.kind !== 'center') el.dataset.side = o.side;
      if (o.ptr) {
        const ptr = el.querySelector<HTMLElement>(':scope > .tg-ptr');
        if (ptr) {
          ptr.style.left = `${o.ptr.left}px`;
          ptr.style.top = `${o.ptr.top}px`;
          ptr.style.display = o.ptr.hidden ? 'none' : '';
        }
      }
    });
  }

  // ── Countdowns: text only, once a second ────────────────────────────────────
  function tick(): void {
    // Nothing to show on a hidden page (it measures the page, which costs a layout); the page
    // coming back redraws at once (onVisibility).
    if (document.hidden) return;
    for (const el of root.querySelectorAll<HTMLElement>('[data-deadline]')) {
      const ms = ctrl.msLeft(Number(el.dataset.deadline));
      if (el.dataset.ring) {
        const arc = el.querySelector('.arc');
        arc?.setAttribute('stroke-dasharray', ringDash(ms ?? 0, Number(el.dataset.total)));
        const v = el.querySelector('.v');
        const s = String(Math.max(0, Math.ceil((ms ?? 0) / 1000)));
        if (v && v.textContent !== s) v.textContent = s;
        el.setAttribute('aria-label', `${clock(ms)} left`);
      } else {
        const text = (el.dataset.prefix ?? '') + clock(ms) + (el.dataset.suffix ?? '');
        if (el.textContent !== text) el.textContent = text;
      }
    }
    // Chip text that no longer fits (after a render, or a countdown's new digits) scrolls; text
    // that fits stays still (marquee.ts). Nothing moves with reduced motion or animation off.
    syncMarquees(hud, !(feelState.speed === 'off' || prefersReducedMotion()));
    // Five or six players on a phone: the chip of the player whose turn it is stays in view.
    keepTurnChipInView(hud);
    // The bar's height glides after a redraw: its fades are looked at again once it has settled.
    if (phone) syncScrollFades(hud);
  }

  // ── Input ───────────────────────────────────────────────────────────────────
  function onPick(hit: Target | null): void {
    // A tap on the board folds an unfolded Tip card on a phone (tutor.ts).
    foldPhoneTip();
    // Laying a belt (its start, its end, or a planned route shown): a tap is for a lit target only.
    // The table has already taken a near miss as the nearest lit connection point (setTapSnap);
    // anything else does nothing at all: no information card, no notice, no panel.
    const belt = play.beltMode;
    // The discard pile: the Leverage cards played (cardPlaysPanel.ts), for anyone at any time; only
    // looked at, so it is never a move and what the player was doing stays as it was.
    if (hit?.kind === 'discard' && !belt) { openPlays(ui); schedule(); return; }
    // A tap while the picture lags jumps to the newest state; it is never taken as a move (except
    // while only other players' round-end moves are playing: roundEndLive.ts).
    if (!inputOpen()) { stage.skip(); return; }
    if (belt && hit && !isLitHit(hit)) {
      if (ui.menuOpen || ui.seat !== null || ui.bonus !== null) { ui.menuOpen = false; ui.seat = null; ui.bonus = null; schedule(); }
      return;
    }
    // A tap on a round-end symbol row (symbolPills.ts) is a tap on its tile, unless a lit target
    // lies under the finger: the rows take no pointer events, so the tap is matched by its point.
    if (!isLitHit(hit) && lastUpAt && performance.now() - lastUpAt.t < 800) {
      const id = rowAt(lastUpAt.x, lastUpAt.y, rowBoxes(hud));
      if (id) hit = { kind: 'piece', pieceId: id };
    }
    // Information cards (aboutCard.ts): a tap on a part that offers no move opens its card, for
    // anyone at any time (not while the Control Module chooser waits); never a move.
    // Not while my time runs between the rounds (placing free Overstock pieces): the tap goes to the move.
    const hurried = !!room?.game && hurriedBetweenRounds({ game: room.game, room, me: ctrl.mySeat });
    if (!chooserOpen(play.view) && !hurried && aboutTap(play, ui, room?.game ?? null, hit)) {
      ui.menuOpen = false; ui.seat = null; ui.bonus = null; schedule(); return;
    }
    // A move in flight or a bot playing this seat: the table does not take moves.
    if (lockReason() && hit) { blocked++; return; }
    if (ui.menuOpen || ui.seat !== null || ui.bonus !== null) {
      ui.menuOpen = false; ui.seat = null; ui.bonus = null; schedule();
      if (!hit) return;
    }
    // The tray chooser waits in the middle: a tap on the table neither chooses nor cancels (the
    // table can still be moved); it only draws the eye back to the chooser.
    if (hit && chooserOpen(play.view)) { chooserFx.nudge(hud, feelState.speed === 'off' || prefersReducedMotion()); return; }
    if (!hit) {
      if (phone && ui.sheetOpen) { ui.sheetOpen = false; ui.sheetUserClosed = true; autoOpened = false; schedule(); return; }
      // Past the table's edge: closes a building menu, puts back a meeple spot awaiting confirmation.
      play.tapNothing();
      return;
    }
    // The explanation of a tap on something that is not lit appears next to what was tapped.
    const p = table?.screenPosition(hit) ?? null;
    tapToastAt = p ? { x: p.x, y: p.y, t: performance.now(), target: hit } : null;
    play.tap(hit);
    // The confirm bar stands by the last tap that chose something: a refused tap does not move it
    // (it would look like a Confirm for the empty spot just tapped).
    if (play.view.hint) { sound.play('refuse'); haptic('refuse'); } else lastTap = hit;
  }

  function onKey(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === 'Escape' && ui.plays) { ui.plays = null; schedule(); return; }
    if (e.key === 'Escape' && ui.about) { ui.about = null; schedule(); return; }
    if (!inputOpen()) {
      if (e.key === 'Escape') stage.skip();
      return;
    }
    if (lockReason() && e.key !== 'Escape') return;
    if (e.key === 'Escape') {
      if (ui.card !== null) ui.card = null;
      else if (ui.bonus !== null) { ui.bonus = null; bonusClosed(); }
      else if (ui.menuOpen || ui.seat !== null) { ui.menuOpen = false; ui.seat = null; }
      else play.cancel();
      schedule();
    } else if ((e.key === 'r' || e.key === 'R') && play.view.confirmBar?.rotate) {
      play.rotate(1);
    }
  }

  // Any interface click (except the confirm bar) moves the confirm bar's anchor off the last tap.
  hud.addEventListener('click', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('.tg-confirm')) lastTap = null;
  }, true);

  // ── Phone sheet: it follows a finger dragging its handle, header or tabs (sheetDrag.ts) ──
  /** The closed bar's height now (its content's, at most SHEET_REST_MAX), and the one the board is framed to. */
  let restPx = restMax();
  let restInUse: number | null = null;
  /** The insets the board was last framed to (measureFree). */
  let framedInsets: ViewInsets | null = null;
  function restMax(): number {
    return Math.round(Math.min(SHEET_REST_MAX.px, SHEET_REST_MAX.share * window.innerHeight));
  }
  /** Phone held upright, the bar closed: its height from its content, on the root as --sheet-rest (game.css glides to it). */
  function syncSheetRest(): void {
    const sheet = hud.querySelector<HTMLElement>('.tg-sheet');
    if (!sheet || sheet.classList.contains('open') || sheet.classList.contains('hidden') || root.classList.contains('sheet-dragging')) return;
    // The bar reaches under the gesture area (safe-area inset), which its own padding fills.
    const safe = Math.max(0, sheet.getBoundingClientRect().bottom - hud.getBoundingClientRect().bottom);
    const need = naturalSheetHeight(sheet) - safe;
    const mid = sheet.querySelector<HTMLElement>('.tg-sheetmid');
    let next = Math.min(restMax(), need);
    // At its tallest with more to say, the bar stops at the bottom of a whole line of its middle
    // (no line shown cut in half; the middle fades out below it and scrolls: scrollFade.ts).
    // Measured with the middle scrolled to its top; while the player has scrolled it, it keeps its height.
    if (mid && need > next + 1) {
      if (mid.scrollTop > 0 && restPx <= next) next = restPx;
      else {
        const room = contentHeight(mid) - (need - next);
        next -= room - wholeLines(lineBottoms(mid), room);
      }
    }
    if (next !== restPx) { restPx = next; root.style.setProperty('--sheet-rest', `${next}px`); }
    // At its tallest with more to say, the middle scrolls; a drag may not start there then.
    mid?.classList.toggle('scrolls', need > next + 1);
  }
  // The hidden bar's strip sizes, for the stylesheet (sheet.css): one source, BAR_HIDDEN.
  root.style.setProperty('--strip-h', `${BAR_HIDDEN.stripH}px`);
  root.style.setProperty('--strip-w', `${BAR_HIDDEN.stripW}px`);
  root.style.setProperty('--grab-h', `${BAR_HIDDEN.handlePx}px`);
  root.style.setProperty('--handle-out', `${BAR_HIDDEN.handleOut}px`);
  /** What the game wanted of this player at the last look, to bring the hidden bar back when that changes (sheetDrag.ts). */
  let lastNeeds: BarNeeds | null = null;
  /** Before drawing (phone): pulled up is never hidden; the hidden bar comes back when the game needs the player. */
  function syncBarHidden(ctx: Ctx): void {
    if (ui.sheetOpen && !ui.sheetDragging) ui.sheetHidden = false;
    // While the picture catches up, only the end of the game counts (the panels show the past).
    const now = barNeeds(ctx.view, ctx.game);
    const needs = ctx.busy && lastNeeds ? { ...lastNeeds, over: now.over } : now;
    if (comesBack(lastNeeds, needs) && !ui.sheetDragging) ui.sheetHidden = false;
    lastNeeds = needs;
  }
  /** Sideways: where the side panel's left edge rests (hidden: the strip at the right edge), less its handle. */
  function sidePanelLeft(hidden: boolean): number {
    const W = window.innerWidth;
    const el = hud.querySelector<HTMLElement>('.tg-sheet');
    if (!el) return W;
    // Measured without its slide (offsetWidth), so a glide under way does not count.
    const safe = Math.max(0, W - hud.getBoundingClientRect().right);
    return (hidden ? W - safe - BAR_HIDDEN.stripW : W - el.offsetWidth) - BAR_HIDDEN.handleOut;
  }
  const offDrag = attachSheetDrag({
    root,
    mode: () => (!phone ? null : isLandscapePhone() ? 'sideways' : 'upright'),
    sheet: () => hud.querySelector<HTMLElement>('.tg-sheet'),
    stops: (mode) => {
      const hb = hud.getBoundingClientRect();
      const el = hud.querySelector<HTMLElement>('.tg-sheet');
      if (mode === 'sideways') {
        // How much of the panel is in view: the strip (and the safe area) hidden, all of it shown.
        const safe = Math.max(0, window.innerWidth - hb.right);
        const full = el?.offsetWidth ?? 300;
        return { stops: [BAR_HIDDEN.stripW + safe, full], at: ui.sheetHidden ? 0 : 1 };
      }
      const sb = el?.getBoundingClientRect();
      const safe = sb ? Math.max(0, sb.bottom - hb.bottom) : 0;
      // The open height is the stylesheet's calc(100% - 100px) of the HUD.
      const open = Math.max(restPx + safe, hb.height - 100);
      return { stops: [BAR_HIDDEN.stripH + safe, restPx + safe, open], at: ui.sheetOpen ? 2 : ui.sheetHidden ? 0 : 1 };
    },
    preview: (at, mode) => {
      // The finger is on the bar: it shows its content (not the strip), pulled-up content past halfway up.
      ui.sheetDragging = true;
      if (mode === 'upright') {
        ui.sheetOpen = at === 2;
        if (ui.sheetOpen) { ui.menuOpen = false; ui.seat = null; }
      }
      schedule();
    },
    settle: (at, from, mode) => {
      ui.sheetDragging = false;
      const open = mode === 'upright' && at === 2;
      const wasOpen = mode === 'upright' && from === 2;
      ui.sheetHidden = at === 0;
      ui.sheetOpen = open;
      if (!open && wasOpen) ui.sheetUserClosed = true;
      if (open) { ui.menuOpen = false; ui.seat = null; } // one large panel at a time
      if (open !== wasOpen) autoOpened = false;
      // Drawn at once, so the bar glides from the finger's place straight to the new one.
      if (queued) { cancelAnimationFrame(queued); queued = 0; }
      render();
    },
  });
  offs.push(offDrag);

  // ── Window ──────────────────────────────────────────────────────────────────
  function onResize(): void {
    table?.resize();
    const nowPortrait = window.innerHeight > window.innerWidth;
    const flipped = nowPortrait !== portrait;
    portrait = nowPortrait;
    if (flipped) { insetsKey = ''; restInUse = null; framedInsets = null; }
    schedule();
    // The toast stays inside the window (and beside its spot) after a resize or rotation.
    requestAnimationFrame(() => placeToast());
  }

  let ticker: ReturnType<typeof setInterval> | null = null;
  /**
   * A hidden page shows the newest state when it comes back (nothing animates unseen). The countdown
   * on the big button stops while the page is hidden and starts again from the full time when it is
   * shown (drawing waits for the page, so it is looked at here).
   */
  const onVisibility = (): void => { if (document.hidden) stage.skip(); auto.sync(); schedule(); };

  async function startTable(): Promise<void> {
    // Coming from the start menu or the lobby: the board shown behind them. When this game's setup
    // is about to play, the table keeps that board and the setup first clears it away round Mine 1
    // (stage.ts clearFirst); any other way in, the table starts empty and fades in from black.
    // The start menu's board is always the 3D-printed one: a game with another look does not clear it
    // away but fades in once its look is ready, so the whole setup plays in that look.
    const from = takeBackdrop();
    const look = themeOf((room ?? ctrl.room)?.settings.theme);
    warmTheme(look);
    const entry = gameEntry(from, look === DEFAULT_THEME && stage.setupWillPlay(), feelState.speed === 'off');
    const handover = entry === 'keep';
    try {
      const t = await borrowTable(canvas, { label: 'The game table. Drag to move, pinch or scroll to zoom.', keep: handover });
      if (!t) return;
      if (disposed) { t.dispose(); return; }
      if (!handover) {
        // The table may still have the look of the screen before: the game's comes first.
        await themes.askFirst(t, look);
        if (disposed) { t.dispose(); return; }
      }
      table = t;
      loading.remove();
      const fading = (cls: string): HTMLElement => {
        const el = h('div', { class: cls });
        el.addEventListener('animationend', () => el.remove());
        return el;
      };
      if (handover && from?.board && stage.clearFirst(from.board)) {
        // The menu's shade fades off the board; the game's colours wait until the board is clear.
        colorsHeld = true;
        const shade = fading('bd-scrim bd-out');
        shade.style.animationDuration = `${HANDOVER_TIMES.scrim * SPEED_FACTOR[feelState.speed]}ms`;
        canvas.after(shade);
      } else {
        // Kept for a setup that will not play after all: start empty as usual.
        if (handover) t.reset(false);
        if (entry !== 'plain') canvas.after(fading('bd-cover'));
      }
      // The player's own side of the table, before the first frame of the game.
      const home = (shownRoom ?? room)?.game;
      if (home) applyHomeView(home, ctrl.mySeat);
      colorsKey = ''; targetsKey = ''; snapKey = ''; ghostKey = ''; insetsKey = '';
      // The player's "Moving Teleporter portals" setting, now and whenever it is flipped.
      t.setPortalMotion(movingPortals());
      offs.push(onPortalMotionChange(() => t.setPortalMotion(movingPortals())));
      // The guide covers the whole table while it is open: the portals rest meanwhile.
      // So does the introduction for new players.
      const covered = (): boolean => isGuideOpen() || isIntroOpen();
      t.setCovered(covered());
      offs.push(onGuideOpen(() => t.setCovered(covered())));
      offs.push(onIntroOpen(() => t.setCovered(covered())));
      offs.push(t.onPick((hit) => onPick(hit)));
      // Mouse or pen over a lit target: only a look (a belt's route to a hovered end point).
      offs.push(t.onHover((hit) => { lastHover = hit; applyHover(); }));
      offs.push(ctrl.onPreview((seat, pv) => {
        if (pv) otherPreviews.set(seat, { p: pv, seq: ctrl.room?.seq ?? -1 });
        else otherPreviews.delete(seat);
        schedule();
      }));
      offs.push(t.onFrame(placeAnchors));
      offs.push(t.onFrame(() => placePreview.onFrame()));
      offs.push(t.onFrame(() => placeTipEdges(hud)));
      offs.push(t.onFrame(() => edge.frame()));
      measureFree();
      if (room) {
        if (!colorsHeld) {
          const colors = room.seats.map(s => s.color as PlayerColor);
          colorsKey = colors.join(',');
          t.setPlayerColors(colors);
        }
        askTheme(room);
        stage.tableReady();
        const g = (shownRoom ?? room).game;
        if (g) boardSize = g.board.length;
      }
      render();
    } catch (err) {
      if (disposed) return;
      const msg = err instanceof Error ? err.message : String(err);
      // eslint-disable-next-line no-console
      console.warn('The 3D table could not start', err);
      tableFailed(/webgl/i.test(msg) ? 'This browser or device does not offer WebGL (3D graphics).' : `The table could not be loaded (${msg}).`);
    }
  }

  const debug: GameDebug = {
    get table() { return table; },
    play,
    get view() { return context()?.view ?? play.view; },
    get drained() { return stage.drained; },
    get live() { return inputOpen(); },
    get lag() { return stage.lagMs(); },
    get shownSeq() { return shownRoom?.seq ?? -1; },
    get blocked() { return blocked; },
    get staleRefusals() { return staleRefusals; },
    get previews() { return Object.fromEntries([...shownPreviewKeys].map(([k, v]) => [k, JSON.parse(v) as unknown])); },
    get routePreviews() { return Object.fromEntries([...shownRouteKeys].map(([k, v]) => [k, JSON.parse(v) as unknown])); },
    stage,
    feel,
    ui,
    point(t) {
      const p = table?.screenPosition(t);
      if (!p) return null;
      const r = canvas.getBoundingClientRect();
      return { x: p.x + r.left, y: p.y + r.top };
    },
    redraw: schedule,
    free: () => ({ ...free }),
  };

  return {
    el: root,
    update(): void {
      const r = ctrl.room;
      if (!r || !r.game) return;
      // A dropped connection or a new host: the next state is shown at once, not animated.
      const status = ctrl.state.online?.status;
      if (status && status !== 'online') stage.markResync();
      let changed = false;
      const pending = !!ctrl.state.online?.client.pending;
      if (pending !== lastPending) { lastPending = pending; changed = true; }
      // The storage strip comes back only if storage recovers and then fails again.
      if (ctrl.state.cannotStore !== lastCannotStore) {
        lastCannotStore = ctrl.state.cannotStore;
        if (!lastCannotStore) ui.storeDismissed = false;
        changed = true;
      }
      if (r !== room) { syncRoom(r); changed = true; }
      if (ctrl.state !== lastState) { lastState = ctrl.state; changed = true; }
      if (changed) schedule();
    },
    mounted(): void {
      document.documentElement.classList.add('tg-active');
      window.addEventListener('resize', onResize);
      window.addEventListener('keydown', onKey);
      window.addEventListener('pointerdown', unlockAudio, true);
      window.addEventListener('keydown', unlockAudio, true);
      document.addEventListener('visibilitychange', onVisibility);
      ticker = setInterval(tick, 1000);
      if (debugWanted()) (window as unknown as { __game?: GameDebug }).__game = debug;
      render();
      void startTable();
    },
    unmounted(): void {
      disposed = true;
      document.documentElement.classList.remove('tg-active');
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', unlockAudio, true);
      window.removeEventListener('keydown', unlockAudio, true);
      document.removeEventListener('visibilitychange', onVisibility);
      stage.dispose();
      fx.dispose();
      fanfare.dispose();
      if (flashTimer) clearTimeout(flashTimer);
      if (sendingTimer) clearTimeout(sendingTimer);
      if (pauseTimer) clearTimeout(pauseTimer);
      seenByEl = new WeakMap();
      if (ticker) clearInterval(ticker);
      if (toastTimer) clearTimeout(toastTimer);
      if (queued) cancelAnimationFrame(queued);
      for (const off of offs) off();
      table?.dispose();
      table = null;
      const w = window as unknown as { __game?: GameDebug };
      if (w.__game === debug) delete w.__game;
    },
  };
}
