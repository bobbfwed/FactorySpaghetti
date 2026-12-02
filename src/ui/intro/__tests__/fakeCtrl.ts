// A stand-in for the app controller in the game-start tests: a room waiting for the introduction
// (seats Ann, Bea, Cal), and what the introduction asks of the controller, counted.

import type { AppController } from '../../../app/controller';
import type { Room } from '../../../session/room';

export interface FakeCtrl {
  screen: string; room: Room; mySeat: number | null; introPending: boolean; introWaitingForMe: boolean; introWaitingNames: string[];
  introDone: () => void; introSkipAll: () => void; showNotice: (t: string) => void;
  done: number; skipped: number; notices: string[];
}

/** `wait`: the seats still watching (default all three); `me`: this device's seat; `host`: the host's seat. */
export function fakeCtrl(over: { wait?: number[]; me?: number; host?: number; dropOnDone?: boolean } = {}): FakeCtrl {
  const wait = over.wait ?? [0, 1, 2];
  const me = over.me ?? 0;
  const room = {
    code: 'ABCDE', hostSeat: over.host ?? 0, introWait: wait,
    seats: [{ name: 'Ann' }, { name: 'Bea' }, { name: 'Cal' }],
    game: { seed: 7 },
  } as unknown as Room;
  const c: FakeCtrl = {
    screen: 'game', room, mySeat: me, done: 0, skipped: 0, notices: [],
    get introPending() { return (c.room as Room).introWait !== undefined; },
    get introWaitingForMe() { return !!c.room.introWait?.includes(c.mySeat ?? -1); },
    get introWaitingNames() { return (c.room.introWait ?? []).map(i => c.room.seats[i]!.name); },
    introDone: () => {
      c.done++;
      // As the host does: this seat leaves the list.
      if (over.dropOnDone && c.room.introWait) c.room = { ...c.room, introWait: c.room.introWait.filter(i => i !== c.mySeat) };
    },
    introSkipAll: () => { c.skipped++; },
    showNotice: (t: string) => { c.notices.push(t); },
  } as FakeCtrl;
  return c;
}

export const asCtrl = (c: FakeCtrl): AppController => c as unknown as AppController;
