// The room lobby (mock-up 05), and the same screen in "resuming" mode for a held saved game.
// Rebuilt whole on every change: it has buttons only, no text fields.

import { PLAYER_COUNTS, ROUND_END_FOLLOW_UP_MS, type PlayerCount } from '../engine/config';
import type { BotSpeed } from '../session/pacing';
import { BOT_SPEEDS, botSpeedOf } from '../session/pacing';
import type { AppController } from '../app/controller';
import type { SettingLine } from '../app/lobby';
import {
  AWAY_POLICY_LABEL, BOT_SPEED_LABEL, GRACE_STEPS, OPERATE_STEPS, ROUND_END_STEPS, STEP_STEPS, STEP_TIMER_NAME, botKindOf, canRemovePlayer,
  colorChoices, durationWords, graceWords, lobbyInfo, lobbySettingLines, stepValue, timerSettingLines, timerWords,
} from '../app/lobby';
import type { Room, RoomSettings, Seat } from '../session/room';
import { roundEndFollowUpMs } from '../session/room';
import { roundLabel } from '../session/rounds';
import { articled } from '../bots/registry';
import { botDescription, botLevelPicker as levelPicker, levelLegend, seatLevel } from './botLevel';
import type { Child } from './dom';
import { actionButton, append, h, morph } from './dom';
import { COLORS, COLOR_NAME, icon } from './icons';
import { connectionBanner, messageStrip, topBar } from './common';
import { askConfirm } from './confirmDialog';
import { removePlayerButton } from './removePlayer';
import type { View } from './menuView';
import { tutorSwitch } from './tutorSwitch';
import { openIntro } from './intro/open';
import { introSeen } from './intro/introPref';
import { INTRO_TIME_TEXT } from './intro/introTime';
import { revealChosenTheme, themeSetting, themeShown } from './themePicker';
import { warmTheme } from './tableTheme';
import { themeOf } from '../themes';

export function lobbyView(ctrl: AppController): View {
  const el = h('main', { class: 'screen lobby' });
  const update = (): void => {
    const room = ctrl.room;
    if (!room) { el.replaceChildren(); return; }
    soloIntroDefault(ctrl, room);
    const fresh = h('main', { class: 'screen lobby' });
    append(fresh, render(ctrl, room));
    morph(el, fresh);
    syncSelects(el);
    revealChosenTheme(el);
    warmTheme(themeOf(room.settings.theme));
  };
  return { el, update };
}

/**
 * A kept <select> shows what the player last picked, not what its `selected` attributes now
 * say; set it to the room's value (data-value) after every redraw.
 */
function syncSelects(root: HTMLElement): void {
  for (const sel of root.querySelectorAll<HTMLSelectElement>('select[data-value]')) {
    const want = sel.getAttribute('data-value')!;
    if (sel.value !== want) sel.value = want;
  }
}

/** The host's choice of level for a bot seat (botLevel.ts), as the lobby has always made it. */
function botLevelPicker(ctrl: AppController, s: Seat): HTMLElement {
  return levelPicker(s, id => ctrl.setBotKind(s.index, id));
}

function render(ctrl: AppController, room: Room): Child[] {
  const me = ctrl.mySeat;
  const info = lobbyInfo(room, me);
  const resuming = info.resuming;
  const solo = ctrl.state.solo;
  if (solo && !resuming) return soloSetup(ctrl, room, info);
  const title = resuming ? `Saved game · ${room.game ? roundLabel(room.game).toLowerCase() : 'round 0'}` : solo ? 'Solo game' : 'Room lobby';
  // This page is out of the room (replaced by another tab or device, removed, or the room ended):
  // what is shown behind the banner is only a picture of the room; nothing in it can be pressed.
  const out = ctrl.state.online?.status === 'closed';
  return [
    topBar(ctrl, title),
    connectionBanner(ctrl),
    h('div', { class: `lobby-grid${out ? ' is-out' : ''}`, attrs: out ? { inert: '', 'aria-disabled': 'true' } : {} },
      roomPanel(ctrl, room, resuming, solo),
      h('section', { class: 'tray panel seats-panel' },
        h('h2', { text: resuming ? 'Saved seats' : 'Seats' }),
        messageStrip(ctrl),
        h('div', { class: 'seats' }, room.seats.map(s => seatCard(ctrl, room, s, info.isHost, resuming))),
        info.isHost && room.seats.some(s => s.kind === 'bot') ? levelLegend() : null,
        resuming ? waitingList(ctrl, room, info.isHost) : settingsBlock(ctrl, room, info.isHost),
        tutorSwitch('lobby'),
        introButton('lobby'),
        // A saved game keeps its own timers; the host may change them before it continues.
        resuming ? resumeTimers(ctrl, room.settings, info.isHost && room.hold, info.isHost) : null,
        footer(ctrl, room, info))),
  ];
}

