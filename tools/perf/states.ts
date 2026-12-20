// Saved games for the battery check (tools/perf/power.mjs): seeded bot games played on through the
// engine and written as save files the game's "Open a save" reads. Dev only, never shipped.
//   teleporter  a 2-player game (you and a bot) with at least one Teleporter on the board, your roll
//   heavy       a 4-player game late on (a big board, belts, Teleporters), your roll
//   online      an early 2-player game with two people and no Teleporter (the two-page online scenes)
// Usage: npx vite-node tools/perf/states.ts  (writes tools/perf/out/<name>.json)

import { mkdirSync, writeFileSync } from 'node:fs';
import { createBotGame, playUntil } from '../../src/table/botGame';
import type { GameState, PlayerCount } from '../../src/engine/state';
import { newLobbyRoom, defaultSettings, type Room } from '../../src/session/room';
import { toSave, serializeSaveFile } from '../../src/session/save';
import { DEFAULT_BOT_ID } from '../../src/bots/registry';

const APP = '0.2.3';

function yourRoll(s: GameState): boolean {
  return s.phase === 'roll' && s.pendingFactoryOps.length === 0 && s.turnOrder[s.activePlayerIndex] === 0;
}

function play(seed: number, players: PlayerCount, until: (s: GameState) => boolean): { state: GameState; actions: number } {
  const g = createBotGame(seed, players);
  playUntil(g, s => until(s) && yourRoll(s), 30000);
  if (!until(g.state) || !yourRoll(g.state)) throw new Error(`seed ${seed}: not reached (round ${g.state.round}, over ${g.state.gameOver})`);
  return { state: g.state, actions: g.actions };
}

function room(game: GameState, seq: number, humans: number): Room {
  const settings = { ...defaultSettings(), playerCount: game.turnOrder.length as PlayerCount, factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, stepTimeoutMs: 0 };
  const r = newLobbyRoom('PERFA', 'Me', settings);
  r.seats = r.seats.map((s, i) => (i < humans
    ? { ...s, kind: 'human', name: i === 0 ? 'Me' : `Friend${i}`, connected: false, ready: true }
    : { ...s, kind: 'bot', name: `Bot ${i}`, botId: DEFAULT_BOT_ID, ready: true }));
  return { ...r, phase: 'playing', game, seq, diceRng: 12345 };
}

function write(name: string, r: Room): void {
  const save = toSave(r, { savedAt: Date.now(), app: APP }, { journal: null });
  mkdirSync('tools/perf/out', { recursive: true });
  writeFileSync(`tools/perf/out/${name}.json`, serializeSaveFile(save));
  const g = r.game!;
  console.log(name, `round ${g.round}, ${g.board.length} pieces, ${g.belts.length} belts, ${g.globalTeleporterCount} teleporters`);
}

const tp = (() => {
  for (let seed = 1; seed < 200; seed++) {
    try { return play(seed, 2, s => s.globalTeleporterCount > 0); } catch { /* next seed */ }
  }
  throw new Error('no teleporter game');
})();
write('teleporter', room(tp.state, tp.actions, 1));
// No Teleporter yet: the waiting player's screen should have nothing to move at all.
const early = (() => {
  for (let seed = 1; seed < 200; seed++) {
    try { return play(seed, 2, s => s.round >= 2 && s.globalTeleporterCount === 0); } catch { /* next seed */ }
  }
  throw new Error('no early game');
})();
write('online', room(early.state, early.actions, 2));

const heavy = (() => {
  for (let seed = 1; seed < 200; seed++) {
    try { return play(seed, 4, s => s.globalTeleporterCount > 0 && s.board.length >= 70 && s.belts.length >= 30); } catch { /* next seed */ }
  }
  throw new Error('no heavy game');
})();
write('heavy', room(heavy.state, heavy.actions, 1));
