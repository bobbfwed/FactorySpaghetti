// Opponents: seat plates along the top (desktop) or chips (phone) with colour, name, connection
// state, Tesseract pips and counts; tapping one opens that player's full details.

import { BUILDING_NAME, MATERIAL_NAME } from '../../session/describe';
import type { Seat } from '../../session/room';
import type { Child } from '../dom';
import { h } from '../dom';
import { icon } from '../icons';
import type { Ctx } from './context';
import { activePlayer, seatHex } from './context';
import { MATERIAL_LIST, MATERIAL_ICON, count, countdownText, tallyPips } from './pieces';
import { stepClockInline } from './stepClock';
import { heldBonuses, tessTally } from './bonusInfo';
import { bonusLabels, tallyRow } from './bonusUi';
import { nextSeat } from './queueView';
import { canRemovePlayer, removeOnSeat } from '../../app/lobby';
import { modulesInTrayWords, modulesOnBoardWords } from '../../app/gameText';
import { removePlayerButton } from '../removePlayer';
import { botDescription, botLevelPicker, seatLevel } from '../botLevel';
import { articled } from '../../bots/registry';
import { botRoleOf, introPending } from '../../session/room';
import { marqueeText } from './marquee';
import { cardDealFacts, claimWaitingFor, roundEndFacts, seatDeadline } from '../../play/roundEnd';
import type { PlayerId } from '../../engine/state';

/** The seats shown as opponents: everyone but me. */
export function opponents(ctx: Ctx): Seat[] {
  return ctx.room.seats.filter(s => s.index !== ctx.me);
}

/**
 * A seat at a round end taken together (#61): finished, waiting with a claim, or busy with their
 * round-end steps; null outside it.
 */
export function roundEndState(ctx: Pick<Ctx, 'game'>, seat: number): 'finished' | 'waiting' | 'busy' | null {
  const f = roundEndFacts(ctx.game, null);
  const p = f?.status.players.find(x => x.player === seat);
  if (!p) return null;
  if (p.finished) return 'finished';
  return claimWaitingFor(ctx.game, seat) !== null ? 'waiting' : 'busy';
}

/**
 * A seat between the rounds (#63): choosing a card to discard, placing the pieces of a free
 * Overstock Supplies, or neither ('idle'); null outside that step.
 */
export function cardDealState(ctx: Pick<Ctx, 'game'>, seat: number): 'discarding' | 'placing' | 'idle' | null {
  const f = cardDealFacts(ctx.game);
  if (!f) return null;
  return f.discarding.includes(seat as PlayerId) ? 'discarding' : f.placing === seat ? 'placing' : 'idle';
}

/**
 * The plate or chip is marked as playing now: the active seat, at a round end taken together every
 * seat still busy, and between the rounds whoever the table waits for.
 */
function playingNow(ctx: Ctx, seat: number): boolean {
  if (ctx.game.gameOver) return false;
  const deal = cardDealState(ctx, seat);
  if (deal) return deal !== 'idle';
  const st = roundEndState(ctx, seat);
  return st ? st !== 'finished' : seat === activePlayer(ctx.game);
}

/**
 * What a player is doing, as a short line. `short` (crowded phone chips): a bot's "bot" word is left
 * out when there is something more to say, so "next" or "their turn" fits ("bot" is in the details).
 */
