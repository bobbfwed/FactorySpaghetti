// The introduction's flat pictures, built from the game's own HTML pieces: the materials (the
// rendered 3D pieces through the guide's picture cache, the game's material icons until they are
// drawn or where 3D cannot be drawn), the dice, the Tesseract marks and the Leverage card faces.
// The numbers come from the engine's config and the dice odds are computed, never typed in.
//
// Motion is CSS: new parts carry `in-new` and a delay (--d, in ms at the guide's Normal speed),
// and every delay and duration is scaled by --k on the picture (the introduction's time scale,
// speed.ts). With motion off the picture carries `is-still` and shows its finished state.

import {
  MATERIAL_VALUES, MAX_CARDS_PLAYED_PER_TURN, cardCost, type Material,
} from '../../engine/config';
import { h, type Child } from '../dom';
import { icon } from '../icons';
import { cardFace, die, pips, MATERIAL_ICON } from '../game/pieces';
import { tutorBulb } from '../game/tutor';
import { diceOdds, exchangeDown, likeliest } from '../guide/content/facts';
import { MATERIAL_NAME } from '../guide/content/facts';
import type { FigureCache } from '../guide/figures/jobs';
import { picJob } from '../guide/figures/render';
import type { FigModel } from '../guide/figures/types';
import { TELEPORTER_YAW } from '../guide/content/figures';
import { BUILDING_NAME } from '../guide/content/facts';
import { chainRows, powerRows, standInRows, type ChainFactory } from './chain';
import { BONUS_TITLE, bonusKindsOf, bonusRows, notAvailable, winRows } from './winning';
import { INTRO_LOOK } from './look';
import { INTRO_SLOWDOWN } from './speed';
import type { BonusKind } from '../../engine/config';
import type { FlatPicture, IntroGroup } from './types';

const MATS: readonly Material[] = ['ore', 'plate', 'sphere', 'tesseract'];

/**
 * The rendered picture of each material (and of the factory tiles and the first Mine), shared by
 * every flat picture (drawn once).
 */
export class MaterialPictures {
  private readonly urls = new Map<FigModel, string | null>();
  private readonly waiting = new Set<HTMLElement>();
  constructor(private readonly cache: FigureCache | null) {}

  /** A material picture: the game's icon now, the rendered piece once it is drawn. */
  pic(m: Material, cls = ''): HTMLElement {
    const el = h('span', { class: `in-mat in-${m}${cls ? ` ${cls}` : ''}`, attrs: { 'data-mat': m } });
    return this.fill(el, m, icon(MATERIAL_ICON[m]), false);
  }

  /**
   * A piece picture (a factory tile, the Mine): `stand` (the piece's name, or its icon) until the
   * rendered piece is drawn, and where 3D cannot be drawn.
   */
  piece(model: FigModel, cls: string, stand: HTMLElement): HTMLElement {
    const el = h('span', { class: `in-piece ${cls}`, attrs: { 'data-model': model } });
    return this.fill(el, model, stand, true);
  }

  private fill(el: HTMLElement, model: FigModel, stand: HTMLElement, big: boolean): HTMLElement {
    el.dataset.fig = model;
    const url = this.urls.get(model);
    el.append(url ? img(url) : stand);
    if (url === undefined && this.cache) {
      this.waiting.add(el);
      this.load(model, big);
    }
    return el;
  }

  private load(model: FigModel, big: boolean): void {
    // The Teleporter with its portal towards the reader, in the learner's colour.
    const job = picJob(model === 'teleporter' ? { model, color: 'blue', yaw: TELEPORTER_YAW } : { model }, false, big);
    if (!job || !this.cache) return;
    void this.cache.get(job, INTRO_LOOK).then(res => {
      this.urls.set(model, res?.url ?? null);
      for (const el of [...this.waiting]) {
        if (el.dataset.fig !== model) continue;
        this.waiting.delete(el);
        if (res?.url && el.isConnected !== false) el.replaceChildren(img(res.url));
      }
    }, () => { this.urls.set(model, null); });
  }
}

function img(url: string): HTMLElement {
  const i = document.createElement('img');
  i.alt = '';
  i.decoding = 'async';
  i.src = url;
  return i;
}

