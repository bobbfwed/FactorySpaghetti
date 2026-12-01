// The belt-spaghetti board of the README picture (spaghettiFixture.ts, dev/spaghetti.html): a
// late 4-player game with many belts of all four players that loads as an ordinary saved game.

import { describe, expect, it } from 'vitest';
import { legalActions } from '../../engine';
import { parseSaveFile, serializeSaveFile, toSave, validateSave } from '../../session/save';
import { memoryStore, writeSave } from '../../session/store';
import { RECIPE, buildSpaghetti, denseAreas } from './spaghettiFixture';

describe('the belt-spaghetti board', () => {
  const built = buildSpaghetti(RECIPE);

  it('is a late game with all three Mines, at least 45 belts and every player\'s belts on the board', () => {
    expect(built).not.toBeNull();
    const g = built!.room.game!;
    expect(g.belts.length).toBeGreaterThanOrEqual(45);
    expect(new Set(g.belts.map(b => b.ownerId))).toEqual(new Set([0, 1, 2, 3]));
    expect(g.board.filter(b => b.type === 'mine')).toHaveLength(3);
    expect(built!.stats.piecesLeft).toBeLessThanOrEqual(RECIPE.piecesLeft);
    expect(g.gameOver).toBe(false);
    // Every belt sits on a board piece, between two different points.
    for (const b of g.belts) {
      expect(g.board.some(p => p.id === b.pieceId)).toBe(true);
      expect(b.fromPoint).not.toBe(b.toPoint);
    }
  });

  it('opens on Ann\'s actions step with nothing half done, Ann a person and the others Hard Bots', () => {
    const r = built!.room;
    const g = r.game!;
    expect(r.code).toBe('SPAGH');
    expect(g.phase).toBe('actions');
    expect(g.turnOrder[g.activePlayerIndex]).toBe(0);
    expect(g.pendingFactoryOps).toEqual([]);
    expect(g.overstockPieces).toEqual([]);
    expect(legalActions(g, 0).length).toBeGreaterThan(0);
    expect(r.seats.map(s => [s.name, s.kind, s.botId])).toEqual([['Ann', 'human', null], ['Bea', 'bot', 'greedy'], ['Cy', 'bot', 'greedy'], ['Dee', 'bot', 'greedy']]);
  });

  it('passes the checks of a save file and a stored game', () => {
    const meta = { savedAt: 1, app: '0.1.11' };
    const save = toSave(built!.room, meta);
    const back = parseSaveFile(serializeSaveFile(save)).room;
    expect(back.game!.belts).toEqual(built!.room.game!.belts);
    expect(validateSave(JSON.parse(JSON.stringify(save))).room.game!.board).toHaveLength(built!.room.game!.board.length);
    expect(writeSave(memoryStore(), built!.room, meta)).toBe(true);
  });

  it('names the densest areas, densest first', () => {
    const areas = denseAreas(built!.room.game!, 10);
    expect(areas).toHaveLength(10);
    for (let i = 1; i < areas.length; i++) expect(areas[i]!.near2).toBeLessThanOrEqual(areas[i - 1]!.near2);
    expect(areas[0]!.near1).toBeGreaterThan(0);
  });
});
