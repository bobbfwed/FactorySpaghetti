// The introduction overlay: a full-screen dialog in its own host (mount.ts), above the screens and
// the guide, so no redraw of the app touches it. The picture takes most of the screen; under it the
// caption; at the bottom Back, the position and a large Next; top right Close (Skip introduction at
// the start of a game). Each step plays its animation once when it appears; Next is always
// available and, during an animation, goes straight on to the next step; Back shows the previous
// step's finished picture; Play again repeats the step. With Autoplay on (a button at the bottom, off
// whenever the introduction opens) each finished step is followed by the next one (autoplay.ts).
//
// Board pictures are the guide's animated examples (figures/playMount.ts DomStage: the game's own
// TableScene, Animator, tray, Power Tokens and dice, drawn by the table's renderer), always in the
// introduction's own look (look.ts), whatever the game's;
// flat pictures are the game's own HTML pieces (flat.ts). Part of the introduction's chunk, loaded
// with import() by open.ts.

import '../guide/guide.css';
import './intro.css';
import { h } from '../dom';
import { icon } from '../icons';
import { isGuideOpen } from '../guide/open';
import { figureCache, releaseFigures } from '../guide/figures/mount';
import { DomStage, playMotion, suspendPlays } from '../guide/figures/playMount';
import type { Clock, Motion } from '../guide/figures/player';
import type { FigureCache } from '../guide/figures/jobs';
import type { PlayExample } from '../guide/figures/types';
import { buildIntro, type BuiltIntro, type BuiltStep } from './build';
import { introGroup } from './winning';
import type { IntroGroup } from './types';
import { INTRO } from './content';
import { INTRO_LOOK } from './look';
import { MaterialPictures, flatDuration, flatPicture } from './flat';
import { clampStep, navKey, navLabels } from './nav';
import { Autoplay, readingTime } from './autoplay';
import { PartRunner, boardParts } from './runner';
import { INTRO_SLOWDOWN, introTimeScale } from './speed';
import { markIntroSeen } from './introPref';
import { INTRO_STARTED_TEXT, nameList } from './gameStart';
import { confirmOpen } from '../confirmDialog';
import { claimIntroPop, owePop, setIntroAutoplaying, setIntroOpen, type IntroCloseHow, type IntroOptions } from './open';
import { onFeelChange } from '../game/feel';
import { pageVoice } from '../voice/voice';
import { VOICE_INDEX } from '../voice/clips';

const HISTORY_KEY = 'fsIntro';
/** A caption asked for that is not heard this long after (its clip is late or missing) is not waited for by the picture. */
const READING_LATE_MS = 2200;

const realClock: Clock = {
  now: () => performance.now(),
  frame: fn => requestAnimationFrame(fn),
  cancelFrame: x => cancelAnimationFrame(x as number),
  later: (fn, ms) => setTimeout(fn, ms),
  cancel: x => clearTimeout(x as ReturnType<typeof setTimeout>),
};

/** The 3D board of the scene on screen: its picture box, side panel, the guide's stage and the runner. */
interface BoardMount {
  readonly board: number;
  readonly wrap: HTMLElement;
  readonly pic: HTMLElement;
  /** A copy of the example whose aspect follows the picture box (the stage reads it when it draws). */
  readonly ex: { -readonly [K in keyof PlayExample]: PlayExample[K] };
  readonly stage: DomStage;
  readonly runner: PartRunner;
  /** Whether 3D can be drawn (null while the renderer and the models load). */
  ok: boolean | null;
}

export interface IntroDeps {
  readonly clock?: Clock;
  readonly motion?: Motion;
  readonly cache?: FigureCache | null;
  readonly intro?: BuiltIntro;
}

/** The stage's picture source where 3D is not drawn at all (the side panel still works). */
const NO_3D = { view: (): Promise<null> => Promise.resolve(null), hold: (): void => undefined, unhold: (): void => undefined } as unknown as FigureCache;

/** The built introduction of each version (the number of players: winning.ts introGroup), made once. */
const built = new Map<IntroGroup, BuiltIntro>();
function builtFor(group: IntroGroup): BuiltIntro {
  let b = built.get(group);
  if (!b) { b = buildIntro(INTRO, group); built.set(group, b); }
  return b;
}
let current: IntroView | null = null;

