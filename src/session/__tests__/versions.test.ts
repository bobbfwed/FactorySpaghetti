// Players on different versions of the game in one room (point 4 of the phone-session lessons).
// `hello` and the host's answer carry the app version. A joining page of another version does not
// play: it is told the host's version, and the host hears who needs to refresh. A page that sends
// no version (an older build) is refused with the refusal an older build already shows.

import { describe, it, expect } from 'vitest';
import { HostSession } from '../hostSession';
import { ClientSession } from '../clientSession';
import { PROTOCOL } from '../protocol';
import { memoryPair } from '../memoryConn';
import { versionMismatchText } from '../versionText';
import { refusedVersionText } from '../../app/controller';
import { ManualScheduler, settle } from './helpers';

function hostOn(app: string): { host: HostSession; sched: ManualScheduler } {
  const sched = new ManualScheduler();
  const host = new HostSession({ code: 'VERSN', hostName: 'Ann', hostToken: 'tok-ann-0123456789', scheduler: sched, appVersion: app });
  new ClientSession(host.connectLocal(), { name: 'Ann', token: 'tok-ann-0123456789', appVersion: app });
  return { host, sched };
}

function joinOn(host: HostSession, app: string): ClientSession {
  const [a, b] = memoryPair();
  host.accept(a);
  return new ClientSession(b, { name: 'Bea', token: 'tok-bea-0123456789', appVersion: app });
}

describe('versions at joining', () => {
  it('the same build joins', async () => {
    const { host, sched } = hostOn('0.2.3+aaaaaaa');
    const bea = joinOn(host, '0.2.3+aaaaaaa');
    await settle();
    await sched.advance(50);
    expect(bea.status).toBe('joined');
    host.dispose();
  });

  it('another build of the same release is refused too: "a different copy"', async () => {
    const { host, sched } = hostOn('0.2.3+aaaaaaa');
    const heard: Array<{ name: string; app: string | null }> = [];
    host.onVersionRefused(r => heard.push(r));
    const bea = joinOn(host, '0.2.3+bbbbbbb');
    await settle();
    await sched.advance(50);
    expect(bea.status).toBe('closed');
    expect(bea.closedWhy).toBe('version');
    expect(heard).toEqual([{ name: 'Bea', app: '0.2.3+bbbbbbb' }]);
    expect(versionMismatchText(bea.hostApp, '0.2.3+bbbbbbb'))
      .toBe('The host is on a different copy of 0.2.03 than you. Everyone refresh the page, then join again.');
    expect(refusedVersionText('Bea', '0.2.3+bbbbbbb', '0.2.3+aaaaaaa'))
      .toBe('Bea could not join: their copy of 0.2.03 differs from yours. Everyone refresh the page, then join again.');
    host.dispose();
  });

  it('another release is refused: the page learns the host\'s version, the host learns who must refresh', async () => {
    const { host, sched } = hostOn('0.2.2+aaaaaaa');
    const heard: Array<{ name: string; app: string | null }> = [];
    host.onVersionRefused(r => heard.push(r));
    const bea = joinOn(host, '0.2.3+bbbbbbb');
    await settle();
    await sched.advance(50);
    expect(bea.status).toBe('closed');
    expect(bea.closedWhy).toBe('version');
    expect(bea.hostApp).toBe('0.2.2+aaaaaaa');
    expect(heard).toEqual([{ name: 'Bea', app: '0.2.3+bbbbbbb' }]);
    expect(host.room.seats.filter(s => s.kind === 'human')).toHaveLength(1);
    expect(versionMismatchText(bea.hostApp, '0.2.3+bbbbbbb'))
      .toBe('The host is on 0.2.02 and you are on 0.2.03. Everyone refresh the page, then join again.');
    host.dispose();
  });

  it('a page that sends no version is refused with "version", which older builds already explain', async () => {
    const { host, sched } = hostOn('0.2.3+aaaaaaa');
    const [a, b] = memoryPair();
    host.accept(a);
    const got: unknown[] = [];
    b.onmessage = (m): void => { got.push(m); };
    b.send({ t: 'hello', v: PROTOCOL, name: 'Old', token: 'tok-old-0123456789' });
    await settle();
    await sched.advance(50);
    expect(got).toEqual([{ t: 'closed', why: 'version', app: '0.2.3+aaaaaaa' }]);
    host.dispose();
  });

  it('a host whose answer names another release is not played with either', async () => {
    const [a, b] = memoryPair();
    const bea = new ClientSession(b, { name: 'Bea', token: 'tok-bea-0123456789', appVersion: '0.2.3+bbbbbbb' });
    a.onmessage = (): void => undefined;
    const sched = new ManualScheduler();
    const other = new HostSession({ code: 'VERSX', hostName: 'Ann', hostToken: 'tok-ann-0123456789', scheduler: sched, appVersion: '0.2.4+ccccccc' });
    a.send({ t: 'welcome', v: PROTOCOL, seat: 1, room: other.room, now: 0, app: '0.2.4+ccccccc' });
    await settle();
    expect(bea.status).toBe('closed');
    expect(bea.closedWhy).toBe('version');
    expect(bea.hostApp).toBe('0.2.4+ccccccc');
    other.dispose();
  });
});
