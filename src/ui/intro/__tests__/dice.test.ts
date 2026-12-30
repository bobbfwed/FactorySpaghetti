// The introduction's thrown die: in every step with a roll the die is thrown onto a free space
// inside the picture, lands on the rolled value, and the buildings it activates pulse (and the
// roll chip appears) only after it has come to rest. The guide's examples keep the game's tumble.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { THROW, throwPose } from '../../../table/animator';
import { DIE_SIZE, HEX_RADIUS, axialToWorld, hexCentreOf } from '../../../table/layout';
import { DUR, planTransition } from '../../../table/transition';
import { ROLL_PLAY } from '../../guide/content/plays';
import { FigureCache, type FigureRenderer, type PlayView } from '../../guide/figures/jobs';
import { buildTimeline, diceRestAt, playLayout, statesOf, stepTiming } from '../../guide/figures/play';
import { FakeEl, installFakeDom } from '../../guide/__tests__/fakeDom';
import { buildIntro } from '../build';
import { INTRO, INTRO_DIE } from '../content';
import { PART_GAP_MS, PartRunner, boardParts, type PartStage } from '../runner';
import { INTRO_SLOWDOWN } from '../speed';

const intro = buildIntro(INTRO);

/** Every introduction step with a roll: its board, and the example step (part) that rolls. */
const rollSteps = intro.steps.flatMap(st => {
  const pic = st.picture;
  if (pic.kind !== 'board') return [];
  const b = intro.boards[pic.board]!;
  const parts: number[] = [];
  for (let i = pic.first; i <= pic.last; i++) if (b.timeline.steps[i]!.moves.some(m => m.action.type === 'ROLL_DICE')) parts.push(i);
  return parts.map(part => ({ step: st.index, caption: st.caption, board: b, part, first: pic.first, last: pic.last }));
});