/** Mark the parts that appear in this step: they animate in, one after another from `from` ms. */
function fresh<T extends HTMLElement>(el: T, delayMs: number): T {
  el.classList.add('in-new');
  el.style.setProperty('--d', String(Math.round(delayMs)));
  return el;
}

const sign = (s: string, delay: number | null = null): HTMLElement => {
  const el = h('span', { class: 'in-sign', attrs: { 'aria-hidden': 'true' }, text: s });
  return delay === null ? el : fresh(el, delay);
};

/** One side of an equation: pictures and the value under them. */
function group(pics: Child[], label: string, cls = '', delay: number | null = null): HTMLElement {
  const g = h('div', { class: `in-group${cls ? ` ${cls}` : ''}` },
    h('div', { class: 'in-pics' }, pics),
    h('div', { class: 'in-val', text: label }));
  return delay === null ? g : fresh(g, delay);
}

// ── The goal ──

function goal(mp: MaterialPictures, group: IntroGroup): HTMLElement {
  const row = h('div', { class: 'in-goalrow' });
  MATS.forEach((m, i) => {
    if (i > 0) row.append(sign('→', i * 420 - 200));
    row.append(fresh(h('div', { class: 'in-goalitem' }, mp.pic(m, 'big'), h('span', { class: 'in-name', text: MATERIAL_NAME[m] })), i * 420));
  });
  // In a known game only its own number (winning.ts); with no game, the others on a line below.
  const [first, ...others] = winRows(group);
  const n = first!.toWin;
  const win = fresh(h('div', { class: 'in-win' }, pips(n, n), h('span', { text: `${n} Tesseracts win` }),
    others.map(r => h('span', { class: 'in-winother', text: `${r.toWin} with ${r.players} players` }))), MATS.length * 420 + 200);
  return h('div', { class: 'in-flat in-goal' }, row, win);
}

// ── What the materials are worth ──

/** n Ore pictures, dropping in one after another from `from` ms. */
function ores(mp: MaterialPictures, n: number, from: number, step: number): HTMLElement[] {
  return Array.from({ length: n }, (_, i) => fresh(mp.pic('ore', 'small'), from + i * step));
}

/** The materials a material is exchanged for at the bank (largest first), e.g. Sphere: Plate, Plate, Ore. */
function breakDown(m: Material): Material[] {
  const parts = exchangeDown(m) ?? {};
  return [...MATS].reverse().flatMap(x => Array.from({ length: parts[x] ?? 0 }, () => x));
}

/** The material the step is about comes first, with its value; then, quickly (the owner, 2026-12-29), what it equals, down to Ore. */
function values(mp: MaterialPictures, stage: 1 | 2 | 3 | 4): HTMLElement {
  const V = MATERIAL_VALUES;
  const eq = h('div', { class: 'in-eq' });
  if (stage === 1) {
    eq.append(group([fresh(mp.pic('ore', 'mid'), 0)], String(V.ore), 'in-one', 300));
  } else if (stage === 2) {
    const n = V.plate / V.ore;
    eq.append(
      group([mp.pic('plate', 'mid')], String(V.plate), 'in-one', 0),
      sign('=', 150),
      group(ores(mp, n, 200, 60), `${n} × ${V.ore}`, 'in-ores', 180));
  } else {
    const product: Material = stage === 3 ? 'sphere' : 'tesseract';
    const n = V[product] / V.ore;
    const mid = breakDown(product);
    const then = 200 + mid.length * 60; // when the materials it breaks down into are all there
    eq.append(
      group([mp.pic(product, 'mid')], String(V[product]), 'in-one', 0),
      sign('=', 150),
      group(mid.map((m, i) => fresh(mp.pic(m, 'mid'), 200 + i * 60)), mid.map(m => V[m]).join(' + '), 'in-mid', 180),
      sign('=', then + 30),
      group(ores(mp, n, then + 100, stage === 3 ? 25 : 8), `${n} × ${V.ore}`, 'in-ores', then + 80));
  }
  return h('div', { class: `in-flat in-values stage-${stage}` }, eq);
}

/** When row `i` appears (the delay of its parts): as the voice reaches it (`rowsAt`, build.ts), else `step` ms after the last one. */
const rowDelay = (rowsAt: readonly number[] | undefined, i: number, step: number): number => (rowsAt?.[i] !== undefined ? rowsAt[i]! / INTRO_SLOWDOWN : i * step);