/**
 * "Watch the introduction": opens the introduction for new players on this device only. The player
 * stays in the room and nothing is sent to anyone.
 */
function introButton(place: 'lobby' | 'solo'): HTMLElement {
  return h('div', { class: 'intro-row' },
    h('button', { class: 'btn btn-dark intro-btn intro-watch', attrs: { 'data-intro-open': place }, onclick: () => openIntro() }, icon('play'), 'Watch the introduction'),
    h('p', { class: 'hint', text: `A tour of the game (${INTRO_TIME_TEXT}), on this device only. You stay in the room.` }));
}

/** The note under the host's switch in an online room. */
export const INTRO_SWITCH_NOTE = `Every player watches the introduction (${INTRO_TIME_TEXT}) before the first move. The game waits until all have finished or skipped it.`;
/** The same note in a solo set-up (nobody else to wait for). */
export const INTRO_SWITCH_NOTE_SOLO = `The introduction (${INTRO_TIME_TEXT}) plays before the first move.`;

/**
 * The value the host just chose, by room code, until the room says the same: the switch shows the
 * choice at once instead of its old value for the moment the setting takes to come back.
 */
const chosenIntro = new Map<string, boolean>();

function chooseIntro(ctrl: AppController, code: string, on: boolean): void {
  chosenIntro.set(code, on);
  ctrl.setIntroAtStart(on);
}

/** The host's switch "Start with the introduction" (online lobby settings and the solo set-up). */
function introSwitch(ctrl: AppController, room: Room, solo: boolean): HTMLElement {
  const st = room.settings;
  const chosen = chosenIntro.get(room.code);
  if (chosen !== undefined && chosen === (st.intro === true)) chosenIntro.delete(room.code);
  const on = chosen ?? st.intro === true;
  return h('div', { class: 'set wide intro-set' },
    h('div', { class: 'k' },
      h('button', {
        class: `switch${on ? ' on' : ''}`,
        attrs: { role: 'switch', 'aria-checked': String(on), 'aria-describedby': 'intro-switch-note', 'data-intro-switch': '1' },
        onclick: () => chooseIntro(ctrl, room.code, !on),
      }, h('span', { class: 'knob' }), 'Start with the introduction'),
      h('small', { attrs: { id: 'intro-switch-note' }, text: solo ? INTRO_SWITCH_NOTE_SOLO : INTRO_SWITCH_NOTE })));
}

/** Solo games whose set-up has had its default for the switch. */
const soloDefaulted = new Set<string>();

/**
 * A solo set-up starts with the introduction switched on when this device has never finished or
 * skipped it (intro/introPref.ts); an online lobby starts with it off (the room's default).
 */
function soloIntroDefault(ctrl: AppController, room: Room): void {
  // One solo room: its code and its dice seed (a solo code may come back for a later game).
  const key = `${room.code}:${JSON.stringify(room.diceRng)}`;
  if (!ctrl.state.solo || room.phase !== 'lobby' || soloDefaulted.has(key)) return;
  soloDefaulted.add(key);
  if (!introSeen() && room.settings.intro !== true) chooseIntro(ctrl, room.code, true);
}

