// The turn bar (the rulebook's four steps with the current one lit), the primary button and the
// confirm bar (âœ“ confirm, âœ• cancel, âŸ³ rotate) that floats beside the piece being placed.

import type { PlayView } from '../../play';
import type { Child } from '../dom';
import { h } from '../dom';
import { icon } from '../icons';
import type { Ctx } from './context';
import { activePlayer, seatHex, seatName } from './context';
import { countdownText } from './pieces';
import { stepClock } from './stepClock';
import { chooserOpen } from './moduleChooser';
import { freeCardComing, piecesExhausted } from '../../engine';
import { W } from '../../play/words';
import { busyAtRoundEnd, cardDealFacts, namesOf, roundEndFacts, seatDeadline } from '../../play/roundEnd';
import { shownRound } from '../../session/rounds';
import { introPending } from '../../session/room';
import { INTRO_WAIT_LABEL } from './lockedView';
import { introWaitNotice } from '../intro/gameStart';
import { autoCount, autoName, autoWaitButton, runningAuto } from './autoContinueUi';
import type { BigButton } from './pressGuard';
import type { GameState } from '../../engine/state';

/**
 * The round badge: "Round 6", or "End of round 6" while the round-end turns of round 6 run
 * (the engine already counts round 7 then; see session/rounds.ts).
 */
export function roundBadge(g: Pick<GameState, 'round' | 'phase' | 'gameOver' | 'gameOverReason'>): { prefix: string; num: string } {
  const s = shownRound(g);
  return { prefix: s.roundEnd ? 'End of round ' : 'Round ', num: String(s.round) };
}

/** Once no piece is left to draw, until the game ends: the round being played is the last. */
export function finalRoundNote(ctx: Ctx, cls = 'tg-final'): HTMLElement | null {
  if (ctx.game.gameOver || !piecesExhausted(ctx.game)) return null;
  return h('span', { class: cls, attrs: { role: 'note' } }, icon('flag', undefined, 'ic small'), h('span', { text: W.finalRound }));
}

const STEPS = ['Place a piece', 'Roll', 'Actions', 'Place meeple'] as const;

/** The state shown instead of the four steps outside a normal turn. */
function stateChip(ctx: Ctx): string | null {
  const v = ctx.view;
  if (ctx.game.gameOver) return 'Game over';
  if (ctx.game.phase === 'setupClaimPF' || ctx.game.phase === 'setupClaimPP') return 'Setup';
  // Between the rounds (the free Leverage cards, #63): still the end of the round.
  if (ctx.game.phase === 'roundEnd' || ctx.game.phase === 'cardDeal') return 'End of round';
  if (v.stepIndex === null) return null;
  return null;
}

/**
 * Between the rounds (#63): whom the table waits for. First the players choosing a Leverage card to
 * discard, then the player placing the pieces of a free Overstock Supplies. Null outside that step.
 */
export function cardDealWait(ctx: Pick<Ctx, 'game' | 'room' | 'me'>): { seat: number | null; mine: boolean; text: string } | null {
  const f = cardDealFacts(ctx.game);
  if (!f) return null;
  const name = (p: number): string => seatName(ctx.room, p);
  const over: number[] = f.discarding;
  if (over.length > 0) {
    if (ctx.me !== null && over.includes(ctx.me)) return { seat: ctx.me, mine: true, text: W.discardPick };
    return { seat: over.length === 1 ? over[0]! : null, mine: false, text: W.waitingDiscard(over.map(name)) };
  }
  const a = f.placing;
  if (a === null) return null;
  if (a === ctx.me) return { seat: a, mine: true, text: W.freeOverstockMine };
  return { seat: a, mine: false, text: W.waitingFreeOverstock(name(a), ctx.game.overstockPieces.length, f.mine) };
}

