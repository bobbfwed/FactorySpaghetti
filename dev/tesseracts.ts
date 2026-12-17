// Development page (not part of the production build): opens a game state for looking at the
// Tesseract pips, Bonus Tesseract labels and the fanfare. See tesseractStates.ts for the cases.
// Run: npx vite, then open /dev/tesseracts.html?case=mixed (or bonus, made).

import { describeAction } from '../src/session/describe';
import { packLink, toSave } from '../src/session/save';
import { find, findHeld, parseHeld, soloRoom, type Case } from './tesseractStates';
import type { PlayerCount } from '../src/engine/config';

declare const __APP_VERSION__: string;

const params = new URLSearchParams(location.search);
const status = document.getElementById('status')!;
const kind = params.get('case') as Case | null;
const players = Number(params.get('players') ?? (kind === 'bonus' ? 2 : 4));
// held: who holds which Bonus Tesseract, e.g. "3:ibf,1:i" (seat:letters); by default the last seat holds all three.

async function main(): Promise<void> {
  if (kind !== 'mixed' && kind !== 'bonus' && kind !== 'made' && kind !== 'last' && kind !== 'held') return;
  status.textContent = `Looking for the "${kind}" state…`;
  await new Promise(r => setTimeout(r, 30));
  const pc = (players >= 2 && players <= 6 ? players : 4) as PlayerCount;
  // Most Smart Bot games end with the Tesseracts to win (4, or 3 with 5 or 6 players); the search for a
  // game that runs out of pieces starts at seed 3.
  const f = kind === 'held'
    ? findHeld(pc, parseHeld(params.get('held') ?? `${pc - 1}:ibf`, pc), Number(params.get('seed') ?? 1), Number(params.get('round') ?? 5))
    : find(kind, pc, Number(params.get('seed') ?? (kind === 'last' ? 3 : 1)));
  if (!f) { status.textContent = 'No such state found in 40 seeds.'; return; }
  const room = soloRoom(f);
  const save = toSave(room, { savedAt: Date.now(), app: String(__APP_VERSION__).split('+')[0] ?? '0.0.0' }, { forLink: true });
  const link = await packLink(save);
  const url = new URL(`../?debug#save=${link}`, location.href).toString();
  const move = f.move ? describeAction(f.state, f.move, 'You') : null;
  const lines = [
    `Seed ${f.seed}, round ${f.state.round}, ${f.state.playerCount} players. You play seat ${f.seat + 1}.`,
    move ? `Your move: ${move}` : '',
    f.state.players.map(p => `Seat ${p.id + 1}: ${p.inventory.tesseract} made, bonuses ${Object.entries(p.bonusTesseracts).filter(([, v]) => v).map(([k]) => k).join(', ') || 'none'}`).join('\n'),
  ].filter(Boolean);
  status.textContent = lines.join('\n');
  const a = document.createElement('a');
  a.href = url;
  a.textContent = 'Open this state in the game';
  status.append('\n\n', a);
  (window as unknown as { __found?: unknown }).__found = { seed: f.seed, seat: f.seat, move: f.move, url };
  if (params.get('go') !== '0') location.href = url;
}

void main();