/** Open the overlay in `host`, or bring the open one to these options. */
export function showIntro(host: HTMLElement, opts: IntroOptions = {}, deps: IntroDeps = {}): IntroView {
  // A view still giving back its history entry (closed a moment ago) finishes first; a new one opens.
  if (current?.closingNow) current.finishNow();
  // Opened for another number of players (another game): a new overlay for that version.
  if (current && current.group !== introGroup(opts.players) && !deps.intro) { current.close(null); current.finishNow(); }
  if (current) { current.reopen(opts); return current; }
  current = new IntroView(host, opts, deps);
  return current;
}

/** Close it without counting it as finished or skipped. */
export function hideIntro(): void {
  current?.close(null);
}

/** For scripted checks and tests: the open overlay. */
/** The room changed: draw the open overlay's wait line again. */
export function refreshIntroView(): void {
  current?.refresh();
}

export function openIntroView(): IntroView | null {
  return current;
}

export class IntroView {
  readonly root: HTMLElement;
  private readonly intro: BuiltIntro;
  private readonly clock: Clock;
  private readonly motion: Motion;
  private readonly cache: FigureCache | null;
  private readonly mats: MaterialPictures;
  private opts: IntroOptions;
  private index = 0;
  private board: BoardMount | null = null;
  private flatTimer: unknown = null;
  /** The reading of the caption shown: when it was asked for, whether the voice took it, and when it was first heard. */
  private read: { asked: number; taken: boolean; heard: number | null } = { asked: 0, taken: false, heard: null };
  /** When the board step shown began to play. */
  private playedAt = 0;
  private readonly offLine: () => void;
  /** The step shown is still animating (Next skips it). */
  private moving = false;
  /** The step shown waits for its board (the renderer and the models load). */
  private boardLoading = false;
  private readonly auto: Autoplay;
  private readonly picHost: HTMLElement;
  private readonly loading: HTMLElement;
  private readonly nopic: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly captionEl: HTMLElement;
  /** At a game start: whom the game waits for, the host's Start without waiting, or that the game has started. */
  private readonly gameNote: HTMLElement;
  private readonly liveEl: HTMLElement;
  private readonly posEl: HTMLElement;
  private readonly barEl: HTMLElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly againBtn: HTMLButtonElement;
  private readonly voiceBtn: HTMLButtonElement;
  private readonly autoBtn: HTMLButtonElement;
  private readonly offFeel: () => void;
  private readonly opener: HTMLElement | null;
  private pushed = false;
  private closing: IntroCloseHow | null | undefined = undefined;
  private closed = false;
  private resizeObs: ResizeObserver | null = null;
  /** The picture box changed size while a step played. */
  private refit = false;
  private readonly onKeyBound = (e: KeyboardEvent): void => this.onKey(e);
  private readonly onPopBound = (e: Event): void => this.onPop(e);
  private readonly onResizeBound = (): void => this.onResize();
  private readonly onVisibleBound = (): void => this.auto.look();

