// A dropped Mine before the Overstock Supplies pieces from the stack under it (RULES_CHANGES.md #70), as
// the player and the others see it: the instruction, the Mine's placement, then the pieces; nothing
// about the pieces is said or shown before the Mine is placed. Also the text view, the tip and the table.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HAND_OUT, activeId, bought, droneWaiting, handOut, ok, reportedAfter } from '../../engine/__tests__/mineFirstGames';
import { legalActions } from '../../engine';
import type { GameState } from '../../engine/state';
import { BUILDING_NAME } from '../../session/describe';
import { moveEvents } from '../../session/events';
import { playingRoom } from '../../session/__tests__/helpers';
import { advise } from '../../advice';
import { marksFor } from '../../advice/marks';
import { optionGroups } from '../../app/gameText';
import { cardDealWait } from '../../ui/game/turnBar';
import { placingInfo } from '../../ui/game/placePreview';
import { freeCardNotice } from '../../ui/game/freeCardNotice';
import { Animator } from '../../table/animator';
import { PENDING_MINE_LIFT, boardBounds, minePileAt, sideLayout } from '../../table/layout';
import { planTransition } from '../../table/transition';
import { aboutFor } from '../about';
import { cardDealFacts } from '../roundEnd';
import { W } from '../words';
import { harness } from './helpers';

const NAMES = ['Ann', 'Bea', 'Cy'];
const room = (g: GameState): ReturnType<typeof playingRoom> => playingRoom(g, NAMES.map(name => ({ kind: 'human' as const, name })), 0);
const FREE = reportedAfter(HAND_OUT);
const BOUGHT = bought(0);
const KINDS = Object.entries(BUILDING_NAME).filter(([k]) => k !== 'mine').map(([, n]) => n);

for (const [where, start] of [['between the rounds', FREE], ['in the actions step', BOUGHT]] as const) {
  describe(where, () => {
    const me = activeId(start);
    it('the Mine comes first, is placed as usual, then the pieces as before', () => {
      const { c, sent } = harness(start, me);
      expect(c.view.instruction).toBe('Mine 2 comes first: place it, then your 3 pieces.');
      expect(c.view.selection).toMatchObject({ kind: 'mine' });
      expect(c.view.placing).toMatchObject({ pieceType: 'mine' });
      expect(placingInfo(c.view, start)).toMatchObject({ mineId: 'mine-2', name: 'Mine 2' });
      const cells = c.view.targets.filter(t => t.kind === 'cell');
      expect(cells.length).toBeGreaterThan(5);
      c.tap(cells[0]!);
      expect(c.view.instruction).toBe(W.minePlaceConfirm);
      expect(c.view.ghost).toMatchObject({ pieceType: 'mine', valid: true });
      // Put back: the Mine is still what comes first.
      c.cancel();
      expect(c.view.instruction).toBe('Mine 2 comes first: place it, then your 3 pieces.');
      c.tap(cells[0]!);
      c.confirm();
      expect(sent).toHaveLength(1);
      expect(sent[0]!.type).toBe('PLACE_MINE');

      const after = ok(start, sent[0]!);
      c.update(after, me);
      expect(c.view.placing).toMatchObject({ pieceType: after.overstockPieces[0]!.type });
      expect(c.view.selection).toMatchObject({ kind: 'overstock' });
      expect(c.view.hint ?? '').toBe('');
      c.tap(c.view.targets.find(t => t.kind === 'cell')!);
      c.confirm();
      expect(sent[1]!.type).toBe('PLACE_OVERSTOCK_PIECE');
    });

    it('nothing names the pieces before the Mine is placed', () => {
      const { c } = harness(start, me);
      const said = JSON.stringify([c.view.instruction, c.view.selection, c.view.placing, c.view.primary, c.view.notes, c.view.hint]);
      for (const n of KINDS) expect(said).not.toContain(n);
      const advice = advise(start, me)!;
      expect(advice.action.type).toBe('PLACE_MINE');
      expect(advice.reasons[0]).toBe('It lies on the stack your Overstock Supplies pieces come from, so it is placed before them.');
      expect(marksFor(advice.action, c.gesture, c.view).targets.length).toBeGreaterThan(0);
      const place = optionGroups(room(start), me).find(g => g.id === 'place')!;
      expect([...new Set(place.options.map(o => o.sub))]).toEqual(['Mine 2 comes first: place it, then your 3 pieces.']);
    });

    it('on the table the Mine leaves its pile', () => {
      const act = legalActions(start, me).find(a => a.type === 'PLACE_MINE')!;
      const next = ok(start, act);
      const plan = planTransition(start, next, moveEvents(start, next, act, me));
      expect(plan.steps.filter(s => s.kind === 'place')).toEqual([expect.objectContaining({ pieceId: 'mine-2', stack: 1 })]);
      const side = sideLayout(boardBounds(next.board), next.mineCount);
      const a = new Animator(new THREE.Group(), () => new THREE.Color());
      a.start(start, next, plan.steps, 1, 0, side);
      const m = minePileAt(side, start, 'mine-2');
      const from = a.piece('mine-2') as { x: number; y: number };
      expect(from.x).toBeCloseTo(m.x, 3);
      expect(from.y).toBeCloseTo(m.y + PENDING_MINE_LIFT, 3);
      a.dispose();
    });
  });
}