function roomPanel(ctrl: AppController, room: Room, resuming: boolean, solo: boolean): HTMLElement {
  const code = ctrl.state.online?.code ?? room.code;
  const me = ctrl.mySeat;
  const out = ctrl.state.online?.status === 'closed';
  const members: Child[] = [];
  for (const s of room.seats) {
    if (s.kind !== 'human') continue;
    const notes: string[] = [];
    if (s.index === me) notes.push('this device');
    if (s.index === room.hostSeat) notes.push('host');
    // A page that is out of the room never reads its own seat as connected (the room it shows is old).
    const connected = s.connected && !(out && s.index === me);
    notes.push(connected ? (resuming ? 'back' : 'connected') : resuming ? 'not back yet' : 'not connected');
    members.push(h('div', { class: 'row' }, h('span', { class: `dot ${connected ? 'on' : 'off'}` }), h('b', { text: s.name }), ` · ${notes.join(' · ')}`));
  }
  for (const w of room.waiting) {
    members.push(h('div', { class: 'row' }, h('span', { class: 'dot on' }), h('b', { text: w.name }), ' · waiting for a seat'));
  }
  const open = room.seats.filter(s => s.kind === 'open').length;
  if (open > 0) members.push(h('div', { class: 'row' }, h('span', { class: 'dot' }), open === 1 ? '1 seat open' : `${open} seats open`));

  // A solo game has no room code anyone could use: it is not shown (it took the top of a phone screen).
  return h('section', { class: 'tray panel room-panel' },
    solo ? null : h('h2', { text: 'Room code' }),
    solo ? null : h('div', { class: 'codes', attrs: { 'aria-label': `Room code ${code.split('').join(' ')}` } }, code.split('').map(c => h('span', { class: 'ch', text: c }))),
    solo ? h('p', { class: 'hint', text: 'This game runs only on this device, against bots. Nobody else can join it.' })
      : h('div', { class: 'btns' },
        actionButton([icon('link'), 'Copy invite link'], 'btn btn-gold btn-lg', () => ctrl.copyInvite()),
        resuming ? actionButton([icon('copy'), 'Copy save link'], 'btn btn-quiet btn-lg', () => ctrl.copySaveLink()) : null),
    solo ? null : h('p', { class: 'hint' }, 'Friends open the invite link, or choose ', h('b', { text: 'Join a game' }), ' and type ', h('code', { text: code }), '.',
      resuming ? ' Returning players get their seat back by using the same name as in the saved game.' : ''),
    h('div', { class: 'members' }, h('div', { class: 'label', text: 'In the room' }), members));
}

