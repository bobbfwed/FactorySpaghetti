// The time limit for each step in saves: the setting travels in a save link and a save file (its
// running deadline never does), and a game saved by app 0.2.0, which has no such setting, loads with
// the limit off and goes on as it was; the host may switch it on before continuing.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import type { Room } from '../room';
import { activeSeat, defaultSettings } from '../room';
import { packLink, packSaveFile, readSaveFile, toSave, unpackLink, validateSave, type SaveEnvelope } from '../save';
import { LAYOUT_REVISION, encodeSave } from '../linkCodec';
import { STEP_TIMEOUT_MS } from '../../engine/config';
import { ManualScheduler, findState, playingRoom, settle } from './helpers';

/**
 * A save link made by the code of app 0.2.0 (commit da8d4ef, link layout revision 6): a 2-player game
 * of the classic Smart Bot (sampledGames.greedyGame(2, 21, 40), move 21, in the actions step of round
 * 2; roomAt variant 0, room OLDTL, Ann and Bea people). Kept as text.
 */
const LINK_0_2_0 = 'v2.sJICYAPi17rKzaMC4yLjArODg1MDY1ZoGzMcm5kbHBoRSemIiomIBABkFubgAQkSEwuTo0N7Y3trK7kCW0tzO5tjK8kACAD9EC4ggIX8KFkEwqLdHb-8KAAmYYBlIMYyDGMRgVDaZ6vGEEICIJDoSpbGufCMhl2GAAAFIE4BsAAAgIglMdCVLY1z4RkPYZAAAUgABsAAAWDCMQBMAA9VhA0g0uoCAHRqJAADGQiIBOEBGNgR1IGAAKXAAABZ4AAAGFAAA2AEUy3oxBY9wElE0yiIGs8EYiKQsJRNO4CWPMOBAQhA2ZYYYiMtLNDenMBkGqYJjmrQ5UjdrAExXxkBAbFF6GAEBASRKAgAQAAAAEhBcBEAADKSSBc';
/** The same game as a save file made by app 0.2.0 (compressed form, with its journal). */
const FILE_0_2_0 = readFileSync(new URL('./fixtures/save-0.2.0.fsgame', import.meta.url), 'utf8');

/** Resume a save as its host (Ann, seat 0) and continue it. */
async function resume(save: SaveEnvelope, setStep?: number): Promise<{ host: HostSession; sched: ManualScheduler; ann: ClientSession }> {
  const sched = new ManualScheduler();
  const host = new HostSession({ code: 'RESUM', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: save.room, mode: 'resume', hostSeat: 0, scheduler: sched });
  const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789', now: (): number => sched.now() });
  await settle();
  if (setStep !== undefined) expect(await ann.configure({ stepTimeoutMs: setStep })).toEqual({ ok: true });
  expect(await ann.resumeGame()).toEqual({ ok: true });
  return { host, sched, ann };
}

describe('a game saved by app 0.2.0 loads with the time limit for each step off', () => {
  for (const [what, open] of [
    ['save link', (): Promise<SaveEnvelope> => unpackLink(LINK_0_2_0)],
    ['save file', (): Promise<SaveEnvelope> => readSaveFile(FILE_0_2_0)],
  ] as const) {
    it(`a ${what}: it loads, has no step limit, and nothing is timed for the players`, async () => {
      const save = await open();
      expect(save.app).toBe('0.2.0+885065f');
      expect(save.room.code).toBe('OLDTL');
      expect('stepTimeoutMs' in save.room.settings).toBe(false);
      const g = save.room.game!;
      expect(g.phase).toBe('actions');
      const { host, sched } = await resume(save);
      expect(host.room.settings.stepTimeoutMs).toBe(0);
      expect(host.room.stepDeadline).toBeUndefined();
      // Ann's or Bea's turn: whoever it is, no step of theirs is timed (Bea is away; the game waits for her).
      expect(activeSeat(host.room.game)).toBe(activeSeat(g));
      const seq = host.room.seq;
      await sched.advance(30 * 60_000);
      expect(host.room.seq).toBe(seq);
    });

    it(`a ${what}: the host may switch the limit on before continuing`, async () => {
      const save = await open();
      const { host, sched } = await resume(save, 40_000);
      expect(host.room.settings.stepTimeoutMs).toBe(40_000);
      const active = activeSeat(host.room.game)!;
      expect(host.room.stepDeadline).toEqual({ seat: active, at: sched.now() + 40_000 });
    });
  }
});

