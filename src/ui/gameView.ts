// The text view of a game: compact and readable, not pretty. Header, seats, the moves this
// seat may make (from legalActions), operate-or-skip prompts, hand, log, and the game menu.
// The 3D table will replace it as the main game screen; this stays as a fallback. As on the table,
// the roll and "End my turn" count down and press themselves, and a Finish of the round end asks
// first when it would give something up (textAuto.ts).

import type { AppController } from '../app/controller';
import type { GameOption, OptionGroup } from '../app/gameText';
import { finalStandings, gameOverWords, operatePrompts, optionGroups, phaseWords, refusalText } from '../app/gameText';
import { setPreferredView, tableFailure } from './viewPref';
import type { PlayerId } from '../engine/state';
import { tesseractCount } from '../engine/rules/scoring';
import { tesseractsToWin } from '../engine/config';
import type { Room, Seat } from '../session/room';
import { activeSeat, introPending, stepDeadlineOf } from '../session/room';
import { shownRound } from '../session/rounds';
import { CARD_NAME, CARD_TEXT, W } from '../play/words';
import { piecesExhausted, playersOverHandLimit, sameMove } from '../engine';
import type { Child } from './dom';
import { actionButton, append, h, morph } from './dom';
import type { IconName } from './icons';
import { COLORS, icon } from './icons';
import { askLeave, connectionBanner, messageStrip } from './common';
import type { View } from './menuView';
import { playtestItems } from './playtestMenu';
import { versionTag } from './version';
import { isGuideOpen, onGuideOpen, openGuide } from './guide/open';
import { canRemovePlayer } from '../app/lobby';
import { removePlayerButton } from './removePlayer';
import { tutorTextBlock } from './tutorText';
import { introWaitNotice } from './intro/gameStart';
import { INTRO_PENDING_TEXT } from '../session/hostSession';
import { chatSlot } from './chat/chatDock';
import { textFeelItems } from './reminder/textMenu';
import { cardPlaysBlock } from './game/cardPlaysPanel';
import { pauseMenuItem, pausePanel } from './game/pausePanel';
import { PAUSED_TITLE } from './game/lockedView';
import { busyAtRoundEnd, cardDealFacts, claimWaitingFor, namesOf, roundEndFacts, roundEndNotes, seatDeadline, upgradesLeftText, waitingLine } from '../play/roundEnd';
import type { Action } from '../engine/actions';
import { AutoContinue, type AutoFacts } from '../play/autoContinue';
import { autoOption, autoOptionButton, autoStepOfOption, askFor, finishAskBlock, finishKind, textAutoFacts } from './textAuto';
import { onTutorModeChange, tutorMode } from './tutorPref';
import { isIntroOpen, onIntroOpen } from './intro/open';
import { confirmOpen } from './confirmDialog';
import { pageVoice } from './voice/voice';
import { GameVoiceTracker } from './voice/gameEvents';

const LOG_LINES = 15;

