// What a player sees of the phone-session fixes (points 2 to 4): the words and buttons for a page of
// another version, a page replaced by another tab of the same device, the host's own device opening
// the invite link, and "Sending…" / "Not connected" while a request has no answer.

import { describe, expect, it } from 'vitest';
import type { Transport } from '../../net/conn';
import type { MemoryHub } from '../../net/memory';
import { createMemoryHub } from '../../net/memory';
import type { SaveStore } from '../../session/store';
import { memoryStore } from '../../session/store';
import { VirtualClock, pump, settled } from '../../online/__tests__/helpers';
import type { AppDeps } from '../controller';
import { AppController, NOT_CONNECTED_TEXT, SENDING_TEXT } from '../controller';
import { HOST_DEVICE_TEXT, REPLACED_TEXT } from '../../online/onlineRoom';

interface World { hub: MemoryHub; clock: VirtualClock }

function world(): World {
  const clock = new VirtualClock();
  return { clock, hub: createMemoryHub({ scheduler: clock, maxMessageBytes: 16_299, chunkBytes: 15 * 1024 }) };
}

let seed = 5;

function device(w: World, name: string, o: { app?: string; identity?: SaveStore } = {}): AppController {
  const deps: AppDeps = {
    transport: (): Transport => w.hub.transport(),
    saves: memoryStore(),
    identity: o.identity ?? memoryStore(),
    location: { search: '', hash: '', base: 'https://example.test/fs/', clearHash(): void { /* nothing */ } },
    appVersion: o.app ?? 'test',
    scheduler: w.clock,
    online: { randomSeed: (): number => seed++, retries: 4, retryMs: 500, rejoinDelayMs: 200, welcomeTimeoutMs: 5000 },
  };
  const ctrl = new AppController(deps);
  ctrl.setName(name);
  return ctrl;
}

const run = <T>(w: World, p: Promise<T>): Promise<T> => settled(w, p);

describe('a page of another version', () => {
  it('is told both versions with a Refresh button; the host hears who must refresh', async () => {
    const w = world();
    const ann = device(w, 'Ann', { app: '0.2.2+aaaaaaa' });
    await run(w, ann.host());
    const bea = device(w, 'Bea', { app: '0.2.3+bbbbbbb' });
    await run(w, bea.join(ann.state.online!.code));
    expect(bea.state.online).toBeNull();
    expect(bea.state.error).toBe('The host is on 0.2.02 and you are on 0.2.03. Everyone refresh the page, then join again.');
    expect(bea.state.errorReload).toBe(true);
    expect(ann.state.notice).toBe('Bea could not join: their game is version 0.2.03 and yours is 0.2.02. Everyone refresh the page, then join again.');
    bea.dismissError();
    expect(bea.state.errorReload).toBe(false);
  });
});

describe('two tabs of one device', () => {
  it('the older tab says "You joined from another tab or device" and can play here instead', async () => {
    const w = world();
    const ann = device(w, 'Ann');
    await run(w, ann.host());
    await run(w, ann.configure({ playerCount: 3 }));
    const code = ann.state.online!.code;
    const identity = memoryStore(); // one device: one device token
    const tab1 = device(w, 'Bea', { identity });
    await run(w, tab1.join(code));
    const tab2 = device(w, 'Bea', { identity });
    await run(w, tab2.join(code));
    await pump(w.hub, w.clock, () => tab1.banner?.kind === 'closed');
    expect(tab1.banner).toEqual({ kind: 'closed', text: REPLACED_TEXT, actions: ['play-here', 'menu'] });
    expect(tab2.mySeat).toBe(1);
    expect(ann.room!.seats.filter(s => s.kind === 'human').map(s => s.name)).toEqual(['Ann', 'Bea']);
    await run(w, tab1.playHere());
    await pump(w.hub, w.clock, () => tab2.banner?.kind === 'closed' && tab1.state.online?.client.status === 'joined');
    expect(tab1.mySeat).toBe(1);
    expect(tab1.banner).toBeNull();
    expect(tab2.banner?.actions).toEqual(['play-here', 'menu']);
  });

  it('the host\'s own device opening the invite link is told it already hosts; the host plays on', async () => {
    const w = world();
    const identity = memoryStore();
    const ann = device(w, 'Ann', { identity });
    await run(w, ann.host());
    const again = device(w, 'Ann', { identity });
    await run(w, again.join(ann.state.online!.code));
    expect(again.state.error).toBe(HOST_DEVICE_TEXT);
    expect(ann.banner).toBeNull();
    expect(ann.room!.seats.filter(s => s.kind === 'human')).toHaveLength(1);
  });
});

describe('a request without an answer', () => {
  it('shows "Sending…", then "Not connected" while the page joins again by itself', async () => {
    const w = world();
    const ann = device(w, 'Ann');
    await run(w, ann.host());
    await run(w, ann.configure({ playerCount: 2 }));
    const bea = device(w, 'Bea');
    await run(w, bea.join(ann.state.online!.code));
    w.hub.links()[0]!.mute('to-joiner');
    const seen: string[] = [];
    bea.subscribe(() => { const t = bea.banner?.text; if (t && seen[seen.length - 1] !== t) seen.push(t); });
    expect(await run(w, bea.setReady(true))).toBe(true);
    expect(seen.slice(0, 2)).toEqual([SENDING_TEXT, NOT_CONNECTED_TEXT]);
    expect(bea.banner).toBeNull();
    expect(ann.room!.seats[1]).toMatchObject({ connected: true, ready: true });
  });
});
