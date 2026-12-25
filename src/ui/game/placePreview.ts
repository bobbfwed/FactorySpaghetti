// The piece to place: while this device's player is placing a tile (or a Mine, or a piece from
// Overstock Supplies or a Scouting Drone), a small picture of it in the bottom-right corner, with its
// name, turned the way the player has it now and seen from the table's current camera direction. It
// answers "what am I placing and which way is it facing" without zooming out to the piece itself.
//
// What is being placed and its rotation come from the play controller's view (`placing`, set by the
// same placing flow that lights the spaces), never from the rules here. The picture is drawn once per
// piece, rotation and camera direction and kept: in the 3D-printed look by the Game Guide's shared
// offscreen renderer (one WebGL context made on demand, see guide/figures/jobs.ts), in any other look
// by the table itself (Table.pictureOf), so it is the piece the player is about to see on the board.
// Until it is ready, or when it cannot be drawn, the panel shows the piece's icon. Information only:
// nothing here makes a move.
//
// The same panel, on desktop, shows the dice of the turn's roll from the roll to the end of that
// turn, on every player's turn (the piece is always placed before the roll, so the two never need
// the corner at once). On a phone the "Rolled" chip at the top already shows the roll all turn.
//
// Placement: the panel goes as near the bottom-right corner of the screen as it can without covering
// another panel or button (the turn bar, the side panel and its tabs, the bank, the camera buttons,
// the confirm bar, ...) and, where it can, without covering a lit space the player may tap. On a phone
// it is a compact strip (a thumbnail and the name); a tap enlarges it.

import type { GameState, PieceType } from '../../engine/state';
import type { PlayView } from '../../play';
import { andList, pieceName } from '../../play/words';
import type { Target } from '../../table/types';
import { DEFAULT_THEME, type ThemeId } from '../../themes';
import { h } from '../dom';
import type { IconName } from '../icons';
import { icon } from '../icons';
import type { FigureJob, Rendered } from '../guide/figures/jobs';
import { figureCache } from '../guide/figures/mount';
import type { Ctx } from './context';
import { seatHex, seatName } from './context';
import { die } from './pieces';

/** Size of the drawn picture (CSS pixels; drawn at up to twice that on sharp screens). */
export const PIC_W = 176;
export const PIC_H = 132;

/** Selections that put a piece down (the play controller's Selection kinds). */
const PLACING_KINDS: ReadonlySet<string> = new Set(['tile', 'mine', 'overstock', 'drone']);

/** The interface icon that stands in for each piece while its picture is not there. */
const PIECE_ICON: Record<PieceType, IconName> = {
  mine: 'mine', plateFact: 'plate', sphereFact: 'sphere', tesseractFact: 'tess', powerPlant: 'power', blank: 'table',
};