// ── From Ore to Tesseract (chain.ts) ──

const TILE: Readonly<Record<ChainFactory, FigModel>> = {
  plateFact: 'tile-plate-factory', sphereFact: 'tile-sphere-factory', tesseractFact: 'tile-tesseract-factory',
};

/** A factory: its rendered tile (a plain hexagon until drawn, or without 3D) and its name. */
function factory(mp: MaterialPictures, f: ChainFactory): HTMLElement {
  return h('div', { class: 'in-fac', attrs: { 'data-factory': f } },
    mp.piece(TILE[f], 'in-tile3d', h('span', { class: 'in-hex', attrs: { 'aria-hidden': 'true' } })),
    h('span', { class: 'in-facname', text: BUILDING_NAME[f] }));
}

/** A factory's inputs, joined by plus signs; `at`: the input holding a higher material in a lower one's place. */
function inputs(mp: MaterialPictures, mats: readonly Material[], at: number | null = null): HTMLElement {
  const box = h('div', { class: 'in-ins' });
  mats.forEach((m, i) => {
    if (i > 0) box.append(sign('+'));
    box.append(mp.pic(m, i === at ? 'in-swap' : ''));
  });
  return box;
}

/** Each factory makes the next material from one of every material below it; the Mine gives the Ore. */
function chain(mp: MaterialPictures, rowsAt?: readonly number[]): HTMLElement {
  const rows = chainRows().map((r, i) => {
    const d = rowDelay(rowsAt, i, 900);
    const ins = inputs(mp, r.inputs);
    // The first row starts at the Mine: Ore comes out of it.
    if (i === 0) ins.prepend(h('span', { class: 'in-mineic', attrs: { 'aria-hidden': 'true' } }, icon('mine')), sign('→'));
    return h('div', { class: 'in-crow', attrs: { 'data-product': r.product } },
      fresh(ins, d), sign('→', d + 250), fresh(factory(mp, r.factory), d + 400), sign('→', d + 600),
      fresh(mp.pic(r.product, 'in-out'), d + 750));
  });
  return h('div', { class: 'in-flat in-chain' }, rows);
}

/** A higher-value material in a lower one's place: one factory each, its first recipe and one with a stand-in (ringed). */
function standIn(mp: MaterialPictures): HTMLElement {
  const blocks = standInRows().map((r, i) => {
    const d = i * 1200;
    const row = (mats: readonly Material[], at: number | null, delay: number): HTMLElement =>
      h('div', { class: `in-srow${at === null ? '' : ' swapped'}` }, fresh(inputs(mp, mats, at), delay), sign('→', delay + 150), fresh(mp.pic(r.product, 'in-out'), delay + 250));
    return h('div', { class: 'in-sblock' }, fresh(factory(mp, r.factory), d), row(r.base, null, d + 250), row(r.swapped, r.at, d + 700));
  });
  return h('div', { class: 'in-flat in-standin' }, blocks);
}

// ── The Power Plant ──

/** What a Power Plant gives for nothing, Ore, a Plate and a Sphere in its input. */
function powerYield(mp: MaterialPictures, rowsAt?: readonly number[]): HTMLElement {
  const rows = powerRows().map((r, i) => {
    const d = rowDelay(rowsAt, i, 1000);
    const input = r.input ? mp.pic(r.input) : h('span', { class: 'in-mat in-empty', attrs: { 'aria-hidden': 'true' } });
    const plant = h('div', { class: 'in-fac', attrs: { 'data-factory': 'powerPlant' } },
      mp.piece('tile-power-plant', 'in-tile3d', h('span', { class: 'in-hex', attrs: { 'aria-hidden': 'true' } })));
    const gain = h('div', { class: 'in-gain' },
      mp.piece('power-token', 'in-token', icon('power')),
      h('span', { class: 'in-val', text: String(r.tokens) }));
    return h('div', { class: 'in-crow', attrs: { 'data-tokens': String(r.tokens) } },
      fresh(h('div', { class: 'in-ins' }, input), d), sign('→', d + 150), fresh(plant, d + 250), sign('→', d + 400), fresh(gain, d + 500));
  });
  return h('div', { class: 'in-flat in-chain in-power' }, h('div', { class: 'in-powername', text: BUILDING_NAME.powerPlant }), rows);
}

