// Mock-up (development only): the start menu over a live bot game on the real 3D table, with Mine 1
// fixed at one point of the screen. Three candidate looks, switched without reloading the game.
// Run: npm run dev, then open /dev/menuBackdrop.html?look=a|b|c.
// URL parameters: look=a|b|c (default a), seed=N (the game behind the menu), zoom=F (multiplies the
// size of a board space on screen), bot=hard|medium|easy (default hard), shots=1 (no look switch),
// demo=1 (start the "Play solo vs bots" transition at once).
// Keys 1, 2, 3 switch looks. No sound: nothing here imports the game's sound.
// Sets window.__mb (numbers for the report and for the screenshot script).

import '../src/app/style.css';
import '../src/ui/app.css';
import '../src/ui/tutorSwitch.css';
import './menuBackdrop.css';
import { createTable, planTransition, type PlayerColor, type Target, type ViewInsets } from '../src/table';
import { isTableStep } from '../src/table/transition';
import { ACROSS_FLATS } from '../src/table/layout';
import { beforeSetup, planSetup } from '../src/table/setup';
import { createGame } from '../src/engine/rules/setup';
import type { GameState } from '../src/engine/state';
import { moveEvents } from '../src/session/events';
import { oldSavesText } from '../src/session/save';
import { chooseAction as hardBot } from '../src/bots/greedyBot';
import { easyBot, mediumBot } from '../src/bots/levelBots';
import type { BotFn } from '../src/bots/botInterface';
import { h } from '../src/ui/dom';
import { icon, mark } from '../src/ui/icons';
import { versionTag } from '../src/ui/version';
import { tutorSwitch } from '../src/ui/tutorSwitch';
import { toWinWords } from '../src/ui/guide/content/facts';
import { createBackdropGame, playToMidGame, type BackdropMark } from './menuBackdropGame';

declare const __APP_VERSION__: string;

type Look = 'a' | 'b' | 'c';

interface MbStats {
  look: Look;
  seed: number;
  bot: string;
  /** Page start (navigation) to the first drawn frame of the board (ms). */
  loadToBoardMs: number | null;
  /** Models loaded and the table made (ms after navigation). */
  tableReadyMs: number | null;
  /** Bot play from the new game to mid-game, without animation (ms). */
  toMidMs: number;
  midRound: number;
  midBelts: number;
  midMines: number;
  /** Bots' think time per move (ms), from mid-game on. */
  think: { n: number; mean: number; max: number };
  moves: number;
  animatedMoves: number;
  /** Frames drawn while transitions played, and the time they spanned (for a frame rate). */
  animFrames: number;
  animMs: number;
  lastFrameMs: number;
  resets: number;
  demo: 'off' | 'clearing' | 'gliding' | 'setup' | 'done';
}

declare global {
  interface Window { __mb?: MbStats & { setLook(l: Look): void; openMore(open: boolean): void; skipToEnd(): void; mine(): { x: number; y: number } | null; target(): { x: number; y: number } } }
}

const params = new URLSearchParams(location.search);
const SEED = Number(params.get('seed') ?? 2) || 2;
const ZOOM = Number(params.get('zoom') ?? 1) > 0 ? Number(params.get('zoom') ?? 1) : 1;
const BOTS: Record<string, BotFn> = { hard: hardBot, medium: mediumBot, easy: easyBot };
const BOT_NAME = params.get('bot') && BOTS[params.get('bot')!] ? params.get('bot')! : 'hard';
const SHOTS = params.get('shots') === '1';
const COLORS: readonly PlayerColor[] = ['blue', 'red', 'orange', 'green'];
const MINE: Target = { kind: 'piece', pieceId: 'mine-1' };
/** Wait after a move's animation before the next move (ms). */
const REST_MS = 1200;
/** From the start of a canvas fade to the moment it is fully faded (ms; menuBackdrop.css). */
const FADE_MS = 650;
/** At least this wide: the desktop form of each look. */
const WIDE_PX = 900;
const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.1.13';