export interface PlacingInfo {
  readonly type: PieceType;
  /** Which Mine (mine-1 … mine-3) when a Mine is placed; null otherwise. */
  readonly mineId: string | null;
  /** Which piece it is: a look may have several versions of a kind, and shows this one's. */
  readonly pieceId: string;
  /** 0-5, as the engine counts it. */
  readonly rotation: number;
  /** In the rulebook's words: "Sphere Factory", "Blank tile", "Mine 2". */
  readonly name: string;
  /** The accessible name of the panel: "Piece to place: Sphere Factory". */
  readonly label: string;
  readonly icon: IconName;
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "Mine 2" for mine-2 (the number printed on it); plain "Mine" for an unknown id. */
function mineName(id: string | null): string {
  const n = id ? /^mine-(\d)$/.exec(id)?.[1] : undefined;
  return n ? `Mine ${n}` : pieceName('mine');
}

/**
 * What this device's player is placing now, or null: nothing is shown on other players' turns,
 * while the picture is catching up (the view then has no selection), before a pile is chosen, or
 * when no piece is being placed. Which Mine is placed is read from the state the way the table's
 * own preview reads it (the dropped Mine waiting, else the next Mine to buy).
 */
export function placingInfo(view: PlayView, game: GameState): PlacingInfo | null {
  const p = view.placing;
  if (!p || !view.myTurn || !view.selection || !PLACING_KINDS.has(view.selection.kind)) return null;
  const mineId = p.pieceType === 'mine' ? (game.pendingMineIds[0] ?? game.unplacedMines[0]?.id ?? null) : null;
  const name = p.pieceType === 'mine' ? mineName(mineId) : capital(pieceName(p.pieceType));
  return {
    type: p.pieceType, mineId, pieceId: mineId ?? p.pieceId ?? (p.pieceType === 'mine' ? 'mine-1' : 'to-place'), rotation: ((Math.round(p.rotation) % 6) + 6) % 6, name,
    label: `Piece to place: ${name}`, icon: PIECE_ICON[p.pieceType],
  };
}

/**
 * The camera direction as the guide's pictures count it (60-degree steps, 0 to 6, three decimals):
 * the turn buttons' 30-degree views (and the side seats' views) are the half steps.
 */
export function turnOf(azimuth: number): number {
  if (!Number.isFinite(azimuth)) return 0;
  const t = ((-azimuth / (Math.PI / 3)) % 6 + 6) % 6;
  const r = Math.round(t * 1000) / 1000;
  return r >= 6 ? 0 : r;
}

/** A picture the table draws in the look it shows (Table.pictureOf). `turn` as turnOf counts it. */
export interface LookJob {
  readonly t: 'look'; readonly look: ThemeId; readonly type: PieceType; readonly id: string;
  readonly rotation: number; readonly turn: number; readonly w: number; readonly h: number;
}
export type PreviewJob = FigureJob | LookJob;
const jobKey = (job: PreviewJob): string => JSON.stringify(job);

/** The same picture in a look other than the 3D-printed one. */
export function lookJob(info: PlacingInfo, turn: number, look: ThemeId): LookJob {
  return { t: 'look', look, type: info.type, id: info.pieceId, rotation: info.rotation, turn, w: PIC_W, h: PIC_H };
}

/** The picture to draw: the piece alone on the table, at its rotation, seen from the camera's direction. */
export function previewJob(info: PlacingInfo, turn: number): FigureJob {
  const id = info.type === 'mine' ? info.mineId ?? 'mine-1' : 'to-place';
  return {
    t: 'scene', w: PIC_W, h: PIC_H,
    scene: { pieces: [{ id, type: info.type, q: 0, r: 0, rot: info.rotation }], frame: { pieces: [id], pad: 3 }, aspect: PIC_W / PIC_H, turn },
  };
}

// ── The dice ────────────────────────────────────────────────────────────────

export interface DiceInfo {
  /** One die per Mine in play, as rolled. */
  readonly dice: readonly number[];
  readonly total: number;
  /** Whose turn (and roll) it is. */
  readonly roller: number | null;
  /** "You rolled", "Blue rolled". */
  readonly who: string;
  /** "Dice rolled: 3 and 5, total 8" (", rolled by Blue" when it is another player's roll). */
  readonly label: string;
}

/**
 * The dice of the current turn's roll, from the engine state (`lastRoll`: set by the roll, cleared
 * when the turn ends), on every player's turn. Null before the roll, while the dice still tumble on
 * the table, at the end of the game, and on a phone, where the "Rolled" chip at the top already
 * shows the roll for the whole turn (it is not shown twice).
 */
export function diceInfo(game: GameState, o: { me: number | null; phone: boolean; rolling: boolean; name: (seat: number) => string }): DiceInfo | null {
  const roll = game.lastRoll;
  if (o.phone || o.rolling || game.gameOver || !roll || roll.length === 0) return null;
  const roller = game.turnOrder[game.activePlayerIndex] ?? null;
  const total = roll.reduce((a, b) => a + b, 0);
  const mine = roller !== null && roller === o.me;
  const name = roller === null ? '' : o.name(roller);
  return {
    dice: [...roll], total, roller,
    who: roller === null ? 'Rolled' : mine ? 'You rolled' : `${name} rolled`,
    label: `Dice rolled: ${andList(roll.map(String))}, total ${total}${mine || roller === null ? '' : `, rolled by ${name}`}`,
  };
}

// ── Pictures ────────────────────────────────────────────────────────────────

export type PicState = { readonly k: 'loading' } | { readonly k: 'ready'; readonly url: string } | { readonly k: 'failed' };

/** So many pictures drawn by the table are kept; the oldest goes first (the guide's renderer keeps its own). */
export const LOOK_PICTURES = 24;

/**
 * Asks for each picture once and remembers how it went. `get` never makes the game wait: the
 * answer arrives later (onChange), and a failure (no WebGL, a model missing) is remembered too.
 *
 * One picture is drawn at a time, and the newest wish wins: a picture asked for while another is
 * being drawn waits, and is replaced by a newer one (the player turned the piece again, the camera
 * moved on), so the picture shown never waits behind pictures nobody looks at any more. (The
 * shared renderer draws its jobs one after another and cannot drop one once it is queued.)
 */
export class PreviewPictures {
  private readonly states = new Map<string, PicState>();
  /** Pictures asked for, in order (for tests and checks), including those still waiting. */
  readonly asked: PreviewJob[] = [];
  /** Pictures handed to the renderer, in order. */
  readonly sent: PreviewJob[] = [];
  private busy = false;
  private waiting: PreviewJob | null = null;
  /** The look's pictures there are, oldest first: their key and address. They are this class's to let go of. */
  private readonly own = new Map<string, string>();
  private over = false;

