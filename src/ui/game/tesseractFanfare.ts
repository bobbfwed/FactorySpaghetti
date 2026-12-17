// The fanfare when a player gains a Tesseract or a Bonus Tesseract: a short banner, the new pip
// popping in with a gold flash and, for a bonus, its card shown large in the middle of the screen
// and flown to the player who gained it (lifted first from the player it was taken from, whose pip
// goes out). A second or two each, one after another, never in the way of input (the layer lets
// every tap through). With the Animation setting off or the device asking for reduced motion: only
// the banner and the changed pips.
//
// What happened is worked out here, in the interface, by comparing the Tesseracts and the bonus
// holders of the state on screen before and after a change (no session event says it). Nothing
// fires for a state that was loaded, resumed or joined (there is no "before"), for another game,
// or for a jump the playback cannot explain.

import { tesseractsToWin } from '../../engine/config';
import type { GameState } from '../../engine/state';
import { piecesExhausted } from '../../engine/rules/pieces';
import { MAX_EXPLAINED_JUMP } from '../../table/playback';
import { h } from '../dom';
import { icon } from '../icons';
import type { BonusKey } from './bonusInfo';
import { BONUS_KEYS, BONUS_NAME, bonusHolder, tessTally } from './bonusInfo';

// ── What was gained (pure) ───────────────────────────────────────────────────────────────────

// `toWin` in each: the game's Tesseracts to win (4, or 3 with 5 or 6 players).
export type Gain =
  /** Real Tesseracts made: `count` new ones, `real` made in all now. */
  | { readonly kind: 'made'; readonly player: number; readonly count: number; readonly real: number; readonly total: number; readonly toWin: number }
  /** A Bonus Tesseract gained; `from` is the player it was taken from (null: nobody held it). */
  | { readonly kind: 'bonus'; readonly player: number; readonly bonus: BonusKey; readonly from: number | null; readonly total: number; readonly fromTotal: number | null; readonly toWin: number }
  /** A Bonus Tesseract nobody holds any more (its holder fell below the threshold). */
  | { readonly kind: 'lost'; readonly player: number; readonly bonus: BonusKey; readonly total: number; readonly toWin: number };

/** The Tesseracts and Bonus Tesseracts gained between two states of one game: made first, then bonuses. */
export function tesseractGains(a: GameState, b: GameState): Gain[] {
  if (a.players.length !== b.players.length) return [];
  const out: Gain[] = [];
  const toWin = tesseractsToWin(b.playerCount);
  for (const p of b.players) {
    const before = a.players[p.id]?.inventory.tesseract ?? 0;
    if (p.inventory.tesseract > before) {
      out.push({ kind: 'made', player: p.id, count: p.inventory.tesseract - before, real: p.inventory.tesseract, total: tessTally(b, p.id).total, toWin });
    }
  }
  for (const k of BONUS_KEYS) {
    const was = bonusHolder(a, k), now = bonusHolder(b, k);
    if (was === now) continue;
    if (now !== null) out.push({ kind: 'bonus', player: now, bonus: k, from: was, total: tessTally(b, now).total, fromTotal: was === null ? null : tessTally(b, was).total, toWin });
    else if (was !== null) out.push({ kind: 'lost', player: was, bonus: k, total: tessTally(b, was).total, toWin });
  }
  return out;
}

/** The announcement that the round being played is the last (all pieces are placed); `toWin` as in Gain. */
export interface LastRound { readonly kind: 'lastRound'; readonly seed: number; readonly toWin: number }
/** One part of the fanfare queue. */
export type FanfareItem = Gain | LastRound;

/**
 * The last round: no piece is left to draw and no Mine waits to be placed, and the game is not over.
 * The same condition as the turn bar's standing note (turnBar.ts finalRoundNote), from the
 * engine's piecesExhausted.
 */
export function isLastRound(g: GameState): boolean {
  return !g.gameOver && piecesExhausted(g);
}

/** The move from `a` to `b` entered the last round. */
export function enteredLastRound(a: GameState, b: GameState): boolean {
  return !isLastRound(a) && !a.gameOver && isLastRound(b);
}

/** A state on screen: its move number and game. */
export interface ShownState { readonly seq: number; readonly game: GameState | null }

