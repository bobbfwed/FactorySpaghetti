// The text view's share of two things the table screen has (owner's request for 0.2.02): the
// countdown on its big button (the dice roll by themselves after 20 seconds, the turn ends after 10,
// src/play/autoContinue.ts) and the question before finishing the end of a round while something
// would be given up (src/play/finishQuestion.ts). Which step may be pressed by itself and what the
// question says come from the play folder, as on the table; this file adds what holds the countdown
// back in the text view and how its buttons show the countdown and the question.

import type { Action } from '../engine/actions';
import { legalActions, playersOverHandLimit, sameMove } from '../engine';
import type { PlayerId } from '../engine/state';
import type { GameOption, OptionGroup } from '../app/gameText';
import { operatePrompts } from '../app/gameText';
import { autoContinueHeld, type AutoFacts, type AutoView } from '../play/autoContinue';
import { autoStepOf } from '../play/autoStep';
import { finishQuestion, type FinishQuestion } from '../play/finishQuestion';
import { loadQuestion } from '../play/needlessLoad';
import type { AutoStep } from '../play/types';
import { introPending, type Room } from '../session/room';
import { actionButton, h } from './dom';
import { autoCount, autoName, autoWaitButton } from './game/autoContinueUi';
import './textAuto.css';

/** Everything the text view knows that may hold the countdown back. */
export interface TextAutoInputs {
  room: Room | null;
  me: number | null;
  /** The options the text view offers now (gameText.ts optionGroups). */
  groups: readonly OptionGroup[];
  /** The view is on the page (between mounted and unmounted). */
  mounted: boolean;
  /** A bot on this device plays my seat ("Autoplay my seat"). */
  autoplay: boolean;
  /** A move of mine is on its way to the host. */
  sending: boolean;
  /** The host closed this device's connection. */
  closed: boolean;
  /** Tutorial mode is on (a learner reading a tip is not hurried). */
  tutor: boolean;
  /** The page is hidden (another app or tab, the screen off). */
  hidden: boolean;
  /** The guide or the introduction covers the page. */
  covered: boolean;
  /** The game menu is open. */
  menuOpen: boolean;
  /** The question before finishing the round end is open. */
  asking: boolean;
  /** A question in the page (Leave the game?) is open. */
  confirmOpen: boolean;
}

const NONE: AutoFacts = { step: null, held: false };

/** The step of an option whose button the countdown may press: the roll, or "End my turn". */
export function autoStepOfOption(o: GameOption): AutoStep | null {
  return o.action.type === 'ROLL_DICE' ? 'roll' : o.action.type === 'END_TURN' ? 'endTurn' : null;
}

/** The option whose button the countdown of `step` presses (the very action the button sends), or null. */
export function autoOption(groups: readonly OptionGroup[], step: AutoStep): GameOption | null {
  const group = groups.find(g => g.id === (step === 'roll' ? 'roll' : 'end'));
  return group?.options.find(o => autoStepOfOption(o) === step) ?? null;
}

/** The facts for the countdown: my step whose button it would press, and whether anything holds it back. */
export function textAutoFacts(i: TextAutoInputs): AutoFacts {
  const room = i.room, g = room?.game, me = i.me;
  if (!room || !g || g.gameOver || me === null) return NONE;
  // Only while the text view shows the button the countdown would press (the legal moves are worked
  // out only then).
  if (!autoOption(i.groups, 'roll') && !autoOption(i.groups, 'endTurn')) return NONE;
  const mark = autoStepOf(g, me as PlayerId, legalActions(g, me as PlayerId));
  if (!mark || !autoOption(i.groups, mark.step)) return NONE;
  const held = !i.mounted || i.autoplay || !!room.seats[me]?.autopilot || i.sending || i.closed
    || i.tutor || i.hidden || i.covered || autoContinueHeld(room) || introPending(room)
    // Something for me first: an operate-or-skip choice, a Leverage card to discard.
    || operatePrompts(room).some(p => p.seat === me) || playersOverHandLimit(g).includes(me as PlayerId)
    // Something open on the page: the game menu, the finish question, the leave question.
    || i.menuOpen || i.asking || i.confirmOpen;
  return { step: mark, held };
}