let shownOnce = false;
let look: Look = (['a', 'b', 'c'] as const).find(l => l === params.get('look')) ?? 'a';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('table');
const app = $('app');
const chip = $('mb-chip');
const backBtn = $<HTMLButtonElement>('mb-back');

const stats: MbStats = {
  look, seed: SEED, bot: BOT_NAME, loadToBoardMs: null, tableReadyMs: null, toMidMs: 0, midRound: 0, midBelts: 0, midMines: 0,
  think: { n: 0, mean: 0, max: 0 }, moves: 0, animatedMoves: 0, animFrames: 0, animMs: 0, lastFrameMs: 0, resets: 0, demo: 'off',
};

// ── The menu, built from the real class names (menuView.ts) ─────────────────────────────────────

const wide = (): boolean => innerWidth >= WIDE_PX;

function title(opts: { logo: boolean; tagline: boolean }): HTMLElement {
  return h('div', { class: 'title' },
    opts.logo ? mark('mark') : null,
    h('h1', null, 'Factory', h('br'), h('span', { text: 'Spaghetti' })),
    versionTag(VERSION),
    opts.tagline ? h('p', { text: `Build the factory. Untangle the belts. First to ${toWinWords()}.` }) : null);
}

function nameField(compact = false): HTMLElement {
  const input = h('input', {
    class: 'name-input', type: 'text', value: 'Bobb', placeholder: 'Your name',
    attrs: { maxlength: '20', autocomplete: 'nickname', 'aria-label': 'Your name', enterkeyhint: 'done', spellcheck: 'false' },
  });
  if (compact) {
    return h('label', { class: 'field c-name' },
      h('span', { class: 'input' }, h('span', { class: 'label', text: 'Your name' }), input, h('span', { class: 'edit', text: 'tap to edit' })));
  }
  return h('label', { class: 'field' },
    h('span', { class: 'label', text: 'Your name' }),
    h('span', { class: 'input' }, input, h('span', { class: 'edit', text: 'tap to edit' })));
}

const hostBtn = (): HTMLElement => h('button', { class: 'btn btn-gold big' }, icon('crown'), 'Host a game', h('span', { class: 'sub', text: 'get a room code' }));

