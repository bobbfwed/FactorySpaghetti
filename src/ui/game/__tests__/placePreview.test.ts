// The piece-to-place panel: shown only while this device's player places a piece (after the pile is
// chosen, when there is a choice), named in the rulebook's words, drawn at the selected rotation
// (and drawn again when the rotation or the camera direction changes), with the icon when no
// picture can be drawn, and placed clear of the other panels.

import { describe, expect, it } from 'vitest';
import type { Action } from '../../../engine/actions';
import type { GameState, Player, PlayerId } from '../../../engine/state';
import { applyAction, legalActions } from '../../../engine';
import type { PlayView } from '../../../play';
import { active, atActions, findState, harness } from '../../../play/__tests__/helpers';
import type { FigureJob, Rendered } from '../../guide/figures/jobs';
import { LOOK_PICTURES, PIC_W, PIC_H, PreviewPictures, diceInfo, freeSpot, lookJob, placeSpot, placingInfo, previewJob, turnOf, type Box, type LookJob, type PreviewJob } from '../placePreview';
import type { ThemeId } from '../../../themes';
import { playersOverHandLimit } from '../../../engine/rules/handLimit';

function apply(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.state;
}

function patchPlayer(s: GameState, p: PlayerId, patch: Partial<Player>): GameState {
  return { ...s, players: s.players.map((x, i) => (i === p ? { ...x, ...patch } : x)) };
}

/** What the panel shows for `me` in state `s` (after optional gestures). */
function shown(s: GameState, me: PlayerId | null): ReturnType<typeof placingInfo> {
  const { c } = harness(s, me);
  return placingInfo(c.view, s);
}

const sceneOf = (job: PreviewJob): NonNullable<Extract<FigureJob, { t: 'scene' }>['scene']> => {
  if (job.t !== 'scene') throw new Error('expected a scene');
  return job.scene;
};

/** My place-a-piece step with a single open pile (the piece is known at once). */
function onePile(): { s: GameState; p: PlayerId } {
  const { state, player } = findState((s, p) => s.phase === 'placePiece' && active(s) === p && s.pendingMineIds.length === 0
    && legalActions(s, p).some(a => a.type === 'PLACE_PIECE') && !legalActions(s, p).some(a => a.type === 'DRAW_PIECE'));
  return { s: state, p: player };
}

/** My place-a-piece step with piles 1 and 2 open: a pile must be chosen first. */
function twoPiles(): { s: GameState; p: PlayerId } {
  const { state, player } = findState((s, p) => s.phase === 'placePiece' && active(s) === p && s.pendingMineIds.length === 0
    && (s.drawnStackIndex ?? null) === null && s.stacks[1].pieces.length > 0);
  return { s: { ...state, stacks: [state.stacks[0], { ...state.stacks[1], available: true }, state.stacks[2]] }, p: player };
}