function whose(ctx: Ctx): HTMLElement | null {
  const g = ctx.game;
  if (g.gameOver) return null;
  // The game waits for the introduction: nobody's turn yet.
  if (introPending(ctx.room)) return h('span', { class: 'tg-whose', attrs: { 'data-intro-whose': '1' } }, INTRO_WAIT_LABEL);
  // Between the rounds: not the next round's first player's turn yet; whom the table waits for.
  if (g.phase === 'cardDeal') {
    const w = cardDealWait(ctx);
    if (!w) return null;
    return h('span', { class: `tg-whose${w.mine ? ' mine' : ''}`, style: `--seat:${seatHex(ctx.room, w.seat)}`, attrs: { 'data-card-deal': '1' } },
      w.seat === null ? null : h('span', { class: 'sw' }), w.text);
  }
  // A round end taken together: no one player's turn. My own steps, or nothing (the instruction
  // names who is still busy).
  const f = roundEndFacts(g, ctx.me);
  if (f) {
    if (!f.mine || f.mine.finished) return null;
    return h('span', { class: 'tg-whose mine', style: `--seat:${seatHex(ctx.room, ctx.me)}` }, h('span', { class: 'sw' }), 'Your round-end steps');
  }
  const a = activePlayer(g);
  if (a === null) return null;
  const mine = a === ctx.me;
  return h('span', { class: `tg-whose${mine ? ' mine' : ''}`, style: `--seat:${seatHex(ctx.room, a)}` },
    h('span', { class: 'sw' }), mine ? 'Your turn' : `${seatName(ctx.room, a)}'s turn`);
}

function steps(ctx: Ctx, compact: boolean): HTMLElement {
  const chip = stateChip(ctx);
  // A round end taken together: the chip is mine while I take my steps.
  const mineNow = busyAtRoundEnd(ctx.game, ctx.me);
  // Between the rounds: the colour of whom the table waits for (not the next round's first player).
  const deal = ctx.game.phase === 'cardDeal' ? cardDealWait(ctx) : undefined;
  const a = deal !== undefined ? (deal?.seat ?? null) : mineNow ? ctx.me : activePlayer(ctx.game);
  const other = a !== ctx.me && !ctx.game.gameOver;
  const color = seatHex(ctx.room, a);
  if (chip) {
    return h('div', { class: 'tg-steps' }, h('span', { class: `tg-step now${other ? ' other' : ''}`, style: `--seat:${color}` }, chip));
  }
  const idx = ctx.view.stepIndex ?? 0;
  // With the pieces gone, step 1 has nothing to place: the turn starts at the roll.
  const noPieces = piecesExhausted(ctx.game);
  return h('div', { class: 'tg-steps', attrs: { 'aria-label': `Step ${idx} of 4` } }, STEPS.map((label, i) => {
    const n = i + 1;
    const skipped = n === 1 && noPieces && idx !== 1;
    const cls = skipped ? ' skipped' : n < idx ? ' done' : n === idx ? ` now${other ? ' other' : ''}` : '';
    if (compact && n !== idx) return null;
    return h('span', {
      class: `tg-step${cls}`, style: `--seat:${color}`,
      attrs: n === idx ? { 'aria-current': 'step' } : skipped ? { title: `${label}: ${W.noPiecesLeft}` } : {},
    }, h('span', { class: 'n', text: String(n) }), skipped ? `${label} (${W.noPiecesLeft})` : label);
  }));
}

function roundEndClock(ctx: Ctx): Child {
  // The host ends idle round-end steps by itself; any move restarts the clock. Taken together, each
  // seat has its own clock: here only mine (the seat plates show the others').
  // On a phone the shorter wording (W.countdownMinePhone), which fits the sheet's width.
  // With Ore instead of the free card mine to choose (#68), the timer's Done takes the card: said.
  if (ctx.game.gameOver) return null;
  // The time limit for each step, where the round end's does not run (stepClock.ts).
  const step = stepClock(ctx);
  if (step) return step;
  const card = ctx.view.oreInstead && freeCardComing(ctx.game) ? W.timeoutTakesCard : '';
  if (roundEndFacts(ctx.game, ctx.me)) {
    if (ctx.me === null || !busyAtRoundEnd(ctx.game, ctx.me)) return null;
    const d = seatDeadline(ctx.room, ctx.game, ctx.me);
    if (d === null) return null;
    return ctx.phone ? countdownText(ctx.ctrl, d, W.countdownMinePhone.prefix, 'tg-countdown', W.countdownMinePhone.suffix + card)
      : countdownText(ctx.ctrl, d, 'No move for ', 'tg-countdown', ` and your round-end steps end by themselves${card}`);
  }
  const d = ctx.room.roundEndDeadline;
  if (d === null) return null;
  const mine = activePlayer(ctx.game) === ctx.me;
  if (mine && ctx.phone) return countdownText(ctx.ctrl, d, W.countdownMinePhone.prefix, 'tg-countdown', W.countdownMinePhone.suffix + card);
  return countdownText(ctx.ctrl, d, mine ? 'No move for ' : 'Ends by itself in ', 'tg-countdown', mine ? ` and it ends by itself${card}` : '');
}