/**
 * What to announce when the screen goes from `prev` to `next`: the last round (first), then the
 * Tesseracts and bonuses gained. Nothing when there was no state on screen before (the game was
 * just loaded, resumed or joined), for another game, for a move number that did not advance or
 * jumped further than the playback can explain, or when the game ended (the game-over card says it).
 */
export function celebrations(prev: ShownState | null, next: ShownState): FanfareItem[] {
  const a = prev?.game, b = next.game;
  if (!prev || !a || !b || a.seed !== b.seed) return [];
  const jump = next.seq - prev.seq;
  if (jump <= 0 || jump > MAX_EXPLAINED_JUMP) return [];
  if (b.gameOver) return [];
  const last: FanfareItem[] = enteredLastRound(a, b) ? [{ kind: 'lastRound', seed: b.seed, toWin: tesseractsToWin(b.playerCount) }] : [];
  return [...last, ...tesseractGains(a, b)];
}

/** The last-round banner's words: a heading and one line (RULES.md, "Board-exhaustion ending"). */
export const LAST_ROUND_WORDS = {
  title: 'Last round',
  line: (toWin: number): string => `All pieces are placed. Finish this round; then the most material value wins, unless someone shows ${toWin} Tesseracts first.`,
};

/** The banner line, in the rulebook's words. `name` gives "Blue"'s name, or "You". */
export function gainText(g: Gain, name: (seat: number) => string): string {
  const who = name(g.player);
  const of = `(${g.total} of ${g.toWin})`;
  switch (g.kind) {
    case 'made': return `${who} made ${g.count === 1 ? 'a Tesseract' : `${g.count} Tesseracts`} ${of}`;
    case 'bonus': return g.from === null
      ? `${who} ${who === 'You' ? 'gain' : 'gains'} ${BONUS_NAME[g.bonus]}, a Bonus Tesseract ${of}`
      : `${who} ${who === 'You' ? 'take' : 'takes'} ${BONUS_NAME[g.bonus]} from ${name(g.from) === 'You' ? 'you' : name(g.from)} ${of}`;
    case 'lost': return `${who} ${who === 'You' ? 'lose' : 'loses'} ${BONUS_NAME[g.bonus]}: nobody holds it now`;
  }
}

// ── When each part plays (pure) ──────────────────────────────────────────────────────────────

/** Lengths in milliseconds at full motion; several gains at once play a quarter quicker. */
export const FANFARE_MS = { made: 1500, bonus: 2300, taken: 2700, lost: 1400, reduced: 1700, lastRound: 2800, gap: 150 } as const;
/** Share of a bonus step at which the flying card lands on its player. */
export const LAND_AT = { bonus: 0.9, taken: 0.92 } as const;

export interface FanfareStep {
  readonly gain: FanfareItem;
  /** Start, in ms from now. */
  readonly at: number;
  readonly dur: number;
  /** The bonus card flies (full motion only). */
  readonly flight: boolean;
}

export function stepLength(g: FanfareItem, reduced: boolean): number {
  // The last round is told in full even with reduced motion (it only loses the flash and pulse).
  if (g.kind === 'lastRound') return FANFARE_MS.lastRound;
  if (reduced) return FANFARE_MS.reduced;
  if (g.kind === 'made') return FANFARE_MS.made;
  if (g.kind === 'lost') return FANFARE_MS.lost;
  return g.from === null ? FANFARE_MS.bonus : FANFARE_MS.taken;
}

/** The steps, one after another from `start` ms. Several at once play a quarter quicker (the last round keeps its length). */
export function fanfarePlan(gains: readonly FanfareItem[], opts: { reduced: boolean; start: number }): FanfareStep[] {
  const quick = gains.length > 1 ? 0.75 : 1;
  let t = Math.max(0, opts.start);
  return gains.map((gain) => {
    const dur = Math.round(stepLength(gain, opts.reduced) * (gain.kind === 'lastRound' ? 1 : quick));
    const step = { gain, at: t, dur, flight: !opts.reduced && gain.kind === 'bonus' };
    t += dur + FANFARE_MS.gap;
    return step;
  });
}

// ── On screen ───────────────────────────────────────────────────────────────────────────────