export function gameView(ctrl: AppController): View {
  const el = h('main', { class: 'screen game' });
  const ui: UiState = { menuOpen: false, expanded: new Set<string>(), finishAsk: null, focus: null };
  let mounted = false;
  const offs: (() => void)[] = [];
  const groupsNow = (): OptionGroup[] => {
    const room = ctrl.room;
    return room?.game ? optionGroups(room, ctrl.mySeat) : [];
  };
  // The countdown that rolls the dice or ends the turn by itself (src/play/autoContinue.ts, as on
  // the table): looked at on every redraw; it presses the big button's own action.
  const auto = new AutoContinue({
    facts: (): AutoFacts => textAutoFacts({
      room: ctrl.room, me: ctrl.mySeat, groups: groupsNow(), mounted,
      autoplay: ctrl.state.autoplay, sending: !!ctrl.state.online?.client.pending, closed: ctrl.state.connection === 'closed',
      tutor: tutorMode(), hidden: !!document.hidden, covered: isGuideOpen() || isIntroOpen(),
      menuOpen: ui.menuOpen, asking: ui.finishAsk !== null, confirmOpen: confirmOpen(),
    }),
    press: (step): void => {
      const o = autoOption(groupsNow(), step);
      if (o) void ctrl.act(o.action);
    },
    changed: (): void => update(),
  });
  // The spoken voice (ui/voice): the same lines as the table (gameEvents.ts), said as the room
  // arrives; the text view plays no sound effects, so no line waits for a cue.
  const voiceTracker = new GameVoiceTracker({ lastRound: true });
  let voiceRoom: Room | null = null;
  const update = (): void => {
    const room = ctrl.room;
    if (mounted && room?.game) {
      // The voice is optional: nothing in it may stop this screen from drawing.
      try {
        for (const id of voiceTracker.lines(voiceRoom, room, { me: ctrl.mySeat, autoplay: ctrl.state.autoplay })) pageVoice().say(id);
      } catch { /* no voice for this change */ }
      voiceRoom = room;
    }
    if (!room || !room.game) { el.replaceChildren(); auto.sync(); return; }
    const groups = optionGroups(room, ctrl.mySeat);
    // The finish question closes by itself once it no longer applies (the Finish is no longer
    // offered, the upgrades were used, the round moved on).
    if (ui.finishAsk && !askFor(room, ctrl.mySeat, groups, ui.finishAsk)) ui.finishAsk = null;
    auto.sync();
    const fresh = h('main', { class: 'screen game' });
    append(fresh, render(ctrl, room, ui, update, { groups, auto }));
    morph(el, fresh);
    // Focus goes to the question when it opens (its safe answer), and back to the Finish pressed.
    const focus = ui.focus;
    ui.focus = null;
    if (focus) {
      const target = focus === 'ask' ? el.querySelector('[data-finish-ask="no"]') : focus === 'load' ? el.querySelector('[data-asks="load"]') : el.querySelector(`[data-finish="${focus}"]`) ?? el.querySelector('[data-finish]');
      (target as HTMLElement | null)?.focus();
    }
  };
  // The countdown stops while the page is hidden and starts again from the full time when it is shown.
  const onVisibility = (): void => update();
  return {
    el,
    update,
    mounted(): void {
      mounted = true;
      pageVoice().warmGame();
      document.addEventListener('visibilitychange', onVisibility);
      // The guide or the introduction opened or closed over the page; Tutorial mode switched.
      offs.push(onGuideOpen(() => update()), onIntroOpen(() => update()), onTutorModeChange(() => update()));
      update();
    },
    unmounted(): void {
      // Left (the table view, the menu, another screen): the countdown never presses after this.
      mounted = false;
      auto.dispose();
      document.removeEventListener('visibilitychange', onVisibility);
      for (const off of offs.splice(0)) off();
    },
  };
}

interface UiState {
  menuOpen: boolean;
  expanded: Set<string>;
  /** The option pressed that asks first (textAuto.ts askFor: a Finish, or loading an Ore), or null. */
  finishAsk: Action | null;
  /** Where focus goes after the next redraw: the question, or back to the button that asked. */
  focus: 'ask' | 'card' | 'ore' | 'load' | null;
}

/** What the options panel draws from besides the room: the options offered and the countdown. */
interface OptionsCtx { groups: OptionGroup[]; auto: AutoContinue }

function seconds(ms: number | null): string {
  return ms === null ? '' : `${Math.ceil(ms / 1000)} s`;
}