  constructor(private readonly host: HTMLElement, opts: IntroOptions, deps: IntroDeps) {
    this.opts = opts;
    this.intro = deps.intro ?? builtFor(introGroup(opts.players));
    this.clock = deps.clock ?? realClock;
    this.motion = deps.motion ?? playMotion();
    this.cache = deps.cache === undefined ? figureCache() : deps.cache;
    this.mats = new MaterialPictures(this.cache);
    this.auto = new Autoplay({
      clock: this.clock,
      moving: (): boolean => this.moving || this.boardLoading,
      reading: (): boolean => pageVoice().expects(this.intro.steps[this.index]!.lineId),
      held: (): boolean => (typeof document !== 'undefined' && document.hidden === true) || confirmOpen(),
      next: (): void => this.autoNext(),
    });
    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    this.opener = active && typeof active.focus === 'function' ? active : null;

    this.titleEl = h('div', { class: 'in-title' });
    this.closeBtn = h('button', { class: 'btn btn-quiet in-close', attrs: { 'data-intro': 'close' }, onclick: () => this.close('skipped') });
    this.picHost = h('div', { class: 'in-pichost' });
    this.loading = h('div', { class: 'tg-loading in-loading', hidden: true }, h('span', { class: 'spinner' }), 'Loading the pieces…');
    this.nopic = h('div', { class: 'in-nopic', hidden: true, text: 'The 3D pictures cannot be drawn on this device. The words still tell the whole story.' });
    // In the header, beside Close: it never covers the picture.
    this.againBtn = h('button', { class: 'btn btn-quiet in-again', title: 'Play again', attrs: { 'data-intro': 'again', 'aria-label': 'Play this step again' }, onclick: () => this.again() }, icon('replay'), h('span', { class: 'in-againtext', text: 'Play again' }));
    // The captions are read aloud (ui/voice); this speaker switches the reading on and off.
    this.voiceBtn = h('button', { class: 'btn btn-quiet in-voice', attrs: { 'data-intro': 'voice' }, onclick: () => this.toggleVoice() });
    this.captionEl = h('p', { class: 'in-caption', attrs: { id: 'in-caption' } });
    this.gameNote = h('div', { class: 'in-gamenote', hidden: true, attrs: { role: 'status', 'data-intro-note': '1' } });
    this.liveEl = h('div', { class: 'g-sr', attrs: { 'aria-live': 'polite' } });
    this.backBtn = h('button', { class: 'btn btn-dark in-back', attrs: { 'data-intro': 'back', 'aria-label': 'Previous step' }, onclick: () => this.back() }, 'Back');
    this.nextBtn = h('button', { class: 'btn btn-gold in-next', attrs: { 'data-intro': 'next' }, onclick: () => this.next() });
    this.autoBtn = h('button', { class: 'btn btn-dark in-auto', attrs: { 'data-intro': 'autoplay', 'aria-label': 'Autoplay: go on to the next page by itself' }, onclick: () => this.setAutoplay(!this.auto.on) });
    this.posEl = h('span', { class: 'in-pos' });
    this.barEl = h('span', { class: 'in-barfill' });

    this.root = h('div', { class: 'intro', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Introduction', 'aria-describedby': 'in-caption' } },
      h('header', { class: 'in-head' }, h('span', { class: 'in-mark' }, icon('play')), this.titleEl, this.voiceBtn, this.againBtn, this.closeBtn),
      h('div', { class: 'in-stage' }, this.picHost, this.loading, this.nopic),
      this.captionEl,
      this.gameNote,
      this.liveEl,
      h('footer', { class: 'in-foot' },
        h('div', { class: 'in-where' }, h('span', { class: 'in-progress', attrs: { 'aria-hidden': 'true' } }, this.barEl), this.posEl),
        this.backBtn,
        this.autoBtn,
        this.nextBtn));
    host.append(this.root);
    this.offFeel = onFeelChange(() => this.syncVoice());
    this.offLine = pageVoice().onLine(e => {
      if (e.id !== this.intro.steps[this.index]!.lineId) return;
      if (e.state === 'start') this.read.heard = this.clock.now(); else this.auto.look();
    });
    this.syncVoice();
    this.syncAutoplay();
    pageVoice().warmIntro(this.intro.steps.map(st => st.lineId), clampStep(opts.step, this.intro.steps.length));
    if (typeof document !== 'undefined') {
      document.documentElement?.classList?.add('intro-open');
      document.addEventListener('visibilitychange', this.onVisibleBound);
    }
    setIntroOpen(true);
    suspendPlays(true);
    // However long the player reads a page: the boards stay ready.
    this.cache?.hold();
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onKeyBound, true);
      window.addEventListener('popstate', this.onPopBound);
      if (typeof ResizeObserver === 'function') {
        this.resizeObs = new ResizeObserver(this.onResizeBound);
        this.resizeObs.observe(this.picHost);
      } else window.addEventListener('resize', this.onResizeBound);
      this.pushHistory();
    }
    this.show(clampStep(opts.step, this.intro.steps.length), true);
    this.refresh();
    this.nextBtn.focus?.({ preventScroll: true });
  }

  // ── What the controls do ──

  get step(): number { return this.index; }
  /** The version shown (the number of players of its game). */
  get group(): IntroGroup { return this.intro.group; }
  get count(): number { return this.intro.steps.length; }
  /** The step shown is still animating. */
  get animating(): boolean { return this.moving; }
  /** The introduction goes on by itself. */
  get autoplay(): boolean { return this.auto.on; }

  /** Autoplay on or off (never remembered: off whenever the introduction opens). */
  setAutoplay(on: boolean): void {
    if (this.closed) return;
    this.auto.set(on);
    this.syncAutoplay();
  }

  /** Autoplay goes on: to the next step, or on the last one off (it never closes the introduction). */
  private autoNext(): void {
    if (this.closed) return;
    if (this.index >= this.count - 1) this.setAutoplay(false);
    else this.show(this.index + 1, true);
  }

  /** The introduction closes: no timer is left, and the screen may go to sleep again. */
  private stopAutoplay(): void {
    this.auto.stop();
    setIntroAutoplaying(false);
  }

  private syncAutoplay(): void {
    const on = this.auto.on;
    this.autoBtn.replaceChildren(icon(on ? 'pause' : 'play'), h('span', { class: 'in-autotext', text: 'Autoplay' }));
    this.autoBtn.classList.toggle('on', on);
    this.autoBtn.title = `Autoplay: ${on ? 'on' : 'off'}`;
    this.autoBtn.setAttribute('aria-pressed', String(on));
    setIntroAutoplaying(on);
  }

  next(): void {
    if (this.closed) return;
    if (this.index >= this.count - 1) {
      // Pressed during the last step's animation it finishes the introduction all the same.
      this.close('finished');
      return;
    }
    this.show(this.index + 1, true);
  }

  back(): void {
    if (this.closed || this.index <= 0) return;
    this.show(this.index - 1, false);
  }

  again(): void {
    if (this.closed) return;
    this.show(this.index, true);
  }

  /** At a game start, while the game still waits for this player: Skip introduction and Start playing. */
  private waitingStart(): boolean {
    return !!this.opts.atGameStart && !(this.opts.status?.().started ?? false);
  }

  /** Draw the game-start line from the room's wait (opened at a game start only). */
  refresh(): void {
    if (this.closed) return;
    const st = this.opts.atGameStart ? this.opts.status?.() : undefined;
    let key = '';
    if (st?.started) key = 'started';
    else if (st?.canStartNow) key = `host:${st.waitingFor.join('|')}`;
    if (this.gameNote.dataset.key !== key) {
      this.gameNote.dataset.key = key;
      this.gameNote.hidden = key === '';
      if (st?.started) this.gameNote.replaceChildren(h('span', { class: 'tx', text: INTRO_STARTED_TEXT }));
      else if (st?.canStartNow) {
        this.gameNote.replaceChildren(
          h('span', { class: 'tx', text: st.waitingFor.length ? `Still watching: ${nameList(st.waitingFor)}.` : 'Everyone else is ready.' }),
          h('button', { class: 'btn btn-dark in-startnow', attrs: { 'data-intro-startnow': 'overlay' }, onclick: () => this.opts.onStartNow?.() }, 'Start without waiting'));
      } else this.gameNote.replaceChildren();
    }
    this.root.classList.toggle('has-note', key !== '');
    this.label();
  }

  /** Opened again while open (another button): keep the place, take the new options. */
  reopen(opts: IntroOptions): void {
    this.opts = { ...this.opts, ...opts };
    if (opts.step !== undefined) this.show(clampStep(opts.step, this.count), true);
    this.refresh();
  }

  /**
   * Close. 'finished' / 'skipped' count as seen and are reported to whoever opened it; null closes
   * it quietly (the screen it belongs to went away).
   */
  close(how: IntroCloseHow | null): void {
    if (this.closed || this.closing !== undefined) return;
    this.closing = how;
    this.stopAutoplay();
    // Our history entry goes first, so the phone's Back button stays in step; the popstate finishes.
    if (this.pushed) {
      this.pushed = false;
      try {
        owePop();
        window.history.back();
        this.clock.later(() => this.finishClose(), 400);
        return;
      } catch { /* fall through */ }
    }
    this.finishClose();
  }

  /** Closed, and waiting for its history entry to be given back. */
  get closingNow(): boolean {
    return this.closing !== undefined && !this.closed;
  }

  /** Finish closing now (the popstate it waits for is claimed later, whenever it comes). */
  finishNow(): void {
    this.finishClose();
  }

  private finishClose(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopAutoplay();
    const how = this.closing ?? null;
    // The caption being read stops with the overlay.
    this.offFeel();
    this.offLine();
    pageVoice().stopIntro();
    this.stopPicture();
    this.disposeBoard();
    this.root.remove();
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.onKeyBound, true);
      window.removeEventListener('popstate', this.onPopBound);
      window.removeEventListener('resize', this.onResizeBound);
    }
    this.resizeObs?.disconnect();
    if (typeof document !== 'undefined') {
      document.documentElement?.classList?.remove('intro-open');
      document.removeEventListener('visibilitychange', this.onVisibleBound);
    }
    if (current === this) current = null;
    suspendPlays(false);
    this.cache?.unhold();
    // The guide shares the renderer: give the WebGL context back only when nothing else uses it.
    if (!isGuideOpen()) releaseFigures();
    setIntroOpen(false);
    if (how) {
      markIntroSeen();
      try { this.opts.onClose?.(how); } catch { /* the caller's problem, not the overlay's */ }
    }
    if (this.opener?.isConnected) this.opener.focus({ preventScroll: true });
  }

  private onKey(e: KeyboardEvent): void {
    // A question over the overlay (Start without waiting?) takes its own keys.
    if (this.closed || confirmOpen()) return;
    // The game, the guide and the menu underneath must not react while the introduction covers them.
    e.stopPropagation();
    const what = navKey(e.key);
    if (!what) return;
    // Space and Enter on a focused button press that button (Back, Play again, Close).
    const onButton = (e.key === ' ' || e.key === 'Enter') && !!(e.target as Element | null)?.closest?.('button');
    if (onButton) return;
    e.preventDefault();
    if (what === 'next') this.next();
    else if (what === 'back') this.back();
    else this.close('skipped');
  }

  private onPop(e: Event): void {
    if (this.closed) return;
    // The answer to our own history.back() (or an earlier overlay's, arriving late): not a Back press.
    if (claimIntroPop(e)) { if (this.closing !== undefined) this.finishClose(); return; }
    if (this.closing !== undefined) { this.finishClose(); return; }
    // The phone's Back button: our entry is gone already.
    this.pushed = false;
    this.closing = 'skipped';
    this.finishClose();
  }

  private pushHistory(): void {
    try {
      if (typeof window.history?.pushState !== 'function') return;
      const prev = (window.history.state as Record<string, unknown> | null) ?? {};
      window.history.pushState({ ...prev, [HISTORY_KEY]: 1 }, '');
      this.pushed = true;
    } catch { /* sandboxed frame: no history entry */ }
  }

  private onResize(): void {
    const b = this.board;
    if (!b || this.closed) return;
    // While a step plays its picture keeps its shape; it is fitted again when the step comes to rest.
    if (this.moving) { this.refit = true; return; }
    if (!this.fit(b)) return;
    // A new shape: the step's picture is drawn again at rest (its animation would jump).
    if (b.ok) {
      const pic = this.intro.steps[this.index]!.picture;
      if (pic.kind === 'board' && pic.board === b.board) { this.moving = false; this.syncAgain(); b.runner.rest(pic.last); }
    }
  }

  // ── Showing a step ──

  private label(): void {
    const step = this.intro.steps[this.index]!;
    const l = navLabels(this.index, this.count, this.waitingStart());
    this.titleEl.textContent = step.sceneTitle;
    this.captionEl.textContent = step.caption;
    this.liveEl.textContent = `Step ${l.position}. ${step.caption}`;
    this.nextBtn.textContent = l.next;
    this.nextBtn.setAttribute('aria-label', l.nextAria);
    this.backBtn.disabled = l.backDisabled;
    // "Skip introduction" at a game start: on a narrow phone only "Skip", so the title keeps its room
    // (intro.css .in-closemore; the button's name stays "Skip the introduction").
    const more = ' introduction';
    if (l.close.endsWith(more)) this.closeBtn.replaceChildren(l.close.slice(0, -more.length), h('span', { class: 'in-closemore', text: more }));
    else this.closeBtn.textContent = l.close;
    this.closeBtn.setAttribute('aria-label', this.waitingStart() ? 'Skip the introduction' : 'Close the introduction');
    this.posEl.textContent = l.position;
    this.barEl.style.width = `${(l.progress * 100).toFixed(1)}%`;
    this.picHost.setAttribute('role', 'img');
    this.picHost.setAttribute('aria-label', step.alt);
  }

  private show(i: number, play: boolean): void {
    this.stopPicture();
    this.index = i;
    const step = this.intro.steps[i]!;
    // First: this page's count starts, and a step Autoplay was about to take is canceled.
    this.auto.page(readingTime(step.caption, VOICE_INDEX.clips[step.lineId]?.ms));
    this.label();
    this.readCaption();
    if (step.picture.kind === 'flat') this.showFlat(step, play);
    else this.showBoard(step, play);
  }

  /**
   * Read the caption of the step shown (ui/voice): the caption being read stops at once (the player
   * moved on) and this one starts, unless a notification is being spoken (it waits for its end).
   * Only Autoplay waits for the reading; Next never does.
   */
  private readCaption(): void {
    const v = pageVoice();
    v.stopIntro();
    // Set first: a clip that is ready starts (and is heard) inside say().
    this.read = { asked: this.clock.now(), taken: false, heard: null };
    this.read.taken = v.say(this.intro.steps[this.index]!.lineId);
  }

  /**
   * How long the caption shown has been read (ms), for the parts of a picture that wait for their
   * words; null while its reading is about to start. Without the voice (off, or its clip late) the
   * time since the picture began: the same pace.
   */
  private readingMs(): number | null {
    const now = this.clock.now();
    if (this.read.heard !== null) return now - this.read.heard;
    if (this.read.taken && now - this.read.asked < READING_LATE_MS) return null;
    return now - Math.max(this.read.asked, this.playedAt);
  }

  /** Read aloud on or off (the speaker in the header): the "The introduction" switch of Voice. */
  private toggleVoice(): void {
    const v = pageVoice();
    const on = !v.allowed('intro');
    v.setKind('intro', on);
    if (on) this.readCaption();
    this.syncVoice();
  }

  private syncVoice(): void {
    const on = pageVoice().allowed('intro');
    const label = `Read the introduction aloud: ${on ? 'on' : 'off'}`;
    this.voiceBtn.replaceChildren(icon(on ? 'speaker' : 'speakerOff'));
    this.voiceBtn.title = label;
    this.voiceBtn.setAttribute('aria-label', label);
    this.voiceBtn.setAttribute('aria-pressed', String(on));
  }

  private stopPicture(): void {
    this.board?.runner.stop();
    if (this.flatTimer !== null) { this.clock.cancel(this.flatTimer); this.flatTimer = null; }
    this.moving = false;
    this.boardLoading = false;
  }

  /** The step's animation has come to rest. */
  private settled(): void {
    this.moving = false;
    this.syncAgain();
    this.auto.look();
  }

  private syncAgain(): void {
    const canMove = this.motion !== 'stills' && !(this.board && this.board.ok === false && this.intro.steps[this.index]!.picture.kind === 'board');
    this.againBtn.hidden = !canMove || this.moving;
    this.root.classList.toggle('is-moving', this.moving);
  }

  private showFlat(step: BuiltStep, play: boolean): void {
    if (step.picture.kind !== 'flat') return;
    this.disposeBoard();
    this.loading.hidden = true;
    this.nopic.hidden = true;
    const still = !play || this.motion === 'stills';
    // The flat pictures' CSS delays and durations are scaled by --k: the introduction's time scale.
    const k = this.motion === 'stills' ? INTRO_SLOWDOWN : introTimeScale(this.motion);
    const el = flatPicture(step.picture.flat, this.mats, still, k, this.intro.group, step.picture.rowsAt);
    this.picHost.replaceChildren(el);
    if (!still) {
      this.moving = true;
      this.flatTimer = this.clock.later(() => { this.flatTimer = null; el.classList.add('is-still'); this.settled(); }, flatDuration(el, k));
    }
    this.syncAgain();
  }

  private showBoard(step: BuiltStep, play: boolean): void {
    const pic = step.picture;
    if (pic.kind !== 'board') return;
    const b = this.mountBoard(pic.board);
    const run = (): void => {
      if (this.closed || this.board !== b || this.index !== step.index) return;
      this.boardLoading = false;
      this.loading.hidden = true;
      this.nopic.hidden = b.ok !== false;
      this.root.classList.toggle('is-nopic', b.ok === false);
      this.refit = false;
      // The side panel takes its shape for this step first (the tray only in steps that move a module).
      b.stage.panelFor(pic.first);
      this.fit(b);
      if (play && b.ok && this.motion !== 'stills') {
        this.moving = true;
        this.playedAt = this.clock.now();
        b.runner.play(pic.first, pic.last, () => {
          this.settled();
          if (this.refit) { this.refit = false; if (this.fit(b)) b.runner.rest(pic.last); }
        });
      } else {
        // Without 3D the stage still updates the side panel (tray, Power Tokens, dice).
        b.runner.rest(pic.last);
      }
      this.syncAgain();
    };
    // Not there yet, or gone meanwhile (the graphics context was lost): the step waits for its board, or the start of its move would be missed.
    if (b.ok === null || (b.ok && !b.stage.live)) {
      this.boardLoading = true;
      this.loading.hidden = false;
      this.nopic.hidden = true;
      this.syncAgain();
      void b.stage.prepare().then(ok => { b.ok = ok; this.fit(b); run(); }, () => { b.ok = false; run(); });
    } else run();
  }

  private mountBoard(n: number): BoardMount {
    if (this.board?.board === n) return this.board;
    this.disposeBoard();
    const { example, timeline } = this.intro.boards[n]!;
    const ex = { ...example, aspect: 16 / 9 };
    const pic = h('div', { class: 'g-pic g-scene g-playpic in-pic' });
    const side = h('div', { class: 'g-pside in-side', attrs: { 'aria-hidden': 'true' } });
    const { closeUp } = this.intro.boards[n]!;
    const wrap = h('div', { class: `in-board${ex.side ? ' has-side' : ''}` }, pic, side,
      closeUp ? h('div', { class: 'in-closeup', attrs: { 'aria-hidden': 'true' } }, this.mats.piece(closeUp.model, 'in-near', h('span')), h('span', { text: closeUp.name })) : null);
    this.picHost.replaceChildren(wrap);
    // A board wider than high is turned on a picture taller than wide (a phone held upright).
    const portrait = pic.clientWidth > 0 && pic.clientWidth < pic.clientHeight * 0.9;
    const turn = this.intro.boards[n]!.portraitTurn;
    if (portrait && turn !== undefined) ex.turn = turn;
    const stage = new DomStage(ex, timeline, pic, ex.side ? side : null, this.cache ?? NO_3D, INTRO_LOOK);
    // The stage draws every move, flight and lit part at the runner's scale: the introduction's (speed.ts).
    const runner = new PartRunner({ stage, clock: this.clock, motion: this.motion, slowdown: INTRO_SLOWDOWN, reading: (): number | null => this.readingMs(), ...boardParts(this.intro.boards[n]!) });
    const mount: BoardMount = { board: n, wrap, pic, ex, stage, runner, ok: this.cache ? null : false };
    this.board = mount;
    this.resizeObs?.observe(pic);
    this.fit(mount);
    return mount;
  }

  /** Match the example's shape to the picture box. True when it changed. */
  private fit(b: BoardMount): boolean {
    const w = b.pic.clientWidth, hgt = b.pic.clientHeight;
    if (!(w > 0 && hgt > 0)) return false;
    const aspect = w / hgt;
    if (Math.abs(aspect - (b.ex.aspect ?? 0)) < 0.005) return false;
    b.ex.aspect = aspect;
    return true;
  }

  private disposeBoard(): void {
    const b = this.board;
    if (!b) return;
    b.runner.stop();
    this.resizeObs?.unobserve(b.pic);
    b.stage.dispose();
    b.wrap.remove();
    this.board = null;
  }
}