/** The standing remarks of the round end taken together (PlayView.notes), under the instruction. */
function notesEl(ctx: Ctx): HTMLElement | null {
  const n = ctx.view.notes ?? [];
  return n.length === 0 ? null : h('span', { class: 'tg-renotes', attrs: { role: 'note' } }, n.map(t => h('span', { text: t })));
}

/** Desktop turn bar. */
export function turnBar(ctx: Ctx): HTMLElement {
  return h('div', { class: 'tray tg-turnbar', attrs: { role: 'status', 'aria-live': 'polite' } },
    whose(ctx),
    steps(ctx, false),
    finalRoundNote(ctx),
    h('span', { class: 'tg-instrcol' },
      h('span', { class: 'tg-instr', text: ctx.view.instruction, title: ctx.view.instruction }),
      notesEl(ctx),
      // While the game waits for the introduction: whom it waits for (or my own way back to it).
      introWaitNotice(ctx.ctrl, 'inline')),
    roundEndClock(ctx),
    h('span', { class: 'tg-round' }, roundBadge(ctx.game).prefix, h('span', { class: 'num', text: roundBadge(ctx.game).num })));
}

/** Phone: the step chip, progress dots and round number, then the instruction. */
export function stepLine(ctx: Ctx): Child[] {
  const idx = ctx.view.stepIndex ?? 0;
  const dots = stateChip(ctx) ? null : h('span', { class: 'tg-dots', attrs: { 'aria-hidden': 'true' } },
    [1, 2, 3, 4].map(n => h('i', { class: n === idx ? 'on' : n < idx ? 'done' : '' })));
  return [
    h('div', { class: 'tg-stepline' }, steps(ctx, true), dots,
      h('span', { class: 'tg-round' }, roundBadge(ctx.game).prefix, h('b', { text: roundBadge(ctx.game).num }))),
    finalRoundNote(ctx, 'tg-final phone'),
    h('div', {
      // Held sideways on a short screen (sheet.css), the instruction keeps to one line unless tapped open.
      class: `tg-instr2${ctx.landscape && !ctx.ui.instrOpen ? ' clamp' : ''}`,
      attrs: { role: 'status', 'aria-live': 'polite', ...(ctx.landscape ? { 'data-instr': '1' } : {}) },
      ...(ctx.landscape ? { onclick: (): void => { ctx.ui.instrOpen = !ctx.ui.instrOpen; ctx.redraw(); } } : {}),
    },
      whose(ctx), h('span', { class: 'tg-instrtx', text: ctx.view.instruction }), roundEndClock(ctx), notesEl(ctx)),
    introWaitNotice(ctx.ctrl, 'inline'),
  ];
}

/** What the big button confirms while a choice waits for confirmation. */
export function confirmLabel(v: PlayView): string {
  if (v.confirmBar?.label) return v.confirmBar.label;
  if (v.ghost) return 'Confirm placement';
  switch (v.selection?.kind) {
    case 'meeple': return 'Confirm meeple';
    case 'belt': return 'Confirm belt';
    case 'teleporter': return 'Confirm teleporter';
    case 'card': return `Play ${v.selection.label}`;
    case 'building': return v.step === 'setup' ? 'Confirm claim' : 'Confirm';
    default: return 'Confirm';
  }
}

/**
 * What the big button is in `v`: its action key, whether it can be pressed, whether pressing it ends
 * the step, and whether it is a choice's confirmation. Null where there is none (off turn). One
 * source for the button itself (primaryButton) and for the pause that keeps a second tap off it.
 */
export function bigButtonOf(v: PlayView): BigButton | null {
  if (v.confirmBar?.confirm && !v.menu && !v.choices) return { key: `confirm:${confirmLabel(v)}:${v.selection?.label ?? ''}`, live: true, ends: false, standing: false, confirms: true };
  const ends = !!v.primary?.ends;
  return v.primary && { key: `primary:${v.primary.label}`, live: v.primary.enabled, ends, standing: ends || v.step === 'roll', confirms: false };
}

/**
 * The big button. One rule for the whole game: while a choice waits for confirmation (a
 * placement, the meeple, a belt, a card's targets) the big button is that confirmation, named
 * for what it confirms; the floating âœ“ is a second way. Otherwise it is the step's next action;
 * when that cannot be pressed yet, the button says why. Off turn it says whom the game waits for.
 */