  constructor(private readonly get: (job: PreviewJob) => Promise<Rendered | null>, private readonly onChange: () => void, private readonly release: (url: string) => void = url => URL.revokeObjectURL(url)) {}

  /** The table shows another look: the pictures of the look before go, and what failed in it may be tried again. */
  forgetLooks(): void {
    for (const key of [...this.states.keys()]) if (key.startsWith('{"t":"look"') && this.states.get(key)!.k !== 'loading') this.states.delete(key);
    for (const url of this.own.values()) this.release(url);
    this.own.clear();
  }

  dispose(): void { this.over = true; this.forgetLooks(); }

  private keep(key: string, url: string): void {
    this.own.set(key, url);
    for (const [k, old] of this.own) {
      if (this.own.size <= LOOK_PICTURES) break;
      this.own.delete(k);
      this.states.delete(k);
      this.release(old);
    }
  }

  request(job: PreviewJob): PicState {
    const key = jobKey(job);
    const known = this.states.get(key);
    if (known) return known;
    const loading: PicState = { k: 'loading' };
    this.states.set(key, loading);
    this.asked.push(job);
    if (this.busy) {
      // A newer wish replaces the one waiting (forgotten, so it is asked again if wanted again).
      if (this.waiting) this.states.delete(jobKey(this.waiting));
      this.waiting = job;
    } else this.send(job);
    return loading;
  }

