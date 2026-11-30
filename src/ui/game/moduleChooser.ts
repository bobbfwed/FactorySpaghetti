// The Control Module tray as a chooser in the middle of the screen. While claiming or upgrading a
// building the next step is "tap a glowing Control Module in the tray" (PlayView.trayChooser): the
// tray pops from where it usually sits (the bottom panel, or the phone's bottom sheet) to a panel
// in the middle, with the step's instruction and a Cancel button. No backdrop: the table and the
// lit building stay in view. Meanwhile the tray in its usual place is shown dimmed and cannot be
// used, so there is one tray to tap, not two.

import './moduleChooser.css';
import type { PlayView, TrayEntry } from '../../play';
import { W } from '../../play/words';
import { h } from '../dom';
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

/** My tray in my area (desktop panel, phone sheet): dimmed and out of reach while the chooser has it. */
export function homeModuleTray(ctx: Ctx, cls: 'desk' | 'phone'): HTMLElement {
  const { tray, away } = homeTray(ctx.view);
  const el = moduleTray(tray, seatColor(ctx.room, ctx.me), id => ctx.play.choose(id), away ? `${cls} away` : cls, ctx.view.instruction);
  // Not tappable, not in the tab order, not read out twice.
  if (away) el.setAttribute('inert', '');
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

/**
 * After each redraw of the HUD: when the chooser has just appeared, make it pop (unless motion is
 * off) and put the keyboard focus on its first glowing module; when it has just gone, give the
 * focus back (to what had it before, or the big button) if the focus went with it. `nudge` draws
 * the eye back to an open chooser (a tap on the table while it waits).
 */
export function chooserEffects(): { after(hud: HTMLElement, o: { phone: boolean; reduced: boolean }): void; nudge(hud: HTMLElement, reduced: boolean): void } {
  let shown: HTMLElement | null = null;
  let returnTo: HTMLElement | null = null;
  return {
    after(hud, o): void {
      const el = hud.querySelector<HTMLElement>('.tg-chooser');
      if (el && el !== shown) {
        const was = document.activeElement;
        if (!shown) returnTo = was instanceof HTMLElement && was !== document.body && !el.contains(was) ? was : null;
        shown = el;
        if (!o.reduced && typeof el.animate === 'function') {
          const r = el.getBoundingClientRect();
          const from = popFrom(firstShown(hud, o.phone ? SOURCES.phone : SOURCES.desk), r);
          el.animate([
            { translate: from ? `${from.dx}px ${from.dy}px` : '0px 0px', scale: String(from ? from.s : 0.85), opacity: 0.3 },
            { translate: '0px 0px', scale: '1', opacity: 1 },
          ], { duration: POP_MS, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
        }
        el.querySelector<HTMLElement>('button.tg-mod.lit')?.focus({ preventScroll: true });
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
      el.animate([{ scale: '1' }, { scale: '1.04' }, { scale: '1' }], { duration: 220, easing: 'ease-out' });
    },
  };
}