describe('when the piece to place is shown', () => {
  it('in my own place-a-piece step with one pile: at once, named after the pile\'s top piece', () => {
    const { s, p } = onePile();
    const info = shown(s, p);
    const top = s.stacks.find(x => x.available && x.pieces.length > 0)!.pieces[0]!;
    expect(info).not.toBeNull();
    expect(info!.type).toBe(top.type);
    expect(info!.label).toBe(`Piece to place: ${info!.name}`);
    expect(info!.rotation).toBe(0);
  });

  it('with several piles: nothing before the pile is chosen, then the drawn piece', () => {
    const { s, p } = twoPiles();
    expect(shown(s, p)).toBeNull();
    const drawn = apply(s, { type: 'DRAW_PIECE', stackIndex: 1 });
    const info = shown(drawn, p);
    expect(info?.type).toBe(drawn.stacks[1].pieces[0]!.type);
  });

  it('not on another player\'s turn, not for a spectator (or a replay, which has no seat)', () => {
    const { s, p } = onePile();
    const other = s.turnOrder.find(x => x !== p)!;
    expect(shown(s, other)).toBeNull();
    expect(shown(s, null)).toBeNull();
    // Nor in the other steps of my own turn.
    const { state, player } = atActions(5, 3);
    expect(shown(state, player)).toBeNull();
  });

  it('not while the picture catches up (the view then has no selection)', () => {
    const { s, p } = onePile();
    const { c } = harness(s, p);
    const busy: PlayView = { ...c.view, selection: null, targets: [], ghost: null };
    expect(placingInfo(busy, s)).toBeNull();
  });

  it('a dropped Mine that must be placed: "Mine 2" (its printed number)', () => {
    const { state, player } = findState((s, p) => s.phase === 'placePiece' && s.pendingMineIds.length > 0 && active(s) === p);
    const info = shown(state, player);
    expect(info?.type).toBe('mine');
    expect(info?.mineId).toBe(state.pendingMineIds[0]);
    expect(info?.name).toBe(`Mine ${state.pendingMineIds[0]!.slice(-1)}`);
    expect(info?.icon).toBe('mine');
  });

  it('each piece of Overstock Supplies, in turn', () => {
    const { state, player } = atActions(5, 3);
    let s = patchPlayer({ ...state, cardDeck: ['overstockSupplies', ...state.cardDeck] }, player, { inventory: { ore: 6, plate: 0, sphere: 0, tesseract: 0 } });
    s = apply(s, { type: 'BUY_CARD' });
    expect(s.overstockPieces.length).toBe(3);
    const { c, sent } = harness(s, player);
    for (let i = 0; i < 3; i++) {
      expect(placingInfo(c.view, s)?.type).toBe(s.overstockPieces[0]!.type);
      c.tap(c.view.targets.find(t => t.kind === 'cell')!);
      c.confirm();
      s = apply(s, sent[sent.length - 1]!);
      c.update(s, player);
    }
    expect(placingInfo(c.view, s)).toBeNull();
  });

  it('names pieces in the rulebook\'s words', () => {
    const view = (pieceType: 'blank' | 'sphereFact' | 'powerPlant'): PlayView => {
      const { s, p } = onePile();
      const { c } = harness(s, p);
      return { ...c.view, placing: { pieceType, rotation: 0 } };
    };
    const { s } = onePile();
    expect(placingInfo(view('blank'), s)?.name).toBe('Blank tile');
    expect(placingInfo(view('sphereFact'), s)?.name).toBe('Sphere Factory');
    expect(placingInfo(view('powerPlant'), s)?.label).toBe('Piece to place: Power Plant');
  });
});

