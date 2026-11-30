// Development page (not part of the production build): prepares a two-player online game in two
// tabs of one browser, to check previews by eye: another player's piece placement (no phantom
// piece flying back to the pile), the route under the mouse while laying a belt, and the belt
// plan shown live in the other tab. See belts.html for the steps.
// Run: npx vite, then open /dev/belts.html?case=place (or belts).

import { applyAction, createGame } from '../src/engine';
import type { GameState, PlayerId } from '../src/engine/state';
import { revealedStack } from '../src/engine/rules/pieces';
import type { RoutePoint } from '../src/engine/routing';
import { chooseAction as greedy } from '../src/bots/greedyBot';
import { planRoute, reachableEnds, routeEnds } from '../src/play/route';
import { diceRngFromSeed, rollDice } from '../src/session/dice';
import type { Room, Seat } from '../src/session/room';
import { SEAT_COLORS, defaultSettings, newLobbyRoom, openSeat } from '../src/session/room';
import { packLink, toSave } from '../src/session/save';

declare const __APP_VERSION__: string;

type Case = 'place' | 'belts';
const NAMES = ['Ann', 'Bea'] as const;
const active = (g: GameState): PlayerId => g.turnOrder[g.activePlayerIndex]!;

/** A belt start of `p` with a route of at least three belts to one of its ends. */
function beltStart(g: GameState, p: PlayerId): { start: RoutePoint; far: RoutePoint; near: RoutePoint | null; belts: number } | null {
  for (const start of routeEnds(g, p)) {
    const ends = reachableEnds(g, p, start);
    let far: RoutePoint | null = null, near: RoutePoint | null = null, belts = 0;
    for (const e of ends) {
      const n = planRoute(g, p, start, e)?.length ?? 0;
      if (n >= 3 && n > belts) { far = e; belts = n; }
      if (n === 1 && !near) near = e;
    }
    if (far) return { start, far, near, belts };
  }
  return null;
}

/** Plays seeded Smart Bot games (host-style seeded dice) until `pred` holds. */
function find(pred: (g: GameState) => boolean, firstSeed: number): { g: GameState; seed: number } | null {
  for (let seed = firstSeed; seed < firstSeed + 40; seed++) {
    let g = createGame(seed, 2);
    let dice = diceRngFromSeed(seed);
    for (let n = 0; n < 3000 && !g.gameOver; n++) {
      if (pred(g)) return { g, seed };
      const actor = (g.pendingFactoryOps[0]?.ownerId ?? active(g));
      let a = greedy(g, actor);
      if (a.type === 'ROLL_DICE') { const [rolls, next] = rollDice(dice, g.mineCount); dice = next; a = { type: 'ROLL_DICE', rolls }; }
      const r = applyAction(g, a);
      if (!r.ok) break;
      g = r.state;
    }
  }
  return null;
}

/** Ann (seat 1, Blue) hosts; Bea (seat 2, Red) joins in the other tab. */
function onlineRoom(g: GameState, seed: number): Room {
  const base = newLobbyRoom('BELTS', NAMES[0], { ...defaultSettings(), playerCount: 2 });
  const seats: Seat[] = [0, 1].map(i => ({ ...openSeat(i, SEAT_COLORS[i]!), kind: 'human', name: NAMES[i]!, botId: null }));
  return { ...base, phase: 'playing', hostSeat: 0, seats, game: g, diceRng: diceRngFromSeed(seed + 99) };
}

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const kind = params.get('case') as Case | null;
  const status = document.getElementById('status')!;
  if (kind !== 'place' && kind !== 'belts') return;
  status.textContent = 'Looking for the state…';
  await new Promise(r => setTimeout(r, 30));
  const seed0 = Number(params.get('seed') ?? 1);
  const found = kind === 'place'
    // Bea places a piece from the open pile; Ann watches.
    ? find(g => g.phase === 'placePiece' && active(g) === 1 && g.pendingMineIds.length === 0 && g.pendingFactoryOps.length === 0
      && revealedStack(g) !== null && g.round >= 2, seed0)
    // Ann lays belts; a start point with a route of three belts or more.
    : find(g => g.phase === 'actions' && active(g) === 0 && g.pendingFactoryOps.length === 0 && g.overstockPieces.length === 0
      && g.round >= 3 && beltStart(g, 0) !== null, seed0);
  if (!found) { status.textContent = 'No such state found in 40 seeds.'; return; }
  const { g, seed } = found;
  const save = toSave(onlineRoom(g, seed), { savedAt: Date.now(), app: String(__APP_VERSION__).split('+')[0] ?? '0.0.0' }, { forLink: true });
  const hostUrl = new URL(`../?t=local&debug#save=${await packLink(save)}`, location.href).toString();
  const joinUrl = new URL('../?t=local&debug', location.href).toString();
  const b = kind === 'belts' ? beltStart(g, 0) : null;
  const lines = [
    `Seed ${seed}, round ${g.round}. Ann (Blue) hosts in this tab; Bea (Red) joins in a second tab.`,
    kind === 'place' ? 'Bea places a piece; watch it in Ann\'s tab.' : 'Ann lays belts (Lay a belt in the bank); watch it in Bea\'s tab.',
    b ? `Start point: piece ${b.start.pieceId}, point ${b.start.position}. A ${b.belts}-belt route ends at piece ${b.far.pieceId}, point ${b.far.position}.`
      + (b.near ? ` A one-belt route ends at piece ${b.near.pieceId}, point ${b.near.position}.` : '') : '',
    `Second tab (Bea): ${joinUrl}`,
  ].filter(Boolean);
  status.textContent = lines.join('\n');
  const a = document.createElement('a');
  a.href = hostUrl;
  a.textContent = 'Open this state as Ann (the host)';
  status.append('\n\n', a);
  (window as unknown as { __found?: unknown }).__found = {
    seed, hostUrl, joinUrl, activeSeat: active(g),
    ...(b ? { start: { kind: 'point', pieceId: b.start.pieceId, point: b.start.position }, far: { kind: 'point', pieceId: b.far.pieceId, point: b.far.position }, near: b.near ? { kind: 'point', pieceId: b.near.pieceId, point: b.near.position } : null } : {}),
  };
  if (params.get('go') === '1') location.href = hostUrl;
}

void main();