  private send(job: PreviewJob): void {
    const key = jobKey(job);
    this.busy = true;
    this.sent.push(job);
    let p: Promise<Rendered | null>;
    try { p = this.get(job); } catch { p = Promise.resolve(null); }
    void p.then(
      (r): PicState => (r ? { k: 'ready', url: r.url } : { k: 'failed' }),
      (): PicState => ({ k: 'failed' }),
    ).then(next => {
      if (job.t === 'look' && next.k === 'ready') {
        if (this.over) { this.release(next.url); return; }
        this.keep(key, next.url);
      }
      this.states.set(key, next);
      this.busy = false;
      const w = this.waiting;
      this.waiting = null;
      if (w) this.send(w);
      this.onChange();
    });
  }
}

// ── Placement ───────────────────────────────────────────────────────────────

export interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

const hits = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const grow = (b: Box, d: number): Box => ({ left: b.left - d, top: b.top - d, right: b.right + d, bottom: b.bottom + d });

/**
 * The free spot nearest the bottom-right corner of `area` for a box of `w` x `h` that overlaps
 * none of `blocks` (kept `gap` pixels clear), or null when there is none. Candidates are the
 * corner itself and the places just left of and just above each block.
 */
export function freeSpot(w: number, h: number, area: Box, blocks: readonly Box[], gap = 8): { x: number; y: number; cost: number } | null {
  const x0 = area.right - w, y0 = area.bottom - h;
  const xs = new Set([x0]), ys = new Set([y0]);
  for (const b of blocks) {
    if (b.left - gap - w < x0) xs.add(b.left - gap - w);
    if (b.top - gap - h < y0) ys.add(b.top - gap - h);
  }
  const wide = blocks.map(b => grow(b, gap - 0.5));
  let best: { x: number; y: number; cost: number } | null = null;
  for (const x of xs) {
    if (x < area.left) continue;
    for (const y of ys) {
      if (y < area.top) continue;
      const cost = (x0 - x) + (y0 - y);
      if (best && cost >= best.cost) continue;
      const box = { left: x, top: y, right: x + w, bottom: y + h };
      if (wide.some(b => hits(box, b))) continue;
      best = { x, y, cost };
    }
  }
  return best;
}

/**
 * Where the panel goes: clear of the panels and, unless that would take it much further from the
 * corner, clear of the lit spaces too. When nothing is free it stays in the corner.
 */
export function placeSpot(w: number, h: number, area: Box, panels: readonly Box[], lit: readonly Box[]): { x: number; y: number } {
  const clear = freeSpot(w, h, area, panels);
  const fallback = { x: area.right - w, y: area.bottom - h };
  if (!clear) return fallback;
  const both = lit.length ? freeSpot(w, h, area, [...panels, ...lit]) : clear;
  const spot = both && both.cost <= clear.cost + 1.5 * Math.max(w, h) ? both : clear;
  return { x: spot.x, y: spot.y };
}

/** Not panels: markers drawn on the table, and the labels of other players' choices. */
const NOT_PANELS = ['tg-deciding', 'tg-flash', 'tg-tipmark'];

/**
 * The screen boxes of every panel and button on the HUD except `self` and those in `skip`: each
 * slot's element, and the bonus labels that hang under the player chips (outside their box). The
 * piece panel and the Tip card both place themselves clear of these.
 */
export function panelBoxes(hud: HTMLElement, self: Element, skip: readonly Element[] = []): Box[] {
  const out: Box[] = [];
  const els = [...hud.querySelectorAll<HTMLElement>('.tg-slot > *'), ...hud.querySelectorAll<HTMLElement>('.tg-blabels.hang')];
  for (const other of els) {
    if (other === self || skip.includes(other) || NOT_PANELS.some(c => other.classList.contains(c))) continue;
    const r = other.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || other.style.visibility === 'hidden') continue;
    out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  }
  return out;
}

/** The boxes of tutorial mode's Tip marks on the table: their rings and "Tip" labels. */
export function markBoxes(hud: HTMLElement): Box[] {
  const out: Box[] = [];
  for (const e of hud.querySelectorAll<HTMLElement>('.tg-tipmark .ring, .tg-tipmark .lbl')) {
    const r = e.getBoundingClientRect();
    if (r.width > 0) out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  }
  return out;
}

/** Boxes round the lit spaces (so a panel keeps clear of what the player may tap). */
export function litBoxes(targets: readonly Target[], point: (t: Target) => { x: number; y: number } | null): Box[] {
  const lit: Box[] = [];
  for (const t of targets) {
    const p = point(t);
    if (p) lit.push({ left: p.x - LIT_R, top: p.y - LIT_R, right: p.x + LIT_R, bottom: p.y + LIT_R });
  }
  return lit;
}

// ── The panel ───────────────────────────────────────────────────────────────

export interface PreviewHost {
  /** The table camera's direction now (radians; 0 before the table is there). */
  azimuth(): number;
  /** Page coordinates of a table target, or null when it is not on screen. */
  point(t: Target): { x: number; y: number } | null;
  /** Draw the interface again (a picture arrived, the camera turned). */
  redraw(): void;
  /** The look the table shows now. */
  look(): ThemeId;
  /** Draws a picture in that look; the address of it, or null when it cannot. */
  lookPicture(job: LookJob): Promise<string | null>;
  /** Draws a picture of a 3D-printed piece; null when it cannot. Default: the guide's shared offscreen renderer. */
  picture?(job: FigureJob): Promise<Rendered | null>;
}

/** Room left round a lit space (CSS pixels from its middle). */
const LIT_R = 24;
/** Wait for the camera to stop turning before drawing the piece from the new direction. */
const TURN_SETTLE_MS = 200;