function seatCard(ctrl: AppController, room: Room, s: Seat, isHost: boolean, resuming: boolean): HTMLElement {
  const me = ctrl.mySeat;
  const mine = s.index === me;
  const color = COLORS[s.color];
  const nameLine: Child[] = [];
  let meta = COLOR_NAME[s.color];
  let state: HTMLElement | null = null;
  let desc: string | null = null;
  const controls: Child[] = [];

  if (s.kind === 'open') {
    nameLine.push(h('span', { class: 'muted', text: 'Open seat' }));
    meta += ' · waiting for a player';
    if (isHost) controls.push(actionButton([icon('bot'), 'Add bot'], 'btn btn-quiet', () => ctrl.seatToBot(s.index)));
  } else if (s.kind === 'bot') {
    nameLine.push(h('span', { text: s.name }), icon('bot', undefined, 'ic small muted'));
    // Everyone sees which kind of bot plays the seat; only the host can change it.
    meta += ` · ${botKindOf(s).label}`;
    desc = botDescription(s);
    state = h('span', { class: 'state bot', text: 'Bot · ready' });
    if (isHost) controls.push(botLevelPicker(ctrl, s));
    if (isHost && !resuming && !ctrl.state.solo) controls.push(actionButton('Open seat', 'btn btn-quiet', () => ctrl.openSeat(s.index)));
  } else {
    nameLine.push(h('span', { text: s.name }));
    if (s.index === room.hostSeat) nameLine.push(h('span', { class: 'tagh' }, icon('crown'), 'HOST'));
    if (mine) meta += ' · you';
    if (resuming) {
      const botPlays = !s.connected && s.autopilot; // removed by the host: a bot plays until they rejoin
      meta += s.connected ? ' · back' : botPlays ? ` · ${articled(seatLevel(s).label).replace(/^A/, 'a')} plays until they rejoin` : ' · not back yet';
      state = s.connected ? h('span', { class: 'state ready' }, icon('check'), 'Back')
        : h('span', { class: botPlays ? 'state bot' : 'state wait', text: botPlays ? 'Bot plays' : 'Away' });
      // The host chooses the level of the bot playing a removed player's seat.
      if (isHost && botPlays) controls.push(levelPicker(s, id => ctrl.setBotLevel(s.index, id), `the bot for ${s.name}`));
      if (isHost && !s.connected && !mine) controls.push(actionButton([icon('bot'), 'Give to a bot'], 'btn btn-quiet', () => ctrl.seatToBot(s.index)));
      // A player who came back can still be removed before the game continues (a bot plays their seat).
      if (s.connected && !mine && canRemovePlayer(room, me, s.index)) controls.push(removePlayerButton(ctrl, s.index, 'btn btn-quiet'));
    } else {
      if (!mine) meta += s.connected ? ' · connected' : ' · not connected';
      state = s.ready ? h('span', { class: 'state ready' }, icon('check'), 'Ready') : h('span', { class: 'state wait', text: 'Not ready' });
    }
    if (isHost && !mine && !resuming) {
      controls.push(h('button', {
        class: 'btn btn-quiet',
        onclick: () => askConfirm({
          question: `Remove ${s.name} from the room?`, confirmLabel: 'Remove',
          // Gone already (left, or the seat changed): nothing to ask.
          stillValid: () => {
            const r = ctrl.room;
            const t = r?.seats[s.index];
            return !!r && r.phase === 'lobby' && ctrl.mySeat === r.hostSeat && t?.kind === 'human' && t.name === s.name;
          },
          onConfirm: () => ctrl.kick(s.index),
        }),
      }, 'Remove'));
    }
  }

  const card = h('div', { class: `seatcard well${s.kind === 'open' ? ' open' : ''}${mine ? ' mine' : ''}`, style: `--seat:${color}` },
    h('span', { class: 'bar' }),
    h('span', { class: 'av' }, icon('meeple', s.kind === 'open' ? undefined : s.color)),
    h('div', { class: 'who' }, h('div', { class: 'nm' }, nameLine), h('div', { class: 'meta' }, h('span', { text: meta }), state),
      desc ? h('div', { class: 'bot-desc', text: desc }) : null),
    controls.length ? h('div', { class: 'seat-controls' }, controls) : null);

  if (mine && !resuming && room.phase === 'lobby') {
    const swatches = colorChoices(room, s.index).map(c => h('button', {
      class: `swatch${c.mine ? ' on' : ''}`, style: `--sw:${COLORS[c.color]}`, disabled: !c.free,
      title: c.mine ? `${COLOR_NAME[c.color]} (yours)` : c.free ? `Play ${COLOR_NAME[c.color].toLowerCase()}` : `${COLOR_NAME[c.color]} is taken`,
      attrs: { 'aria-label': `Color ${COLOR_NAME[c.color]}`, 'aria-pressed': String(c.mine) },
      onclick: () => { if (!c.mine) void ctrl.setColor(c.color); },
    }));
    return h('div', { class: 'seat-wrap' }, card, h('div', { class: 'swatches' }, h('span', { class: 'label', text: 'Your color' }), swatches));
  }
  return card;
}

function stepControl(label: string, value: number, steps: readonly number[], set: (v: number) => unknown, words: (ms: number) => string = timerWords): HTMLElement {
  return h('span', { class: 'step2', attrs: { role: 'group', 'aria-label': label } },
    actionButton('−', 'stepbtn', () => set(stepValue(steps, value, -1)), { disabled: value <= steps[0]!, title: `Less (${label})` }),
    h('span', { class: 'val', text: words(value) }),
    actionButton('+', 'stepbtn', () => set(stepValue(steps, value, 1)), { disabled: value >= steps[steps.length - 1]!, title: `More (${label})` }));
}

function stepper(label: string, sub: string, value: number, steps: readonly number[], set: (v: number) => unknown): HTMLElement {
  return h('div', { class: 'set' },
    h('div', { class: 'k' }, label, h('small', { text: sub })),
    h('div', { class: 'v' }, stepControl(label, value, steps, set)));
}