function render(ctrl: AppController, room: Room, ui: UiState, redraw: () => void, opts: OptionsCtx): Child[] {
  const g = room.game!;
  const me = ctrl.mySeat;
  const turn = activeSeat(g);
  // The host closed this device's connection: the game shown is no longer live.
  const live = ctrl.state.connection !== 'closed';
  // A round end taken together (#61): no one player's turn; my own steps, or whom we wait for.
  const together = roundEndFacts(g, me);
  const busyMe = busyAtRoundEnd(g, me);
  const myTurn = live && !g.gameOver && (together ? busyMe : turn !== null && turn === me);
  const turnName = turn === null ? '' : room.seats[turn]?.name ?? '';
  const nameOf = (p: number): string => room.seats[p]?.name ?? `Player ${p + 1}`;
  // Between the rounds (#63): nobody's turn; whom the table waits for.
  const deal = cardDealFacts(g);
  const dealText = !deal ? null
    : deal.discarding.length > 0 ? (me !== null && deal.discarding.includes(me as PlayerId) ? W.discardPick : W.waitingDiscard(deal.discarding.map(nameOf)))
      : deal.placing === null ? null
        : deal.placing === me ? W.freeOverstockMine : W.waitingFreeOverstock(nameOf(deal.placing), g.overstockPieces.length, deal.mine);
  const turnText = g.gameOver ? 'Game over'
    : dealText !== null ? dealText
    : together ? (busyMe ? 'Your round-end steps' : `Round-end steps: ${namesOf(together.busy, nameOf)}`)
      : myTurn ? 'Your turn' : `${turnName}'s turn`;
  const swatch = deal ? (deal.discarding.length === 1 ? deal.discarding[0]! : deal.discarding.length > 1 ? null : deal.placing)
    : together ? (busyMe ? me : null) : turn;

  const menuItems = ui.menuOpen ? h('div', { class: 'game-menu tray', attrs: { role: 'menu' } },
    // A solo game under way: "Pause game" ("Resume game" while paused).
    pauseMenuItem(ctrl, () => { ui.menuOpen = false; redraw(); }, 'menu-item'),
    actionButton([icon('link'), 'Copy save link'], 'menu-item', () => ctrl.copySaveLink()),
    h('button', { class: 'menu-item', onclick: () => { void ctrl.downloadSave(); } }, icon('download'), 'Download save file (.fsgame)'),
    ctrl.canShare ? actionButton([icon('share'), 'Share save…'], 'menu-item', () => ctrl.shareSave()) : null,
    ...playtestItems(ctrl, () => { ui.menuOpen = false; redraw(); }, 'menu-item'),
    tableFailure() === null
      ? h('button', { class: 'menu-item', onclick: () => setPreferredView('table') }, icon('table'), 'Switch to the table view')
      : null,
    h('button', { class: 'menu-item', attrs: { 'data-guide-item': '1' }, onclick: () => { ui.menuOpen = false; redraw(); openGuide(); } }, icon('book'), 'Game guide'),
    ...textFeelItems(ctrl.state.solo, redraw),
    h('button', {
      class: 'menu-item danger',
      onclick: () => {
        const solo = ctrl.state.solo;
        const text = solo ? 'Leave this solo game? It stays in your saved games.' : 'Leave the game? The others continue, and you can come back with the same room code.';
        if (g.gameOver || ctrl.state.online?.status !== 'online') ctrl.leave();
        else askLeave(ctrl, text);
      },
    }, icon('leave'), 'Leave game'),
    versionTag(ctrl.appVersion, 'version-line')) : null;

  const header = h('header', { class: 'gamebar tray' },
    h('div', { class: 'gb-code' }, h('span', { class: 'label', text: 'Room' }), h('b', { class: 'num', text: ctrl.state.online?.code ?? room.code })),
    h('div', { class: 'gb-round' }, h('span', { class: 'label', text: shownRound(g).roundEnd ? 'End of round' : 'Round' }), h('b', { class: 'num', text: String(shownRound(g).round) })),
    h('div', { class: 'gb-phase' },
      h('div', { class: `gb-turn${myTurn ? ' mine' : ''}`, style: swatch !== null ? `--seat:${COLORS[room.seats[swatch]!.color]}` : '' },
        swatch !== null && !g.gameOver ? h('span', { class: 'sw' }) : null, turnText),
      h('div', { class: 'muted', text: g.gameOver ? '' : phaseWords(g) }),
      !g.gameOver && piecesExhausted(g) ? h('div', { class: 'final-round', attrs: { role: 'note' }, text: W.finalRound }) : null),
    // The chat button (chat/chatDock.ts) beside the game menu.
    ctrl.chatAvailable ? chatSlot('bar', true) : null,
    h('button', {
      class: 'btn btn-quiet icon-only', title: 'Game menu',
      attrs: { 'aria-label': 'Game menu', 'aria-expanded': String(ui.menuOpen) },
      onclick: () => { ui.menuOpen = !ui.menuOpen; redraw(); },
    }, icon('menu')));

  const failed = tableFailure();
  return [
    h('div', { class: 'gb-wrap' }, header, menuItems),
    connectionBanner(ctrl),
    failed ? h('div', { class: 'warn', attrs: { role: 'status' }, text: `The 3D table could not start on this device, so the game is shown as text. ${failed}` }) : null,
    ctrl.state.cannotStore ? h('div', { class: 'warn', attrs: { role: 'alert' }, text: 'This device cannot store the game; use Copy save link or Download save file in the game menu.' }) : null,
    h('div', { class: 'game-grid' },
      h('div', { class: 'col-main' },
        g.gameOver ? gameOverPanel(ctrl, room) : null,
        // The game waits for the introduction: whom it waits for (and the host's Start without waiting).
        live && room.introWait ? h('p', { class: 'hint', attrs: { 'data-intro-pending': '1' }, text: INTRO_PENDING_TEXT }) : null,
        live ? introWaitNotice(ctrl, 'in-text') : null,
        live ? promptsBlock(ctrl, room) : null,
        live ? tutorTextBlock(ctrl, room, redraw) : null,
        live ? optionsBlock(ctrl, room, ui, redraw, opts) : null),
      h('div', { class: 'col-side' },
        seatsBlock(ctrl, room),
        handBlock(room, me),
        cardPlaysBlock(room),
        logBlock(room))),
    // A paused solo game: the panel with Resume over the dimmed page (the header and its menu stay above).
    live ? pausePanel(ctrl, 'text') : null,
  ];
}

