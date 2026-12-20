// The Control Module tray as a chooser in the middle of the screen. While claiming or upgrading a
// building the next step is "tap a glowing Control Module in the tray" (PlayView.trayChooser): the
// tray pops from where it usually sits (the bottom panel, or the phone's bottom sheet) to a panel
// in the middle, with the step's instruction and a Cancel button. No backdrop: the table and the
// lit building stay in view. Meanwhile the tray in its usual place is shown dimmed and cannot be
// used, so there is one tray to tap, not two.

import './moduleChooser.css';
import type { PlayView, TrayEntry } from '../../play';
import { W } from '../../play/words';
import { CONTROL_MODULE_LEAD } from '../../play/leadLines';
import { h, on } from '../dom';
import { icon } from '../icons';
import type { Ctx } from './context';
import { seatColor, seatHex } from './context';
import { moduleTray } from './pieces';

/** The chooser is shown: the view asks for it and a module is lit (nothing is lit while the picture catches up, a bot plays the seat, ...). */
export function chooserOpen(v: Pick<PlayView, 'trayChooser' | 'tray'>): boolean {
  return v.trayChooser === true && v.tray.some(t => t.state === 'lit');
}

/** The tray in its usual place while the chooser is open: nothing lit there (the choice is in the middle). */
export function homeTray(v: Pick<PlayView, 'trayChooser' | 'tray'>): { tray: TrayEntry[]; away: boolean } {
  if (!chooserOpen(v)) return { tray: v.tray, away: false };
  return { tray: v.tray.map((t): TrayEntry => (t.state === 'lit' ? { module: t.module, state: 'inTray' } : t)), away: true };
}

/** What a tap on Control Module `n` in the tray says (leadLines.ts). */
export function moduleNotice(n: number): string {
  return `Control Module ${n}: ${CONTROL_MODULE_LEAD.charAt(0).toLowerCase()}${CONTROL_MODULE_LEAD.slice(1)}`;
}

/** My tray in my area (desktop panel, phone sheet): dimmed and out of reach while the chooser has it. */
export function homeModuleTray(ctx: Ctx, cls: 'desk' | 'phone'): HTMLElement {
  const { tray, away } = homeTray(ctx.view);
  const el = moduleTray(tray, seatColor(ctx.room, ctx.me), id => ctx.play.choose(id), away ? `${cls} away` : cls, ctx.view.instruction);
  // Not tappable, not in the tab order, not read out twice.
  if (away) el.setAttribute('inert', '');
  // A tap on a Control Module waiting in the tray (nothing to choose it for) says what it is for.
  else if (ctx.notice) {
    const notice = ctx.notice;
    on(el, 'click', (e) => {
      const cell = (e.target as Element | null)?.closest?.('span.tg-mod:not(.empty)');
      const n = cell?.querySelector('.n')?.textContent;
      if (n) notice(moduleNotice(Number(n)));
    });
  }
  return el;
}

/** The chooser panel, or null when no module is to be chosen from the tray now. */
export function moduleChooser(ctx: Ctx): HTMLElement | null {
  const v = ctx.view;
  if (ctx.me === null || !chooserOpen(v)) return null;
  return h('div', {
    class: 'tg-chooser tray', style: `--seat:${seatHex(ctx.room, ctx.me)}`,
    attrs: { role: 'dialog', 'aria-modal': 'false', 'aria-label': W.moduleTrayTitle, 'aria-describedby': 'tg-chooser-instr', 'data-chooser': '1' },
  },
  h('div', { class: 'hd' },
    h('span', { class: 'kick', text: W.moduleTrayTitle }),
    h('span', { class: 'tt', attrs: { id: 'tg-chooser-instr' }, text: v.instruction })),
  // The whole tray, exactly as in my area: the same cells, colours, glow and note.
  moduleTray(v.tray, seatColor(ctx.room, ctx.me), id => ctx.play.choose(id), 'center', v.instruction),
  h('div', { class: 'act' },
    h('button', {
      class: 'btn btn-dark tg-chcancel', title: 'Cancel', attrs: { 'data-close': 'chooser' },
      onclick: () => ctx.play.cancel(),
    }, icon('cross'), 'Cancel')));
}

interface Box { left: number; top: number; width: number; height: number }