export function primaryButton(ctx: Ctx, cls = ''): HTMLElement | null {
  const v = ctx.view;
  const p = v.primary;
  const big = bigButtonOf(v);
  if (big?.confirms) {
    const label = confirmLabel(v);
    return h('button', { class: `btn btn-gold btn-lg tg-primary ${cls}`, attrs: { 'data-primary': 'confirm', 'data-act': big.key, 'data-strict': '1' }, onclick: () => ctx.play.confirm() },
      icon('check'), label);
  }
  if (p && big) {
    // Just changed under the finger: greyed until a second tap meant for the button before it is past.
    const off = !p.enabled || !!ctx.bigPaused;
    const why = !p.enabled && p.hint ? p.hint : null;
    // The countdown that presses it by itself (autoContinueUi.ts): the seconds after the label, and
    // "Wait" beside the roll. The move control's name (data-act) stays the same as the number changes.
    // Beside End turn stands "Move meeple", counting down or not (#75).
    const auto = p.enabled ? runningAuto(ctx.auto, v) : null;
    const btn = h('button', {
      class: `btn btn-gold btn-lg tg-primary${off ? ' is-disabled' : ''}${why ? ' has-why' : ''}${auto ? ' has-auto' : ''} ${cls}`,
      title: p.enabled ? p.label : p.hint ?? p.label,
      attrs: {
        'aria-disabled': String(off), 'data-primary': '1', 'data-act': big.key, 'data-strict': '1',
        ...(auto ? { 'aria-label': autoName(p.label, auto) } : {}),
      },
      onclick: () => ctx.play.primary(),
    }, h('span', { class: 'lbl', text: p.label }), auto ? autoCount(auto) : null, why ? h('small', { class: 'why', text: why }) : null);
    const beside = moveMeepleButton(ctx) ?? (auto ? autoWaitButton(auto, () => ctx.auto?.wait()) : null);
    return auto || beside ? h('div', { class: 'tg-autorow' }, btn, beside) : btn;
  }
  if (ctx.game.gameOver) return null;
  const a = activePlayer(ctx.game);
  // A round end taken together: waiting for everyone still busy (not the engine's pointer alone).
  const f = roundEndFacts(ctx.game, ctx.me);
  const others = f ? f.busy.filter(p => p !== ctx.me) : [];
  const dealWait = cardDealWait(ctx);
  const text = introPending(ctx.room) ? INTRO_WAIT_LABEL
    : ctx.me === null ? 'Watching'
    // Between the rounds: the discards or the free Overstock Supplies the table waits for.
    : dealWait ? (dealWait.mine ? (v.selection ? v.selection.label : dealWait.text) : dealWait.text)
    : f ? (busyAtRoundEnd(ctx.game, ctx.me) ? (v.selection ? v.selection.label : 'Your round-end steps')
      : others.length ? `Waiting for ${namesOf(others, p => seatName(ctx.room, p))}` : W.roundEndFinished)
      : a !== ctx.me ? `Waiting for ${seatName(ctx.room, a)}` : v.selection ? v.selection.label : 'Your turn';
  return h('div', { class: `btn btn-lg tg-primary tg-wait ${cls}`, attrs: { 'aria-live': 'polite' } }, text);
}

/**
 * Whether the confirm bar shows. Not over a building menu, nor over a list of choices, which has
 * its own ✕, except a planned belt route on a phone: its ✕ is this bar, under the route's choices
 * (that panel shows no cancel there: popovers.ts), with the note of what cancelling leaves. Nor
 * while the tray chooser waits in the middle of the screen (its own Cancel: moduleChooser.ts).
 */
export function confirmBarShown(v: Pick<PlayView, 'confirmBar' | 'menu' | 'choices' | 'route' | 'trayChooser' | 'tray'>, phone: boolean): boolean {
  const cb = v.confirmBar;
  if (!cb || v.menu || (v.choices && !(phone && v.route)) || chooserOpen(v)) return false;
  return cb.confirm || cb.rotate || cb.cancel;
}

/** "Take back this turn's belts" when it is possible. */
export function undoBeltsButton(ctx: Ctx): HTMLElement | null {
  const it = ctx.view.bank.find(b => b.id === 'bank:undoBelts');
  if (!it || !it.enabled) return null;
  // The bank entry's own words (W.bankUndoBelts), the same as the guide's, everywhere.
  return h('button', { class: 'btn btn-dark tg-undo', title: it.detail ?? it.label, attrs: { 'data-act': it.id }, onclick: () => ctx.play.choose(it.id) }, icon('undo'), it.label);
}

/** The id of "Move meeple" (PlayView.back), which stands in the big button's own row. */
const MOVE_MEEPLE = 'back:meeple';