function gameOverPanel(ctrl: AppController, room: Room): HTMLElement {
  const order = finalStandings(room);
  return h('section', { class: 'tray panel over' },
    h('h2', { text: 'Game over' }),
    h('p', { class: 'over-words', text: gameOverWords(room) }),
    h('ol', { class: 'standings' }, order.map(o => h('li', null,
      h('span', { class: 'sw', style: `background:${COLORS[room.seats[o.seat]!.color]}` }), h('b', { text: room.seats[o.seat]!.name }),
      h('span', { class: 'muted', text: ` · ${o.tesseracts} Tesseract${o.tesseracts === 1 ? '' : 's'} · ${o.points} points` })))),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-gold btn-lg', onclick: () => ctrl.backToMenu() }, 'Back to menu'),
      h('button', { class: 'btn btn-dark btn-lg', onclick: () => { void ctrl.watchThisGame(); } }, icon('replay'), 'Watch this game again'),
      h('button', { class: 'btn btn-quiet btn-lg', onclick: () => ctrl.downloadReplay() }, icon('download'), 'Save replay')));
}

function promptsBlock(ctrl: AppController, room: Room): HTMLElement | null {
  const g = room.game!;
  const me = ctrl.mySeat;
  const prompts = operatePrompts(room);
  if (prompts.length === 0 && !ctrl.state.moveError) return null;
  const active = activeSeat(g);
  const left = ctrl.msLeft(room.opDeadline);
  const busy = !!ctrl.state.online?.client.pending;
  const mine = prompts.filter(p => p.seat === me);
  const others = prompts.filter(p => p.seat !== me);
  return h('section', { class: 'prompts', attrs: { 'aria-live': 'polite' } },
    ctrl.state.moveError ? h('div', { class: 'error', attrs: { role: 'alert' } },
      h('span', { text: refusalText(ctrl.state.moveError) }),
      h('button', { class: 'x', title: 'Dismiss', attrs: { 'aria-label': 'Dismiss' }, onclick: () => ctrl.dismissError() }, icon('cross'))) : null,
    mine.map(p => h('div', { class: 'prompt tray' },
      h('div', { class: 'prompt-text' },
        h('b', { text: `Your ${p.label} was activated by the roll.` }),
        p.cost ? h('span', { class: 'muted', text: ` Operate: ${p.cost}` }) : null,
        p.seat !== active && left !== null ? h('span', { class: 'countdown', text: `${seconds(left)} left, then it runs only if it can without your materials` }) : null),
      h('div', { class: 'row' },
        p.options.map((o, i) => actionButton(o.label, `btn ${i === 0 && !o.skip ? 'btn-gold' : 'btn-dark'} btn-lg`, () => ctrl.act(o.action), { disabled: busy }))))),
    others.map(p => h('div', { class: 'prompt-other' },
      h('span', { class: 'sw', style: `background:${COLORS[room.seats[p.seat]!.color]}` }),
      h('span', { text: `${room.seats[p.seat]?.name ?? 'A player'} is choosing whether to operate the ${p.label}` }),
      p.seat !== active && left !== null ? h('span', { class: 'countdown', text: seconds(left) }) : null)));
}