export function status(ctx: Ctx, s: Seat, short = false): { text: Child[]; warn: boolean; online: boolean | null } {
  const room = ctx.room;
  const g = ctx.game;
  const out: Child[] = [];
  let warn = false;
  let online: boolean | null = null;
  // A round end taken together (#61): each player's own state (finished, waiting to claim, busy).
  const together = roundEndState(ctx, s.index);
  const deal = cardDealState(ctx, s.index);
  const busy = !g.gameOver && (g.pendingFactoryOps.some(e => e.ownerId === s.index)
    || (deal ? deal !== 'idle' : together ? together !== 'finished' : s.index === activePlayer(g) || s.index === nextSeat(ctx)));
  // A bot seat is never "away" (bots are not connected): on a crowded chip its "bot" word just
  // gives way to "next" or "their turn".
  if (s.kind === 'bot') { if (!(short && busy)) out.push('bot'); }
  else if (s.autopilot) { out.push('bot is playing'); warn = true; online = s.connected; }
  else if (!s.connected) {
    warn = true; online = false;
    if (room.settings.awayPolicy === 'bot' && s.awaySince !== null && !room.hold && !introPending(room)) {
      out.push(countdownText(ctx.ctrl, s.awaySince + room.settings.awayGraceMs, 'away · bot in ', 'tg-cd-inline'));
    } else out.push('away');
  } else online = true;
  if (!g.gameOver) {
    const a = activePlayer(g);
    const owes = g.pendingFactoryOps.some(e => e.ownerId === s.index);
    if (owes) {
      out.push(out.length ? ' · deciding' : 'deciding');
      if (s.index !== a && room.opDeadline !== null) out.push(' ', countdownText(ctx.ctrl, room.opDeadline, '', 'tg-cd-inline'));
    } else if (deal) {
      // Between the rounds: nobody's turn; the players the table waits for, with their own time.
      if (deal === 'discarding') {
        out.push(out.length ? ' · discarding' : 'discarding');
        const d = room.discardDeadlines?.[s.index] ?? null;
        if (d !== null) out.push(' ', countdownText(ctx.ctrl, d, '', 'tg-cd-inline'));
      } else if (deal === 'placing') {
        out.push(out.length ? ' · placing pieces' : 'placing pieces');
        if (room.roundEndDeadline !== null) out.push(' ', countdownText(ctx.ctrl, room.roundEndDeadline, '', 'tg-cd-inline'));
      }
    } else if (together) {
      // Short words: the plate's status line is narrow (the turn order says it in full).
      const word = together === 'finished' ? 'finished' : together === 'waiting' ? 'claim waits' : 'busy';
      out.push(out.length ? ' · ' : '', h('span', { class: `tg-restate${together === 'finished' ? ' done' : ''}`, text: together === 'finished' ? `✓ ${word}` : word }));
      // Their own countdown (room.roundEndDeadlines by seat); none for a seat without one.
      const d = together === 'finished' ? null : seatDeadline(room, g, s.index);
      if (d !== null) out.push(' ', countdownText(ctx.ctrl, d, '', 'tg-cd-inline'));
    } else if (s.index === a) out.push(out.length ? ' · their turn' : 'their turn');
    else if (s.index === nextSeat(ctx)) out.push(out.length ? ' · ' : '', h('span', { class: 'tg-nexttag', text: 'next' }));
    // The time limit for each step of the player whose turn it is (stepClock.ts).
    const step = stepClockInline(ctx, s.index);
    if (step) out.push(' ', step);
  }
  return { text: out, warn, online };
}

function counts(ctx: Ctx, s: Seat): HTMLElement {
  const p = ctx.game.players[s.index]!;
  return h('div', { class: 'tg-counts' },
    MATERIAL_LIST.filter(m => m !== 'tesseract').map(m => count(MATERIAL_ICON[m], p.inventory[m], MATERIAL_NAME[m])),
    count('power', p.powerTokens, 'Power Tokens'),
    count('card', p.hand.length, 'Leverage cards in hand'),
    count('belt', p.beltsRemaining, 'Belts left', s.color));
}

/** Desktop seat plates. */
export function seatPlates(ctx: Ctx): HTMLElement {
  return h('div', { class: 'tg-seats', attrs: { role: 'list', 'aria-label': 'Other players' } }, opponents(ctx).map(s => {
    const st = status(ctx, s);
    const t = tessTally(ctx.game, s.index);
    const remove = removeOnSeat(ctx.room, ctx.me, s.index);
    return h('div', { class: `tg-li${remove ? ' has-remove' : ''}`, attrs: { role: 'listitem' } }, h('button', {
      class: `tg-plate tray${playingNow(ctx, s.index) ? ' turn' : ''}${ctx.ui.seat === s.index ? ' open' : ''}`,
      style: `--seat:${seatHex(ctx.room, s.index)}`,
      attrs: { 'aria-expanded': String(ctx.ui.seat === s.index), 'data-seat': String(s.index) },
      onclick: () => { ctx.ui.seat = ctx.ui.seat === s.index ? null : s.index; ctx.ui.bonus = null; ctx.redraw(); },
    },
    h('span', { class: 'stripe' }),
    h('span', { class: 'body' },
      h('span', { class: 'row' },
        h('span', { class: 'name', text: s.name || `Player ${s.index + 1}` }),
        st.online === null ? null : h('span', { class: `dot ${st.online ? 'on' : 'off'}` }),
        h('span', { class: `status${st.warn ? ' is-warn' : ''}` }, st.text),
        h('span', { class: 'grow' }),
        tallyPips(t)),
      counts(ctx, s))),
    // Once removed, the player's details open, where the host can choose the level of the bot.
    remove ? removePlayerButton(ctx.ctrl, s.index, 'btn btn-dark tg-remove', () => { ctx.ui.seat = s.index; ctx.ui.bonus = null; ctx.redraw(); }) : null,
    // The bonus cards this player holds, by name, hanging under the plate.
    bonusLabels(ctx, s.index, { place: 'hang' }));
  }));
}

