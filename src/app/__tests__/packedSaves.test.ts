// Saved games on a device that has entries of both kinds: plain ones written by an earlier version
// and packed ones written now. The start menu lists both, resumes both, replays a finished packed
// game, deletes either, and shows an error (never an exception) for a damaged packed entry.

import { describe, expect, it } from 'vitest';
import { createMemoryHub } from '../../net/memory';
import type { SaveStore } from '../../session/store';
import { isJournalKey, journalKey, memoryStore, oldJournalKey, packStats, packedStore, saveKey } from '../../session/store';
import { PACK_MARKER } from '../../session/textPack';
import { VirtualClock, pump, settled } from '../../online/__tests__/helpers';
import type { AppDeps } from '../controller';
import { AppController } from '../controller';
import { lobbyInfo } from '../lobby';

interface World { hub: ReturnType<typeof createMemoryHub>; clock: VirtualClock }

function device(w: World, saves: SaveStore): AppController {
  const deps: AppDeps = {
    transport: () => w.hub.transport(),
    saves,
    identity: memoryStore(),
    location: { search: '', hash: '', base: 'https://example.test/fs/', clearHash: (): void => undefined },
    appVersion: 'test',
    scheduler: w.clock,
    autoplayDelayMs: 0,
    online: { randomSeed: (): number => 99, retries: 4, retryMs: 500, rejoinDelayMs: 200, welcomeTimeoutMs: 5000 },
  };
  const c = new AppController(deps);
  c.setName('Ann');
  return c;
}

async function soloGame(w: World, c: AppController, until: () => boolean): Promise<string> {
  await settled(w, c.solo());
  await pump(w.hub, w.clock, () => lobbyInfo(c.room!, 0).canStart);
  await settled(w, c.configure({ playerCount: 3, botDelayMs: 0 }));
  await pump(w.hub, w.clock, () => lobbyInfo(c.room!, 0).canStart);
  expect(await settled(w, c.start())).toBe(true);
  await pump(w.hub, w.clock, () => c.screen === 'game');
  c.toggleAutoplay();
  await pump(w.hub, w.clock, until);
  const code = c.room!.code;
  c.leave();
  return code;
}

describe('saved games on a device with plain and packed entries', () => {
  it('lists, resumes, replays and deletes both kinds; a damaged entry is an error, not an exception', async () => {
    const clock = new VirtualClock();
    const w: World = { clock, hub: createMemoryHub({ scheduler: clock }) };
    const verifyBefore = packStats.verifyFailed;

    // An earlier version of the app stored this game plain.
    const inner = memoryStore();
    const old = device(w, inner);
    const oldCode = await soloGame(w, old, () => (old.room?.seq ?? 0) >= 40);
    expect(inner.get(saveKey(oldCode))!.startsWith('{')).toBe(true);
    // That version kept the journal under the old key.
    inner.set(oldJournalKey(oldCode), inner.get(journalKey(oldCode))!);
    inner.remove(journalKey(oldCode));
    expect(inner.get(oldJournalKey(oldCode))!.startsWith('{')).toBe(true);

    // This version reads it, and plays a game to the end that it stores packed.
    const c = device(w, packedStore(inner));
    c.refreshSaves();
    expect(c.state.saves.map(s => [s.code, s.hasMoves])).toEqual([[oldCode, true]]);
    c.resumeStored(saveKey(oldCode));
    expect(c.screen).toBe('resume-setup');
    expect(c.state.resume?.save.journal?.moves.length).toBeGreaterThan(0);
    c.cancelResume();

    const code = await soloGame(w, c, () => !!c.room?.game?.gameOver);
    expect(inner.get(saveKey(code))!.startsWith(PACK_MARKER)).toBe(true);
    expect(inner.get(journalKey(code))!.startsWith(PACK_MARKER)).toBe(true);
    expect(inner.get(saveKey(oldCode))!.startsWith('{')).toBe(true); // not rewritten in bulk
    expect(inner.get(oldJournalKey(oldCode))!.startsWith('{')).toBe(true);
    c.refreshSaves();
    const listed = c.state.saves;
    expect(listed.map(s => s.code).sort()).toEqual([oldCode, code].sort());
    const finished = listed.find(s => s.code === code)!;
    expect(finished.phase).toBe('finished');
    expect(finished.hasMoves).toBe(true);
    await settled(w, c.watchSaved(finished.key));
    expect(c.screen).toBe('replay');
    const cur = c.state.replay!.cursor!;
    expect(cur.stateAt(cur.length).gameOver).toBe(true);
    c.closeReplay();

    // A damaged packed entry: left out of the list; opening it gives an error.
    inner.set(saveKey('DAMGD'), `${PACK_MARKER}ЀЁgarbage`);
    c.refreshSaves();
    expect(c.state.saves.map(s => s.code).sort()).toEqual([oldCode, code].sort());
    expect(() => c.resumeStored(saveKey('DAMGD'))).not.toThrow();
    expect(c.state.error).not.toBeNull();
    expect(c.screen).toBe('menu');
    await settled(w, c.watchSaved(saveKey('DAMGD')));
    expect(c.state.error).not.toBeNull();

    // Deleting either kind removes its save and its journal.
    c.deleteSave(saveKey(oldCode));
    c.deleteSave(saveKey(code));
    c.deleteSave(saveKey('DAMGD'));
    expect(c.state.saves).toEqual([]);
    expect(inner.keys().filter(k => k.startsWith('fs.save.') || isJournalKey(k))).toEqual([]);
    expect(packStats.verifyFailed).toBe(verifyBefore);
  }, 120_000);
});
