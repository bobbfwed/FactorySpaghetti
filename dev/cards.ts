// Development page (not part of the production build): a game in which several Leverage cards have
// been played (cardGame.ts), for looking at the discard pile's panel of cards played and at the
// notice another player gets when a card is played. Save links do not carry the record of card
// plays, so the game is stored as a saved game on this device (and offered as a save file).
// Run: npx vite, then open /dev/cards.html.

import { CARD_NAME } from '../src/session/describe';
import type { Room } from '../src/session/room';
import { packSaveFile, toSave } from '../src/session/save';
import { localStorageStore, writeSave } from '../src/session/store';
import { findBuilt, names } from './cardGame';

declare const __APP_VERSION__: string;

const status = document.getElementById('status')!;
const list = document.getElementById('plays')!;
const params = new URLSearchParams(location.search);

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function main(): Promise<void> {
  status.textContent = 'Playing a game until four kinds of Leverage card have been played…';
  await new Promise(r => setTimeout(r, 30));
  const built = findBuilt(Number(params.get('seed') ?? 1), Number(params.get('kinds') ?? 4));
  if (!built) { status.textContent = 'No such game found in 30 seeds.'; return; }
  const { room, plays, seed } = built;
  const meta = { savedAt: Date.now(), app: String(__APP_VERSION__).split('+')[0] ?? '0.0.0' };
  // The same game without the record, as a game continued from a save link has it: the card on
  // top of the pile then says how it was used is not recorded.
  const bare: Room = { ...room, code: 'NOREC' };
  delete bare.cardPlays;
  const store = localStorageStore();
  const ok = writeSave(store, room, meta) && writeSave(store, bare, meta);
  const g = room.game!;
  status.textContent = [
    `Seed ${seed}, round ${g.round}, move ${room.seq}. Ann (seat 1) is in her actions step and can play a card; Bea (seat 2) is a person too; Cy is a bot.`,
    `Discard pile: ${g.cardDiscard.map(c => CARD_NAME[c]).join(', ')} (top last).`,
    ok ? 'Stored on this device as two saved games: room CARDS (with the record) and room NOREC (the same game without it).' : 'Could not store the games on this device: use the save file.',
  ].join('\n');
  list.replaceChildren(...[...plays].reverse().map((e) => {
    const li = document.createElement('li');
    li.textContent = `Move ${e.seq} · ${names(e.seat ?? 0)} played ${CARD_NAME[e.card]}: ${e.how}`;
    return li;
  }));
  const file = document.getElementById('file') as HTMLButtonElement;
  file.disabled = false;
  file.onclick = async (): Promise<void> => { download('cards-played.fsgame', await packSaveFile(toSave(room, meta))); };
  (window as unknown as { __built?: unknown }).__built = { seed, seq: room.seq, plays };
}

void main();