/**
 * Where the pop starts, relative to the chooser's place: the offset of the source's centre from
 * the chooser's centre and the scale that makes the chooser about as wide as the source. Null
 * without a source to grow from (then it scales up in place).
 */
export function popFrom(src: Box | null, dst: Box): { dx: number; dy: number; s: number } | null {
  if (!src || src.width < 1 || src.height < 1 || dst.width < 1) return null;
  return {
    dx: Math.round(src.left + src.width / 2 - (dst.left + dst.width / 2)),
    dy: Math.round(src.top + src.height / 2 - (dst.top + dst.height / 2)),
    s: Math.max(0.25, Math.min(1, src.width / dst.width)),
  };
}

interface Area { left: number; top: number; right: number; bottom: number }

/**
 * How far to move the chooser from the middle so it does not cover the building being claimed or
 * upgraded (at screen point `p`, `r` px around it): no move when it is clear; otherwise the
 * smallest move sideways that keeps the chooser inside `area`, else up or down; no move when
 * nothing fits (the building stays under the chooser, the table can be moved).
 */
export function dodge(box: Box, p: { x: number; y: number } | null, r: number, area: Area): { dx: number; dy: number } {
  const none = { dx: 0, dy: 0 };
  if (!p) return none;
  const right = box.left + box.width, bottom = box.top + box.height;
  if (p.x < box.left - r || p.x > right + r || p.y < box.top - r || p.y > bottom + r) return none;
  const gap = r + 8;
  const fits = (dx: number, dy: number): boolean => box.left + dx >= area.left && right + dx <= area.right
    && box.top + dy >= area.top && bottom + dy <= area.bottom;
  const tries = [
    [Math.round(p.x + gap - box.left), 0], [Math.round(p.x - gap - right), 0],
    [0, Math.round(p.y + gap - box.top)], [0, Math.round(p.y - gap - bottom)],
  ] as const;
  const ok = tries.filter(([dx, dy]) => fits(dx, dy));
  const side = ok.filter(([, dy]) => dy === 0).sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]))[0];
  const updown = ok.filter(([dx]) => dx === 0).sort((a, b) => Math.abs(a[1]) - Math.abs(b[1]))[0];
  const pick = side ?? updown;
  return pick ? { dx: pick[0], dy: pick[1] } : none;
}

/** How long the pop takes. */
export const POP_MS = 230;

/** The first box on screen among `sels` (in order), or null. */
function firstShown(root: HTMLElement, sels: readonly string[]): Box | null {
  for (const sel of sels) {
    const el = root.querySelector<HTMLElement>(sel);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return { left: r.left, top: r.top, width: r.width, height: Math.min(r.height, 220) };
  }
  return null;
}

/** Where my tray usually sits: the desktop panel's tray; on a phone the sheet's tray, or the sheet. */
const SOURCES = {
  desk: ['.tg-yours .tg-modtray'],
  phone: ['.tg-sheet .tg-modtray', '.tg-sheet [data-quicktray]', '.tg-sheet'],
} as const;

/** The part of the screen the chooser may use: inside the HUD, above the desktop turn bar, left of the phone's side panel. */
function usable(hud: HTMLElement, phone: boolean): Area {
  const r = hud.getBoundingClientRect();
  const a: Area = { left: r.left + 8, top: r.top + 8, right: r.right - 8, bottom: r.bottom - 8 };
  const bar = phone ? null : hud.querySelector<HTMLElement>('.tg-turnbar')?.getBoundingClientRect();
  if (bar && bar.height > 0) a.bottom = Math.min(a.bottom, bar.top - 8);
  const side = phone ? hud.querySelector<HTMLElement>('.tg-sheet')?.getBoundingClientRect() : null;
  // A phone held sideways: the sheet is the panel down the right side.
  if (side && side.height >= r.height - 2 && side.left > r.left + r.width / 3) a.right = Math.min(a.right, side.left - 8);
  return a;
}

export interface ChooserPlace {
  phone: boolean;
  /** Animation off (the player's setting or the system's reduced motion): the chooser just appears. */
  reduced: boolean;
  /** The screen point of the building being claimed or upgraded, and how far around it to keep clear. */
  building: { x: number; y: number } | null;
  r: number;
}

