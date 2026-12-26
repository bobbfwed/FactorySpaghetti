// The look of the board (RoomSettings.theme): the host's choice, in the lobby and during a game,
// reaches everyone; it travels in saves and to a new host; saves from before it, and themes this
// version does not know, show the 3D-printed look.

import { describe, it, expect } from 'vitest';
import type { Room } from '../room';
import { activeSeat, defaultSettings } from '../room';
import { HostSession } from '../hostSession';
import { ClientSession, promoteToHost } from '../clientSession';
import { packLink, packSaveFile, readSaveFile, toSave, unpackLink, validateSave, type SaveEnvelope } from '../save';
import { LAYOUT_REVISION, encodeSave } from '../linkCodec';
import { normalizeSettings } from '../pacing';
import { NEW_GAME_THEME, THEMES, UNSAID_THEME, isThemeId, themeOf } from '../../themes';
import { ManualScheduler, findState, join, newLobby, playingRoom, settle } from './helpers';

/** A save link made by the code of app 0.2.4 (link layout revision 7), a 2-player game in its actions step. Kept as text. */
const LINK_0_2_4 = 'v2.sIICcAPi17rKzaMC4yLjQrMjRmNDZhN4MhkYGpucmTIRSknp6agoBABkFubgAQZCZWEgAQAfogXEEBC_hQsgnsgAAC2jt_eFAATMMAykGMZBjGIwAhFM9XjCCEBEEpjoSpbGufCMh7EEEACkAANgABCBEEh0JUtjXPhGQy7EAAACkCcA2AAATBhGIAmAAOrECAAJG0GF1EQAqIRMAAaykBAHwgIxsIOsDLgAAEngAAAsUAAAbALgE5UYlqS843IBAjWBEUyMUCAaNJUCcF5zKYsgIQgZMiUtwRvlhWMyXEyTwjKjskwwhUOqgNGY4LmDAdhhyKCEAJIjAQAIAAAACQhuAYAAhm5zfA';
/** A save link made by app 0.2.5 as first released (commit 592a4bb), its look Mainboard. Kept as text. */
const LINK_MAINBOARD = 'v2.sIMCgAPi17rKzaMC4yLjUrNTkyYTRiYoMhkYGpucmTIRSknp6agoBABkFubgAQZCZWEgAQAfogXEEBC_hQsgn2gAGAAto7f3hQAEzDAMpBjGQYxiMAIRTPV4wghARBKY6EqWxrnwjIexBBAApAADYAAQgRBIdCVLY1z4RkMuxAAAApAnANgAAEwYRiAJgADqxAgACRtBhdREAKiETAAGspAQB8ICMbCDrAy4AABJ4AAALFAAAGwC4BOVGJakvONyAQI1gRFMjFAgGjSVAnBecymLICEIGTIlLcEb5YVjMlxMk8Iyo7JMMIVDqoDRmOC5gwHYYcighACSIwEACAAAAAkIbgGAACYzQ7c';
const META = { savedAt: 1_766_000_000_000, app: '0.2.5+abc1234' };
const game = findState(2, s => s.phase === 'actions' && s.pendingFactoryOps.length === 0 && s.round >= 2);
const roomWith = (theme: Room['settings']['theme']): Room =>
  playingRoom(game, [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Bea' }], 0, { theme });
const resumed = (save: SaveEnvelope): HostSession =>
  new HostSession({ code: 'RESUM', hostName: 'Ann', hostToken: 'tok-ann-0123456789', room: save.room, mode: 'resume', hostSeat: 0, scheduler: new ManualScheduler() });

describe('the host chooses the look of the board', () => {
  it('a new room has Regolith Colony, the first of the list; a room that says no look has the 3D-printed one', () => {
    expect([defaultSettings().theme, NEW_GAME_THEME, THEMES[0]!.id]).toEqual(['colony', 'colony', 'colony']);
    const old: Partial<Room['settings']> = defaultSettings();
    delete old.theme;
    expect([normalizeSettings(old as Room['settings']).theme, UNSAID_THEME]).toEqual(['printed', 'printed']);
  });

  it('in the lobby: everyone hears it, nobody has to be ready again, and only the host may', async () => {
    const { host, me } = await newLobby({ settings: { playerCount: 2 } });
    const bea = join(host, 'Bea', 'tok-bea-0123456789').client;
    await settle();
    expect((await bea.setReady(true)).ok).toBe(true);
    for (const t of THEMES) {
      expect(await me.configure({ theme: t.id })).toEqual({ ok: true });
      await settle();
      expect(bea.room!.settings.theme).toBe(t.id);
      expect(me.room!.settings.theme).toBe(t.id);
    }
    expect(bea.room!.seats[1]!.ready).toBe(true);
    expect(await bea.configure({ theme: 'survey' })).toMatchObject({ ok: false, error: { code: 'NOT_HOST' } });
    expect(host.room.settings.theme).toBe('frost');
    host.dispose();
  });

  it('refuses a look that does not exist, and changes nothing else of that request', async () => {
    const { host, me } = await newLobby();
    for (const bad of ['', 'gold', 'toString', 'mainboard', 3, null, {}, ['frost']]) {
      expect(await me.configure({ theme: bad as never, playerCount: 2 })).toMatchObject({ ok: false, error: { code: 'BAD_SETTINGS' } });
    }
    expect(host.room.settings).toMatchObject({ theme: NEW_GAME_THEME, playerCount: 4 });
    host.dispose();
  });

  it('during a game and at its end: everyone hears it, no move is counted, the rest stays the lobby\'s', async () => {
    const { host, me } = await newLobby({ settings: { playerCount: 2, stepTimeoutMs: 0 } });
    const bea = join(host, 'Bea', 'tok-bea-0123456789').client;
    await settle();
    for (const c of [me, bea]) expect((await c.setReady(true)).ok).toBe(true);
    expect((await me.start()).ok).toBe(true);
    await settle();
    const { seq, log } = host.room;
    expect(await me.configure({ theme: 'survey' })).toEqual({ ok: true });
    await settle();
    expect(bea.room!.phase).toBe('playing');
    expect(bea.room!.settings.theme).toBe('survey');
    expect(host.room.seq).toBe(seq);
    expect(host.room.log).toEqual(log);
    expect(await bea.configure({ theme: 'frost' })).toMatchObject({ ok: false, error: { code: 'NOT_HOST' } });
    expect(await me.configure({ theme: 'frost', stepTimeoutMs: 40_000 })).toMatchObject({ ok: false, error: { code: 'NOT_IN_LOBBY' } });
    expect(host.room.settings.theme).toBe('survey');
    host.dispose();
  });

  it('a new look does not start a bot\'s pause again', async () => {
    const { host, sched, me } = await newLobby({ settings: { playerCount: 2, botSpeed: 'fast', botDelayMs: 1000 } });
    await me.setSeat(1, 'bot', 'greedy');
    await me.setReady(true);
    expect((await me.start()).ok).toBe(true);
    await me.setAutopilot(0, true);
    await settle();
    const seq = host.room.seq;
    await sched.advance(900);
    expect(host.room.seq).toBe(seq);
    expect(await me.configure({ theme: 'survey' })).toEqual({ ok: true });
    await sched.advance(150);
    expect(host.room.seq).toBe(seq + 1);
    host.dispose();
  });

  it('while a resumed game waits for the host', async () => {
    const host = resumed(toSave(roomWith('frost'), META));
    expect(host.room.hold).toBe(true);
    const ann = new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789' });
    await settle();
    expect(await ann.configure({ theme: 'survey' })).toEqual({ ok: true });
    expect(host.room.settings.theme).toBe('survey');
    host.dispose();
  });

  it('stays when another player takes over as host', async () => {
    const { host, me } = await newLobby({ settings: { playerCount: 2 } });
    const bea = join(host, 'Bea', 'tok-bea-0123456789').client;
    await settle();
    for (const c of [me, bea]) await c.setReady(true);
    await me.start();
    await me.configure({ theme: 'frost' });
    await settle();
    const room = bea.room!;
    host.dispose();
    const next = promoteToHost(room, 1, { hostToken: 'tok-bea-0123456789', scheduler: new ManualScheduler() });
    expect(next.room.hostSeat).toBe(1);
    expect(next.room.settings.theme).toBe('frost');
    next.dispose();
  });
});

describe('the look in saves', () => {
  for (const t of THEMES) {
    it(`${t.id}: a save file and a save link keep it, and a resumed game has it`, async () => {
      const file = await readSaveFile(await packSaveFile(toSave(roomWith(t.id), META)));
      const link = toSave(roomWith(t.id), META, { forLink: true });
      const packed = await packLink(link);
      expect(packed.startsWith('v2.')).toBe(true);
      const back = await unpackLink(packed);
      expect(JSON.stringify(back)).toBe(JSON.stringify(link));
      for (const save of [file, back]) {
        expect(save.room.settings.theme).toBe(t.id);
        const host = resumed(save);
        expect(host.room.settings.theme).toBe(t.id);
        // Saved again (the automatic save of the resumed game), the link stays compact.
        const again = toSave(host.room, META, { forLink: true });
        expect(JSON.stringify(await unpackLink(await packLink(again)))).toBe(JSON.stringify(again));
        host.dispose();
      }
    });
  }

  it('a link of app 0.2.4 (layout revision 7) still opens, with the 3D-printed look; written again it opens too', async () => {
    const save = await unpackLink(LINK_0_2_4);
    expect(save.app).toBe('0.2.4+24f46a7');
    expect('theme' in save.room.settings).toBe(false);
    expect(save.room.settings.stepTimeoutMs).toBe(50_000);
    expect(activeSeat(save.room.game)).toBe(activeSeat(game));
    const host = resumed(save);
    expect(host.room.settings.theme).toBe('printed');
    host.dispose();
    expect(LAYOUT_REVISION).toBe(8);
    const packed = await packLink(save);
    expect(packed.startsWith('v2.')).toBe(true);
    expect(JSON.stringify(await unpackLink(packed))).toBe(JSON.stringify(save));
  });

  it('costs a link one byte', () => {
    const withLook = encodeSave(toSave(roomWith('frost'), META, { forLink: true }))!;
    const none = toSave(roomWith('printed'), META, { forLink: true });
    delete (none.room.settings as Partial<Room['settings']>).theme;
    expect(encodeSave(none)!.length).toBe(withLook.length);
  });

  it('the look that left the game (Mainboard): a link, a save file, a report and a room that name it show Orbital Survey', async () => {
    expect([isThemeId('mainboard'), themeOf('mainboard'), THEMES.some(t => t.name === 'Mainboard')]).toEqual([false, 'survey', false]);
    const raw = JSON.parse(JSON.stringify(toSave(roomWith('frost'), META))) as SaveEnvelope;
    (raw.room.settings as unknown as Record<string, unknown>).theme = 'mainboard';
    const link = await unpackLink(LINK_MAINBOARD);
    expect(link.app).toBe('0.2.5+592a4bb');
    for (const save of [link, await readSaveFile(await packSaveFile(raw)), validateSave(raw)]) {
      expect(save.room.settings.theme).toBe('survey');
      const host = resumed(save);
      expect(host.room.settings.theme).toBe('survey');
      // Written again, it names Orbital Survey.
      expect((await unpackLink(await packLink(toSave(host.room, META, { forLink: true })))).room.settings.theme).toBe('survey');
      host.dispose();
    }
    // A room as the released version holds it (hand-over to a new host), and a report's room.
    expect(normalizeSettings({ ...defaultSettings(), theme: 'mainboard' as never }).theme).toBe('survey');
    const next = promoteToHost(raw.room, 1, { hostToken: 'tok-bea-0123456789', scheduler: new ManualScheduler() });
    expect(next.room.settings.theme).toBe('survey');
    next.dispose();
  });

  it('a look this version does not know (a newer version, a damaged file): the save loads with the 3D-printed one', () => {
    for (const odd of ['volcano', 7, null, { id: 'frost' }]) {
      const raw = JSON.parse(JSON.stringify(toSave(roomWith('frost'), META))) as SaveEnvelope;
      (raw.room.settings as unknown as Record<string, unknown>).theme = odd;
      const save = validateSave(raw);
      expect('theme' in save.room.settings).toBe(false);
      const host = resumed(save);
      expect(host.room.settings.theme).toBe('printed');
      host.dispose();
      expect(normalizeSettings({ ...defaultSettings(), theme: odd as never }).theme).toBe('printed');
      expect(themeOf(odd)).toBe('printed');
    }
  });
});