function joinRow(): HTMLElement {
  const boxes = [0, 1, 2, 3, 4].map(() => h('span', { class: 'box' }));
  const codeInput = h('input', {
    class: 'code-input', type: 'text', value: '',
    attrs: { 'aria-label': 'Room code (5 letters)', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', inputmode: 'text', enterkeyhint: 'go' },
    oninput: () => { boxes.forEach((b, i) => { b.textContent = codeInput.value.toUpperCase()[i] ?? ''; }); },
  });
  return h('div', { class: 'join' }, h('label', { class: 'code' }, boxes, codeInput), h('button', { class: 'btn btn-dark join-btn' }, 'Join a game'));
}

const soloBtn = (): HTMLElement => h('button', { class: 'btn btn-dark big', attrs: { 'data-solo': '1' }, onclick: () => { void startDemo(); } },
  icon('bot'), 'Play solo vs bots', h('span', { class: 'sub', text: 'no network' }));
const introBtn = (): HTMLElement => h('button', { class: 'btn btn-dark big intro-btn' }, icon('play'), 'Introduction for new players', h('span', { class: 'sub', text: 'the basics' }));
const guideBtn = (): HTMLElement => h('button', { class: 'btn btn-dark big guide-btn' }, icon('book'), 'Game guide', h('span', { class: 'sub', text: 'how to play' }));

function savesBox(): HTMLElement {
  return h('div', { class: 'saves' },
    h('div', { class: 'label', text: 'Finished game' }),
    h('div', { class: 'save tray finished' },
      h('div', { class: 'info' },
        h('div', { class: 't' }, 'Room RWTCC · finished'),
        h('div', { class: 'muted names', text: 'Josh, Bobb, Bhow · saved 29 Nov' })),
      h('button', { class: 'btn btn-dark' }, 'Watch replay'),
      h('button', { class: 'btn btn-quiet icon-only', title: 'Delete the finished game of room RWTCC', attrs: { 'aria-label': 'Delete the finished game of room RWTCC' } }, icon('trash'))));
}

const oldNote = (): HTMLElement => h('p', { class: 'old-saves-note', text: oldSavesText() });
const loadBtn = (): HTMLElement => h('button', { class: 'btn btn-quiet big load-btn' }, icon('file'), 'Load a save (link or file)');
const replayBtn = (): HTMLElement => h('button', { class: 'btn btn-quiet big load-btn' }, icon('replay'), 'Watch a replay');
const foot = (): HTMLElement => h('div', { class: 'foot' }, h('div', { class: 'ver' }, h('a', { text: 'Network check', attrs: { href: '../net-check.html' } })));

/** Today's menu, whole: `parts` leaves out the title (look B on a phone shows it over the board). */
function fullMenu(withTitle: boolean): HTMLElement {
  return h('main', { class: 'screen menu' },
    withTitle ? title({ logo: true, tagline: true }) : null,
    nameField(),
    h('div', { class: 'stack' },
      hostBtn(), joinRow(), soloBtn(), introBtn(), guideBtn(), tutorSwitch('menu'), savesBox(), oldNote(), loadBtn(), replayBtn()),
    foot());
}

/** Look C: the slim menu round the Mine, with "More" in a sheet (phone) or a small panel (desktop). */
function lookC(): HTMLElement {
  const more = h('div', { class: 'c-more', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'More' } },
    h('div', { class: 'c-more-head' }, h('b', { text: 'More' }),
      h('button', { class: 'x', title: 'Close', attrs: { 'aria-label': 'Close' }, onclick: () => openMore(false) }, icon('cross'))),
    h('div', { class: 'stack' }, tutorSwitch('menu'), savesBox(), oldNote(), loadBtn(), replayBtn()));
  const veil = h('div', { class: 'c-veil', onclick: (e) => { if (e.target === veil) openMore(false); } }, more);
  return h('div', { class: 'c-wrap' },
    h('header', { class: 'c-top menu mb-head' }, title({ logo: false, tagline: true })),
    h('section', { class: 'c-bottom' },
      nameField(true),
      h('div', { class: 'stack' },
        hostBtn(), joinRow(), soloBtn(),
        h('div', { class: 'c-row' },
          h('button', { class: 'btn btn-quiet' }, 'Introduction'),
          h('button', { class: 'btn btn-quiet' }, 'Game guide'),
          h('button', { class: 'btn btn-quiet', attrs: { 'aria-haspopup': 'dialog', 'data-more': '1' }, onclick: () => openMore(true) }, 'More')))),
    veil);
}

function openMore(open: boolean): void {
  document.body.classList.toggle('more-open', open);
}

let builtKey = '';
function build(): void {
  const key = `${look}:${wide() ? 'w' : 'n'}`;
  if (key === builtKey) return;
  builtKey = key;
  document.body.classList.remove('look-a', 'look-b', 'look-c', 'more-open');
  document.body.classList.add(`look-${look}`);
  if (look === 'a') app.replaceChildren(fullMenu(true));
  else if (look === 'b') {
    if (wide()) app.replaceChildren(h('aside', { class: 'b-card' }, fullMenu(true)));
    else {
      app.replaceChildren(
        h('header', { class: 'b-top menu mb-head' }, title({ logo: false, tagline: false })),
        h('div', { class: 'b-sheet' }, fullMenu(false)));
    }
  } else app.replaceChildren(lookC());
  window.scrollTo(0, 0);
  layoutC();
}