describe('the picture', () => {
  const fake = (out: (job: PreviewJob) => Promise<Rendered | null>): { pics: PreviewPictures; changes: number[] } => {
    const changes: number[] = [];
    const pics = new PreviewPictures(out, () => { changes.push(1); });
    return { pics, changes };
  };

  it('is asked for at the selected rotation, again when the rotation changes, once per rotation', async () => {
    const { s, p } = onePile();
    const { c } = harness(s, p);
    const { pics } = fake(job => Promise.resolve({ url: `blob:${sceneOf(job).pieces![0]!.rot}`, marks: [] }));
    const ask = (): void => { pics.request(previewJob(placingInfo(c.view, s)!, 0)); };
    ask();
    expect(sceneOf(pics.asked[0]!).pieces![0]!.rot).toBe(0);
    // Choose a space, then turn the piece: the picture follows the rotation of the ghost.
    c.tap(c.view.targets.find(t => t.kind === 'cell')!);
    const before = c.view.ghost!.rotation;
    expect(c.view.placing?.rotation).toBe(before);
    c.rotate(1);
    const after = c.view.ghost!.rotation;
    expect(c.view.placing?.rotation).toBe(after);
    ask();
    const rots = pics.asked.map(j => sceneOf(j).pieces![0]!.rot);
    expect(rots[rots.length - 1]).toBe(after);
    const n = pics.asked.length;
    ask(); // same rotation again: no new picture
    expect(pics.asked.length).toBe(n);
    // One picture is drawn at a time: the newest waits for the one being drawn, then is drawn.
    await new Promise(r => setTimeout(r, 0));
    expect(pics.request(previewJob(placingInfo(c.view, s)!, 0))).toEqual({ k: 'ready', url: `blob:${after}` });
  });

  it('is drawn from the table camera\'s direction: a new picture when the view is turned', () => {
    const { s, p } = onePile();
    const { c } = harness(s, p);
    const info = placingInfo(c.view, s)!;
    expect(turnOf(0)).toBe(0);
    expect(turnOf(-Math.PI / 2)).toBe(1.5);
    expect(turnOf(Math.PI / 3)).toBe(5);
    expect(turnOf(-2 * Math.PI)).toBe(0);
    // Each of the turn buttons' twelve 30-degree views has its own picture direction (a half step
    // between the hex-aligned ones), also with the rounding of an azimuth built up press by press.
    const turns = Array.from({ length: 12 }, (_, k) => {
      let az = 0;
      for (let i = 0; i < k; i++) az -= Math.PI / 6;
      return turnOf(az);
    });
    expect(turns).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5]);
    expect(turnOf(Math.PI / 6)).toBe(5.5);
    expect(turnOf(2 * Math.PI - 1e-12)).toBe(0);
    const a = previewJob(info, turnOf(0)), b = previewJob(info, turnOf(-Math.PI / 3));
    expect(sceneOf(a).turn).toBe(0);
    expect(sceneOf(b).turn).toBe(1);
    const { pics } = fake(() => new Promise(() => undefined));
    pics.request(a); pics.request(b); pics.request(a);
    expect(pics.asked).toHaveLength(2);
  });

  it('draws one picture at a time, and a newer wish replaces one still waiting (never queued behind stale pictures)', async () => {
    const { s, p } = onePile();
    const { c } = harness(s, p);
    const info = placingInfo(c.view, s)!;
    const [a, b, d] = [0, 1, 2].map(t => previewJob(info, t)) as [FigureJob, FigureJob, FigureJob];
    let release: (() => void) | null = null;
    const { pics } = fake(job => new Promise(res => { release = (): void => res({ url: `u${sceneOf(job).turn}`, marks: [] }); }));
    pics.request(a); pics.request(b); pics.request(d);
    expect(pics.sent.map(j => sceneOf(j).turn)).toEqual([0]);
    release!();
    await new Promise(r => setTimeout(r, 0));
    // b was replaced by d while a was drawn: d is drawn next, b never.
    expect(pics.sent.map(j => sceneOf(j).turn)).toEqual([0, 2]);
    release!();
    await new Promise(r => setTimeout(r, 0));
    expect(pics.request(d)).toEqual({ k: 'ready', url: 'u2' });
    // b, wanted again, is asked for again.
    expect(pics.request(b)).toEqual({ k: 'loading' });
    expect(pics.sent.map(j => sceneOf(j).turn)).toEqual([0, 2, 1]);
  });

  it('shows the piece alone, framed close, at the picture size; a Mine as the Mine being placed', () => {
    const { state, player } = findState((s, p) => s.phase === 'placePiece' && s.pendingMineIds.length > 0 && active(s) === p);
    const job = previewJob(shown(state, player)!, 0);
    expect(job).toMatchObject({ t: 'scene', w: PIC_W, h: PIC_H });
    const scene = sceneOf(job);
    expect(scene.pieces).toEqual([{ id: state.pendingMineIds[0], type: 'mine', q: 0, r: 0, rot: 0 }]);
    expect(scene.frame?.pieces).toEqual([state.pendingMineIds[0]]);
  });

  it('falls back to the icon when the renderer is unavailable, fails or throws; never waits', async () => {
    const { s, p } = onePile();
    const job = previewJob(shown(s, p)!, 0);
    const none = fake(() => Promise.resolve(null));
    expect(none.pics.request(job)).toEqual({ k: 'loading' });
    await Promise.resolve(); await Promise.resolve();
    expect(none.pics.request(job)).toEqual({ k: 'failed' });
    expect(none.changes.length).toBe(1);
    const broken = fake(() => Promise.reject(new Error('no WebGL')));
    broken.pics.request(job);
    await Promise.resolve(); await Promise.resolve();
    expect(broken.pics.request(job)).toEqual({ k: 'failed' });
    const thrown = fake(() => { throw new Error('boom'); });
    expect(thrown.pics.request(job)).toEqual({ k: 'loading' });
    await Promise.resolve(); await Promise.resolve();
    expect(thrown.pics.request(job)).toEqual({ k: 'failed' });
  });
});

