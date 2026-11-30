// Step 4 on a Mine: only the points the meeple may take glow (its resource point and its upgrade
// point, as the engine lists them); the Mine itself does not, and a tap on a point chooses it at
// once (no "Which Mine point?" list). Buildings keep glowing as a whole.

import { describe, expect, it } from 'vitest';
import type { PlaceMeepleAction } from '../../engine/actions';
import type { GameState, Player, PlayerId } from '../../engine/state';
import { legalActions } from '../../engine';
import { W } from '../words';
import { active, findState, harness, isLit } from './helpers';

function patchPlayer(s: GameState, p: PlayerId, patch: Partial<Player>): GameState {
  return { ...s, players: s.players.map((x, i) => (i === p ? { ...x, ...patch } : x)) };
}

const places = (s: GameState, p: PlayerId): PlaceMeepleAction[] =>
  legalActions(s, p).filter((a): a is PlaceMeepleAction => a.type === 'PLACE_MEEPLE');

describe('Meeple step on a Mine', () => {
  // My meeple step, with both points of some Mine free, and another player to stand on one.
  const found = findState((s, p) => s.phase === 'placeMeeple' && active(s) === p && s.players[p]!.meepleOnPieceId === null
    && s.players.length > 2
    && places(s, p).some(a => a.slotIndex === 0 && places(s, p).some(b => b.slotIndex === 1 && b.pieceId === a.pieceId)));
  const { state, player } = found;
  const mineId = places(state, player).find(a => a.slotIndex === 0 && places(state, player).some(b => b.slotIndex === 1 && b.pieceId === a.pieceId))!.pieceId;

  it('lights exactly the Mine points the engine lists, and no Mine as a whole; buildings stay lit as a whole', () => {
    const { c } = harness(state, player);
    const v = c.view;
    const legal = places(state, player);
    const mineIds = new Set(state.board.filter(x => x.type === 'mine').map(x => x.id));
    for (const id of mineIds) expect(isLit(v, { kind: 'piece', pieceId: id }), id).toBe(false);
    const litSlots = v.targets.filter(t => t.kind === 'mineSlot').map(t => `${(t as { pieceId: string }).pieceId}:${(t as { slot: number }).slot}`).sort();
    expect(litSlots).toEqual(legal.filter(a => a.slotIndex !== undefined).map(a => `${a.pieceId}:${a.slotIndex}`).sort());
    expect(litSlots).toContain(`${mineId}:0`);
    expect(litSlots).toContain(`${mineId}:1`);
    for (const a of legal.filter(x => x.slotIndex === undefined)) expect(isLit(v, { kind: 'piece', pieceId: a.pieceId })).toBe(true);
  });

  it('a point another meeple stands on is not lit; the other point is', () => {
    const other = state.turnOrder.find(x => x !== player)!;
    const s = patchPlayer(state, other, { meepleOnPieceId: mineId, meepleSlotIndex: 0 });
    const legal = places(s, player);
    expect(legal.some(a => a.pieceId === mineId && a.slotIndex === 0)).toBe(false);
    expect(legal.some(a => a.pieceId === mineId && a.slotIndex === 1)).toBe(true);
    const { c, sent } = harness(s, player);
    expect(isLit(c.view, { kind: 'mineSlot', pieceId: mineId, slot: 0 })).toBe(false);
    expect(isLit(c.view, { kind: 'mineSlot', pieceId: mineId, slot: 1 })).toBe(true);
    expect(isLit(c.view, { kind: 'piece', pieceId: mineId })).toBe(false);
    // A tap on the taken point chooses nothing.
    c.tap({ kind: 'mineSlot', pieceId: mineId, slot: 0 });
    expect(c.view.meeplePick).toBeNull();
    expect(c.view.confirmBar?.confirm ?? false).toBe(false);
    expect(sent).toEqual([]);
  });

  it('a tap on a point chooses it at once, and Confirm sends the same move as before', () => {
    for (const slot of [0, 1] as const) {
      const { c, sent } = harness(state, player);
      c.tap({ kind: 'mineSlot', pieceId: mineId, slot });
      expect(c.view.choices).toBeNull();
      expect(c.view.meeplePick).toEqual({ pieceId: mineId, slot });
      expect(c.view.confirmBar?.confirm).toBe(true);
      expect(c.view.instruction).toContain(slot === 1 ? W.upgradePoint : W.resourcePoint);
      c.confirm();
      expect(sent[0]).toEqual({ type: 'PLACE_MEEPLE', pieceId: mineId, slotIndex: slot });
    }
  });

  it('a tap elsewhere on the Mine does nothing but say where the meeple can go', () => {
    const { c, sent } = harness(state, player);
    c.tap({ kind: 'piece', pieceId: mineId });
    expect(c.view.choices).toBeNull();
    expect(c.view.meeplePick).toBeNull();
    expect(c.view.confirmBar?.confirm ?? false).toBe(false);
    expect(c.view.hint).toBe(W.meepleOffTarget);
    // With a point chosen, a tap elsewhere on the Mine puts it back.
    c.tap({ kind: 'mineSlot', pieceId: mineId, slot: 1 });
    expect(c.view.confirmBar?.confirm).toBe(true);
    c.tap({ kind: 'piece', pieceId: mineId });
    expect(c.view.meeplePick).toBeNull();
    c.confirm();
    expect(sent).toEqual([]);
  });
});