/** Phone chips. */
export function seatChips(ctx: Ctx): HTMLElement {
  return h('div', { class: 'tg-chips', attrs: { role: 'list', 'aria-label': 'Other players' } }, opponents(ctx).map(s => {
    // Three or more chips share the row: the line under the name is kept short.
    const st = status(ctx, s, opponents(ctx).length > 1);
    const tally = tessTally(ctx.game, s.index);
    const t = tally.total;
    // An away player the host can remove: on a phone there is no room beside or under the chip
    // (the turn order and the roll chip sit right below it), so the chip itself is the way in.
    // It is marked with a remove badge and opens the player's details, which start with
    // "Remove player".
    const remove = removeOnSeat(ctx.room, ctx.me, s.index);
    const name = s.name || `Player ${s.index + 1}`;
    // Bonus cards under the chip: by name with one opponent, by first letter where three or four
    // players share the row (the details give the name). There each bonus is shown once, as the
    // letter tag under the chip: the pips stay plain (no letter tags of their own).
    const crowded = opponents(ctx).length > 1;
    return h('div', { class: 'tg-li', attrs: { role: 'listitem' } }, h('button', {
      class: `tg-chip tray${playingNow(ctx, s.index) ? ' turn' : ''}${remove ? ' can-remove' : ''}`,
      style: `--seat:${seatHex(ctx.room, s.index)}`,
      attrs: {
        'aria-expanded': String(ctx.ui.seat === s.index), 'data-seat': String(s.index),
        ...(remove ? { 'aria-label': `${name} is away. Open to remove this player.` } : {}),
      },
      onclick: () => { ctx.ui.seat = ctx.ui.seat === s.index ? null : s.index; ctx.ui.bonus = null; ctx.redraw(); },
    },
    h('span', { class: 'stripe' }),
    h('span', { class: 'col' },
      // A name or status line that does not fit scrolls slowly (marquee.ts), so all of it can be read.
      marqueeText('nm', name),
      h('span', { class: 'row2' },
        marqueeText(`st${st.warn ? ' is-warn' : ''}`, st.text.length ? st.text : `${t} of ${tally.toWin}`),
        // With three opponents the stars give way to a short count under the name (game.css), so
        // the names keep the chip's whole width.
        remove ? null : h('span', { class: 'tg-tcount', attrs: { 'aria-hidden': 'true' } }, icon(t > 0 ? 'pipOn' : 'pipOff', undefined, `tg-pip ${t > 0 ? 'on' : 'off'}`), String(t)))),
    remove ? h('span', { class: 'tg-rmtag', attrs: { 'aria-hidden': 'true' } }, icon('cross')) : tallyPips(tally, 'Tesseracts', { tags: !crowded })),
    bonusLabels(ctx, s.index, { place: 'hang', letter: crowded }));
  }));
}

/** The turn each scrolling chip row last brought into view (by element, so a redraw keeps it). */
const turnShown = new WeakMap<HTMLElement, string>();

/**
 * With four or five opponents on a phone the chips scroll sideways (game.css). When the turn passes,
 * the chip of the player whose turn it is is brought into view; a scroll by the player stays as it
 * is until the next change of turn.
 */
export function keepTurnChipInView(root: ParentNode): void {
  const row = root.querySelector<HTMLElement>('.tg-chips');
  if (!row || row.scrollWidth <= row.clientWidth + 1) return;
  const chip = row.querySelector<HTMLElement>('.tg-chip.turn');
  const key = chip?.dataset.seat ?? '';
  if (turnShown.get(row) === key) return;
  turnShown.set(row, key);
  const item = chip?.parentElement;
  if (!item) return;
  const r = row.getBoundingClientRect();
  const c = item.getBoundingClientRect();
  if (c.left < r.left) row.scrollLeft -= r.left - c.left + 4;
  else if (c.right > r.right) row.scrollLeft += c.right - r.right + 4;
}

