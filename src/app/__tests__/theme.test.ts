// The look of the board in the app: the host's last choice is the start of their next room (online
// and solo), never of a resumed game; a replay shows the look of its game when the file says it.

import { describe, expect, it } from 'vitest';
import type { Transport } from '../../net/conn';
import type { MemoryHub } from '../../net/memory';
import { createMemoryHub } from '../../net/memory';
import type { SaveStore } from '../../session/store';
import { memoryStore } from '../../session/store';
import { VirtualClock, settled } from '../../online/__tests__/helpers';
import { NEW_GAME_THEME } from '../../themes';
import { AppController, THEME_KEY } from '../controller';

interface World { hub: MemoryHub; clock: VirtualClock }
function world(): World {
  const clock = new VirtualClock();
  return { clock, hub: createMemoryHub({ scheduler: clock, maxMessageBytes: 16_299, chunkBytes: 15 * 1024 }) };
}
function device(w: World, name: string, identity: SaveStore = memoryStore()): { ctrl: AppController; identity: SaveStore } {
  const location = { search: '', hash: '', base: 'https://example.test/fs/', clearHash(): void { location.hash = ''; } };
  const ctrl = new AppController({
    transport: (): Transport => w.hub.transport(), saves: memoryStore(), identity, location, appVersion: 'test', scheduler: w.clock,
    online: { randomSeed: (): number => 17, retries: 4, retryMs: 500, rejoinDelayMs: 200, welcomeTimeoutMs: 5000 },
  });
  ctrl.setName(name);
  return { ctrl, identity };
}

describe('the host\'s last look', () => {
  it('starts their next room and their next solo game; a guest\'s own choice says nothing about the room', async () => {
    const w = world();
    const a = device(w, 'Ann');
    await settled(w, a.ctrl.host());
    expect(a.ctrl.room!.settings.theme).toBe(NEW_GAME_THEME);
    expect(a.identity.get(THEME_KEY)).toBeNull();
    expect(await settled(w, a.ctrl.setTheme('survey'))).toBe(true);
    expect(a.identity.get(THEME_KEY)).toBe('survey');

    const b = device(w, 'Bea');
    b.identity.set(THEME_KEY, 'frost');
    await settled(w, b.ctrl.join(a.ctrl.state.online!.code));
    expect(b.ctrl.room!.settings.theme).toBe('survey');
    // A guest cannot choose, and a refused choice is not remembered.
    expect(await settled(w, b.ctrl.setTheme('colony'))).toBe(false);
    expect(b.identity.get(THEME_KEY)).toBe('frost');
    b.ctrl.leave();
    a.ctrl.leave();

    await settled(w, a.ctrl.host());
    expect(a.ctrl.room!.settings.theme).toBe('survey');
    a.ctrl.leave();
    await settled(w, a.ctrl.solo());
    expect(a.ctrl.room!.settings).toMatchObject({ theme: 'survey', stepTimeoutMs: 0 });
  });

  it('something unknown stored on the device is the look of new games; the 3D-printed one chosen before stays', async () => {
    const w = world();
    const a = device(w, 'Ann');
    a.identity.set(THEME_KEY, 'volcano');
    await settled(w, a.ctrl.host());
    expect(a.ctrl.room!.settings.theme).toBe(NEW_GAME_THEME);
    a.ctrl.leave();
    a.identity.set(THEME_KEY, 'printed');
    await settled(w, a.ctrl.host());
    expect(a.ctrl.room!.settings.theme).toBe('printed');
  });

  it('a remembered choice of the look that left the game (Mainboard) is the look of new games', async () => {
    const w = world();
    const a = device(w, 'Ann');
    a.identity.set(THEME_KEY, 'mainboard');
    await settled(w, a.ctrl.host());
    expect(a.ctrl.room!.settings.theme).toBe(NEW_GAME_THEME);
    a.ctrl.leave();
  });

  it('a resumed game keeps its own look, whatever the device chose since', async () => {
    const w = world();
    const a = device(w, 'Ann');
    await settled(w, a.ctrl.solo());
    await settled(w, a.ctrl.setTheme('survey'));
    expect(await settled(w, a.ctrl.start())).toBe(true);
    const { text } = (await settled(w, a.ctrl.saveFile()))!;
    a.identity.set(THEME_KEY, 'frost');
    await settled(w, a.ctrl.watchThisGame());
    expect(a.ctrl.state.replay).toMatchObject({ kind: 'this-game', theme: 'survey' });
    a.ctrl.closeReplay();
    // The save opened as a replay shows its look; a replay file says none.
    const replay = a.ctrl.replayFile()!;
    await settled(w, a.ctrl.openReplayText(text, 'file'));
    expect(a.ctrl.state.replay).toMatchObject({ kind: 'save', theme: 'survey' });
    a.ctrl.closeReplay();
    await settled(w, a.ctrl.openReplayText(replay.text, 'file'));
    expect(a.ctrl.state.replay!.kind).toBe('replay');
    expect(a.ctrl.state.replay!.theme).toBeUndefined();
    a.ctrl.closeReplay();
    a.ctrl.leave();

    await settled(w, a.ctrl.loadSaveText(text, 'file'));
    await settled(w, a.ctrl.hostResume());
    expect(a.ctrl.room!.settings.theme).toBe('survey');
  });
});
