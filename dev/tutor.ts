// Development page for checking tutorial mode in a browser (not part of the production build).
// Opens the real game screen at a prepared moment, as a solo game for seat 0 ("You") against Smart
// Bots, with tutorial mode switched ON on this device (tutor=0 leaves it off). The moment is found
// by playing a seeded game of Smart Bots until seat 0 has that kind of decision (src/advice/moments.ts).
// Run: npx vite --port 5199, then open /dev/tutor.html (a list of links), or directly:
//   /dev/tutor.html?moment=place|bonus|belt|line|meeple|run|end&players=3&seed=7&n=1&tutor=1
// (belt: a single belt; line: a line of belts laid at once.)
// Sets window.__ready once the game is on screen; window.__app is the app controller.

import '../src/app/style.css';
import '../src/ui/app.css';
import { createMemoryHub } from '../src/net/memory';
import { memoryStore } from '../src/session/store';
import { AppController, NAME_KEY, type AppDeps } from '../src/app/controller';
import { mountApp } from '../src/ui/mount';
import { setTutorMode } from '../src/ui/tutorPref';
import { findMoment, momentRoom, MOMENT_KINDS, MOMENT_WORDS, type MomentKind } from '../src/advice/moments';
import { serializeSaveFile, toSave } from '../src/session/save';
import type { PlayerCount } from '../src/engine/config';

declare global {
  interface Window { __ready?: boolean; __app?: AppController; __moment?: unknown }
}

const params = new URLSearchParams(location.search);
const kind = params.get('moment') as MomentKind | null;
const root = document.getElementById('app')!;

function index(): void {
  document.body.style.cssText = 'background:#141416;color:#f3f1ec;font:15px/1.5 system-ui,sans-serif;padding:16px';
  const list = MOMENT_KINDS.map(k => `<li><a style="color:#e8b730" href="?moment=${k}&players=3&seed=7">${k}</a>: ${MOMENT_WORDS[k]}</li>`).join('');
  root.innerHTML = `<h1 style="font-size:20px">Tutorial mode: prepared moments</h1><p>Each link opens the game as seat 0 ("You") at that moment, with tutorial mode on. Parameters: players=2|3|4, seed=N, n=N (the n-th such moment), tutor=0 (start with it off).</p><ul>${list}</ul>`;
}

async function open(k: MomentKind): Promise<void> {
  setTutorMode(params.get('tutor') !== '0');
  const players = Math.min(6, Math.max(2, Number(params.get('players') ?? 3))) as PlayerCount;
  const seed = Number(params.get('seed') ?? 7) || 7;
  const nth = Math.max(1, Number(params.get('n') ?? 1) || 1);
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
  const m = findMoment(k, seed, players, nth);
  if (!m) {
    root.insertAdjacentHTML('afterbegin', `<p style="color:#f66;padding:16px">No "${k}" moment found for seed ${seed} with ${players} players. Try another seed.</p>`);
    return;
  }
  window.__moment = { kind: k, round: m.state.round, phase: m.state.phase, moves: m.moves, advice: m.advice };
  const save = toSave(momentRoom(m), { savedAt: Date.now(), app: '0.2.0' });
  await ctrl.loadSaveText(serializeSaveFile(save), 'file');
  await ctrl.hostResume();
  await ctrl.continueGame();
  window.__ready = true;
}

if (kind && (MOMENT_KINDS as readonly string[]).includes(kind)) void open(kind);
else index();
