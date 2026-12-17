// Development page for checking the Control Module tray chooser in a browser (not part of the
// production build). Opens the real game screen as a solo game for seat 0 ("You") against Smart
// Bots, in seat 0's actions step, at a position where seat 0 can claim a building or upgrade a
// Control Module. The position comes from a seeded game of Smart Bots played until seat 0's actions
// step (round 3 or later); then seat 0 is given an unspent Production Increase of 4, so claims and
// upgrades are possible (case=upgrade2 also puts a second Control Module of seat 0 on one of its
// buildings, so the upgrade first asks "Which Control Module do you upgrade?").
//
// Run: npx vite --port 5199, then open /dev/tray.html (links, plus #save= links for the main page),
// or directly:
//   /dev/tray.html?case=claim|upgrade|upgrade2&players=3&seed=7&open=1&tutor=1
// open=1 (the default) taps the building and its menu entry, so the chooser is on screen at once;
// open=0 leaves the building lit for you to tap. Sets window.__ready once the game is on screen and
// window.__tray = { case, pieceId, item } (the building and the menu entry).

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

type Case = 'claim' | 'upgrade' | 'upgrade2';
const CASES: readonly Case[] = ['claim', 'upgrade', 'upgrade2'];
const WORDS: Record<Case, string> = {
  claim: 'claim a building with a Production Increase (the chooser with the claim words)',
  upgrade: 'upgrade the only Control Module of yours on a building (straight to the chooser)',
  upgrade2: 'upgrade on a building with two of your Control Modules ("Which Control Module do you upgrade?" first, then the chooser)',
};

declare global {
  interface Window { __ready?: boolean; __app?: AppController; __tray?: unknown; __game?: GameDebug }
}

const params = new URLSearchParams(location.search);
const root = document.getElementById('app')!;

/** Smart Bots in every seat from `seed` until seat 0's actions step in round 3 or later. */
function seat0Actions(seed: number, players: PlayerCount): { state: GameState; diceRng: RngState; moves: number } | null {
  let s = createGame(seed, players);
  let rng = diceRngFromSeed(seed);
  for (let n = 0; n < 3000 && !s.gameOver; n++) {
    const who = s.pendingFactoryOps[0]?.ownerId ?? s.turnOrder[s.activePlayerIndex]!;
    if (s.phase === 'actions' && who === 0 && s.pendingFactoryOps.length === 0 && s.overstockPieces.length === 0 && s.round >= 3) {
      return { state: s, diceRng: rng, moves: n };
    }
    let act: Action = smartBot(s, who);
    if (act.type === 'ROLL_DICE') { const [d, next] = rollDice(rng, s.mineCount); rng = next; act = { type: 'ROLL_DICE', rolls: d }; }
    const r = applyAction(s, act);
    if (!r.ok) return null;
    s = r.state;
  }
  return null;
}

interface Prepared { room: Room; pieceId: string; item: string; text: string }

/** The position for `c`, or why there is none. */
function prepare(c: Case, seed: number, players: PlayerCount): Prepared | string {
  const found = seat0Actions(seed, players);
  if (!found) return `No actions step of seat 0 found for seed ${seed} with ${players} players.`;
  const me = 0 as PlayerId;
  let g: GameState = { ...found.state, productionIncreaseBudget: 4, productionIncreaseClaimedThisTurn: false };
  let pieceId: string | undefined;
  if (c === 'upgrade2') {
    // A second Control Module of mine (the lowest that can be rolled) onto a building that has one of mine.
    const piece = g.board.find(b => b.claims.length > 0 && b.claims.length < 3 && b.claims.every(x => x.ownerId === me));
    const extra = g.players[me]!.controlModules.filter(m => m >= g.mineCount).sort((a, b) => a - b)[0];
    if (!piece || extra === undefined) return 'No building of seat 0 to put a second Control Module on; try another seed.';
    g = {
      ...g,
      board: g.board.map(b => (b.id === piece.id ? { ...b, claims: [...b.claims, { ownerId: me, controlModule: extra }] } : b)),
      players: g.players.map((p, i) => (i === me ? { ...p, controlModules: p.controlModules.filter(m => m !== extra) } : p)),
    };
    pieceId = piece.id;
  }
  const legal = legalActions(g, me);
  if (c === 'claim') pieceId = legal.flatMap(a => (a.type === 'CLAIM_BUILDING' && a.fromProductionIncrease ? [a.pieceId] : []))[0];
  if (c === 'upgrade') {
    // A building with exactly one Control Module of mine, so the upgrade goes straight to the chooser.
    pieceId = legal.flatMap(a => (a.type === 'UPGRADE_BUILDING' && a.fromProductionIncrease
      && g.board.find(b => b.id === a.pieceId)!.claims.filter(x => x.ownerId === me).length === 1 ? [a.pieceId] : []))[0];
  }
  if (!pieceId || !legal.some(a => (a.type === 'CLAIM_BUILDING' || a.type === 'UPGRADE_BUILDING') && a.pieceId === pieceId)) {
    return `Nothing to ${c === 'claim' ? 'claim' : 'upgrade'} for seat 0 with seed ${seed}; try another seed.`;
  }
  const moment = { state: g, diceRng: found.diceRng, moves: found.moves } as unknown as Moment;
  const room = momentRoom(moment);
  const piece = g.board.find(b => b.id === pieceId)!;
  return { room, pieceId, item: c === 'claim' ? 'menu:claim:pi' : 'menu:upgrade:pi', text: `round ${g.round}, ${piece.type} ${pieceId}` };
}

const SAVE_META = { savedAt: Date.now(), app: '0.1.10' };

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
    const main = `${location.origin}${location.pathname.replace(/dev\/tray\.html$/, '')}#save=${link}`;
    rows.push(`<li><b>${c}</b>: ${WORDS[c]} (${p.text})<br>`
      + `<a style="color:#e8b730" href="dev/tray.html?${q}">open with the chooser on screen</a> · `
      + `<a style="color:#e8b730" href="dev/tray.html?${q}&open=0">open with the building lit</a> · `
      + `<a style="color:#e8b730" href="${main}">the same position in the main page (#save= link)</a></li>`);
  }
  root.innerHTML = '<h1 style="font-size:20px">Control Module tray chooser: prepared positions</h1>'
    + '<p>Each position is seat 0 ("You") in its actions step with an unspent Production Increase of 4. Parameters: players=2|3|4, seed=N. '
    + 'In the main page the #save= link opens "Resume"; continue the game as "You", then tap the building named here and its Production Increase entry.</p>'
    + `<ul>${rows.join('')}</ul>`;
}

const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

async function open(c: Case): Promise<void> {
  const { players, seed } = settings();
  // tutor=1 / tutor=0 switches tutorial mode on or off on this device (left as it is without it).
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
  window.__tray = { case: c, pieceId: p.pieceId, item: p.item };
  await ctrl.loadSaveText(serializeSaveFile(toSave(p.room, SAVE_META)), 'file');
  await ctrl.hostResume();
  await ctrl.continueGame();
  if (params.get('open') !== '0') {
    // Wait for the game screen (window.__game, development only) and its first picture.
    for (let i = 0; i < 300 && !(window.__game?.table && window.__game.drained && window.__game.view.targets.length > 0); i++) await sleep(50);
    await sleep(300);
    const game = window.__game;
    if (game) {
      game.play.tap({ kind: 'piece', pieceId: p.pieceId });
      game.play.choose(p.item);
    }
  }
  window.__ready = true;
}

const kind = params.get('case') as Case | null;
if (kind && CASES.includes(kind)) void open(kind);
else void index();