/**
 * The big button whose countdown may press it, in a row that keeps the same shape whether the
 * countdown runs or not (so a redraw never swaps the button out from under a finger): while it runs,
 * "· 14" after the label (figures of one width), "Wait" beside the roll, and the button's name says
 * once that it acts by itself. `beside`: "Move meeple" beside "End my turn" (#75), always there.
 */
export function autoOptionButton(o: GameOption, cls: string, busy: boolean, running: AutoView | null, act: () => unknown, wait: () => void,
  beside: { option: GameOption; act: () => unknown } | null = null): HTMLElement {
  const btn = actionButton([h('span', { class: 'lbl', text: o.label }), running ? autoCount(running) : null], cls, act, { disabled: busy });
  if (running) btn.setAttribute('aria-label', autoName(o.label, running));
  return h('div', { class: 'opt-autorow' }, btn,
    beside ? actionButton(beside.option.label, 'btn btn-dark tg-remeeple', beside.act, { disabled: busy }) : running ? autoWaitButton(running, wait) : null);
}

/**
 * The question to ask before `take` (a Finish option of the end group) is sent, or null: when the
 * text view no longer offers it, or nothing would be given up (finishQuestion.ts decides).
 */
export function finishAskFor(room: Room, me: number | null, groups: readonly OptionGroup[], take: Action): FinishQuestion | null {
  const g = room.game;
  if (!g || me === null) return null;
  if (!groups.some(gr => gr.id === 'end' && gr.options.some(o => sameMove(o.action, take)))) return null;
  return finishQuestion(g, me as PlayerId, legalActions(g, me as PlayerId), take, id => room.seats[id]?.name ?? `Player ${id + 1}`);
}

/**
 * The question to ask before `a` (an option pressed) is sent, or null: a Finish that gives something
 * up (finishAskFor), or loading an Ore that a Mine brings by itself (needlessLoad.ts).
 */
export function askFor(room: Room, me: number | null, groups: readonly OptionGroup[], a: Action): FinishQuestion | null {
  if (a.type !== 'LOAD_BUILDING_INPUT') return finishAskFor(room, me, groups, a);
  if (!room.game || me === null || !groups.some(gr => gr.options.some(o => sameMove(o.action, a)))) return null;
  return loadQuestion(room.game, me as PlayerId, a);
}

/** A Finish option of the round end: which of the two (the free Leverage card, or Ore instead), else null. */
export function finishKind(o: GameOption, room: Room): 'card' | 'ore' | null {
  if (o.action.type !== 'END_ACTIONS' || room.game?.phase !== 'roundEnd') return null;
  return o.action.take === 'ore' ? 'ore' : 'card';
}

/**
 * The question in place of the Finish buttons: the title, the answer that finishes (the risky one)
 * and the one that goes back, each with its detail line. Escape goes back.
 */
export function finishAskBlock(q: FinishQuestion, busy: boolean, yes: () => void, no: () => void): HTMLElement {
  const answer = (id: 'yes' | 'no', label: string, detail: string, cls: string, run: () => void): HTMLElement =>
    h('div', { class: 'finish-ask-answer' },
      h('button', {
        class: `btn btn-lg ${cls}`, disabled: busy,
        attrs: { 'data-finish-ask': id, 'aria-describedby': `finish-ask-${id}-detail` },
        onclick: () => run(),
      }, label),
      h('small', { id: `finish-ask-${id}-detail`, text: detail }));
  return h('div', {
    class: 'finish-ask',
    attrs: { role: 'alertdialog', 'aria-labelledby': 'finish-ask-title', 'data-finish-question': '1' },
    onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); no(); } },
  },
  h('p', { class: 'finish-ask-title', id: 'finish-ask-title', text: q.title }),
  h('div', { class: 'finish-ask-answers' },
    answer('yes', q.yes, q.yesDetail, 'btn-danger', yes),
    answer('no', q.no, q.noDetail, 'btn-gold', no)));
}