export interface FanfareHost {
  /** The element standing for a player: their chip or plate, or your own area. */
  seatEl(player: number): HTMLElement | null;
  /** The label of a bonus under the player's chip (or in your area), when it is on screen. */
  labelEl(player: number, k: BonusKey): HTMLElement | null;
  /** The player's pip row, when it is on screen. */
  pipsEl(player: number): HTMLElement | null;
  /** "You" for this device's player, else the player's name. */
  name(player: number): string;
  color(player: number): string;
  /** Animation off, or the device asks for reduced motion. */
  reduced(): boolean;
  sound(cue: 'tesseract' | 'lastRound'): void;
}

interface Pt { x: number; y: number }
const centreOf = (el: Element | null): Pt | null => {
  const r = el?.getBoundingClientRect();
  return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
};

/** The large bonus card that flies. */
export function bonusCardFace(k: BonusKey): HTMLElement {
  return h('div', { class: 'tg-tcard' },
    h('span', { class: 'top', text: 'BONUS TESSERACT' }),
    h('span', { class: 'mid' }, icon('pipOn', undefined, 'tg-pip on')),
    h('span', { class: 'band', text: BONUS_NAME[k] }),
    h('span', { class: 'foot', text: 'Counts as a Tesseract' }));
}

/** Keyframes of the card: big in the middle, then onto its player (lifted first from `from` when taken). */
export function cardFrames(centre: Pt, to: Pt, from: Pt | null): Keyframe[] {
  const at = (p: Pt, s: number, o = 1, offset?: number): Keyframe => ({
    transform: `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${s})`, opacity: o, ...(offset === undefined ? {} : { offset }),
  });
  if (from) {
    return [at(from, 0.2, 0), at(from, 0.26, 1, 0.08), at(centre, 1.06, 1, 0.3), at(centre, 1, 1, 0.36), at(centre, 1, 1, 0.66), at(to, 0.2, 1, LAND_AT.taken), at(to, 0.14, 0)];
  }
  return [at(centre, 0.5, 0), at(centre, 1.08, 1, 0.12), at(centre, 1, 1, 0.2), at(centre, 1, 1, 0.55), at(to, 0.2, 1, LAND_AT.bonus), at(to, 0.14, 0)];
}

export class Fanfare {
  readonly el = h('div', { class: 'tg-tfx', attrs: { 'aria-hidden': 'true' } });
  /** Read out to screen readers: the banner lines. */
  readonly live = h('div', { class: 'sr', attrs: { role: 'status', 'aria-live': 'polite' } });
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly anims = new Set<Animation>();
  private busyUntil = 0;
  /** Banner lines played so far (for checks). */
  readonly played: string[] = [];

  constructor(private readonly host: FanfareHost) {}

  /** Games whose last round was already announced on this device (once per game). */
  private readonly lastRoundSeen = new Set<number>();

  /** Play these after `delayMs` (the move's own animation), after anything still playing. */
  play(items: readonly FanfareItem[], delayMs = 0): void {
    const gains = items.filter(g => g.kind !== 'lastRound' || !this.lastRoundSeen.has(g.seed));
    for (const g of gains) if (g.kind === 'lastRound') this.lastRoundSeen.add(g.seed);
    if (gains.length === 0) return;
    const now = performance.now();
    // Far behind (a burst of moves): the rest are told quickly, without flights.
    const behind = this.busyUntil - now > 4000;
    const steps = fanfarePlan(gains, { reduced: behind || this.host.reduced(), start: Math.max(delayMs, this.busyUntil - now) });
    for (const s of steps) this.later(s.at, () => this.run(s));
    const last = steps[steps.length - 1]!;
    this.busyUntil = now + last.at + last.dur;
  }