/**
 * "Move meeple" beside End turn, while the engine lists taking the meeple back (#75). It comes up
 * where the confirmation was just pressed, so it waits with the big button (`data-ends`).
 */
function moveMeepleButton(ctx: Ctx): HTMLElement | null {
  const it = ctx.view.back;
  if (!it || !it.enabled || it.id !== MOVE_MEEPLE) return null;
  return h('button', {
    class: `btn btn-dark tg-remeeple${ctx.bigPaused ? ' is-disabled' : ''}`, title: it.detail ?? it.label,
    attrs: { 'data-act': it.id, 'data-ends': '1', 'aria-disabled': String(!!ctx.bigPaused) }, onclick: () => ctx.play.choose(it.id),
  }, icon('undo'), h('span', { class: 'lbl', text: it.label }));
}

/**
 * Going back one step (PlayView.back), only when the engine lists it: a quiet button beside the big
 * one. "Back to actions" in my meeple step, right after Done with actions (#59); "Move the piece" in
 * my roll step, right after placing it (#69). ("Move meeple" is in the big button's row.)
 */
export function goBackButton(ctx: Ctx): HTMLElement | null {
  const it = ctx.view.back;
  if (!it || !it.enabled || it.id === MOVE_MEEPLE) return null;
  return h('button', { class: 'btn btn-dark tg-undo tg-back', title: it.detail ?? it.label, attrs: { 'data-act': it.id }, onclick: () => ctx.play.choose(it.id) }, icon('undo'), it.label);
}

/**
 * "Finish · take 3 [Ore] Ore instead" in my round-end steps, when the engine lists Ore instead of
 * the free Leverage card for me (#68, PlayView.oreInstead): a second full-width button just above
 * the big button, which then finishes taking the card. One tap either way.
 */
export function oreInsteadButton(ctx: Ctx): HTMLElement | null {
  const it = ctx.view.oreInstead;
  if (!it || !it.enabled || (ctx.view.confirmBar?.confirm && !ctx.view.menu && !ctx.view.choices)) return null;
  const words = W.roundEndDoneOre(it.ore);
  return h('button', {
    class: `btn btn-dark tg-undo tg-ore${ctx.bigPaused ? ' is-disabled' : ''}`, title: it.label,
    // (`data-ends`: it ends the round-end steps as the big button does, and waits with it.)
    attrs: { 'data-act': it.id, 'aria-label': it.label, 'data-ends': '1', 'aria-disabled': String(!!ctx.bigPaused) }, onclick: () => ctx.play.choose(it.id),
  }, h('span', { class: 'lbl' }, `${words.before} `, icon('ore', undefined, 'ic small'), ` ${words.after}`));
}

/** âœ• âŸ³ âœ“ beside the ghost (or the last touched piece); docked when there is nothing to point at. */
export function confirmBar(ctx: Ctx, anchor: string | null): HTMLElement | null {
  const v = ctx.view;
  const cb = v.confirmBar;
  if (!cb || !confirmBarShown(v, ctx.phone)) return null;
  const attrs: Record<string, string> = { role: 'toolbar', 'aria-label': 'Confirm or cancel' };
  if (anchor) { attrs['data-anchor'] = anchor; attrs['data-place'] = 'below'; }
  const cancelName = cb.cancelLabel ?? 'Cancel';
  return h('div', { class: `tg-confirm${anchor ? ' anchored' : ' docked'}`, attrs },
    cb.note ? h('span', { class: 'tg-sel tg-cnote', text: cb.note }) : v.selection ? h('span', { class: 'tg-sel', text: v.selection.label }) : null,
    cb.cancel ? h('button', { class: 'round tg-cbtn', title: cancelName, attrs: { 'aria-label': cancelName, 'data-confirm': 'cancel' }, onclick: () => ctx.play.cancel() }, icon('cross')) : null,
    cb.rotate ? h('button', { class: 'round tg-cbtn', title: 'Turn it', attrs: { 'aria-label': 'Turn it', 'data-confirm': 'rotate' }, onclick: () => ctx.play.rotate(1) }, icon('rotate')) : null,
    cb.confirm ? h('button', { class: 'round tg-cbtn ok', title: 'Confirm', attrs: { 'aria-label': 'Confirm', 'data-confirm': 'ok', 'data-act': `confirm:${v.selection?.label ?? ''}`, 'data-strict': '1' }, onclick: () => ctx.play.confirm() }, icon('check')) : null);
}
