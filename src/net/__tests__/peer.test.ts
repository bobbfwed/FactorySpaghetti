// The PeerJS transport's configuration and error mapping. (The transport itself needs a browser
// and the public broker; it is exercised by the real-network smoke test, not here.)
import { describe, it, expect, vi } from 'vitest';
import {
  PEER_CHUNK_BYTES, PUBLIC_ICE_SERVERS, STUN_SERVERS, hostErrorKind, hostPeerId, iceServers, joinErrorKind,
  joinTimeoutKind, joinerPeerId,
} from '../peer';
import { RelayCheck, relayDeps } from '../relayCheck';
import { OWN_RELAY, OWN_RELAY_PROBLEM, RELAY, SPARE_RELAY, USE_METERED_RELAY, relayIceServer, relayProblem } from '../relay';

describe('PeerJS transport settings', () => {
  it('names the host after the code and gives joiners random ids', () => {
    expect(hostPeerId('kqmtv')).toBe('factory-spaghetti-v1-KQMTV');
    const a = joinerPeerId();
    expect(a).toMatch(/^factory-spaghetti-v1-j-[0-9a-f]{16}$/);
    expect(joinerPeerId()).not.toBe(a);
  });

  it('splits below the PeerJS limit of 16,300 bytes', () => {
    expect(PEER_CHUNK_BYTES).toBe(15 * 1024);
    expect(PEER_CHUNK_BYTES).toBeLessThan(16_300);
  });

  it('uses Google and Cloudflare STUN and the public PeerJS TURN, every TURN entry with credentials', () => {
    const urls = PUBLIC_ICE_SERVERS.flatMap(s => [s.urls].flat());
    expect(urls).toEqual(expect.arrayContaining([
      'stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478', 'turn:eu-0.turn.peerjs.com:3478',
    ]));
    for (const s of PUBLIC_ICE_SERVERS) {
      if ([s.urls].flat().some(u => u.startsWith('turn'))) expect(s.username && s.credential).toBeTruthy();
    }
  });

  it('uses our own relay alone while it answers, and the spare and public ones while it does not', () => {
    // Both logins are complete, also while ours is switched off.
    for (const relay of [RELAY, SPARE_RELAY]) {
      expect(relayProblem(relay)).toBeNull();
      expect(relay.urls.every(u => /^turns?:/.test(u))).toBe(true);
    }
    const own = relayIceServer(RELAY);
    const hosts = (list: RTCIceServer[]): string[] => list.flatMap(s => s.urls).filter(u => u.startsWith('turn')).map(u => u.split(':')[1]!);
    expect(iceServers(true, own)).toEqual([own, ...STUN_SERVERS]);
    expect(new Set(hosts(iceServers(true, own))).size).toBe(1);
    expect(iceServers(true, own).flatMap(s => s.urls).length).toBeLessThan(5); // browsers take longer from five on
    expect(iceServers(false, own)).toEqual([relayIceServer(SPARE_RELAY), ...PUBLIC_ICE_SERVERS]);
    expect(hosts(iceServers(false, own))).not.toContain(hosts(iceServers(true, own))[0]);
  });

  // (Holds whichever way the switch stands.)
  it('never contacts our relay while USE_METERED_RELAY is off', async () => {
    const opened = vi.fn();
    vi.stubGlobal('RTCPeerConnection', class { constructor() { opened(); throw new Error('not in this test'); } });
    try {
      const check = new RelayCheck(relayDeps(OWN_RELAY));
      check.look();
      await check.ready();
      expect(opened).toHaveBeenCalledTimes(USE_METERED_RELAY ? 1 : 0);
    } finally { vi.unstubAllGlobals(); }
    expect(OWN_RELAY).toEqual(USE_METERED_RELAY ? relayIceServer(RELAY) : null);
    expect(OWN_RELAY_PROBLEM).toBe(USE_METERED_RELAY ? null : 'off');
    for (const answers of [true, false]) expect(JSON.stringify(iceServers(answers)).includes('metered')).toBe(USE_METERED_RELAY && answers);
  });

  it('never hands a browser a relay that is not completely filled in', () => {
    const own = relayIceServer({ urls: ['turn:relay.example.com:80'], username: 'me', credential: 'secret' });
    expect(own).toEqual({ urls: ['turn:relay.example.com:80'], username: 'me', credential: 'secret' });
    expect(iceServers(true, own)[0]).toBe(own);
    expect(relayIceServer({ urls: ['turn:relay.example.com:80'], username: 'me', credential: '' })).toBeNull();
    expect(iceServers(true, null)).toEqual(iceServers(false));
    expect(iceServers(false, null, null)).toEqual([...PUBLIC_ICE_SERVERS]);
  });

  it('explains what is wrong with relay settings', () => {
    expect(relayProblem({ urls: [], username: '', credential: '' })).toBe('empty');
    expect(relayProblem({ urls: [], username: 'u', credential: 'p' })).toMatch(/no addresses/);
    expect(relayProblem({ urls: ['stun:x.org'], username: 'u', credential: 'p' })).toMatch(/not a relay address/);
    expect(relayProblem({ urls: ['turn:x.org'], username: ' ', credential: 'p' })).toMatch(/user name/);
    expect(relayProblem({ urls: ['turns:x.org:443'], username: 'u', credential: '' })).toMatch(/password/);
    expect(relayProblem({ urls: [' turn:x.org '], username: 'u', credential: 'p' })).toBeNull();
  });

  it('maps PeerJS failures to the kinds the interface explains', () => {
    expect(hostErrorKind('unavailable-id')).toBe('code-taken');
    expect(hostErrorKind('network')).toBe('broker-unreachable');
    expect(hostErrorKind('server-error')).toBe('broker-unreachable');
    expect(hostErrorKind('browser-incompatible')).toBe('other');
    expect(joinErrorKind('peer-unavailable')).toBe('no-room');
    expect(joinErrorKind('socket-closed')).toBe('broker-unreachable');
    expect(joinErrorKind('webrtc')).toBe('no-route');
    expect(joinErrorKind('negotiation-failed')).toBe('no-route');
    expect(joinTimeoutKind(false)).toBe('broker-unreachable');
    expect(joinTimeoutKind(true)).toBe('no-route');
  });
});