/**
 * Settings this viewer cannot change (a guest or visitor in the lobby, or a saved game's timers):
 * only the chosen values, as plain "name: value" lines under a heading, nothing that looks pressable.
 */
function settingsSummary(heading: string, lines: readonly SettingLine[], more: Child = null): HTMLElement {
  return h('section', { class: 'settings-summary', attrs: { 'aria-label': heading } },
    h('h3', { class: 'label', text: heading }),
    h('dl', null, lines.map(l => h('div', { class: 'kv' }, h('dt', { text: l.name }), h('dd', { text: l.value })))),
    more);
}

const BOT_SPEED_HINT: Record<BotSpeed, string> = {
  normal: 'Bots wait until each move can be seen on the table',
  fast: 'Bots move quickly; some moves are not shown',
  instant: 'Bots move at once',
};

/** The operate timer, the round-end timer and the time limit for each step (the lobby, a saved game before it continues, and the solo set-up). */
function timerSteppers(ctrl: AppController, st: RoomSettings): HTMLElement[] {
  const cfg = (patch: Partial<RoomSettings>): Promise<boolean> => ctrl.configure(patch);
  return [
    stepper('Operate timer', 'Time to answer an off-turn operate-or-skip prompt', st.factoryOpTimeoutMs, OPERATE_STEPS, v => cfg({ factoryOpTimeoutMs: v })),
    // The least time after a move: ROUND_END_FOLLOW_UP_MS, never longer than the setting (roundEndFollowUpMs).
    stepper('Round-end timer', `Each player's time for their round-end steps. After each move they have at least ${durationWords(st.roundEndTimeoutMs > 0 ? roundEndFollowUpMs(st.roundEndTimeoutMs) : ROUND_END_FOLLOW_UP_MS)} left. Also the time to discard a Leverage card`,
      st.roundEndTimeoutMs, ROUND_END_STEPS, v => cfg({ roundEndTimeoutMs: v })),
    stepTimerStepper(ctrl, st),
  ];
}

/** "Time limit for each step" (the lobby, a saved game before it continues, and the solo set-up). */
function stepTimerStepper(ctrl: AppController, st: RoomSettings): HTMLElement {
  return stepper(STEP_TIMER_NAME, 'Setup, the dice, placing a piece, and each action. When it runs out, the game makes the simplest move for you',
    st.stepTimeoutMs, STEP_STEPS, v => ctrl.configure({ stepTimeoutMs: v }));
}

/** A saved game's timers and the look of the board: the host may change them while the game is on hold; anyone else reads them. */
export function resumeTimers(ctrl: AppController, st: RoomSettings, editable: boolean, isHost: boolean): HTMLElement {
  if (editable) return h('div', { class: 'settings' }, timerSteppers(ctrl, st), themeSetting(ctrl, st, ctrl.state.solo));
  return settingsSummary(isHost ? 'Timers' : 'Timers · set by the host', timerSettingLines(st), themeShown(st));
}