function count(name: IconName, n: number, label: string, cls = ''): HTMLElement {
  return h('span', { class: `count ${cls}`, title: label, attrs: { 'aria-label': `${label}: ${n}` } }, icon(name), h('span', { class: 'num', text: String(n) }));
}

function seatState(ctrl: AppController, room: Room, s: Seat): Child[] {
  const g = room.game!;
  const out: Child[] = [];
  const active = activeSeat(g);
  if (s.kind === 'bot') out.push(h('span', { class: 'tag' }, icon('bot'), 'bot'));
  else if (s.autopilot) out.push(h('span', { class: 'tag' }, icon('bot'), 'bot is playing'));
  else if (!s.connected) {
    let away = 'away';
    if (room.settings.awayPolicy === 'bot' && s.awaySince !== null && !room.hold && !introPending(room)) {
      const left = ctrl.msLeft(s.awaySince + room.settings.awayGraceMs);
      if (left !== null && left > 0) away = `away · bot in ${seconds(left)}`;
    }
    out.push(h('span', { class: 'tag warn', text: away }));
  }
  if (!g.gameOver) {
    const owes = g.pendingFactoryOps.some(e => e.ownerId === s.index);
    if (owes && s.index !== active && room.opDeadline !== null) out.push(h('span', { class: 'countdown', text: seconds(ctrl.msLeft(room.opDeadline)) }));
    else if (owes) out.push(h('span', { class: 'tag', text: 'choosing' }));
    // A round end taken together: each player's state and their own countdown.
    const st = roundEndFacts(g, null)?.status.players.find(p => p.player === s.index);
    if (st) {
      out.push(h('span', { class: 'tag', text: st.finished ? '✓ finished' : claimWaitingFor(g, s.index) !== null ? 'waiting to claim' : 'round-end steps' }));
    }
    const d = seatDeadline(room, g, s.index);
    if (d !== null && !st?.finished) out.push(h('span', { class: 'countdown', text: seconds(ctrl.msLeft(d)) }));
    // The time limit for each step of the player whose turn it is.
    const step = stepDeadlineOf(room, s.index);
    if (step !== null) out.push(h('span', { class: 'countdown', text: seconds(ctrl.msLeft(step)) }));
  }
  return out;
}

function seatsBlock(ctrl: AppController, room: Room): HTMLElement {
  const g = room.game!;
  const me = ctrl.mySeat;
  const active = activeSeat(g);
  return h('section', { class: 'seat-rows', attrs: { 'aria-label': 'Players' } },
    room.seats.map(s => {
      const p = g.players[s.index]!;
      const inv = p.inventory;
      const re = roundEndFacts(g, null);
      const isTurn = !g.gameOver && (re ? re.busy.includes(s.index as PlayerId) : s.index === active);
      return h('div', { class: `seat-row tray${isTurn ? ' turn' : ''}`, style: `--seat:${COLORS[s.color]}` },
        h('span', { class: 'stripe' }),
        h('div', { class: 'sr-body' },
          h('div', { class: 'sr-top' },
            h('b', { class: 'sr-name', text: s.name }),
            s.index === me ? h('span', { class: 'you', text: 'you' }) : null,
            s.index === room.hostSeat ? icon('crown', undefined, 'ic small gold') : null,
            isTurn ? h('span', { class: 'turn-tag', text: 'turn' }) : null,
            h('span', { class: 'sr-state' }, seatState(ctrl, room, s)),
            // The host can remove a player at any time; a bot plays their seat until they rejoin.
            canRemovePlayer(room, me, s.index) ? removePlayerButton(ctrl, s.index, 'btn btn-quiet sr-remove') : null),
          h('div', { class: 'counts' },
            count('tess', tesseractCount(g, s.index as PlayerId), `Tesseracts (of ${tesseractsToWin(g.playerCount)})`, 'tess'),
            count('ore', inv.ore, 'Ore'),
            count('plate', inv.plate, 'Plates'),
            count('sphere', inv.sphere, 'Spheres'),
            count('power', p.powerTokens, 'Power Tokens'),
            count('card', p.hand.length, 'Cards in hand'))));
    }));
}

