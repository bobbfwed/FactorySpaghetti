// Development page for checking the phone's bottom bar in a browser or on a real phone (not part of
// the production build): the bar on another player's turn, a "run it or skip it" question on
// another player's turn, the supply chooser, and my own actions step. Each case opens the real game
// screen as a solo game for seat 0 ("You") against Smart Bots, from a seeded game of Smart Bots
// played until the position is reached.
//
// Cases:
//   watch  - another player's turn; the bots keep playing (the bar has little to show).
//   ask    - one of my buildings was activated on another player's turn: run it or skip it.
//   supply - the same, with my teleporter on its input: the supply chooser.
//   mine   - my actions step (the bar at its fullest: the quick row and the big button).
//
// Run: npx vite --port 5182, then open /dev/phoneBar.html (links, plus #save= links for the main
// page), or directly /dev/phoneBar.html?case=ask&players=3&seed=7&timer=1. timer=1 (the default
// for ask and supply) keeps the host's countdown for the decision; timer=0 waits without one.
// Sets window.__ready once the game is on screen.

import '../src/app/style.css';
import '../src/ui/app.css';
import type { Action } from '../src/engine/actions';
import type { GameState, PlayerId, RngState } from '../src/engine/state';
import { applyAction, createGame } from '../src/engine';
import { FACTORY_OP_TIMEOUT_MS, type PlayerCount } from '../src/engine/config';
import { chooseAction as smartBot } from '../src/bots/greedyBot';
import { diceRngFromSeed, rollDice } from '../src/session/dice';
import { createMemoryHub } from '../src/net/memory';
import { memoryStore } from '../src/session/store';
import { AppController, NAME_KEY, type AppDeps } from '../src/app/controller';
import { mountApp } from '../src/ui/mount';
import { momentRoom, type Moment } from '../src/advice/moments';
import { packLink, serializeSaveFile, toSave } from '../src/session/save';
import type { Room } from '../src/session/room';
import type { GameDebug } from '../src/ui/game/tableGameView';

type Case = 'watch' | 'ask' | 'supply' | 'mine' | 'askNext';
const CASES: readonly Case[] = ['watch', 'ask', 'supply', 'mine', 'askNext'];
const WORDS: Record<Case, string> = {
  watch: 'another player\'s turn; the bots keep playing',
  ask: 'my building was activated on another player\'s turn: run it or skip it',
  supply: 'the same with my teleporter on its input: the supply chooser',
  mine: 'my actions step',
  askNext: 'the move before the ask case: another player is about to roll and the roll activates my building (with delay=5000 the bot waits 5 s first)',
};

declare global {
  interface Window { __ready?: boolean; __app?: AppController; __game?: GameDebug }
}

const params = new URLSearchParams(location.search);
const root = document.getElementById('app')!;
const me = 0 as PlayerId;
const activeOf = (s: GameState): PlayerId => s.turnOrder[s.activePlayerIndex]!;

/** Smart Bots in every seat from `seed` until `stop` says so (round 2 or later). */
function playUntil(seed: number, players: PlayerCount, stop: (s: GameState) => boolean, before = false): { state: GameState; diceRng: RngState; moves: number } | null {
  let s = createGame(seed, players);
  let rng = diceRngFromSeed(seed);
  let prev: { state: GameState; diceRng: RngState; moves: number } | null = null;
  for (let n = 0; n < 6000 && !s.gameOver; n++) {
    // before: the position one move earlier (the roll that led to it), when that move was a roll.
    if (s.round >= 2 && stop(s)) return before ? (prev && prev.state.phase === 'roll' ? prev : null) : { state: s, diceRng: rng, moves: n };
    prev = { state: s, diceRng: rng, moves: n };
    const who = s.pendingFactoryOps[0]?.ownerId ?? activeOf(s);
    let act: Action = smartBot(s, who);
    if (act.type === 'ROLL_DICE') { const [d, next] = rollDice(rng, s.mineCount); rng = next; act = { type: 'ROLL_DICE', rolls: d }; }
    const r = applyAction(s, act);
    if (!r.ok) return null;
    s = r.state;
  }
  return null;
}

/** My activated building waits for my decision on another player's turn; `supply`: one with my teleporter on its input. */
function myDecision(s: GameState, supply: boolean): boolean {
  const op = s.pendingFactoryOps[0];
  if (!op || op.ownerId !== me || activeOf(s) === me) return false;
  const piece = s.board.find(x => x.id === op.pieceId);
  return !!piece && piece.input.teleporters.includes(me) === supply;
}