describe('for the others, and with the rest of the pieces', () => {
  it('the turn bar names who places the Mine first', () => {
    expect(cardDealFacts(FREE)).toEqual({ discarding: [], placing: 2, queued: [1], mine: 'Mine 2' });
    expect(cardDealWait({ game: FREE, room: room(FREE), me: 0 })!.text).toBe('Cy drew Overstock Supplies and is placing Mine 2, then 3 pieces.');
    expect(harness(FREE, 0).c.view.instruction).toBe('Player 3 drew Overstock Supplies and is placing Mine 2, then 3 pieces.');
    const after = ok(FREE, legalActions(FREE, 2)[0]!);
    expect(cardDealWait({ game: after, room: room(after), me: 0 })!.text).toBe('Cy drew Overstock Supplies and is placing 3 pieces.');
  });

  it('the notice of the free cards says that the Mine comes first, for the player who places it', () => {
    const r = { ...room(FREE), lastEvents: FREE.freeCards!.dealt.map(d => ({ kind: 'freeCard' as const, seat: d.player, card: null, playedOnDraw: false, got: d.card !== null, ore: d.ore })) };
    expect(freeCardNotice(r, 2)!.text).toContain('Your free card is Overstock Supplies: you place 3 board pieces before the next round. Mine 2 comes first.');
    expect(freeCardNotice(r, 1)!.text.match(/Mine 2 comes first/g)).toHaveLength(1);
  });

  it('with pieces of the emptied stack left they come first, and one piece under the Mine is "your piece"', () => {
    let s = handOut(2, ['overstockSupplies', 'sinkHole', 'sinkHole']);
    const { c } = harness(s, 2);
    expect(c.view.instruction).toBe(W.freeOverstockPlace(3, 'blank tile'));
    for (let i = 0; i < 2; i++) s = ok(s, legalActions(s, 2)[0]!);
    c.update(s, 2);
    expect(c.view.instruction).toBe('Mine 2 comes first: place it, then your piece.');
  });

  it('a second Overstock Supplies bought meanwhile: the counts cover all the pieces (#71)', () => {
    const again = (s: GameState): GameState => ok({ ...s, cardDeck: ['overstockSupplies', ...s.cardDeck] }, { type: 'BUY_CARD' });
    const waiting = again(BOUGHT);
    expect(harness(waiting, activeId(waiting)).c.view.instruction).toBe('Mine 2 comes first: place it, then your 6 pieces.');
    const s = again(bought(1)); // one piece of stack 1, Mine 2, five from under it
    const { c } = harness(s, activeId(s));
    expect(c.view.instruction).toBe(W.overstockPlace(1, 6, 'blank tile'));
    c.update(ok(s, legalActions(s, activeId(s)).find(a => a.type === 'PLACE_OVERSTOCK_PIECE')!), activeId(s));
    expect(c.view.instruction).toBe('Mine 2 comes first: place it, then your 5 pieces.');
  });

  it('Scouting Drone: the card says that the Mine is first, and nothing shows what lies under it', () => {
    for (const phase of ['placePiece', 'roll', 'actions', 'placeMeeple'] as const) {
      const s = droneWaiting(phase);
      const me = activeId(s);
      const { c } = harness(s, me);
      expect(c.view.hand[0]).toMatchObject({ card: 'scoutingDrone', enabled: false, reason: 'Mine 2 must be placed first.' });
      c.choose('card:scoutingDrone');
      expect(c.view.choices).toBeNull();
      expect(optionGroups(room(s), me).some(g => g.id === 'cards')).toBe(false);
      expect(advise(s, me)?.action).not.toMatchObject({ type: 'PLAY_CARD' });
      const about = JSON.stringify(aboutFor(s, { kind: 'stack', index: 1 }, { names: id => NAMES[id]!, me }));
      expect(about).toContain('Mine 2 has dropped and lies on it: no piece comes off this stack until the Mine is placed.');
      expect(about).not.toContain('Its top piece is face up');
    }
    const { c } = harness(droneWaiting('actions'), activeId(droneWaiting('actions')));
    c.tap({ kind: 'stack', index: 1 });
    expect(c.view.hint).toBe(W.stackLocked);
  });

  it('Scouting Drone with another open stack: only that stack is in the list', () => {
    const s = droneWaiting('actions', 3);
    const { c } = harness(s, activeId(s));
    expect(c.view.hand[0]).toMatchObject({ enabled: true });
    c.choose('card:scoutingDrone');
    expect(c.view.choices!.items.map(i => i.id)).toEqual(['drone:0:0']);
  });

  it('Done with actions says what is still to place', () => {
    expect(harness(BOUGHT, activeId(BOUGHT)).c.view.primary).toMatchObject({ enabled: false, hint: 'Place Mine 2 and the Overstock Supplies pieces first.' });
  });
});