function optionButton(ctrl: AppController, room: Room, o: GameOption, cls: string, busy: boolean, ui: UiState, x: OptionsCtx, redraw: () => void): HTMLElement {
  const big = cls !== 'opt';
  // The roll and "End my turn": the countdown may press them (textAuto.ts).
  const step = big ? autoStepOfOption(o) : null;
  if (step) {
    const a = x.auto.view;
    const running = a && a.step === step && a.seconds !== null ? a : null;
    // "Move meeple" stands beside "End my turn" (#75), not in a button of its own below it.
    const again = step === 'endTurn' ? x.groups.flatMap(g => g.options).find(y => y.action.type === 'UNDO_PLACE_MEEPLE') : undefined;
    return autoOptionButton(o, cls, busy, running, () => ctrl.act(o.action), () => x.auto.wait(),
      again ? { option: again, act: () => ctrl.act(again.action) } : null);
  }
  // A Finish of the round end asks first when it would give up upgrades or a claim.
  const kind = big ? finishKind(o, room) : null;
  const load = o.action.type === 'LOAD_BUILDING_INPUT';
  const btn = actionButton(o.label, cls, () => {
    if ((kind || load) && askFor(room, ctrl.mySeat, x.groups, o.action)) {
      ui.finishAsk = o.action;
      ui.focus = 'ask';
      redraw();
      return undefined;
    }
    return ctrl.act(o.action);
  }, { disabled: busy });
  if (kind) btn.setAttribute('data-finish', kind);
  if (load && askFor(room, ctrl.mySeat, x.groups, o.action)) btn.setAttribute('data-asks', 'load');
  return btn;
}

function groupBody(ctrl: AppController, room: Room, grp: OptionGroup, busy: boolean, ui: UiState, x: OptionsCtx, redraw: () => void): Child[] {
  const big = grp.id === 'roll' || grp.id === 'end';
  const cls = big ? 'btn btn-gold btn-lg opt-big' : 'opt';
  // The question before finishing the round end, or before loading an Ore, in place of the buttons of
  // its group.
  const ask = ui.finishAsk && grp.options.some(o => sameMove(o.action, ui.finishAsk!)) ? askFor(room, ctrl.mySeat, x.groups, ui.finishAsk) : null;
  if (ask && ui.finishAsk) {
    const take = ui.finishAsk;
    const back = take.type === 'LOAD_BUILDING_INPUT' ? 'load' : take.type === 'END_ACTIONS' && take.take === 'ore' ? 'ore' : 'card';
    return [finishAskBlock(ask, busy,
      () => { void ctrl.act(take); ui.finishAsk = null; redraw(); },
      () => { ui.finishAsk = null; ui.focus = back; redraw(); })];
  }
  const subs = new Map<string, GameOption[]>();
  const plain: GameOption[] = [];
  for (const o of grp.options) {
    if (o.action.type === 'UNDO_PLACE_MEEPLE') continue; // beside "End my turn" (optionButton)
    if (o.sub === undefined) plain.push(o);
    else subs.set(o.sub, [...(subs.get(o.sub) ?? []), o]);
  }
  const button = (o: GameOption): HTMLElement => optionButton(ctrl, room, o, cls, busy, ui, x, redraw);
  return [
    plain.length ? h('div', { class: 'opts' }, plain.map(button)) : null,
    [...subs].map(([sub, opts]) => h('div', { class: 'sub' },
      h('div', { class: 'sub-title', text: sub }),
      h('div', { class: 'opts' }, opts.map(button)))),
  ];
}