/** Look C: the band round the Mine, and the blocks above and below it (CSS variables). */
function layoutC(): void {
  if (look !== 'c') return;
  const H = innerHeight;
  const mineY = targetPoint().y;
  const band = wide() ? 240 : 200;
  const top = app.querySelector<HTMLElement>('.c-top');
  const bottom = app.querySelector<HTMLElement>('.c-bottom');
  if (!top || !bottom) return;
  // Short screens: a more compact block below the band (buttons stay at least 44 px).
  document.body.classList.toggle('c-short', H < 760);
  let bandTop = mineY - band / 2;
  let bandBot = mineY + band / 2;
  const padBottom = 16;
  const hb = bottom.offsetHeight;
  if (bandBot + hb + padBottom > H) bandBot = Math.max(mineY + 40, H - padBottom - hb);
  const ht = top.offsetHeight;
  // The title's lower edge at least 24 px above the Mine (whose top is about 30 px above its centre).
  bandTop = Math.min(bandTop, mineY - 54);
  if (bandTop - ht < 8) bandTop = Math.min(mineY - 54, ht + 8);
  const root = document.documentElement.style;
  root.setProperty('--band-top', `${Math.round(bandTop)}px`);
  root.setProperty('--band-bot', `${Math.round(bandBot)}px`);
}

// ── The look switch ─────────────────────────────────────────────────────────────────────────────

const LOOK_NAMES: Record<Look, string> = { a: 'Glass column', b: 'Board on top', c: 'Mine in the middle' };
function paintChip(): void {
  chip.replaceChildren(...(['a', 'b', 'c'] as const).map((l, i) => h('button', {
    class: `mb-chip-btn${l === look ? ' on' : ''}`, title: `${i + 1}: ${LOOK_NAMES[l]}`,
    attrs: { 'aria-pressed': String(l === look) }, onclick: () => setLook(l),
  }, l.toUpperCase())));
}
function setLook(l: Look): void {
  if (l === look && builtKey) return;
  look = l;
  stats.look = l;
  const u = new URL(location.href);
  u.searchParams.set('look', l);
  history.replaceState(null, '', u);
  build();
  paintChip();
  placeMine();
}
if (SHOTS) chip.hidden = true;
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (e.key === '1') setLook('a');
  else if (e.key === '2') setLook('b');
  else if (e.key === '3') setLook('c');
  else if (e.key === 'Escape') openMore(false);
});

build();
paintChip();

// ── The table, Mine 1 held at one point of the screen ──────────────────────────────────────────

const table = await createTable(canvas, { modelsBase: '../models' });
stats.tableReadyMs = Math.round(performance.now());
table.setPlayerColors(COLORS);

/** Where Mine 1 stands on the screen in the current look (CSS px from the top left of the canvas). */
function targetPoint(): { x: number; y: number } {
  const W = innerWidth, H = innerHeight;
  if (look === 'b') {
    if (wide()) {
      const cardRight = 0.05 * W + 420;
      return { x: (cardRight + W) / 2, y: H / 2 };
    }
    return { x: W / 2, y: Math.max(0.4 * H, 260) / 2 };
  }
  if (look === 'c') return { x: W / 2, y: (wide() ? 0.46 : 0.44) * H };
  return { x: W / 2, y: H / 2 };
}

/** One board space across its flats, in CSS px. */
const tilePx = (): number => {
  // Look A on a desktop: the Mine sits behind the slab, and at 64 px a mid-game board (about 8
  // spaces across) would hide behind it entirely; 112 px lets the board reach out on both sides.
  if (look === 'a' && wide()) return 112 * ZOOM;
  // On a 1440 x 900 screen a 64 px board looks lost in the wood: 80 px on desktops.
  if (wide()) return 80 * ZOOM;
  return (look === 'b' ? 72 : 64) * ZOOM;
};

/**
 * The table has no call to put a table point at a screen point at a given scale. Its own camera
 * input does both: a wheel turn zooms about the pointer (the table point under it stays put), and
 * two opposite turns at two points move the view without changing the scale. So the page sends the
 * canvas synthetic wheel events (the canvas itself takes no pointer input: CSS pointer-events none).
 */