export class PlacePreview {
  private readonly pics: PreviewPictures;
  /** Phone: the panel was tapped to show the picture large. */
  private big = false;
  /** The piece shown last (to keep its picture while the next rotation is drawn) and its picture. */
  private last: { piece: string; url: string } | null = null;
  /** The camera direction the shown picture was asked for (null when nothing is shown). */
  private shownTurn: number | null = null;
  /** The look the pictures are of. */
  private look: ThemeId = DEFAULT_THEME;
  private pos: { x: number; y: number } | null = null;
  private turnTimer: ReturnType<typeof setTimeout> | null = null;
  /** Lit spaces of the last drawing (to keep clear of). */
  private targets: readonly Target[] = [];

  constructor(private readonly host: PreviewHost) {
    this.pics = new PreviewPictures((job) => {
      // (Asked for while the table still showed another look: too late, that look is gone.)
      if (job.t === 'look') return job.look !== host.look() ? Promise.resolve(null) : host.lookPicture(job).then(url => (url === null ? null : { url, marks: [] }));
      return host.picture ? host.picture(job) : figureCache().get(job);
    }, () => host.redraw());
  }

  /** Pictures asked for so far (checks). */
  get asked(): readonly PreviewJob[] { return this.pics.asked; }

  /** The panel for this drawing: the piece to place, else the dice of this turn's roll, else null. */
  view(ctx: Ctx): HTMLElement | null {
    // Phone: the pulled-up sheet covers the table; the panel waits until it is put away.
    const covered = ctx.phone && !ctx.landscape && ctx.ui.sheetOpen;
    const info = covered ? null : placingInfo(ctx.view, ctx.game);
    this.shownTurn = null;
    if (!info) {
      this.big = false;
      this.targets = [];
      const dice = covered ? null : diceInfo(ctx.game, {
        me: ctx.me, phone: ctx.phone, rolling: ctx.ui.diceRolling, name: (seat) => seatName(ctx.room, seat),
      });
      if (!dice) { this.pos = null; return null; }
      return this.diceView(ctx, dice);
    }
    this.targets = ctx.view.targets;
    const turn = turnOf(this.host.azimuth());
    this.shownTurn = turn;
    const look = this.host.look();
    if (look !== this.look) { this.look = look; this.last = null; this.pics.forgetLooks(); }
    const st = this.pics.request(look === DEFAULT_THEME ? previewJob(info, turn) : lookJob(info, turn, look));
    const piece = `${info.type}|${look === DEFAULT_THEME ? info.mineId ?? '' : info.pieceId}`;
    if (st.k === 'ready') this.last = { piece, url: st.url };
    // While the next rotation is drawn, the last picture of the same piece stays (dimmed).
    const url = st.k === 'ready' ? st.url : st.k === 'loading' && this.last?.piece === piece ? this.last.url : null;
    const picCls = `tg-place-pic${url ? (st.k === 'ready' ? '' : ' stale') : ' fallback'}`;
    const pic = h('div', { class: picCls, attrs: { 'aria-hidden': 'true' } },
      url ? h('img', { class: 'tg-place-img', attrs: { src: url, alt: '', draggable: 'false' } }) : icon(info.icon));
    const txt = h('div', { class: 'tg-place-txt', attrs: { 'aria-hidden': 'true' } },
      h('span', { class: 'k', text: 'To place' }), h('b', { text: info.name }));
    const style = this.pos ? `transform: translate(${this.pos.x}px, ${this.pos.y}px)` : 'visibility: hidden';
    if (!ctx.phone) {
      return h('div', { class: 'tg-place desk tray', style, attrs: { role: 'img', 'aria-label': info.label } }, pic, txt);
    }
    return h('button', {
      class: `tg-place phone tray${this.big ? ' big' : ''}`, style,
      title: this.big ? 'Show smaller' : 'Show larger',
      attrs: { 'aria-label': info.label, 'aria-expanded': String(this.big) },
      onclick: () => { this.big = !this.big; ctx.redraw(); },
    }, pic, txt);
  }