describe('the picture in a look other than the 3D-printed one', () => {
  const look = (theme: ThemeId, id = 'p1', rotation = 0, turn = 0): LookJob => lookJob({ type: 'blank', mineId: null, pieceId: id, rotation, name: '', label: '', icon: 'table' }, turn, theme);
  const settle = (): Promise<void> => new Promise(r => setTimeout(r, 0));
  /** Draws at once; remembers what was let go of. */
  const drawn = (): { pics: PreviewPictures; gone: string[] } => {
    const gone: string[] = [];
    return { gone, pics: new PreviewPictures(job => Promise.resolve({ url: job.t === 'look' ? `${job.look}/${job.id}/${job.rotation}/${job.turn}` : 'printed', marks: [] }), () => undefined, u => { gone.push(u); }) };
  };

  it('shows the very piece that will lie on the board: the drawn one, the next of Overstock Supplies, a Mine by its number', () => {
    const { s, p } = onePile();
    const top = s.stacks.find(x => x.available && x.pieces.length > 0)!.pieces[0]!;
    expect(shown(s, p)!.pieceId).toBe(top.id);
    // The space chosen: the piece on the table is the same one.
    const { c } = harness(s, p);
    c.tap(c.view.targets.find(t => t.kind === 'cell')!);
    expect(c.view.ghost!.pieceId).toBe(top.id);
    expect(placingInfo(c.view, s)!.pieceId).toBe(top.id);
    const at = atActions(5, 3);
    let o = patchPlayer({ ...at.state, cardDeck: ['overstockSupplies', ...at.state.cardDeck] }, at.player, { inventory: { ore: 6, plate: 0, sphere: 0, tesseract: 0 } });
    o = apply(o, { type: 'BUY_CARD' });
    expect(shown(o, at.player)!.pieceId).toBe(o.overstockPieces[0]!.id);
    const mine = findState((x, q) => x.phase === 'placePiece' && x.pendingMineIds.length > 0 && active(x) === q);
    expect(shown(mine.state, mine.player)!.pieceId).toBe(mine.state.pendingMineIds[0]);
  });

  it('is a picture of its own for each look, piece, rotation and direction, and asked for once', async () => {
    const { pics } = drawn();
    const jobs = [look('frost'), look('colony'), look('frost', 'p2'), look('frost', 'p1', 1), look('frost', 'p1', 0, 0.5)];
    for (const j of jobs) { pics.request(j); await settle(); }
    expect(new Set(jobs.map(j => (pics.request(j) as { url: string }).url)).size).toBe(jobs.length);
    expect(pics.asked).toHaveLength(jobs.length);
  });

  it('another look: the pictures of the one before are let go, the printed ones stay, and what failed may be tried again', async () => {
    const { pics, gone } = drawn();
    const printed = previewJob(shown(onePile().s, onePile().p)!, 0);
    pics.request(printed); await settle();
    pics.request(look('frost')); await settle();
    pics.forgetLooks();
    expect(gone).toEqual(['frost/p1/0/0']);
    expect(pics.request(printed)).toEqual({ k: 'ready', url: 'printed' });
    expect(pics.request(look('frost'))).toEqual({ k: 'loading' });
    let works = false;
    const sometimes = new PreviewPictures(() => Promise.resolve(works ? { url: 'u', marks: [] } : null), () => undefined, () => undefined);
    sometimes.request(look('frost')); await settle();
    expect(sometimes.request(look('frost'))).toEqual({ k: 'failed' });
    works = true;
    sometimes.forgetLooks();
    sometimes.request(look('frost')); await settle();
    expect(sometimes.request(look('frost'))).toEqual({ k: 'ready', url: 'u' });
  });

  it('keeps only the newest pictures; with the screen gone it keeps none, one still on its way included', async () => {
    const { pics, gone } = drawn();
    for (let i = 0; i < LOOK_PICTURES + 3; i++) { pics.request(look('survey', `p${i}`)); await settle(); }
    expect(gone).toEqual(['survey/p0/0/0', 'survey/p1/0/0', 'survey/p2/0/0']);
    expect(pics.request(look('survey', `p${LOOK_PICTURES + 2}`))).toMatchObject({ k: 'ready' });
    pics.request(look('survey', 'late'));
    pics.dispose();
    await settle();
    expect(gone).toHaveLength(LOOK_PICTURES + 4);
    expect(gone[gone.length - 1]).toBe('survey/late/0/0');
  });
});