/** The lobby's settings: the host's controls, or for everyone else what the host has chosen. */
export function settingsBlock(ctrl: AppController, room: Room, isHost: boolean): HTMLElement {
  const st = room.settings;
  if (!isHost) return settingsSummary('Game settings · set by the host', lobbySettingLines(st), themeShown(st));
  const cfg = (patch: Partial<RoomSettings>): Promise<boolean> => ctrl.configure(patch);
  const seg = <T extends string | number>(items: { v: T; label: string }[], cur: T, set: (v: T) => unknown, name: string): HTMLElement =>
    h('span', { class: 'seg', attrs: { role: 'group', 'aria-label': name } }, items.map(it =>
      actionButton(it.label, it.v === cur ? 'on' : '', () => (it.v === cur ? undefined : set(it.v)), { title: `${name}: ${it.label}` })));
  return h('div', { class: 'settings' },
    h('div', { class: 'set' },
      h('div', { class: 'k' }, 'Players'),
      h('div', { class: 'v' }, seg(PLAYER_COUNTS.map(n => ({ v: n as PlayerCount, label: String(n) })), st.playerCount, v => cfg({ playerCount: v }), 'Players'))),
    h('div', { class: 'set' },
      h('div', { class: 'k' }, 'Bot speed', h('small', { text: BOT_SPEED_HINT[botSpeedOf(st)] })),
      h('div', { class: 'v' }, seg(BOT_SPEEDS.map(v => ({ v, label: BOT_SPEED_LABEL[v] })), botSpeedOf(st), v => ctrl.setBotSpeed(v), 'Bot speed'))),
    timerSteppers(ctrl, st),
    themeSetting(ctrl, st, false),
    introSwitch(ctrl, room, false),
    h('div', { class: 'set wide' },
      h('div', { class: 'k' }, 'If a player drops', h('small', {
        text: st.awayPolicy === 'bot'
          ? (st.awayGraceMs > 0
            ? `Their seat keeps its pieces; after ${durationWords(st.awayGraceMs)} a bot plays it until they come back`
            : 'Their seat keeps its pieces; a bot plays it at once until they come back')
          : 'Nobody plays their seat: the game waits until they come back (only the operate and round-end timers still run)',
      })),
      h('div', { class: 'v' },
        seg((['bot', 'wait'] as const).map(v => ({ v, label: AWAY_POLICY_LABEL[v] })), st.awayPolicy, v => cfg({ awayPolicy: v }), 'If a player drops'),
        st.awayPolicy === 'bot' ? stepControl('When the bot takes over', st.awayGraceMs, GRACE_STEPS, v => cfg({ awayGraceMs: v }), graceWords) : null)));
}

/**
 * A solo game's set-up: nothing about rooms, codes or ready flags (nobody else joins). Players,
 * bot speed, the three timers (off to begin with), your colour, the look of the board, the bots' levels, and Start.
 */
function soloSetup(ctrl: AppController, room: Room, info: ReturnType<typeof lobbyInfo>): Child[] {
  const st = room.settings;
  const me = ctrl.mySeat;
  const seg = <T extends string | number>(items: { v: T; label: string }[], cur: T, set: (v: T) => unknown, name: string): HTMLElement =>
    h('span', { class: 'seg', attrs: { role: 'group', 'aria-label': name } }, items.map(it =>
      actionButton(it.label, it.v === cur ? 'on' : '', () => (it.v === cur ? undefined : set(it.v)), { title: `${name}: ${it.label}` })));
  const swatches = me === null ? [] : colorChoices(room, me).map(c => h('button', {
    class: `swatch${c.mine ? ' on' : ''}`, style: `--sw:${COLORS[c.color]}`, disabled: !c.free,
    title: c.mine ? `${COLOR_NAME[c.color]} (yours)` : `Play ${COLOR_NAME[c.color].toLowerCase()}`,
    attrs: { 'aria-label': `Color ${COLOR_NAME[c.color]}`, 'aria-pressed': String(c.mine) },
    onclick: () => { if (!c.mine) void ctrl.setColor(c.color); },
  }));
  const bots = room.seats.filter(s => s.kind === 'bot');
  return [
    topBar(ctrl, 'Solo game'),
    h('section', { class: 'tray panel solo-setup' },
      h('h1', { text: 'Game set-up' }),
      messageStrip(ctrl),
      tutorSwitch('lobby'),
      introButton('solo'),
      h('div', { class: 'settings' },
        h('div', { class: 'set' },
          h('div', { class: 'k' }, 'Players', h('small', { text: 'You and the bots' })),
          h('div', { class: 'v' }, seg(PLAYER_COUNTS.map(n => ({ v: n as PlayerCount, label: String(n) })), st.playerCount, v => ctrl.configure({ playerCount: v }), 'Players'))),
        h('div', { class: 'set' },
          h('div', { class: 'k' }, 'Bot speed', h('small', { text: BOT_SPEED_HINT[botSpeedOf(st)] })),
          h('div', { class: 'v' }, seg([
            { v: 'instant' as const, label: 'Instant' }, { v: 'fast' as const, label: 'Fast' }, { v: 'normal' as const, label: 'Normal' },
          ], botSpeedOf(st), v => ctrl.setBotSpeed(v), 'Bot speed'))),
        // The same three timers as the lobby, all off when a solo game starts; the player may switch them on.
        timerSteppers(ctrl, st),
        h('div', { class: 'set wide' },
          h('div', { class: 'k' }, 'Your color'),
          h('div', { class: 'v swatches' }, swatches)),
        themeSetting(ctrl, st, true),
        // Each opponent, and which kind of bot plays it.
        bots.map(b => h('div', { class: 'set wide bot-set', attrs: { 'data-bot-seat': String(b.index) } },
          h('div', { class: 'k' }, h('span', { class: 'sw', style: `--seat:${COLORS[b.color]}` }), ' ', h('b', { text: b.name, style: `color:${COLORS[b.color]}` }),
            h('small', { text: `${COLOR_NAME[b.color]} · ${botDescription(b)}` })),
          h('div', { class: 'v' }, botLevelPicker(ctrl, b)))),
        bots.length > 0 ? h('div', { class: 'set wide' }, levelLegend()) : null,
        introSwitch(ctrl, room, true)),
      h('div', { class: 'row end' },
        h('button', { class: 'btn btn-quiet btn-lg', onclick: () => ctrl.leave() }, 'Back'),
        actionButton([icon('play'), 'Start'], 'btn btn-gold btn-xl', () => ctrl.start(), { disabled: !info.canStart }))),
  ];
}