function wheel(x: number, y: number, factor: number): void {
  // table.ts onWheel: zoom factor = exp(-deltaY * 0.0015).
  canvas.dispatchEvent(new WheelEvent('wheel', { clientX: x, clientY: y, deltaY: -Math.log(factor) / 0.0015, deltaMode: 0, cancelable: true }));
}

function placeMine(): void {
  if (!shownOnce) return;
  const want = targetPoint();
  const wantScale = ACROSS_FLATS / tilePx();
  for (let i = 0; i < 3; i++) {
    const a = table.screenPosition({ kind: 'cell', q: 0, r: 0 });
    const b = table.screenPosition({ kind: 'cell', q: 1, r: 0 });
    const m = table.screenPosition(MINE);
    if (!a || !b || !m) return;
    const scale = ACROSS_FLATS / Math.hypot(b.x - a.x, b.y - a.y);
    if (Math.abs(scale / wantScale - 1) > 1e-4) wheel(m.x, m.y, scale / wantScale);
    const m2 = table.screenPosition(MINE)!;
    const tx = want.x - m2.x, ty = want.y - m2.y;
    if (Math.hypot(tx, ty) < 0.25) return;
    // Zoom in 2x about A, then out 2x about B = A + 2T: the view moves by T, the scale is unchanged.
    const ax = innerWidth / 2, ay = innerHeight / 2;
    wheel(ax, ay, 2);
    wheel(ax + 2 * tx, ay + 2 * ty, 0.5);
  }
}


addEventListener('resize', () => {
  table.resize();
  build();
  layoutC();
  if (stats.demo === 'off') placeMine();
});

// ── The game behind the menu ────────────────────────────────────────────────────────────────────

const game = createBackdropGame(SEED, 4, BOTS[BOT_NAME]!);
const tMid = performance.now();
playToMidGame(game);
stats.toMidMs = Math.round(performance.now() - tMid);
const mid: BackdropMark = game.mark();
stats.midRound = mid.state.round;
stats.midBelts = mid.state.belts.length;
stats.midMines = mid.state.board.filter(p => p.type === 'mine').length;

const thinkTimes: number[] = [];
let timer: number | undefined;
/** Waiting for a move's animation to end. */
let awaiting = false;
let animStart = 0;
let framesAtStart = 0;

table.setGame(mid.state);
shownOnce = true;
placeMine();
const offFirst = table.onFrame(() => {
  offFirst();
  stats.loadToBoardMs = Math.round(performance.now());
});

table.onAnimationEnd(() => {
  if (!awaiting) return;
  awaiting = false;
  stats.animFrames += table.stats().frames - framesAtStart;
  stats.animMs += performance.now() - animStart;
  stats.lastFrameMs = table.stats().frameMs;
  schedule(REST_MS);
});

function schedule(ms: number): void {
  if (timer !== undefined) clearTimeout(timer);
  timer = window.setTimeout(nextMove, ms);
}

function nextMove(): void {
  timer = undefined;
  if (document.hidden || stats.demo !== 'off') return;
  const m = game.step();
  if (!m) { endOfGame(); return; }
  stats.moves++;
  if (m.action.type !== 'ROLL_DICE') {
    thinkTimes.push(m.thinkMs);
    stats.think = { n: thinkTimes.length, mean: +(thinkTimes.reduce((s, t) => s + t, 0) / thinkTimes.length).toFixed(2), max: +Math.max(...thinkTimes).toFixed(1) };
  }
  const plan = planTransition(m.before, m.after, moveEvents(m.before, m.after, m.action, m.seat));
  if (!plan.steps.some(isTableStep)) {
    table.setGame(m.after);
    if (m.after.gameOver) { schedule(REST_MS); return; }
    schedule(0);
    return;
  }
  framesAtStart = table.stats().frames;
  animStart = performance.now();
  table.animateTo(m.after, plan.steps);
  if (table.isAnimating()) { awaiting = true; stats.animatedMoves++; } else schedule(0);
}