function optionsBlock(ctrl: AppController, room: Room, ui: UiState, redraw: () => void, x: OptionsCtx): HTMLElement | null {
  const g = room.game!;
  if (g.gameOver) return null;
  const me = ctrl.mySeat;
  const mySeat = me === null ? undefined : room.seats[me];
  const busy = !!ctrl.state.online?.client.pending;
  const groups = x.groups;
  const body: Child[] = [];

  if (me === null) {
    body.push(h('p', { class: 'muted', text: 'You do not have a seat in this game. The host can give you one.' }));
  } else if (!g.gameOver) {
    if (mySeat?.autopilot) {
      body.push(h('div', { class: 'note' }, h('span', { text: 'A bot is playing your seat. ' }),
        actionButton('Take my seat back', 'btn btn-gold', () => ctrl.takeSeatBack())));
    }
    body.push(h('div', { class: 'auto-row' },
      h('button', {
        class: `switch${ctrl.state.autoplay ? ' on' : ''}`, attrs: { role: 'switch', 'aria-checked': String(ctrl.state.autoplay) },
        onclick: () => ctrl.toggleAutoplay(),
      }, h('span', { class: 'knob' }), 'Autoplay my seat'),
      h('span', { class: 'muted', text: ctrl.state.autoplay ? 'A bot on this device makes your moves.' : '' })));
    // A round end taken together: the same remarks as on the table (a claim that waits, upgrades that
    // do not count yet, a win that waits).
    const nameOf = (p: number): string => room.seats[p]?.name ?? `Player ${p + 1}`;
    // The upgrades left and the claim, and why there is none (the table says that on a tap).
    const left = upgradesLeftText(g, me);
    if (left !== null) body.push(h('p', { class: 'note round-end-note', attrs: { role: 'note', 'data-upgrades-left': '1' }, text: left }));
    for (const note of roundEndNotes(g, me, nameOf)) body.push(h('p', { class: 'note round-end-note', attrs: { role: 'note' }, text: note }));
    if (groups.length === 0) {
      const turn = activeSeat(g);
      const together = roundEndFacts(g, me);
      const discarding = playersOverHandLimit(g);
      const waitingOn = ctrl.paused ? `${PAUSED_TITLE}.`
        : discarding.length > 0 ? W.waitingDiscard(discarding.map(nameOf))
        : g.pendingFactoryOps.length > 0 ? 'Waiting for operate-or-skip choices.'
        : together ? (together.mine?.finished
          ? `${W.roundEndFinished} ${waitingLine(g, me, nameOf) ?? ''}`.trim()
          : busy ? 'Sending your move…' : waitingLine(g, me, nameOf) ?? 'Nothing to do right now.')
          : turn === me ? (busy ? 'Sending your move…' : 'Nothing to do right now.') : `Waiting for ${room.seats[turn ?? 0]?.name ?? 'the next player'}.`;
      body.push(h('p', { class: 'muted waiting-line', text: waitingOn }));
    }
    for (const grp of groups) {
      const open = !grp.collapsed || ui.expanded.has(grp.id);
      const head = grp.collapsed
        ? h('button', {
          class: 'group-head toggle', attrs: { 'aria-expanded': String(open) },
          onclick: () => { if (open) ui.expanded.delete(grp.id); else ui.expanded.add(grp.id); redraw(); },
        }, h('span', { text: `${grp.title} — ${grp.options.length} ${grp.noun}` }), icon('chevron', undefined, `ic chev${open ? ' up' : ''}`))
        : h('div', { class: 'group-head', text: grp.title });
      body.push(h('div', { class: `group g-${grp.id}` }, head, open ? groupBody(ctrl, room, grp, busy, ui, x, redraw) : null));
    }
  }
  return h('section', { class: 'tray panel options' },
    h('h2', { text: 'Your options' }),
    messageStrip(ctrl),
    body);
}

function handBlock(room: Room, me: number | null): HTMLElement | null {
  if (me === null) return null;
  const hand = room.game!.players[me]?.hand ?? [];
  return h('section', { class: 'tray panel hand' },
    h('h2', { text: `Your hand · ${hand.length} card${hand.length === 1 ? '' : 's'}` }),
    hand.length === 0 ? h('p', { class: 'muted', text: 'No Leverage cards. Buy them during step 3.' }) : null,
    h('div', { class: 'cards' }, hand.map(c => h('div', { class: 'card-row well' },
      h('b', { text: CARD_NAME[c] }),
      h('span', { class: 'muted', text: CARD_TEXT[c] })))));
}

function logBlock(room: Room): HTMLElement {
  const lines = room.log.slice(-LOG_LINES).reverse();
  return h('section', { class: 'tray panel log' },
    h('h2', { text: 'Log' }),
    h('ol', { class: 'log-lines' }, lines.map(e => {
      const s = e.seat === null ? undefined : room.seats[e.seat];
      return h('li', null, h('span', { class: 'sw', style: s ? `background:${COLORS[s.color]}` : 'background:#5d5a55' }), h('span', { text: e.text }));
    })));
}
