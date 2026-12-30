// The tutorial's marks for ANY listed move (not only the ones the Smart Bot picks): in seeded
// random games, following the marks from a fresh play controller sends exactly that move, every
// mark lands on something the view offers, and a gesture the player started for another move is
// not fought (nothing is marked, the text says so).

import { describe, expect, it } from 'vitest';
import type { Action } from '../../engine/actions';
import type { GameState, PlayerId } from '../../engine/state';
import { sameMove } from '../../engine';
import { PlayController, targetKey } from '../../play';
import { hasMarks, marksFor } from '..';
import { Rand, offered, playRandom, harness } from '../../play/__tests__/helpers';

function follow(s: GameState, me: PlayerId, a: Action): { sent: Action | null; steps: number } {
  const sent: Action[] = [];
  const c = new PlayController({ send: (x): void => { sent.push(x); } });
  c.update(s, me);
  let steps = 0;
  for (; steps < 16 && sent.length === 0; steps++) {
    const m = marksFor(a, c.gesture, c.view);
    if (m.offPath || !hasMarks(m)) throw new Error(`no mark at step ${steps} for ${JSON.stringify(a)} (gesture ${c.gesture.k}, phase ${s.phase})`);
    // Every mark is something the view offers.
    const v = c.view;
    for (const t of m.targets) expect(v.targets.some(x => targetKey(x) === targetKey(t))).toBe(true);
    for (const id of m.items) {
      const all = [...v.bank, ...v.inventory, ...v.hand, ...(v.menu?.items ?? []), ...(v.choices?.items ?? []), ...v.prompts.flatMap(p => p.options), ...(v.oreInstead ? [v.oreInstead] : [])];
      expect(all.some(i => i.id === id && i.enabled), id).toBe(true);
    }
    for (const n of m.modules) expect(v.tray.some(t => t.module === n && t.state === 'lit')).toBe(true);
    if (m.primary) expect(v.primary?.enabled).toBe(true);
    if (m.confirm) expect(v.confirmBar?.confirm).toBe(true);
    if (m.rotate) expect(v.confirmBar?.rotate).toBe(true);
    expect(m.next).toBeTruthy();
    if (m.confirm) c.confirm();
    else if (m.rotate) c.rotate(1);
    else if (m.primary) c.primary();
    else if (m.modules.length) c.choose(`module:${m.modules[0]}`);
    else if (m.items.length) c.choose(m.items[0]!);
    else c.tap(m.targets[0]!);
  }
  return { sent: sent[0] ?? null, steps };
}

describe('the marks lead to any listed move', () => {
  for (const [seed, players] of [[3, 2], [8, 3], [12, 4]] as const) {
    it(`seed ${seed}, ${players} players`, () => {
      const r = new Rand(seed * 7);
      const seen = new Set<string>();
      let checked = 0;
      playRandom(seed, players, 1400, (s, p) => {
        // Going back a step (#59, #69) is never suggested, so it is never marked.
        const moves = offered(s, p).filter(a => a.type !== 'UNDO_END_ACTIONS' && a.type !== 'UNDO_PLACE_PIECE' && a.type !== 'UNDO_PLACE_MEEPLE');
        if (moves.length === 0 || r.next() > 0.35) return;
        // One move of each kind on offer here, so rare kinds are not drowned by belts and spaces.
        const kinds = [...new Set(moves.map(a => a.type + (a.type === 'PLAY_CARD' ? a.cardType : '')))];
        const kind = r.pick(kinds);
        const a = r.pick(moves.filter(x => x.type + (x.type === 'PLAY_CARD' ? x.cardType : '') === kind));
        // A belt is laid as a route between its two points: only a single-belt route is one gesture.
        const { sent } = follow(s, p, a);
        expect(sent, JSON.stringify(a)).not.toBeNull();
        if (a.type === 'PLACE_BELT' && sent!.type === 'PLACE_BELT' && !sameMove(sent!, a)) return; // the planner found another single belt
        expect(sameMove(sent!, a), `${JSON.stringify(sent)} vs ${JSON.stringify(a)}`).toBe(true);
        seen.add(kind);
        checked++;
      });
      // (Games are a little shorter with a free Leverage card every round, #63: 147 checks at seed 3.)
      expect(checked).toBeGreaterThan(120);
      expect(seen.size).toBeGreaterThan(10);
    }, 240_000);
  }

  it('does not fight a gesture the player started for another move', () => {
    // A placement: the player picked a different space; the suggestion's space is still offered,
    // so it is marked (tapping it moves the piece there), never "cancel".
    let found = false;
    playRandom(21, 3, 400, (s, p) => {
      if (found) return;
      const places = offered(s, p).filter(a => a.type === 'PLACE_PIECE');
      const cells = [...new Set(places.map(a => (a.type === 'PLACE_PIECE' ? `${a.coord.q},${a.coord.r}` : '')))];
      if (cells.length < 2) return;
      const { c } = harness(s, p);
      const target = places[0]!;
      const other = places.find(a => a.type === 'PLACE_PIECE' && target.type === 'PLACE_PIECE' && (a.coord.q !== target.coord.q || a.coord.r !== target.coord.r))!;
      if (other.type !== 'PLACE_PIECE' || target.type !== 'PLACE_PIECE') return;
      c.tap({ kind: 'cell', q: other.coord.q, r: other.coord.r });
      const m = marksFor(target, c.gesture, c.view);
      expect(m.offPath).toBe(false);
      expect(m.targets).toEqual([{ kind: 'cell', q: target.coord.q, r: target.coord.r }]);
      found = true;
    });
    expect(found).toBe(true);
    // The actions step with a building menu open while the tip is to end the step: nothing marked.
    let checked = false;
    playRandom(22, 2, 900, (s, p) => {
      if (checked || s.phase !== 'actions') return;
      const moves = offered(s, p);
      const end = moves.find(a => a.type === 'END_ACTIONS');
      const menuPiece = moves.find(a => a.type === 'PLACE_TELEPORTER' || a.type === 'CLAIM_BUILDING' || a.type === 'UPGRADE_BUILDING');
      if (!end || !menuPiece || !('pieceId' in menuPiece)) return;
      const { c } = harness(s, p);
      c.tap({ kind: 'piece', pieceId: menuPiece.pieceId });
      if (c.gesture.k !== 'menu') return;
      const m = marksFor(end, c.gesture, c.view);
      expect(m.offPath).toBe(true);
      expect(hasMarks(m)).toBe(false);
      expect(m.next).toMatch(/cancel/);
      checked = true;
    });
    expect(checked).toBe(true);
  });
});