/** Everything about one player: the full tray as a list. */
export function seatDetails(ctx: Ctx): HTMLElement | null {
  const i = ctx.ui.seat;
  if (i === null) return null;
  const s = ctx.room.seats[i];
  const p = ctx.game.players[i];
  if (!s || !p) return null;
  const g = ctx.game;
  const onBoard = modulesOnBoardWords(g, i);
  const meeple = p.meepleOnPieceId === null ? 'in their supply'
    : ((): string => {
      const piece = g.board.find(b => b.id === p.meepleOnPieceId);
      if (!piece) return 'on the board';
      if (piece.type === 'mine') return p.meepleSlotIndex === 1 ? 'on a Mine upgrade point' : 'on a Mine resource point';
      return `on the ${BUILDING_NAME[piece.type]}`;
    })();
  const bonuses = heldBonuses(g, i);
  const close = (): void => { ctx.ui.seat = null; ctx.redraw(); };
  // The host can remove a player at any time; a bot plays their seat until they rejoin. For an
  // away player (the reason to open this, on a phone) it comes first; otherwise it comes last.
  const removable = canRemovePlayer(ctx.room, ctx.me, i);
  const away = removable && !s.connected;
  const removeRow = removable
    ? h('div', { class: `tg-popacts${away ? ' top' : ''}` },
      // Under the "a bot takes over" rule the level row below says which bot will play.
      h('span', { class: 'hint', text: away ? (botRoleOf(ctx.room, s) ? `${s.name} is away.` : `${s.name} is away. A bot plays their seat until they rejoin.`) : 'If removed, a bot plays their seat until they rejoin.' }),
      removePlayerButton(ctx.ctrl, i, 'btn btn-dark tg-remove'))
    : null;
  return h('div', { class: 'tg-seatpop tray', style: `--seat:${seatHex(ctx.room, i)}`, attrs: { role: 'dialog', 'aria-label': `${s.name} details` } },
    h('div', { class: 'hd' }, h('span', { class: 'sw' }), h('b', { text: s.name || `Player ${i + 1}` }),
      h('span', { class: 'grow' }), tallyRow(ctx, i),
      h('button', { class: 'x round small', title: 'Close', attrs: { 'aria-label': 'Close' }, onclick: close }, icon('cross'))),
    away ? removeRow : null,
    levelRow(ctx, s),
    h('div', { class: 'tg-kvs' },
      kv('Materials', h('span', { class: 'tg-counts' }, MATERIAL_LIST.map(m => count(MATERIAL_ICON[m], p.inventory[m], MATERIAL_NAME[m])))),
      kv('Power Tokens', String(p.powerTokens)),
      kv('Leverage cards in hand', String(p.hand.length)),
      kv('Belts left', String(p.beltsRemaining)),
      kv('Teleporters left', String(p.teleportersRemaining)),
      kv('Meeple', meeple),
      kv('Control Modules in the tray', modulesInTrayWords(g, i)),
      kv('Control Modules on the board', onBoard.length ? onBoard.join(' · ') : 'none'),
      kv('Bonus Tesseracts', bonuses.length ? bonusLabels(ctx, i, { place: 'inline' }) ?? '' : 'none')),
    away ? null : removeRow);
}

/**
 * The bot that plays (or, for an away player, will play) a seat, in one sentence, with what that
 * level does. The host gets the lobby's Easy / Medium / Hard buttons to change it at any time;
 * everyone else reads it. Null for a seat no bot plays.
 */
export function levelRow(ctx: Ctx, s: Seat): HTMLElement | null {
  const role = botRoleOf(ctx.room, s);
  if (!role) return null;
  const level = seatLevel(s);
  const name = s.name || `Player ${s.index + 1}`;
  const a = articled(level.label);
  const text = role === 'bot' ? `${a} plays this seat.`
    : role === 'stand-in' ? `${a} plays this seat until ${name} rejoins.`
      : `${a} will play this seat if ${name} does not return in time.`;
  const host = ctx.me !== null && ctx.me === ctx.room.hostSeat;
  return h('div', { class: 'tg-level', attrs: { 'data-level-seat': String(s.index) } },
    h('div', { class: 'tg-level-txt' }, h('span', { text }), h('small', { text: botDescription(s) })),
    host ? botLevelPicker(s, id => ctx.ctrl.setBotLevel(s.index, id), role === 'bot' ? name : `the bot for ${name}`) : null);
}

function kv(k: string, v: Child): HTMLElement {
  return h('div', { class: 'tg-kv' }, h('span', { class: 'k', text: k }), h('span', { class: 'v' }, v));
}
