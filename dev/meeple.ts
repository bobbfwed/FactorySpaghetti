// Development page for checking the meeple step on a Mine in a browser (not part of the production
// build). Opens the real game screen as a solo game for seat 0 ("You") against Smart Bots, in seat
// 0's meeple step (step 4), at a position where both points of a Mine are free for seat 0 (its
// resource point and its upgrade point). case=taken puts another player's meeple on that Mine's
// resource point, so only its upgrade point may glow.
//
// Run: npx vite --port 5196, then open /dev/meeple.html (links, plus #save= links for the main
// page), or directly:
//   /dev/meeple.html?case=free|taken&players=3&seed=7&tutor=0|1
// Sets window.__ready once the game is on screen and window.__meeple = { case, mineId } (the Mine).

import '../src/app/style.css';
import '../src/ui/app.css';
import type { Action } from '../src/engine/actions';
import type { GameState, PlayerId, RngState } from '../src/engine/state';
import { applyAction, createGame, legalActions } from '../src/engine';
import { chooseAction as smartBot } from '../src/bots/greedyBot';
import { diceRngFromSeed, rollDice } from '../src/session/dice';
import { createMemoryHub } from '../src/net/memory';
import { memoryStore } from '../src/session/store';
import { AppController, NAME_KEY, type AppDeps } from '../src/app/controller';
import { mountApp } from '../src/ui/mount';
import { setTutorMode } from '../src/ui/tutorPref';
import { momentRoom, type Moment } from '../src/advice/moments';
import { packLink, serializeSaveFile, toSave } from '../src/session/save';
import type { Room } from '../src/session/room';
import type { GameDebug } from '../src/ui/game/tableGameView';
import type { PlayerCount } from '../src/engine/config';

type Case = 'free' | 'taken';
const CASES: readonly Case[] = ['free', 'taken'];
const WORDS: Record<Case, string> = {
  free: 'both points of a Mine free: only those two points glow (not the Mine)',
  taken: 'another player\'s meeple on that Mine\'s resource point: only its upgrade point glows',
};

declare global {
  interface Window { __ready?: boolean; __app?: AppController; __meeple?: unknown; __game?: GameDebug }
}

const params = new URLSearchParams(location.search);
const root = document.getElementById('app')!;
const me = 0 as PlayerId;

/** A Mine both of whose points seat 0 may take now. */
function freeMine(s: GameState): string | null {
  const places = legalActions(s, me).filter(a => a.type === 'PLACE_MEEPLE');
  const ids = places.flatMap(a => (a.type === 'PLACE_MEEPLE' && a.slotIndex === 0 ? [a.pieceId] : []));
  return ids.find(id => places.some(a => a.type === 'PLACE_MEEPLE' && a.pieceId === id && a.slotIndex === 1)) ?? null;
}

/** Smart Bots in every seat from `seed` until seat 0's meeple step with a free Mine (round 2 or later). */
function seat0Meeple(seed: number, players: PlayerCount): { state: GameState; diceRng: RngState; moves: number; mineId: string } | null {
  let s = createGame(seed, players);
  let rng = diceRngFromSeed(seed);
  for (let n = 0; n < 4000 && !s.gameOver; n++) {
    const who = s.pendingFactoryOps[0]?.ownerId ?? s.turnOrder[s.activePlayerIndex]!;
    if (s.phase === 'placeMeeple' && who === me && s.pendingFactoryOps.length === 0 && s.round >= 2 && s.players[me]!.meepleOnPieceId === null) {
      const mineId = freeMine(s);
      if (mineId) return { state: s, diceRng: rng, moves: n, mineId };
    }
    let act: Action = smartBot(s, who);
    if (act.type === 'ROLL_DICE') { const [d, next] = rollDice(rng, s.mineCount); rng = next; act = { type: 'ROLL_DICE', rolls: d }; }
    const r = applyAction(s, act);
    if (!r.ok) return null;
    s = r.state;
  }
  return null;
}

interface Prepared { room: Room; mineId: string; text: string }

function prepare(c: Case, seed: number, players: PlayerCount): Prepared | string {
  const found = seat0Meeple(seed, players);
  if (!found) return `No meeple step of seat 0 with a free Mine found for seed ${seed} with ${players} players.`;
  let g = found.state;
  if (c === 'taken') {
    // Another player's meeple (one whose meeple is not on the board yet) onto the Mine's resource point.
    const other = g.players.findIndex((p, i) => i !== me && p.meepleOnPieceId === null);
    if (other < 0) return 'Every other meeple is already on the board; try another seed.';
    g = { ...g, players: g.players.map((p, i) => (i === other ? { ...p, meepleOnPieceId: found.mineId, meepleSlotIndex: 0 } : p)) };
    if (legalActions(g, me).some(a => a.type === 'PLACE_MEEPLE' && a.pieceId === found.mineId && a.slotIndex === 0)) return 'The engine still offers the taken point; try another seed.';
  }
  const moment = { state: g, diceRng: found.diceRng, moves: found.moves } as unknown as Moment;
  return { room: momentRoom(moment), mineId: found.mineId, text: `round ${g.round}, ${found.mineId}` };
}

const SAVE_META = { savedAt: Date.now(), app: '0.1.11' };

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
    const main = `${location.origin}${location.pathname.replace(/dev\/meeple\.html$/, '')}#save=${link}`;
    rows.push(`<li><b>${c}</b>: ${WORDS[c]} (${p.text})<br>`
      + `<a style="color:#e8b730" href="dev/meeple.html?${q}">open the game screen there</a> · `
      + `<a style="color:#e8b730" href="${main}">the same position in the main page (#save= link)</a></li>`);
  }
  root.innerHTML = '<h1 style="font-size:20px">Meeple on a Mine: prepared positions</h1>'
    + '<p>Each position is seat 0 ("You") in its meeple step. Parameters: players=2|3|4, seed=N. '
    + 'In the main page the #save= link opens "Resume"; continue the game as "You".</p>'
    + `<ul>${rows.join('')}</ul>`;
}

async function open(c: Case): Promise<void> {
  const { players, seed } = settings();
  if (params.has('tutor')) setTutorMode(params.get('tutor') === '1');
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
  window.__meeple = { case: c, mineId: p.mineId };
  await ctrl.loadSaveText(serializeSaveFile(toSave(p.room, SAVE_META)), 'file');
  await ctrl.hostResume();
  await ctrl.continueGame();
  window.__ready = true;
}

const kind = params.get('case') as Case | null;
if (kind && CASES.includes(kind)) void open(kind);
else void index();