  private run(s: FanfareStep): void {
    const g = s.gain;
    if (g.kind === 'lastRound') { this.lastRound(s.dur, g.toWin); return; }
    const text = gainText(g, p => this.host.name(p));
    this.played.push(text);
    this.live.textContent = text;
    this.banner(text, this.host.color(g.player), s.dur, g.kind === 'lost');
    if (g.kind !== 'lost') this.host.sound('tesseract');
    if (this.host.reduced() && !s.flight) return;
    if (g.kind === 'made') {
      for (let i = g.real - g.count; i < g.real; i++) this.pop(this.host.pipsEl(g.player)?.querySelector(`[data-pip="${i}"]`) ?? null, 0);
      this.glow(this.host.seatEl(g.player), 0);
      return;
    }
    if (g.kind === 'lost') { this.goOut(g.player, g.total, 0); return; }
    // A bonus: the card flies (or, in a burst, the label and pip simply pop in).
    const label = this.host.labelEl(g.player, g.bonus);
    const pip = this.host.pipsEl(g.player)?.querySelector(`[data-bonus="${g.bonus}"]`) ?? null;
    if (!s.flight) { this.pop(label, 0); this.pop(pip, 0); return; }
    const land = s.dur * (g.from === null ? LAND_AT.bonus : LAND_AT.taken);
    const from = g.from === null ? null : centreOf(this.host.seatEl(g.from));
    if (g.from !== null && g.fromTotal !== null) this.goOut(g.from, g.fromTotal, s.dur * 0.08);
    const to = centreOf(label) ?? centreOf(this.host.seatEl(g.player)) ?? { x: innerWidth / 2, y: 40 };
    const card = bonusCardFace(g.bonus);
    this.el.append(card);
    this.animate(card, cardFrames({ x: innerWidth / 2, y: innerHeight * 0.42 }, to, from), { duration: s.dur, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards' }, () => card.remove());
    // The label and the pip wait for the card, then pop in.
    for (const el of [label, pip]) if (el) this.animate(el as HTMLElement, [{ opacity: 0 }, { opacity: 0 }], { duration: land });
    this.pop(label, land);
    this.pop(pip, land);
    this.glow(this.host.seatEl(g.player), land);
  }

  /**
   * "Last round": large in the middle of the screen, with the screen edge flashing gold twice and
   * the card pulsing once (only the banner with reduced motion). Goes by itself; any tap ends it.
   */
  private lastRound(dur: number, toWin: number): void {
    const line = LAST_ROUND_WORDS.line(toWin);
    const text = `${LAST_ROUND_WORDS.title}. ${line}`;
    this.played.push(text);
    this.live.textContent = text;
    this.host.sound('lastRound');
    const reduced = this.host.reduced();
    const card = h('div', { class: 'tg-lastround' }, icon('flag', undefined, 'ic'),
      h('b', { class: 'tt', text: LAST_ROUND_WORDS.title }), h('span', { class: 'ln', text: line }));
    this.el.append(card);
    this.animate(card, reduced ? [{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }] : [
      { transform: 'translate(-50%, -50%) scale(0.7)', opacity: 0 },
      { transform: 'translate(-50%, -50%) scale(1.08)', opacity: 1, offset: 0.1 },
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.18 },
      { transform: 'translate(-50%, -50%) scale(1.04)', opacity: 1, offset: 0.45 },
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.6 },
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.88 },
      { transform: 'translate(-50%, -54%) scale(0.97)', opacity: 0 },
    ], { duration: dur, easing: 'ease-out', fill: 'forwards' }, () => card.remove());
    if (reduced) return;
    const edge = h('div', { class: 'tg-lastedge' });
    this.el.append(edge);
    this.animate(edge, [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 0.15, offset: 0.3 }, { opacity: 0.9, offset: 0.45 }, { opacity: 0 }],
      { duration: Math.min(dur, 1600), easing: 'ease-out', fill: 'forwards' }, () => edge.remove());
  }

  /** A tap anywhere: the last-round announcement goes at once (the tap still reaches the game). */
  dismiss(): void {
    for (const el of this.el.querySelectorAll('.tg-lastround, .tg-lastedge')) {
      for (const a of el.getAnimations?.() ?? []) { try { a.cancel(); } catch { /* gone */ } }
      el.remove();
    }
  }

  /** The banner: rises under the players at the top, holds, fades. */
  private banner(text: string, color: string, dur: number, quiet: boolean): void {
    const el = h('div', { class: `tg-tbanner${quiet ? ' quiet' : ''}`, style: `--seat:${color}` }, h('span', { class: 'sw' }), icon('pipOn', undefined, 'tg-pip on'), h('span', { class: 'tx', text }));
    this.el.append(el);
    const reduced = this.host.reduced();
    this.animate(el, reduced ? [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }] : [
      { transform: 'translateY(-12px)', opacity: 0 },
      { transform: 'translateY(0)', opacity: 1, offset: 0.1 },
      { transform: 'translateY(0)', opacity: 1, offset: 0.85 },
      { transform: 'translateY(-6px)', opacity: 0 },
    ], { duration: Math.max(1200, dur), easing: 'ease-out', fill: 'forwards' }, () => el.remove());
  }

  /** A pip or label popping in with a gold flash. */
  private pop(el: Element | null, delay: number): void {
    if (!el) return;
    this.animate(el as HTMLElement, [
      { transform: 'scale(0.4)', filter: 'drop-shadow(0 0 0 rgba(232,183,48,0))' },
      { transform: 'scale(1.45)', filter: 'drop-shadow(0 0 7px rgba(255,214,90,1))', offset: 0.35 },
      { transform: 'scale(1)', filter: 'drop-shadow(0 0 2px rgba(232,183,48,.6))' },
    ], { duration: 650, delay, easing: 'ease-out' });
  }

  /** The player's chip or area lights up gold for a moment. */
  private glow(el: Element | null, delay: number): void {
    if (!el) return;
    this.animate(el as HTMLElement, [
      { boxShadow: '0 0 0 0 rgba(232,183,48,0)' },
      { boxShadow: '0 0 0 3px rgba(232,183,48,0.95), 0 0 22px rgba(232,183,48,0.7)', offset: 0.3 },
      { boxShadow: '0 0 0 0 rgba(232,183,48,0)' },
    ], { duration: 1100, delay, easing: 'ease-out' });
  }

  /** The pip a player just lost goes out: a ghost of it shrinks and fades where it stood. */
  private goOut(player: number, totalNow: number, delay: number): void {
    const pip = this.host.pipsEl(player)?.querySelector(`[data-pip="${totalNow}"]`) ?? null;
    const r = pip?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    const ghost = h('div', { class: 'tg-tghost', style: `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;width:${r.width}px;height:${r.height}px` }, icon('pipOn', undefined, 'tg-pip on'));
    this.el.append(ghost);
    this.animate(ghost, [
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
      { transform: 'translate(-50%, -50%) scale(1.5)', opacity: 1, offset: 0.25 },
      { transform: 'translate(-50%, -90%) scale(0.3)', opacity: 0 },
    ], { duration: 900, delay, easing: 'ease-in', fill: 'both' }, () => ghost.remove());
  }

  private animate(el: HTMLElement, frames: Keyframe[], opts: KeyframeAnimationOptions, done?: () => void): void {
    try {
      const a = el.animate(frames, opts);
      this.anims.add(a);
      a.onfinish = (): void => { this.anims.delete(a); done?.(); };
      a.oncancel = (): void => { this.anims.delete(a); done?.(); };
    } catch {
      done?.();
    }
  }

  private later(ms: number, fn: () => void): void {
    if (ms <= 0) { fn(); return; }
    const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms);
    this.timers.add(t);
  }

  /** Stop everything (another game, the screen closing). */
  clear(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    for (const a of [...this.anims]) { try { a.cancel(); } catch { /* already gone */ } }
    this.anims.clear();
    this.el.replaceChildren();
    this.busyUntil = 0;
  }

  dispose(): void {
    this.clear();
    this.el.remove();
    this.live.remove();
  }
}

/** The fanfare wired to the game screen's HUD (see tableGameView.ts). */
export function createFanfare(o: {
  hud: HTMLElement;
  me(): number | null;
  phone(): boolean;
  name(player: number): string;
  color(player: number): string;
  reduced(): boolean;
  sound(cue: 'tesseract' | 'lastRound'): void;
}): Fanfare {
  const mine = (p: number): boolean => p === o.me();
  return new Fanfare({
    seatEl: p => o.hud.querySelector<HTMLElement>(mine(p) ? (o.phone() ? '.tg-sheet' : '.tg-yours') : `[data-seat="${p}"]`),
    labelEl: (p, k) => o.hud.querySelector<HTMLElement>(`[data-bonus-label="${k}"][data-seat-of="${p}"]`),
    pipsEl: p => o.hud.querySelector<HTMLElement>(mine(p) ? `[data-pips-of="${p}"] .tg-pips, .tg-yours .tg-pips, .tg-sheet .tg-pips` : `[data-seat="${p}"] .tg-pips`),
    name: p => (mine(p) ? 'You' : o.name(p)),
    color: o.color,
    reduced: o.reduced,
    sound: o.sound,
  });
}
