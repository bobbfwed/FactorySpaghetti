// Development page for the setup of the board on the 3D table (src/table/setup.ts, shown by the
// stage, src/ui/game/stage.ts), not part of the production build. Opens the 3D table and hands the
// stage the first room of a new game, as the game screen does, with a minimal host (no panels, no
// sound). A tap on the table or Escape skips, as in the game.
// Run: npx vite --port 5181 --strictPort, then open /dev/setup.html.
// URL parameters: players=2|3|4, seed=N, speed=normal|fast|off, hold=1 (the room starts with
// introWait set: the table shows the picture before the setup and waits until __release() is called
// in the console), claims=N (the first N setup claims are already made), hud=0 (no status line).
// Sets window.__ready once the table is up; window.__stage and window.__table for checks.

import { createTable, type PlayerColor, type Table } from '../src/table';
import { createGame } from '../src/engine/rules/setup';
import { applyAction, legalActions } from '../src/engine/reducer';
import type { GameState, PlayerId } from '../src/engine/state';
import { newLobbyRoom, type Room } from '../src/session/room';
import { Stage, type StageHost } from '../src/ui/game/stage';
import type { AnimSpeed } from '../src/table/playback';
import type { FxLayer } from '../src/ui/game/fx';
import type { Sound } from '../src/ui/game/sound';
import type { PlayerCount } from '../src/engine/config';

declare global {
  interface Window { __ready?: boolean; __stage?: Stage; __table?: Table; __release?: () => void; __skip?: () => void }
}

const params = new URLSearchParams(location.search);
const players = Math.min(6, Math.max(2, Number(params.get('players') ?? 4))) as PlayerCount;
const seed = Number(params.get('seed') ?? 7);
const speed = (['normal', 'fast', 'off'].includes(params.get('speed') ?? '') ? params.get('speed') : 'normal') as AnimSpeed;
const statusEl = document.getElementById('status')!;
if (params.get('hud') === '0') document.body.classList.add('nohud');

/** The new game, with the first `claims` setup claims made (the first legal claim each time). */
function game(): GameState {
  let g = createGame(seed, players);
  for (let i = 0; i < Number(params.get('claims') ?? 0); i++) {
    const a = legalActions(g, g.turnOrder[g.activePlayerIndex] as PlayerId).find(x => x.type === 'SETUP_CLAIM');
    const r = a ? applyAction(g, a) : null;
    if (!r?.ok) break;
    g = r.state;
  }
  return g;
}

const COLORS: readonly PlayerColor[] = ['blue', 'red', 'orange', 'green'];
const canvas = document.getElementById('table') as HTMLCanvasElement;
const table = await createTable(canvas, { modelsBase: '../models' });
table.setPlayerColors(COLORS.slice(0, players));
addEventListener('resize', () => table.resize());

const g = game();
const room: Room = { ...newLobbyRoom('SETUP', 'Ann'), phase: 'playing', game: g, seq: g.board.reduce((n, p) => n + p.claims.length, 0) };
const host: StageHost = {
  table: () => table,
  me: () => 0,
  feel: () => ({ speed, sound: false, vibrate: false, reminder: false }),
  sound: { play: () => undefined } as unknown as Sound,
  fx: { flight: () => undefined, clear: () => undefined } as unknown as FxLayer,
  point: () => null,
  seatPoint: () => ({ x: 0, y: 0 }),
  seatColor: () => '#fff',
  centre: () => ({ x: innerWidth / 2, y: innerHeight / 2 }),
  shown: () => undefined,
  drained: () => { show(); },
};
const stage = new Stage(host, { setup: true });
table.onPick(() => { stage.skip(); show(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') { stage.skip(); show(); } });

function show(): void {
  const state = stage.setupState;
  statusEl.textContent = `${players} players, seed ${seed}, speed ${speed}\n`
    + (state === 'held' ? 'Held for the introduction: call __release() in the console.'
      : state === 'playing' ? 'Setting up: the starting pieces go around the first Mine. (Tap or Escape to skip.)'
        : state === 'wait' ? 'Waiting for the table…' : 'Starting position (reload to watch again).');
}

stage.receive(params.get('hold') === '1' ? { ...room, introWait: [0] } : room);
stage.tableReady();
show();
const tick = setInterval(() => { show(); if (!stage.settingUp) clearInterval(tick); }, 250);
window.__release = (): void => { stage.receive(room); show(); };
window.__skip = (): void => { stage.skip(); show(); };
window.__stage = stage;
window.__table = table;
window.__ready = true;