describe('the dice of the turn\'s roll', () => {
  const name = (seat: number): string => `P${seat}`;
  const desk = (me: number | null): Parameters<typeof diceInfo>[1] => ({ me, phone: false, rolling: false, name });

  it('from the roll to the end of the turn, on my turn and as seen by the others; cleared at the next turn', () => {
    const { state, player } = findState((s, p) => s.phase === 'roll' && active(s) === p && s.round >= 2);
    const other = state.turnOrder.find(x => x !== player)!;
    expect(diceInfo(state, desk(player))).toBeNull(); // before the roll
    let s = apply(state, { type: 'ROLL_DICE', rolls: Array.from({ length: state.mineCount }, () => 3) });
    let steps = 0;
    while (active(s) === player && !s.gameOver && steps++ < 80) {
      const mine = diceInfo(s, desk(player))!;
      expect(mine.dice).toEqual(s.lastRoll);
      expect(mine.total).toBe(3 * state.mineCount);
      expect(mine.who).toBe('You rolled');
      const theirs = diceInfo(s, desk(other))!;
      expect(theirs.who).toBe(`P${player} rolled`);
      expect(theirs.label).toMatch(new RegExp(`, rolled by P${player}$`));
      // Next move: decisions first (skip), then end the step / place the meeple.
      const actor = (playersOverHandLimit(s)[0] ?? s.pendingFactoryOps[0]?.ownerId) ?? player;
      const legal = legalActions(s, actor);
      const pick = legal.find(a => a.type === 'SKIP_FACTORY_ROLL') ?? legal.find(a => a.type === 'END_ACTIONS')
        ?? legal.find(a => a.type === 'PLACE_MEEPLE') ?? legal.find(a => a.type === 'END_TURN') ?? legal[0]!;
      s = apply(s, pick);
    }
    expect(active(s)).not.toBe(player);
    expect(diceInfo(s, desk(player))).toBeNull();
    expect(diceInfo(s, desk(other))).toBeNull();
  });

  it('while a factory decision from the roll waits on another player', () => {
    const { state } = findState(s => s.pendingFactoryOps.some(e => e.ownerId !== active(s)) && !!s.lastRoll);
    const owner = state.pendingFactoryOps.find(e => e.ownerId !== active(state))!.ownerId;
    expect(diceInfo(state, desk(owner))?.dice).toEqual(state.lastRoll);
  });

  it('one, two or three dice, with the total and the accessible name', () => {
    const { state, player } = findState((s, p) => s.phase === 'actions' && active(s) === p);
    const at = (roll: number[]): ReturnType<typeof diceInfo> => diceInfo({ ...state, lastRoll: roll }, desk(player));
    expect(at([4])).toMatchObject({ dice: [4], total: 4, label: 'Dice rolled: 4, total 4' });
    expect(at([3, 5])).toMatchObject({ dice: [3, 5], total: 8, label: 'Dice rolled: 3 and 5, total 8' });
    expect(at([6, 6, 6])).toMatchObject({ dice: [6, 6, 6], total: 18, label: 'Dice rolled: 6, 6, and 6, total 18' });
  });

  it('not on a phone (the "Rolled" chip shows it there), nor while the dice still tumble, nor at the end of the game', () => {
    const { state, player } = findState((s, p) => s.phase === 'actions' && active(s) === p && !!s.lastRoll);
    expect(diceInfo(state, desk(player))).not.toBeNull();
    expect(diceInfo(state, { ...desk(player), phone: true })).toBeNull();
    expect(diceInfo(state, { ...desk(player), rolling: true })).toBeNull();
    expect(diceInfo({ ...state, gameOver: true }, desk(player))).toBeNull();
  });

  it('never at the same time as the piece to place (the piece comes before the roll)', () => {
    const { s, p } = onePile();
    expect(placingInfo(harness(s, p).c.view, s)).not.toBeNull();
    expect(diceInfo(s, desk(p))).toBeNull();
  });
});

