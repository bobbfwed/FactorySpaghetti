// Development page for checking the introduction for new players in a browser (not part of the
// production build). Opens the introduction directly at a step:
//   /dev/intro.html?step=N        (0-based; default 0)
//   &players=3                    the version for a game of this many players (default: no game known)
//   &start=1                      as at the start of a game ("Skip introduction", "Start playing")
//   &turn=T                       every board seen turned by T 60-degree steps (to try a view)
//   &motion=stills|fast|normal    override the device's animation setting
// Sets window.__intro to the open overlay (intro/viewer.ts IntroView) and window.__ready once the
// step's picture has settled (or at once without motion). A list of every step is shown under the
// overlay; closing the introduction reveals it.

import '../src/app/style.css';
import '../src/ui/app.css';
import '../src/ui/game/game.css';
import '../src/ui/game/tesseracts.css';
import type { Motion } from '../src/ui/guide/figures/player';
import { buildIntro } from '../src/ui/intro/build';
import { INTRO } from '../src/ui/intro/content';
import { introGroup } from '../src/ui/intro/winning';
import { showIntro, type IntroView } from '../src/ui/intro/viewer';

declare global {
  interface Window { __intro?: IntroView | null; __ready?: boolean; __closed?: string }
}

const params = new URLSearchParams(location.search);
const root = document.getElementById('app')!;
const players = params.get('players');
const built0 = buildIntro(INTRO, introGroup(players ? Number(players) : null));
const turn = params.get('turn');
const built = turn === null ? built0 : { ...built0, boards: built0.boards.map(b => ({ ...b, example: { ...b.example, turn: Number(turn) }, portraitTurn: Number(turn) })) };
document.body.style.cssText = 'background:#141416;color:#f3f1ec;font:15px/1.5 system-ui,sans-serif;padding:16px';
root.innerHTML = `<h1 style="font-size:20px">Introduction: ${built.steps.length} steps</h1><ol start="0">${built.steps.map(s =>
  `<li><a style="color:#e8b730" href="?step=${s.index}">${s.sceneTitle}</a>: ${s.caption}</li>`).join('')}</ol>`;

const motionParam = params.get('motion');
const motion = motionParam === 'stills' || motionParam === 'fast' || motionParam === 'normal' ? (motionParam as Motion) : undefined;
const host = document.createElement('div');
document.body.append(host);
const view = showIntro(host, {
  step: Number(params.get('step') ?? 0) || 0,
  atGameStart: params.get('start') === '1',
  onClose: how => { window.__closed = how; },
}, motion ? { motion, intro: built } : { intro: built });
window.__intro = view;
const waitReady = (): void => {
  if (!view.animating && !document.querySelector('.intro .in-loading:not([hidden])')) { window.__ready = true; return; }
  setTimeout(waitReady, 100);
};
setTimeout(waitReady, 50);