describe('the setting travels in saves; the running deadline does not', () => {
  const game = findState(2, s => s.phase === 'actions' && s.pendingFactoryOps.length === 0 && s.round >= 2);
  const roomWith = (stepTimeoutMs: number): Room => ({
    ...playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, { stepTimeoutMs }),
    stepDeadline: { seat: activeSeat(game)!, at: 1_234_567 },
  });
  const META = { savedAt: 1_766_000_000_000, app: '0.2.1+abc1234' };

  for (const ms of [0, 40_000, STEP_TIMEOUT_MS, 300_000, 12_345, 1_234_000]) {
    it(`${ms} ms: a save link and a save file keep it`, async () => {
      const room = roomWith(ms);
      const link = toSave(room, META, { forLink: true });
      expect(link.room.stepDeadline).toBeUndefined();
      expect(link.room.settings.stepTimeoutMs).toBe(ms);
      const packed = await packLink(link);
      expect(packed.startsWith('v2.')).toBe(true);
      const back = await unpackLink(packed);
      expect(JSON.stringify(back)).toBe(JSON.stringify(link));
      expect(back.room.settings.stepTimeoutMs).toBe(ms);

      const file = toSave(room, META);
      expect(file.room.stepDeadline).toBeUndefined();
      const fromFile = await readSaveFile(await packSaveFile(file));
      expect(fromFile.room.settings.stepTimeoutMs).toBe(ms);
      expect(fromFile.room.stepDeadline).toBeUndefined();
    });
  }

  it('a link is written in the layout revision of today, and a resumed game uses the saved setting', async () => {
    const save = toSave(roomWith(50_000), META, { forLink: true });
    expect(LAYOUT_REVISION).toBeGreaterThanOrEqual(7);
    expect(encodeSave(save)![0]! >> 3).toBe(LAYOUT_REVISION << 1);
    const { host, sched } = await resume(await unpackLink(await packLink(save)));
    expect(host.room.settings.stepTimeoutMs).toBe(50_000);
    expect(host.room.stepDeadline).toEqual({ seat: activeSeat(game)!, at: sched.now() + 50_000 });
  });

  it('a setting that is not a number is dropped: the game loads with the limit off', async () => {
    const save = toSave(roomWith(40_000), META);
    const bad = JSON.parse(JSON.stringify(save)) as SaveEnvelope;
    (bad.room.settings as unknown as Record<string, unknown>).stepTimeoutMs = 'soon';
    const checked = validateSave(bad);
    expect('stepTimeoutMs' in checked.room.settings).toBe(false);
    const { host } = await resume(checked);
    expect(host.room.settings.stepTimeoutMs).toBe(0);
  });

  it('time limits out of the lobby\'s ranges in a link or a file (damaged or made up) load clamped to them', async () => {
    const wild = { ...roomWith(0), settings: { ...roomWith(0).settings, stepTimeoutMs: 5_000_000_000, roundEndTimeoutMs: 1e12, factoryOpTimeoutMs: -5 } };
    const fromLink = await unpackLink(await packLink(toSave(wild, META, { forLink: true })));
    const fromFile = await readSaveFile(await packSaveFile(toSave(wild, META)));
    for (const save of [fromLink, fromFile]) {
      expect(save.room.settings.stepTimeoutMs).toBe(5_000_000_000); // as written; the host clamps it
      const { host, sched } = await resume(save);
      expect(host.room.settings).toMatchObject({ stepTimeoutMs: 300_000, roundEndTimeoutMs: 600_000, factoryOpTimeoutMs: 0 });
      expect(host.room.stepDeadline).toEqual({ seat: activeSeat(game)!, at: sched.now() + 300_000 });
    }
  });

  it('a new game has it on at 90 seconds', () => {
    expect(defaultSettings().stepTimeoutMs).toBe(90_000);
  });
});