// ── The steps of a turn ──

/** The four steps with the turn bar's names (game/turnBar.ts), a picture and a few words each. */
export const TURN_STEPS: readonly { readonly name: string; readonly words: string }[] = [
  { name: 'Place a piece', words: 'Add a board piece to the board.' },
  { name: 'Roll', words: 'One die for each Mine.' },
  { name: 'Actions', words: 'Buy and lay belts. Buy Leverage cards, Mines, and Teleporters. Exchange materials.' },
  { name: 'Place meeple', words: 'On a Mine or one of your buildings.' },
];

function turnSteps(mp: MaterialPictures, rowsAt?: readonly number[]): HTMLElement {
  const pics = [
    (): HTMLElement => mp.piece('tile-sphere-factory', 'in-tile3d', h('span', { class: 'in-hex', attrs: { 'aria-hidden': 'true' } })),
    (): HTMLElement => die(4),
    (): HTMLElement => icon('belt', 'blue'),
    (): HTMLElement => icon('meeple', 'blue'),
  ];
  return h('div', { class: 'in-flat in-turn' }, TURN_STEPS.map((s, i) => fresh(h('div', { class: 'in-tstep', attrs: { 'data-step': String(i + 1) } },
    h('span', { class: 'in-tnum', text: String(i + 1) }),
    h('span', { class: 'in-tpic', attrs: { 'aria-hidden': 'true' } }, pics[i]!()),
    h('span', { class: 'in-ttext' }, h('b', { text: s.name }), h('span', { text: s.words }))), rowDelay(rowsAt, i, 900))));
}

// ── More Mines, more dice ──

/** The three Mines, each drawn as it is on the table. */
const MINE_MODELS = ['mine-1', 'mine-2', 'mine-3'] as const satisfies readonly FigModel[];

function dice(mp: MaterialPictures, mines: 1 | 2 | 3): HTMLElement {
  const odds = diceOdds(mines);
  const max = Math.max(...odds);
  const top = new Set(likeliest(mines));
  const faces = [3, 4, 4].slice(0, mines);
  const bars = h('div', { class: 'in-bars', attrs: { role: 'img', 'aria-label': `How often each total comes up with ${mines} ${mines === 1 ? 'die' : 'dice'}` } });
  for (let t = 1; t <= 6 * mines; t++) {
    const p = odds[t] ?? 0;
    const bar = h('div', { class: `in-bar${top.has(t) ? ' top' : ''}${p === 0 ? ' never' : ''}`, attrs: { 'data-total': String(t) } },
      h('span', { class: 'fill', style: `--h:${(p / max).toFixed(4)}` }),
      h('span', { class: 'n', text: String(t) }));
    bars.append(fresh(bar, 300 + t * 40));
  }
  return h('div', { class: 'in-flat in-dice' },
    h('div', { class: 'in-dicerow' },
      h('div', { class: 'in-mines' }, MINE_MODELS.slice(0, mines).map((m, i) => fresh(mp.piece(m, 'in-mine3d', h('span', { class: 'in-mineic' }, icon('mine'))), i * 150))),
      sign('→'),
      h('div', { class: 'in-faces' }, faces.map((n, i) => fresh(die(n), 150 + i * 150)))),
    bars);
}

// ── Leverage cards ──

function cards(list: readonly import('../../engine/config').CardType[]): HTMLElement {
  return h('div', { class: 'in-flat in-cards' },
    h('div', { class: 'in-cardrow' }, list.map((c, i) => fresh(h('div', { class: 'in-card' }, cardFace(c)), i * 220))),
    fresh(h('div', { class: 'in-price' },
      h('span', { class: 'in-chip' }, 'Price with 1 Mine ', h('b', { text: String(cardCost(1)) })),
      h('span', { class: 'in-chip' }, 'Played per turn ', h('b', { text: `up to ${MAX_CARDS_PLAYED_PER_TURN}` }))), list.length * 220));
}

// ── The end ──

