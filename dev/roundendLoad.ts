// Development page (not part of the production build): input under load at a round end taken
// together (release 0.1.12, "animations must never get in the way of a player's round-end steps").
//
// The page hosts a 4-seat game at the start of a round end, on an in-memory hub: Bea (seat 1) is
// the person on this page (the table is drawn for her); Ann (seat 0, first in round-end order) is a
// second person, joined from a headless app controller on the same hub, who makes a move every
// 300–500 ms (window.__annGo()); Cy and Dee are bots (bot speed Normal). Bea has several steps:
// an upgrade on her Plate Factory 'b', "Run and collect" on her meeple's building 'm', an exchange,
// and Finish. window.__probe tells a measuring script what is on screen.
//
// Run: npx vite --port 5197, open /dev/roundendLoad.html (desktop or 360x740). window.__ready is
// set once the game is on screen; then call window.__annGo() and measure (see the report's steps).

import '../src/app/style.css';
import '../src/ui/app.css';
import type { Action } from '../src/engine/actions';
import type { GameState, PlayerId } from '../src/engine/state';
import { legalActions, roundEndStatus } from '../src/engine';
import { diceRngFromSeed } from '../src/session/dice';
import { createMemoryHub } from '../src/net/memory';
import { memoryStore } from '../src/session/store';
import { AppController, NAME_KEY, type AppDeps } from '../src/app/controller';
import { mountApp } from '../src/ui/mount';
import { serializeSaveFile, toSave } from '../src/session/save';
import { defaultSettings, SEAT_COLORS, type Room, type Seat } from '../src/session/room';
import type { GameDebug } from '../src/ui/game/tableGameView';
import { building, inv, loaded, roundEndState } from '../src/play/__tests__/roundEndFixtures';

declare global {
  interface Window {
    __ready?: boolean; __app?: AppController; __ann?: AppController; __game?: GameDebug;
    __annGo?: () => void; __annStop?: () => void; __annMoves?: number; __probe?: unknown;
  }
}

const NAMES = ['Ann', 'Bea', 'Cy', 'Dee'];

/** Ann (first, many exchanges and an upgrade), Bea (upgrade, run and collect, exchange), two bots. */
function game(): GameState {
  const pieces = [
    building('a', 'plateFact', 0, 3, 3, 0), building('b', 'plateFact', 1, 3, 0, 2), building('c', 'plateFact', 2, 3, -2, 2),
    loaded(building('m', 'plateFact', 1, 5, -2, 0), ['ore']), building('d', 'plateFact', 3, 3, 0, -2), building('e', 'sphereFact', 0, 4, 2, -2),
  ];
  return roundEndState(pieces, [
    { inventory: inv(2, 6, 6, 3), freeUpgrades: 1 },
    { hand: [1, 2, 4, 6, 7, 8], freeUpgrades: 1, meeple: 'm', power: 5, inventory: inv(1, 2) },
    { inventory: inv(2, 2, 1) }, { inventory: inv(1, 3, 2) },
  ]);
}