function waitingList(ctrl: AppController, room: Room, isHost: boolean): HTMLElement | null {
  if (room.waiting.length === 0) {
    return ctrl.mySeat === null ? null : h('p', { class: 'hint', text: 'Players who join with the name of a saved seat get that seat back. Anyone else waits here until the host gives them a seat.' });
  }
  const free = room.seats.filter(s => !(s.kind === 'human' && s.connected));
  return h('div', { class: 'waiting' },
    h('div', { class: 'label', text: 'Waiting for a seat' }),
    room.waiting.map(w => h('div', { class: 'wait-row well' },
      h('b', { text: w.name }),
      isHost
        ? h('div', { class: 'assign' }, h('span', { class: 'muted', text: 'Assign to seat:' }),
          free.map(s => actionButton(s.name || `Seat ${s.index + 1}`, 'btn btn-quiet', () => ctrl.assign(w.id, s.index), { title: `Give ${w.name} the seat of ${s.name}` })))
        : h('span', { class: 'muted', text: 'waiting for the host' }))));
}

function footer(ctrl: AppController, room: Room, info: ReturnType<typeof lobbyInfo>): HTMLElement {
  const me = ctrl.mySeat;
  const mySeat = me === null ? undefined : room.seats[me];
  const buttons: Child[] = [];
  let status: Child = info.needs;
  if (info.resuming) {
    if (me === null) status = 'You are waiting for a seat. The host can give you one of the saved seats.';
    if (info.isHost) buttons.push(actionButton([icon('play'), 'Continue game'], 'btn btn-gold btn-xl', () => ctrl.continueGame(), { disabled: !info.canStart }));
  } else {
    status = [h('b', { text: `${info.readyCount} of ${room.seats.length}` }), ' seats ready · ', info.needs];
    if (mySeat?.kind === 'human' && !ctrl.state.solo) {
      // A press whose answer has not come back within a second says so (the page joins again by
      // itself if it never comes, and sends the press again).
      const sending = ctrl.sending;
      buttons.push(mySeat.ready
        ? actionButton(sending ? 'Sending…' : 'Not ready', 'btn btn-quiet btn-xl', () => ctrl.setReady(false))
        : actionButton(sending ? 'Sending…' : [icon('check'), 'Ready'], info.isHost ? 'btn btn-dark btn-xl' : 'btn btn-gold btn-xl', () => ctrl.setReady(true)));
    }
    if (info.isHost) buttons.push(actionButton([icon('play'), 'Start'], 'btn btn-gold btn-xl', () => ctrl.start(), { disabled: !info.canStart }));
  }
  return h('div', { class: 'footer' }, h('div', { class: 'status', attrs: { 'aria-live': 'polite' } }, status), h('div', { class: 'footer-btns' }, buttons));
}