  /**
   * Desktop: the dice of this turn's roll, the same size and in the same place as the piece. A tap
   * opens (or closes) the line that says what the roll did, which the small "Rolled" chip opens
   * otherwise (the chip itself is hidden while this panel shows the dice: game.css).
   */
  private diceView(ctx: Ctx, d: DiceInfo): HTMLElement {
    const style = this.pos ? `transform: translate(${this.pos.x}px, ${this.pos.y}px)` : 'visibility: hidden';
    const outcome = !!ctx.ui.rollOutcome;
    return h('button', {
      class: 'tg-place desk dice tray', style: `${style};--seat:${seatHex(ctx.room, d.roller)}`,
      title: outcome ? (ctx.ui.rollOpen ? 'Hide what the roll did' : 'Show what the roll did') : d.label,
      attrs: { 'aria-label': d.label, 'data-dice': d.dice.join(','), ...(outcome ? { 'aria-expanded': String(ctx.ui.rollOpen) } : {}) },
      onclick: () => { if (ctx.ui.rollOutcome) { ctx.ui.rollOpen = !ctx.ui.rollOpen; ctx.redraw(); } },
    },
    h('div', { class: `tg-place-pic tg-dicepic n${d.dice.length}`, attrs: { 'aria-hidden': 'true' } },
      h('div', { class: 'dice' }, d.dice.map(n => die(n))),
      h('b', { class: 'total num', text: String(d.total) })),
    h('div', { class: 'tg-place-txt', attrs: { 'aria-hidden': 'true' } },
      h('span', { class: 'k' }, h('span', { class: 'sw' }), d.who), h('b', { text: `Control Module ${d.total}` })));
  }

  /** After the interface is laid out: move the panel to its spot (reads every box first, then writes once). */
  place(hud: HTMLElement, phone: boolean): void {
    const el = hud.querySelector<HTMLElement>('.tg-place');
    if (!el) return;
    const hr = hud.getBoundingClientRect();
    const inset = phone ? 8 : 16;
    const area: Box = { left: hr.left + inset, top: hr.top + inset, right: hr.right - inset, bottom: hr.bottom - inset };
    // Every other panel, the Tip card included (it is placed first: tutor.ts placeTutorCard).
    const panels = panelBoxes(hud, el);
    // Kept clear of, where it can: the lit spaces. The Tip marks of tutorial mode (the spot the tip
    // points at) are kept clear like panels whenever there is room for that.
    const lit = litBoxes(this.targets, t => this.host.point(t));
    const marks = markBoxes(hud);
    const withMarks = [...panels, ...marks];
    const fits = (b: readonly Box[]): boolean => !!freeSpot(el.offsetWidth, el.offsetHeight, area, b);
    // No room at its size (a narrow window with the side panel and the Tip card open): smaller (first
    // still clear of the Tip mark, then over it if need be); with no room even then it stays hidden
    // (the turn bar names the piece; the dice are in the log).
    let blocks: Box[] | null = fits(withMarks) ? withMarks : null;
    if (!blocks && !phone) { el.classList.add('small'); blocks = fits(withMarks) ? withMarks : null; }
    if (!blocks) { el.classList.remove('small'); blocks = fits(panels) ? panels : null; }
    if (!blocks && !phone) { el.classList.add('small'); blocks = fits(panels) ? panels : null; }
    if (!blocks && !phone) { el.style.visibility = 'hidden'; this.pos = null; return; }
    const spot = placeSpot(el.offsetWidth, el.offsetHeight, area, blocks ?? panels, lit);
    this.pos = { x: Math.round(spot.x - hr.left), y: Math.round(spot.y - hr.top) };
    el.style.visibility = '';
    el.style.transform = `translate(${this.pos.x}px, ${this.pos.y}px)`;
  }

  /** Every table frame: when the camera has turned to a new direction (and stopped), draw the piece from there. */
  onFrame(): void {
    if (this.shownTurn === null) return;
    // The table has changed its look: the picture follows at once.
    if (this.host.look() !== this.look) { this.host.redraw(); return; }
    if (turnOf(this.host.azimuth()) === this.shownTurn) {
      if (this.turnTimer) { clearTimeout(this.turnTimer); this.turnTimer = null; }
      return;
    }
    if (this.turnTimer) clearTimeout(this.turnTimer);
    this.turnTimer = setTimeout(() => { this.turnTimer = null; this.host.redraw(); }, TURN_SETTLE_MS);
  }

  dispose(): void {
    if (this.turnTimer) clearTimeout(this.turnTimer);
    this.turnTimer = null;
    this.pics.dispose();
  }
}
