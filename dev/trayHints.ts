// Development page for the Control Module tray's hints on a phone (src/ui/game/trayHints.ts), not
// part of the production build. Opens the real game screen as a solo game for seat 0 ("You")
// against Smart Bots at the setup claims, on seat 0's turn: the bots make the claims before it.
// With tap=1 (the default) seat 0's first Plate Factory (or Power Plant) is tapped, so Control
// Module 3 (or 2) is lit in the tray: the one flow that lights modules in the tray itself (claims
// and upgrades show the tray in the middle of the screen instead).
//
// Run: npx vite --port 5190, then open /dev/trayHints.html?players=3&seed=7&phase=pf|pp&tap=1&lit=17,2
// phase=pp: the Power Plant claims (module 2). lit=17,2 (for a look only): these modules are lit in
// the tray instead, to see glows at both ends; window.__lightModules([17, 2]) does the same later,
// window.__lightModules(null) undoes it. Sets window.__ready once the game is on screen.

import '../src/app/style.css';
import '../src/ui/app.css';
import type { GameState, PlayerId } from '../src/engine/state';
import { applyAction, createGame, legalActions } from '../src/engine';
import type { PlayerCount } from '../src/engine/config';
import { chooseAction as smartBot } from '../src/bots/greedyBot';
import { diceRngFromSeed } from '../src/session/dice';
import { createMemoryHub } from '../src/net/memory';
import { memoryStore } from '../src/session/store';
import { AppController, NAME_KEY, type AppDeps } from '../src/app/controller';
import { mountApp } from '../src/ui/mount';
import { momentRoom, type Moment } from '../src/advice/moments';
import { serializeSaveFile, toSave } from '../src/session/save';
import type { PlayView, TrayEntry } from '../src/play';
import type { GameDebug } from '../src/ui/game/tableGameView';

declare global {
  interface Window { __ready?: boolean; __app?: AppController; __game?: GameDebug; __lightModules?: (mods: number[] | null) => void }
}

const params = new URLSearchParams(location.search);
const root = document.getElementById('app')!;
const me = 0 as PlayerId;
const players = Math.min(6, Math.max(2, Number(params.get('players') ?? 3))) as PlayerCount;
const seed = Number(params.get('seed') ?? 7) || 7;
const pp = params.get('phase') === 'pp';

/** The setup claims made by Smart Bots until it is seat 0's turn to claim (its Power Plant with phase=pp). */
function position(): { state: GameState; moves: number } | null {
  let s = createGame(seed, players);
  for (let n = 0; n < 40; n++) {
    const who = s.turnOrder[s.activePlayerIndex] as PlayerId;
    const want = pp ? 'setupClaimPP' : 'setupClaimPF';
    if (who === me && s.phase === want) return { state: s, moves: n };
    if (s.phase !== 'setupClaimPF' && s.phase !== 'setupClaimPP') return null;
    const r = applyAction(s, smartBot(s, who));
    if (!r.ok) return null;
    s = r.state;
  }
  return null;
}

/** Light these modules in seat 0's tray (a look at the glows only: the game knows nothing of it). */
function lightModules(mods: number[] | null): void {
  const g = window.__game;
  if (!g) return;
  const play = g.play as unknown as { view: PlayView };
  if (!mods) { delete (play as { view?: PlayView }).view; g.redraw(); return; }
  const get = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(play), 'view')!.get!;
  const memo = new WeakMap<PlayView, PlayView>();
  Object.defineProperty(play, 'view', {
    configurable: true,
    get(): PlayView {
      const v = get.call(this) as PlayView;
      let o = memo.get(v);
      if (!o) {
        o = { ...v, trayChooser: false, tray: v.tray.map((t): TrayEntry => (mods.includes(t.module) ? { module: t.module, state: 'lit', cost: 'free', upgradeCost: 0 } : t)) };
        memo.set(v, o);
      }
      return o;
    },
  });
  g.redraw();
}

async function open(): Promise<void> {
  const p = position();
  if (!p) { root.innerHTML = `<p style="color:#f66;padding:16px">No such position for seed ${seed} with ${players} players.</p>`; return; }
  const room = momentRoom({ state: p.state, diceRng: diceRngFromSeed(seed), moves: p.moves } as unknown as Moment);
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
  await ctrl.loadSaveText(serializeSaveFile(toSave(room, { savedAt: Date.now(), app: '0.2.0' })), 'file');
  await ctrl.hostResume();
  await ctrl.continueGame();
  // Wait for the game screen, then skip the setup's animation.
  for (let i = 0; i < 200 && !window.__game; i++) await new Promise(r => setTimeout(r, 50));
  window.__game?.stage.skip();
  for (let i = 0; i < 200 && window.__game && !window.__game.live; i++) await new Promise(r => setTimeout(r, 50));
  const g = window.__game;
  if (g && params.get('tap') !== '0') {
    const claim = legalActions(p.state, me).find(a => a.type === 'SETUP_CLAIM');
    if (claim && claim.type === 'SETUP_CLAIM') g.play.tap({ kind: 'piece', pieceId: claim.pieceId });
  }
  window.__lightModules = lightModules;
  const lit = params.get('lit');
  if (lit) lightModules(lit.split(',').map(Number).filter(n => n >= 1 && n <= 18));
  window.__ready = true;
}

void open();