function roomOf(g: GameState): Room {
  const settings = { ...defaultSettings(), playerCount: 4 as const, factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait' as const };
  const seats: Seat[] = NAMES.map((name, i): Seat => ({
    index: i, kind: i >= 2 ? 'bot' : 'human', name, color: SEAT_COLORS[i]!,
    botId: i >= 2 ? 'greedy' : null, connected: false, ready: false, awaySince: null, autopilot: false,
  }));
  return {
    v: 2, code: 'LOADS', phase: 'playing', hold: false, hostSeat: 1, seats, waiting: [], settings,
    game: g, seq: 100, diceRng: diceRngFromSeed(1), recent: [], log: [], lastEvents: [], opDeadline: null, roundEndDeadline: null, chat: [],
  };
}

const hub = createMemoryHub();
function deps(name: string): AppDeps {
  const identity = memoryStore();
  identity.set(NAME_KEY, name);
  return {
    transport: () => hub.transport(), saves: memoryStore(), identity, appVersion: 'dev',
    location: { search: '', hash: '', base: location.origin + location.pathname, clearHash: (): void => undefined },
    download: (): void => undefined, isOffline: (): boolean => false,
  };
}

const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

/** Ann's next move: anything but finishing while she has something else; Finish at the very end. */
function annMove(g: GameState): Action | null {
  const list = legalActions(g, 0 as PlayerId);
  if (list.length === 0) return null;
  const pref = ['EXCHANGE_MATERIALS', 'UPGRADE_BUILDING', 'LOAD_BUILDING_INPUT', 'OPERATE_BUILDING', 'COLLECT_OUTPUT', 'CLAIM_BUILDING'];
  for (const t of pref) { const a = list.find(x => x.type === t); if (a) return a; }
  return list[0] ?? null;
}

async function main(): Promise<void> {
  const root = document.getElementById('app')!;
  const bea = new AppController(deps('Bea'));
  window.__app = bea;
  mountApp(root, bea, 'dev');
  await bea.loadSaveText(serializeSaveFile(toSave(roomOf(game()), { savedAt: Date.now(), app: '0.1.11' })), 'file');
  bea.chooseResumeSeat(1);
  await bea.hostResume();
  const code = bea.state.online?.code ?? bea.room?.code ?? 'LOADS';
  // Ann joins from a second, headless app on the same hub, with her name: she gets her seat back.
  const ann = new AppController(deps('Ann'));
  window.__ann = ann;
  await ann.join(code);
  for (let i = 0; i < 100 && ann.mySeat !== 0; i++) await sleep(50);
  await bea.continueGame();
  let timer: ReturnType<typeof setTimeout> | null = null;
  window.__annMoves = 0;
  const step = async (): Promise<void> => {
    const g = ann.room?.game;
    if (!g || g.phase !== 'roundEnd') return;
    const a = annMove(g);
    if (!a) return;
    if (await ann.act(a)) window.__annMoves = (window.__annMoves ?? 0) + 1;
    timer = setTimeout(() => { void step(); }, 300 + Math.random() * 200);
  };
  window.__annGo = (): void => { if (!timer) timer = setTimeout(() => { void step(); }, 300); };
  window.__annStop = (): void => { if (timer) clearTimeout(timer); timer = null; };
  window.__probe = {
    /** Page point of a table part. */
    point: (pieceId: string) => window.__game?.point({ kind: 'piece', pieceId }) ?? null,
    /** What is on screen and in the newest state, for a measuring script. */
    snap: () => {
      const g = bea.room?.game;
      const st = g ? roundEndStatus(g) : null;
      const me = g?.players[1];
      return {
        t: performance.now(),
        seq: bea.room?.seq ?? -1,
        shownSeq: window.__game?.shownSeq ?? -1,
        drained: window.__game?.drained ?? null,
        live: window.__game?.live ?? null,
        lag: window.__game?.lag ?? null,
        blocked: window.__game?.blocked ?? null,
        menu: document.querySelector('.tg-pop[role=menu]')?.getAttribute('aria-label') ?? null,
        chooser: !!document.querySelector('[data-chooser]'),
        choices: document.querySelector('.tg-choices')?.getAttribute('aria-label') ?? null,
        confirm: !!document.querySelector('[data-confirm="ok"], [data-primary="confirm"]'),
        primary: document.querySelector('[data-primary]')?.textContent ?? null,
        hint: window.__game?.view.hint ?? null,
        pending: !!bea.state.online?.client.pending,
        beaFinished: st ? !!st.players.find(p => p.player === 1)?.finished : g?.phase !== 'roundEnd',
        bModule: g?.board.find(p => p.id === 'b')?.claims[0]?.controlModule ?? null,
        mOutput: g?.board.find(p => p.id === 'm')?.output?.slots[0] ?? null,
        plates: me?.inventory.plate ?? null,
        annMoves: window.__annMoves ?? 0,
        phase: g?.phase ?? null,
      };
    },
  };
  for (let i = 0; i < 300 && !(window.__game?.table && window.__game.view.targets.length > 0); i++) await sleep(50);
  window.__ready = true;
}

void main();