/** The game is over: fade out, back to the mid-game position, fade in, play on. */
function endOfGame(): void {
  canvas.classList.add('faded');
  window.setTimeout(() => {
    game.restore(mid);
    table.setGame(mid.state);
    placeMine();
    stats.resets++;
    canvas.classList.remove('faded');
    schedule(FADE_MS + 400);
  }, FADE_MS);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (timer !== undefined) { clearTimeout(timer); timer = undefined; } }
  else if (!awaiting && timer === undefined && stats.demo === 'off') schedule(400);
});

schedule(900);

// ── "Play solo vs bots": the start of a new game (stretch demo) ─────────────────────────────────

const sleep = (ms: number): Promise<void> => new Promise(r => { window.setTimeout(r, ms); });

/** Roughly where the game screen's panels leave the board free (tableGameView.ts measures its own). */
function gameInsets(): ViewInsets {
  return wide() ? { top: 72, right: 12, bottom: 120, left: 12 } : { top: 64, right: 12, bottom: 170, left: 12 };
}

async function startDemo(): Promise<void> {
  if (stats.demo !== 'off') return;
  stats.demo = 'clearing';
  openMore(false);
  document.body.classList.add('demo');
  if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
  awaiting = false;
  table.finishAnimation();
  await sleep(300);
  // Every piece but Mine 1 (and every belt, Control Module and meeple) lifts away: the table's
  // own "piece leaves the board" animation (the Sink Hole's), planned from the state without them.
  const cur = game.state;
  const bare: GameState = {
    ...cur,
    board: cur.board.filter(p => p.id === 'mine-1').map(p => ({ ...p, claims: [] })),
    belts: [],
    players: cur.players.map(p => ({ ...p, meepleOnPieceId: null, meepleSlotIndex: null })),
  };
  table.animateTo(bare, planTransition(cur, bare, []).steps, 0.8);
  // A board many pieces smaller counts as a new view, and the table would re-frame: hold the Mine.
  placeMine();
  await new Promise<void>(r => { if (!table.isAnimating()) r(); else { const off = table.onAnimationEnd(() => { off(); r(); }); } });
  await sleep(150);
  // The new game: framed as a fresh game is (the table frames the starting position), the camera
  // gliding there, the board shown as before the setup and held until the glide ends.
  stats.demo = 'gliding';
  const fresh = createGame(SEED + 1000, 4);
  const pre = beforeSetup(fresh);
  const setup = planSetup(fresh);
  if (!pre || !setup) { stats.demo = 'done'; backBtn.hidden = false; return; }
  table.setViewport(gameInsets(), { minTilePx: wide() ? 0 : 64 });
  table.setGame(fresh);
  table.animateTo(fresh, setup.steps, 1, { from: pre, hold: true });
  await sleep(650);
  stats.demo = 'setup';
  table.animateTo(fresh, setup.steps, 1, { from: pre });
  backBtn.hidden = false;
  await new Promise<void>(r => { const off = table.onAnimationEnd(() => { off(); r(); }); });
  stats.demo = 'done';
}

backBtn.onclick = (): void => {
  backBtn.hidden = true;
  canvas.classList.add('faded');
  window.setTimeout(() => {
    table.finishAnimation();
    table.setViewport({ top: 0, right: 0, bottom: 0, left: 0 });
    game.restore(mid);
    table.setGame(mid.state);
    stats.demo = 'off';
    placeMine();
    document.body.classList.remove('demo');
    canvas.classList.remove('faded');
    schedule(FADE_MS + 400);
  }, FADE_MS);
};

window.__mb = Object.assign(stats, {
  setLook,
  openMore,
  /** For checking the loop: play the game to its last move at once (the reset follows as usual). */
  skipToEnd: (): void => {
    table.finishAnimation();
    awaiting = false;
    while (game.step()) { /* to the end */ }
    table.setGame(game.state);
    schedule(REST_MS);
  },
  mine: () => table.screenPosition(MINE),
  target: targetPoint,
});
if (params.get('demo') === '1') window.setTimeout(() => { void startDemo(); }, 1500);
