// Development page (not part of the production build): a game whose board has something of every
// kind to tap for an information card (aboutGame.ts), stored on this device as a saved game (room
// ABOUT) and offered as a save file, with a list of the parts to tap and where they are.
// Run: npx vite, then open /dev/about.html.

import { BUILDING_NAME } from '../src/session/describe';
import { whereWords } from '../src/session/where';
import { packSaveFile, toSave } from '../src/session/save';
import { localStorageStore, writeSave } from '../src/session/store';
import { findBuilt, names } from './aboutGame';

declare const __APP_VERSION__: string;

const status = document.getElementById('status')!;
const list = document.getElementById('parts')!;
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
  status.textContent = 'Playing a game until every kind of part is on the board…';
  await new Promise(r => setTimeout(r, 30));
  const built = findBuilt(Number(params.get('seed') ?? 1));
  if (!built) { status.textContent = 'No such game found in 30 seeds.'; return; }
  const { room, seed } = built;
  const g = room.game!;
  const meta = { savedAt: Date.now(), app: String(__APP_VERSION__).split('+')[0] ?? '0.0.0' };
  const ok = writeSave(localStorageStore(), room, meta);
  status.textContent = [
    `Seed ${seed}, round ${g.round}, move ${room.seq}, ${g.mineCount} Mines. Ann (seat 1) is in her actions step; Bea (seat 2) is a person too; Cy is a bot.`,
    ok ? 'Stored on this device as the saved game of room ABOUT.' : 'Could not store the game on this device: use the save file.',
  ].join('\n');
  const owner = (p: (typeof g.board)[number]): string => (p.claims.length ? names(p.claims[0]!.ownerId) : 'nobody');
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const p of g.board) {
    const key = `${p.type}:${owner(p)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(`${p.type === 'mine' ? `Mine ${p.id.slice(-1)}` : BUILDING_NAME[p.type]} (owner: ${owner(p)}) ${whereWords(g, p.coord)}`);
  }
  for (const pl of g.players) {
    if (pl.meepleOnPieceId) lines.push(`${names(pl.id)}'s meeple on ${pl.meepleOnPieceId}${pl.meepleSlotIndex === null ? '' : pl.meepleSlotIndex === 0 ? ' (resource point)' : ' (upgrade point)'}`);
  }
  for (const b of g.belts.slice(0, 3)) {
    const on = g.board.find(p => p.id === b.pieceId);
    lines.push(`${names(b.ownerId)}'s belt on the ${on ? `${BUILDING_NAME[on.type]} ${whereWords(g, on.coord)}` : 'board'}`);
  }
  for (const p of g.board) {
    for (const [buf, what] of [[p.input, 'input'], [p.output, 'output']] as const) {
      (buf?.teleporters ?? []).forEach((t, i) => {
        if (t == null) return;
        // The target a tap on the teleporter model gives (table/pick.ts): its own input, or the output.
        const target = what === 'input' ? { kind: 'buffer', pieceId: p.id, buffer: 'input', slot: i } : { kind: 'buffer', pieceId: p.id, buffer: 'output' };
        lines.push(`${names(t)}'s teleporter on ${what}${what === 'input' && (buf?.slots.length ?? 0) > 1 ? ` ${i + 1}` : ''} of the ${BUILDING_NAME[p.type]} ${whereWords(g, p.coord)}: tap the middle of the teleporter model; target ${JSON.stringify(target)}`);
      });
    }
  }
  list.replaceChildren(...lines.map((t) => { const li = document.createElement('li'); li.textContent = t; return li; }));
  const file = document.getElementById('file') as HTMLButtonElement;
  file.disabled = false;
  file.onclick = async (): Promise<void> => { download('information-cards.fsgame', await packSaveFile(toSave(room, meta))); };
  (window as unknown as { __built?: unknown }).__built = { seed, seq: room.seq };
}

void main();