function prepare(c: Case, seed: number, players: PlayerCount): { room: Room; text: string } | string {
  const others = (s: GameState): boolean => activeOf(s) !== me && s.phase !== 'roundEnd' && s.phase !== 'cardDeal';
  let found: ReturnType<typeof playUntil> = null;
  let used = seed;
  // The bots' game decides when such a position comes: the next seeds are tried until one has it.
  for (let k = 0; k < 40 && !found; k++) {
    used = seed + k;
    if (c === 'mine') found = playUntil(used, players, s => s.phase === 'actions' && activeOf(s) === me && s.pendingFactoryOps.length === 0);
    else if (c === 'watch') found = playUntil(used, players, s => others(s) && s.phase === 'placePiece');
    else if (c === 'askNext') found = playUntil(used, players, s => myDecision(s, false), true);
    else found = playUntil(used, players, s => myDecision(s, c === 'supply'));
  }
  if (!found) return `No such position for seeds from ${seed} with ${players} players.`;
  const g = found.state;
  const moment = { state: g, diceRng: found.diceRng, moves: found.moves } as unknown as Moment;
  const room = momentRoom(moment);
  const timer = params.get('timer') !== '0' && (c === 'ask' || c === 'supply' || c === 'askNext');
  let timed: Room = timer ? { ...room, settings: { ...room.settings, factoryOpTimeoutMs: FACTORY_OP_TIMEOUT_MS * 8 } } : room;
  // delay=ms: the bots at the Fast speed with this pause (up to 5 s), time to set something up first.
  const delay = Number(params.get('delay') ?? 0);
  if (delay > 0) timed = { ...timed, settings: { ...timed.settings, botSpeed: 'fast', botDelayMs: Math.min(5000, delay) } };
  return { room: timed, text: `seed ${used}, round ${g.round}, ${g.phase}` };
}

const SAVE_META = { savedAt: Date.now(), app: '0.2.0' };

function settings(): { players: PlayerCount; seed: number } {
  return {
    players: Math.min(6, Math.max(2, Number(params.get('players') ?? 3))) as PlayerCount,
    seed: Number(params.get('seed') ?? 7) || 7,
  };
}

async function index(): Promise<void> {
  document.body.style.cssText = 'background:#141416;color:#f3f1ec;font:15px/1.5 system-ui,sans-serif;padding:16px';
  const { players, seed } = settings();
  const rows: string[] = [];
  for (const c of CASES) {
    const p = prepare(c, seed, players);
    const q = `case=${c}&players=${players}&seed=${seed}`;
    if (typeof p === 'string') { rows.push(`<li>${c}: ${p}</li>`); continue; }
    const link = await packLink(toSave(p.room, SAVE_META, { forLink: true }));
    const main = `${location.origin}${location.pathname.replace(/dev\/phoneBar\.html$/, '')}#save=${link}`;
    rows.push(`<li><b>${c}</b>: ${WORDS[c]} (${p.text})<br>`
      + `<a style="color:#e8b730" href="dev/phoneBar.html?${q}">open the game screen there</a> · `
      + `<a style="color:#e8b730" href="${main}">the same position in the main page (#save= link)</a></li>`);
  }
  root.innerHTML = '<h1 style="font-size:20px">The phone\'s bottom bar: prepared positions</h1>'
    + '<p>Each position is a solo game for seat 0 ("You") against Smart Bots. Parameters: players=2..6, seed=N, timer=0|1.</p>'
    + `<ul>${rows.join('')}</ul>`;
}

async function open(c: Case): Promise<void> {
  const { players, seed } = settings();
  const p = prepare(c, seed, players);
  if (typeof p === 'string') { root.innerHTML = `<p style="color:#f66;padding:16px">${p}</p>`; return; }
  const identity = memoryStore();
  identity.set(NAME_KEY, 'You');
  const deps: AppDeps = {
    transport: () => createMemoryHub().transport(),
    saves: memoryStore(),
    identity,
    appVersion: 'dev',
    location: { search: '', hash: '', base: location.origin + location.pathname, clearHash: (): void => undefined },
    download: (): void => undefined,
    isOffline: (): boolean => false,
  };
  const ctrl = new AppController(deps);
  window.__app = ctrl;
  mountApp(root, ctrl, 'dev');
  await ctrl.loadSaveText(serializeSaveFile(toSave(p.room, SAVE_META)), 'file');
  await ctrl.hostResume();
  await ctrl.continueGame();
  window.__ready = true;
}

const kind = params.get('case') as Case | null;
if (kind && CASES.includes(kind)) void open(kind);
else void index();