function close(): HTMLElement {
  return h('div', { class: 'in-flat in-end' },
    fresh(h('div', { class: 'in-tile' }, h('span', { class: 'in-round' }, icon('book')), h('span', { text: 'Game guide' })), 0),
    fresh(h('div', { class: 'in-tile' }, h('span', { class: 'in-round' }, tutorBulb()), h('span', { text: 'Tutorial mode' })), 300));
}

// ── Bonus Tesseracts and winning (winning.ts: for the game's number of players) ──

/** A Bonus Tesseract's card, as the game's bonus details show it. */
function bonusCard(k: BonusKind): HTMLElement {
  return h('div', { class: 'tg-bpcard in-bcard', attrs: { 'data-bonus': k } },
    h('span', { class: 'top', text: 'BONUS TESSERACT' }),
    h('span', { class: 'band' }, icon('pipOn', undefined, 'tg-pip on'), h('b', { text: BONUS_TITLE[k] })));
}

/** Each Bonus Tesseract of the game's kind is worth one Tesseract mark (with its letter, as in the game). */
function bonuses(group: IntroGroup): HTMLElement {
  return h('div', { class: 'in-flat in-bonuses' }, bonusKindsOf(group).map((k, i) => fresh(h('div', { class: 'in-brow' },
    bonusCard(k), sign('='), h('span', { class: 'in-bmark' }, pips(0, 1, 'Tesseracts', [k]))), i * 450)));
}

/** What each Bonus Tesseract goes to, with the least it needs (and, with no game known, that Belt Weaver is not available in larger games). */
function bonusRules(group: IntroGroup): HTMLElement {
  return h('div', { class: 'in-flat in-bonuses in-brules' }, bonusRows(group).map((r, i) => fresh(h('div', { class: 'in-brule' },
    bonusCard(r.kind),
    h('div', { class: 'in-bwhat' },
      h('span', { class: 'in-bmeasure', text: r.measure }),
      h('span', { class: 'in-bneed' }, 'at least ', h('b', { text: String(r.threshold) })),
      r.notWith ? h('span', { class: 'in-bplayers', text: notAvailable(r.notWith) }) : null)), i * 450)));
}

/** The Tesseracts to win, one of them a Bonus Tesseract; with no game known, one row per kind of game. */
function win(group: IntroGroup): HTMLElement {
  const rows = winRows(group);
  return h('div', { class: 'in-flat in-winpage' }, rows.map((r, i) => fresh(h('div', { class: 'in-winrow', attrs: { 'data-to-win': String(r.toWin) } },
    rows.length > 1 ? h('span', { class: 'in-winwho', text: `${r.players} players` }) : null,
    h('span', { class: 'in-winpips' }, pips(r.toWin - 1, r.toWin, 'Tesseracts', r.bonuses.slice(0, 1))),
    h('span', { class: 'in-winn' }, h('b', { text: String(r.toWin) }), ' Tesseracts win')), i * 600)));
}

/** The flat picture of a step. `still`: no motion (the finished picture). `k`: time scale (the introduction's, speed.ts). `rowsAt`: when its rows appear (build.ts). */
export function flatPicture(f: FlatPicture, mp: MaterialPictures, still: boolean, k: number, group: IntroGroup = 'any', rowsAt?: readonly number[]): HTMLElement {
  const el = f.k === 'goal' ? goal(mp, group)
    : f.k === 'bonuses' ? bonuses(group)
    : f.k === 'bonusRules' ? bonusRules(group)
    : f.k === 'win' ? win(group)
    : f.k === 'values' ? values(mp, f.stage)
      : f.k === 'chain' ? chain(mp, rowsAt)
      : f.k === 'standIn' ? standIn(mp)
      : f.k === 'powerYield' ? powerYield(mp, rowsAt)
      : f.k === 'turnSteps' ? turnSteps(mp, rowsAt)
      : f.k === 'dice' ? dice(mp, f.mines)
        : f.k === 'cards' ? cards(f.cards)
          : close();
  el.classList.toggle('is-still', still);
  el.style.setProperty('--k', String(k));
  return el;
}

/** How long a flat picture's motion lasts (ms at speed factor k), so the step knows when it has settled. */
export function flatDuration(el: HTMLElement, k: number): number {
  let end = 0;
  for (const n of el.querySelectorAll<HTMLElement>('.in-new')) end = Math.max(end, Number(n.style.getPropertyValue('--d') || 0));
  return (end + 600) * k;
}