/**
 * After each redraw of the HUD: when the chooser has just appeared, move it off the building being
 * claimed or upgraded if it would cover it, make it pop (unless motion is off) and put the keyboard
 * focus on its first glowing module; when it has just gone, give the focus back (to what had it
 * before, or the big button) if the focus went with it. `nudge` draws the eye back to an open
 * chooser (a tap on the table while it waits).
 */
export function chooserEffects(): { after(hud: HTMLElement, o: ChooserPlace): void; nudge(hud: HTMLElement, reduced: boolean): void } {
  let shown: HTMLElement | null = null;
  let returnTo: HTMLElement | null = null;
  let sizeKey = '';
  /** The chooser's current move off the middle, and until when its pop runs. */
  let at = { dx: 0, dy: 0 };
  let popUntil = 0;
  /**
   * Where the chooser goes (its move off the building), held by a finished animation so redraws
   * keep it. `pop`: grow from the tray's usual place; otherwise glide (or jump) from where it is.
   */
  const place = (el: HTMLElement, hud: HTMLElement, o: ChooserPlace, pop: boolean): void => {
    if (typeof el.animate !== 'function') return;
    // The box without the current move: where the stylesheet puts it.
    const r = el.getBoundingClientRect();
    const box = { left: r.left - at.dx, top: r.top - at.dy, width: r.width, height: r.height };
    const to = dodge(box, o.building, o.r, usable(hud, o.phone));
    if (!pop && Math.abs(to.dx - at.dx) < 4 && Math.abs(to.dy - at.dy) < 4) return;
    for (const a of el.getAnimations()) a.cancel();
    const end = { translate: `${to.dx}px ${to.dy}px`, scale: '1', opacity: 1 };
    const from = pop ? popFrom(firstShown(hud, o.phone ? SOURCES.phone : SOURCES.desk), box) : null;
    const start = pop
      ? { translate: from ? `${from.dx}px ${from.dy}px` : `${to.dx}px ${to.dy}px`, scale: String(from ? from.s : 0.85), opacity: 0.3 }
      : { translate: `${at.dx}px ${at.dy}px`, scale: '1', opacity: 1 };
    const ms = o.reduced ? 0 : pop ? POP_MS : 160;
    el.animate([start, end], { duration: ms, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards' });
    at = to;
    if (pop) popUntil = performance.now() + ms;
  };
  return {
    after(hud, o): void {
      const el = hud.querySelector<HTMLElement>('.tg-chooser');
      const hr = hud.getBoundingClientRect();
      const key = `${Math.round(hr.width)}x${Math.round(hr.height)}`;
      if (el && el !== shown) {
        const was = document.activeElement;
        if (!shown) returnTo = was instanceof HTMLElement && was !== document.body && !el.contains(was) ? was : null;
        shown = el;
        sizeKey = key;
        at = { dx: 0, dy: 0 };
        for (const a of el.getAnimations?.() ?? []) a.cancel();
        place(el, hud, o, true);
        el.querySelector<HTMLElement>('button.tg-mod.lit')?.focus({ preventScroll: true });
      } else if (el && performance.now() >= popUntil) {
        // Later redraws: the table framed itself, a panel came or went, the window changed size (the
        // middle moved): keep clear of the building, gliding there (nothing moves when all is clear).
        if (key !== sizeKey) { sizeKey = key; at = { dx: 0, dy: 0 }; for (const a of el.getAnimations?.() ?? []) a.cancel(); }
        place(el, hud, o, false);
      } else if (!el && shown) {
        shown = null;
        const now = document.activeElement;
        if (!now || now === document.body) {
          const back = returnTo?.isConnected && returnTo.getClientRects().length > 0 ? returnTo
            : hud.querySelector<HTMLElement>('[data-primary]:not([aria-disabled="true"])');
          back?.focus({ preventScroll: true });
        }
        returnTo = null;
      }
    },
    nudge(hud, reduced): void {
      const el = hud.querySelector<HTMLElement>('.tg-chooser');
      if (!el || reduced || typeof el.animate !== 'function') return;
      el.animate([{ scale: '1' }, { scale: '1.04' }, { scale: '1' }], { duration: 220, easing: 'ease-out', composite: 'replace' });
    },
  };
}