describe('where the panel goes', () => {
  const area: Box = { left: 16, top: 16, right: 1264, bottom: 784 };
  const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });

  it('in the bottom-right corner when nothing is there', () => {
    expect(placeSpot(192, 200, area, [], [])).toEqual({ x: 1264 - 192, y: 784 - 200 });
  });

  it('above the turn bar and the player area, left of the edge tabs', () => {
    const turnbar = box(16, 540, 1264, 592), yours = box(16, 602, 1264, 786), tabs = box(1240, 250, 1280, 515);
    const spot = placeSpot(192, 200, area, [turnbar, yours, tabs], []);
    expect(spot.y + 200).toBeLessThanOrEqual(540 - 8);
    expect(spot.x + 192).toBeLessThanOrEqual(1240 - 8);
    expect(spot).toEqual({ x: 1240 - 8 - 192, y: 540 - 8 - 200 });
  });

  it('left of the open side panel and its tabs', () => {
    const turnbar = box(16, 540, 1264, 784), side = box(904, 72, 1264, 532), tabs = box(856, 250, 896, 515);
    const spot = placeSpot(192, 200, area, [turnbar, side, tabs], []);
    expect(spot.x + 192).toBeLessThanOrEqual(856 - 8);
    expect(spot.y + 200).toBeLessThanOrEqual(532);
  });

  it('above a panel in the corner when that is nearer than going round it', () => {
    const turnbar = box(16, 540, 1264, 784), bank = box(668, 376, 968, 532);
    const spot = placeSpot(192, 160, { ...area, right: 968 }, [turnbar, bank], []);
    expect(spot).toEqual({ x: 968 - 192, y: 376 - 8 - 160 });
  });

  it('clear of a lit space nearby, but not at any cost', () => {
    const turnbar = box(16, 540, 1264, 784);
    const near = box(1200, 400, 1248, 448);
    const spot = placeSpot(192, 200, area, [turnbar], [near]);
    expect(spot.x + 192).toBeLessThanOrEqual(1200 - 8);
    // Lit spaces all over the screen: stay in the corner above the turn bar (clear of the panels).
    const many = Array.from({ length: 60 }, (_, i) => box(16 + (i % 10) * 125, 16 + Math.floor(i / 10) * 90, 76 + (i % 10) * 125, 76 + Math.floor(i / 10) * 90));
    const spot2 = placeSpot(192, 200, area, [turnbar], many);
    const corner = freeSpot(192, 200, area, [turnbar])!;
    expect(spot2).toEqual({ x: corner.x, y: corner.y });
    expect(corner).toMatchObject({ x: 1264 - 192, y: 540 - 8 - 200 });
  });

  it('stays in the corner when nothing is free (a full-screen card covers everything)', () => {
    expect(placeSpot(192, 200, area, [box(0, 0, 1280, 800)], [])).toEqual({ x: 1264 - 192, y: 784 - 200 });
  });
});