describe('the thrown die', () => {
  it('is in every introduction step with a roll (ten rolls in eight steps)', () => {
    expect(rollSteps.map(r => r.caption.slice(0, 30))).toEqual([
      'When the dice show the number ',
      'When its number is rolled, the',
      'A Power Plant makes the Power ',
      'Mine credits can also add a Co',
      'A Teleporter on a building\'s o',
      'A Teleporter on an input lets ',
      'Each factory runs when its num',
      'Each factory runs when its num',
      'Each factory runs when its num',
      'With Ore, a Plate and a Sphere',
    ]);
    for (const r of rollSteps) {
      expect(r.board.example.throwDice).toMatchObject({ ms: INTRO_DIE.ms, pauseMs: INTRO_DIE.pauseMs });
      // Larger than printed everywhere (a close frame needs a little less).
      expect(r.board.example.throwDice!.scale).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('lies inside the picture\'s frame, on a free space: never on a piece in any state of its board', () => {
    for (const r of rollSteps) {
      const ex = r.board.example;
      const lay = playLayout(ex, r.board.timeline);
      const die = lay.side.dice[0]!;
      const at = axialToWorld(ex.throwDice!);
      expect(die).toEqual({ x: at.x, z: at.z });
      const half = (DIE_SIZE * ex.throwDice!.scale) / 2;
      expect(die.x - half).toBeGreaterThanOrEqual(lay.bounds.minX);
      expect(die.x + half).toBeLessThanOrEqual(lay.bounds.maxX);
      expect(die.z - half).toBeGreaterThanOrEqual(lay.bounds.minZ);
      expect(die.z + half).toBeLessThanOrEqual(lay.bounds.maxZ);
      expect(lay.side.diceScale).toBe(ex.throwDice!.scale);
      expect(lay.side.diceRolledOnly).toBe(true);
      for (const s of statesOf(r.board.timeline)) {
        for (const p of s.board) {
          const cells = p.type === 'mine' ? [hexCentreOf(p, 0), hexCentreOf(p, 1)] : [axialToWorld(p.coord)];
          for (const c of cells) expect(Math.hypot(c.x - die.x, c.z - die.z)).toBeGreaterThan(HEX_RADIUS);
        }
      }
      // The space it is thrown in over is free too (it bounces there).
      const from = axialToWorld(ex.throwDice!.from);
      for (const s of statesOf(r.board.timeline)) {
        for (const p of s.board) {
          const cells = p.type === 'mine' ? [hexCentreOf(p, 0), hexCentreOf(p, 1)] : [axialToWorld(p.coord)];
          for (const c of cells) expect(Math.hypot(c.x - from.x, c.z - from.z)).toBeGreaterThan(HEX_RADIUS);
        }
      }
    }
  });

  it('lands on the rolled value: the state has the roll, and the throw ends flat with the value face up, at rest', () => {
    for (const r of rollSteps) {
      const st = r.board.timeline.steps[r.part]!;
      const m = st.moves.find(x => x.action.type === 'ROLL_DICE')!;
      expect(m.after.lastRoll).toEqual((m.action as unknown as { rolls: number[] }).rolls);
      const dice = m.plan.steps.find(s => s.kind === 'dice')!;
      expect(dice.kind === 'dice' && dice.values).toEqual(m.after.lastRoll);
      expect(dice.kind === 'dice' && dice.throw).toBeTruthy();
    }
    const rest = { x: 10, z: -20, yaw: 0.35 };
    const size = DIE_SIZE * INTRO_DIE.scale;
    for (const p of [THROW.still, 0.95, 1]) {
      const end = throwPose(p, rest, { x: 80, z: 30 }, size);
      expect(end.x).toBeCloseTo(rest.x, 6);
      expect(end.z).toBeCloseTo(rest.z, 6);
      expect(end.y).toBeCloseTo(size / 2, 6);
      // The geometry's top face (its value) points up.
      const up = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(end.rx, end.ry, end.rz, 'XYZ'));
      expect(up.y).toBeCloseTo(1, 6);
    }
  });

  it('comes in through the air, bounces three times lower each time, never sinks into the table, and is the same on every play', () => {
    const rest = { x: 0, z: 0, yaw: 0.35 };
    const from = { x: 69, z: 0 };
    const size = DIE_SIZE * INTRO_DIE.scale;
    const lowest = (p: number): number => {
      const q = throwPose(p, rest, from, size);
      const e = new THREE.Euler(q.rx, q.ry, q.rz, 'XYZ');
      let min = Infinity;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        min = Math.min(min, new THREE.Vector3(sx, sy, sz).multiplyScalar(size / 2).applyEuler(e).y + q.y);
      }
      return min;
    };
    for (let p = 0; p <= 1.0001; p += 0.005) expect(lowest(p)).toBeGreaterThan(-1e-6);
    // It starts high and away, touches the table at each landing, and is up in between.
    expect(throwPose(0, rest, from, size).y).toBeGreaterThan(4 * size);
    expect(Math.hypot(throwPose(0, rest, from, size).x, throwPose(0, rest, from, size).z)).toBeGreaterThan(5 * size);
    const tops: number[] = [];
    const lands = [...THROW.land];
    for (let k = 0; k < 3; k++) {
      expect(lowest(lands[k]!)).toBeLessThan(0.01);
      let top = 0;
      for (let p = lands[k]!; p <= lands[k + 1]!; p += 0.002) top = Math.max(top, lowest(p));
      tops.push(top);
    }
    expect(tops[0]!).toBeGreaterThan(tops[1]!);
    expect(tops[1]!).toBeGreaterThan(tops[2]!);
    expect(tops[2]!).toBeGreaterThan(0.1 * size);
    expect(throwPose(0.4, rest, from, size)).toEqual(throwPose(0.4, rest, from, size));
  });

  it('the activated buildings pulse, with the die, only a pause after it has come to rest', () => {
    for (const r of rollSteps) {
      const m = r.board.timeline.steps[r.part]!.moves.find(x => x.action.type === 'ROLL_DICE')!;
      expect(diceRestAt(m.plan)).toBe(INTRO_DIE.ms);
      const others = m.plan.steps.filter(s => s.kind !== 'dice');
      expect(others.some(s => s.kind === 'pulse')).toBe(true);
      for (const s of others) expect(s.at).toBeGreaterThanOrEqual(INTRO_DIE.ms + INTRO_DIE.pauseMs);
      for (const s of others) if (s.kind === 'pulse') expect(s.withDie).toBe(true);
    }
  });

  it('the building runs only after the throw: the run is a later part, which starts after the roll part has ended', () => {
    for (const r of rollSteps) {
      const runs = [];
      // The runs this roll activates: up to the next roll of the same step (a step may roll more than once).
      for (let i = r.part + 1; i <= r.last; i++) {
        if (r.board.timeline.steps[i]!.moves.some(m => m.action.type === 'ROLL_DICE')) break;
        if (r.board.timeline.steps[i]!.moves.some(m => m.action.type === 'OPERATE_BUILDING')) runs.push(i);
      }
      if (r.part === r.last) continue; // The Plate Factory: it runs in the next step, after Next.
      expect(runs).toEqual([r.part + 1]);
      const clock = {
        t: 0, now: (): number => clock.t,
        frame: (fn: (t: number) => void): number => { frames.push(fn); return frames.length; },
        cancelFrame: (): void => undefined,
        later: (fn: () => void, ms: number): number => { timers.push({ at: clock.t + ms, fn }); return timers.length; },
        cancel: (): void => undefined,
      };
      const frames: ((t: number) => void)[] = [];
      const timers: { at: number; fn: () => void }[] = [];
      const begun: { part: number; at: number }[] = [];
      const stage: PartStage = { rest: () => undefined, begin: i => { begun.push({ part: i, at: clock.t }); }, tick: () => undefined, running: () => undefined };
      new PartRunner({ stage, clock, motion: 'normal', slowdown: INTRO_SLOWDOWN, ...boardParts(r.board) }).play(r.part, r.last);
      while (clock.t < 30_000 && begun.length < runs.length + 1) {
        clock.t += 1;
        const due = timers.filter(x => x.at <= clock.t);
        for (const x of due) timers.splice(timers.indexOf(x), 1);
        for (const x of due) x.fn();
        for (const f of frames.splice(0)) f(clock.t);
      }
      const rollTotal = stepTiming(r.board.timeline.steps[r.part]!, INTRO_SLOWDOWN, false).total;
      expect(begun[1]!.part).toBe(r.part + 1);
      expect(begun[1]!.at).toBeGreaterThanOrEqual(rollTotal + PART_GAP_MS * INTRO_SLOWDOWN);
    }
  });

  it('the throw\'s length follows INTRO_SLOWDOWN: 2.5 s at Normal, its pulses and run after it', () => {
    const r = rollSteps[0]!;
    const t = stepTiming(r.board.timeline.steps[r.part]!, INTRO_SLOWDOWN, false);
    expect(INTRO_DIE.ms * INTRO_SLOWDOWN).toBe(2500);
    expect(t.total).toBeGreaterThanOrEqual((INTRO_DIE.ms + INTRO_DIE.pauseMs + DUR.pulse) * INTRO_SLOWDOWN);
  });

  it('a guide example with a roll plays exactly as before: the game\'s tumble, same steps and times', () => {
    const tl = buildTimeline(ROLL_PLAY);
    for (const st of tl.steps) {
      for (const m of st.moves) {
        expect(m.plan).toEqual(planTransition(m.before, m.after, m.events));
        if (m.plan.roll) expect(diceRestAt(m.plan)).toBe(DUR.dice);
      }
    }
    const lay = playLayout(ROLL_PLAY, tl);
    expect(lay.side.diceScale).toBeUndefined();
    expect(lay.side.diceRolledOnly).toBeUndefined();
  });
});

// ── The roll chip, on the guide's stage with a fake view ──

let uninstall: () => void = () => undefined;
let DomStage: typeof import('../../guide/figures/playMount').DomStage;
beforeAll(async () => {
  uninstall = installFakeDom();
  ({ DomStage } = await import('../../guide/figures/playMount'));
});
afterAll(() => uninstall());

function cache(): FigureCache {
  const view: PlayView = { alive: true, ratio: 1, use: vi.fn(), show: vi.fn(), animate: vi.fn(), draw: vi.fn(() => false), where: vi.fn(() => ({ x: 0.5, y: 0.5 })), module: vi.fn(() => ({ x: 0.5, y: 0.5, w: 0.05, h: 0.05, mm: 0.003 })) };
  const r: FigureRenderer = { render: async () => null, stage: async () => view, dispose: () => undefined };
  return new FigureCache(async () => r, { setTimer: () => 0, clearTimer: () => undefined });
}

describe('the roll chip', () => {
  it('appears only once the die has come to rest, and at rest (Back, stills) the roll is shown', async () => {
    for (const r of rollSteps) {
      const fig = new FakeEl('figure'), pic = new FakeEl('div'), side = new FakeEl('div');
      fig.append(pic, side);
      const stage = new DomStage(r.board.example, r.board.timeline, pic as unknown as HTMLElement, side as unknown as HTMLElement, cache());
      expect(await stage.prepare()).toBe(true);
      const chip = (): FakeEl => side.querySelector('.g-proll')!;
      const k = INTRO_SLOWDOWN;
      stage.begin(r.part, k);
      stage.tick(r.part, 5);
      expect(chip().hidden).toBe(true);
      stage.tick(r.part, INTRO_DIE.ms * k - 20);
      expect(chip().hidden).toBe(true);
      stage.tick(r.part, INTRO_DIE.ms * k + 5);
      expect(chip().hidden).toBe(false);
      // Red rolled: the chip carries the roller's colour and name.
      expect(chip().textContent).toContain('Red');
      stage.rest(r.part);
      expect(chip().hidden).toBe(false);
      stage.dispose();
    }
  });
});
