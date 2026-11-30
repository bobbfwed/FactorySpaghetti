// The view flag `trayChooser`: set in exactly the two steps where a tap on a glowing Control Module
// in the tray sends the move at once (claiming and upgrading a building), so the table view can
// show the tray in the middle of the screen. Never set for the setup claims, Changing Priorities,
// Short Sale, or the "Which Control Module do you upgrade?" list. Choosing and cancelling still do
// what they did.

import { describe, expect, it } from 'vitest';
import type { CardType } from '../../engine/config';
import type { GameState, Player, PlayerId } from '../../engine/state';
import { legalActions } from '../../engine';
import type { PlayController } from '../controller';
import type { PlayView } from '../types';
import { W } from '../words';
import { active, atActions, findState, harness } from './helpers';

function patchPlayer(s: GameState, p: PlayerId, patch: Partial<Player>): GameState {
  return { ...s, players: s.players.map((x, i) => (i === p ? { ...x, ...patch } : x)) };
}

const lit = (v: PlayView): number[] => v.tray.filter(t => t.state === 'lit').map(t => t.module);

/** My actions step with a Production Increase budget to spend. */
function withBudget(): { s: GameState; p: PlayerId } {
  const { state, player } = atActions(3, 2);
  return { s: { ...state, productionIncreaseBudget: 20, productionIncreaseClaimedThisTurn: false }, p: player };
}

/** A building of mine with two of my Control Modules on it (the second taken from my tray), and a budget. */
function twoOfMine(): { s: GameState; p: PlayerId; pieceId: string; olds: number[] } {
  const { s: s0, p } = withBudget();
  const piece = s0.board.find(b => b.claims.length > 0 && b.claims.length < 3 && b.claims.every(c => c.ownerId === p))!;
  const extra = s0.players[p]!.controlModules.filter(m => m >= s0.mineCount).sort((a, b) => a - b)[0]!;
  const board = s0.board.map(b => (b.id === piece.id ? { ...b, claims: [...b.claims, { ownerId: p, controlModule: extra }] } : b));
  const s = patchPlayer({ ...s0, board }, p, { controlModules: s0.players[p]!.controlModules.filter(m => m !== extra) });
  return { s, p, pieceId: piece.id, olds: [...piece.claims.map(c => c.controlModule), extra].sort((a, b) => a - b) };
}

/** A building nobody has claimed, lit for my claim. */
function unclaimed(c: PlayController, s: GameState): string {
  const t = c.view.targets.find(x => x.kind === 'piece' && s.board.find(b => b.id === x.pieceId)?.claims.length === 0);
  if (!t || t.kind !== 'piece') throw new Error('no unclaimed building lit');
  return t.pieceId;
}

describe('the tray as a chooser in the middle of the screen (PlayView.trayChooser)', () => {
  it('is off when nothing is being claimed or upgraded', () => {
    const { s, p } = withBudget();
    const { c } = harness(s, p);
    expect(c.view.trayChooser ?? false).toBe(false);
  });

  it('claim: on while a module must be tapped; the tap sends the claim and the chooser closes', () => {
    const { s, p } = withBudget();
    const { c, sent } = harness(s, p);
    const pieceId = unclaimed(c, s);
    c.tap({ kind: 'piece', pieceId });
    // The building menu is not the chooser.
    expect(c.view.menu).not.toBeNull();
    expect(c.view.trayChooser ?? false).toBe(false);
    c.choose('menu:claim:pi');
    expect(c.view.trayChooser).toBe(true);
    expect(c.view.instruction).toMatch(/^Claim the .*: tap a glowing Control Module\.$/);
    expect(c.view.confirmBar).toEqual({ confirm: false, rotate: false, cancel: true });
    const mods = lit(c.view);
    expect(mods.length).toBeGreaterThan(0);
    c.choose(`module:${mods[0]}`);
    expect(sent).toEqual([{ type: 'CLAIM_BUILDING', pieceId, controlModule: mods[0], fromProductionIncrease: true }]);
    expect(c.view.trayChooser ?? false).toBe(false);
    expect(lit(c.view)).toEqual([]);
  });

  it('claim: Cancel sends nothing and closes the chooser', () => {
    const { s, p } = withBudget();
    const { c, sent } = harness(s, p);
    c.tap({ kind: 'piece', pieceId: unclaimed(c, s) });
    c.choose('menu:claim:pi');
    expect(c.view.trayChooser).toBe(true);
    c.cancel();
    expect(sent).toEqual([]);
    expect(c.view.trayChooser ?? false).toBe(false);
    expect(c.view.menu).toBeNull();
    expect(lit(c.view)).toEqual([]);
  });

  it('upgrade: off in "Which Control Module do you upgrade?", on once the module is picked; the tap sends the upgrade', () => {
    const { s, p, pieceId, olds } = twoOfMine();
    const { c, sent } = harness(s, p);
    c.tap({ kind: 'piece', pieceId });
    c.choose('menu:upgrade:pi');
    expect(c.view.choices?.title).toBe(W.pickOld);
    expect(c.view.trayChooser ?? false).toBe(false);
    expect(lit(c.view)).toEqual([]);
    const old = olds.find(o => c.view.choices!.items.some(i => i.id === `old:${o}`))!;
    c.choose(`old:${old}`);
    expect(c.view.choices).toBeNull();
    expect(c.view.trayChooser).toBe(true);
    expect(c.view.instruction).toMatch(new RegExp(`^Upgrade Control Module ${old} on the .*: tap a glowing Control Module\\.$`));
    const mods = lit(c.view);
    expect(mods.length).toBeGreaterThan(0);
    expect(mods.every(m => m > old)).toBe(true);
    c.choose(`module:${mods[0]}`);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'UPGRADE_BUILDING', pieceId, oldModule: old, newModule: mods[0], fromProductionIncrease: true });
    expect(c.view.trayChooser ?? false).toBe(false);
  });

  it('upgrade: Cancel from the chooser sends nothing and closes it', () => {
    const { s, p, pieceId, olds } = twoOfMine();
    const { c, sent } = harness(s, p);
    c.tap({ kind: 'piece', pieceId });
    c.choose('menu:upgrade:pi');
    const old = olds.find(o => c.view.choices!.items.some(i => i.id === `old:${o}`))!;
    c.choose(`old:${old}`);
    expect(c.view.trayChooser).toBe(true);
    c.cancel();
    expect(sent).toEqual([]);
    expect(c.view.trayChooser ?? false).toBe(false);
    expect(lit(c.view)).toEqual([]);
  });

  it('every legal claim and upgrade passes through the chooser, and only its lit modules send', () => {
    const { s, p } = withBudget();
    const acts = legalActions(s, p).filter(a => a.type === 'CLAIM_BUILDING' || a.type === 'UPGRADE_BUILDING');
    expect(acts.length).toBeGreaterThan(0);
    for (const a of acts.slice(0, 20)) {
      const { c, sent } = harness(s, p);
      c.tap({ kind: 'piece', pieceId: a.pieceId });
      if (a.type === 'CLAIM_BUILDING') c.choose(`menu:claim:${a.fromProductionIncrease ? 'pi' : 'free'}`);
      else {
        c.choose(`menu:upgrade:${a.fromProductionIncrease ? 'pi' : a.fromMineCredit ? 'mineCredit' : 'endOfRound'}`);
        if (c.view.choices?.items.some(i => i.id === `old:${a.oldModule}`)) c.choose(`old:${a.oldModule}`);
      }
      expect(c.view.trayChooser).toBe(true);
      const n = a.type === 'CLAIM_BUILDING' ? a.controlModule : a.newModule;
      expect(lit(c.view)).toContain(n);
      c.choose(`module:${n}`);
      expect(sent).toEqual([a]);
    }
  });
});

describe('flows that light the tray (or pick a module) without the chooser', () => {
  it('setup claims: the fixed module is lit, the confirm bar confirms, no chooser', () => {
    const { state, player } = findState((st, pl) => (st.phase === 'setupClaimPF' || st.phase === 'setupClaimPP') && active(st) === pl,
      { seeds: [1], players: [3] });
    const { c, sent } = harness(state, player);
    const t = c.view.targets.find(x => x.kind === 'piece')!;
    c.tap(t);
    expect(lit(c.view)).toHaveLength(1);
    expect(c.view.confirmBar?.confirm).toBe(true);
    expect(c.view.trayChooser ?? false).toBe(false);
    c.confirm();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.type).toBe('SETUP_CLAIM');
  });

  for (const card of ['changingPriorities', 'shortSale'] as CardType[]) {
    it(`${card}: no chooser at any step of the card`, () => {
      const { state, player } = atActions(5, 3);
      const s = patchPlayer({ ...state, cardsPlayedThisTurn: 0 }, player, { hand: [card] });
      const plays = legalActions(s, player).filter(a => a.type === 'PLAY_CARD' && a.cardType === card);
      expect(plays.length).toBeGreaterThan(0);
      const { c } = harness(s, player);
      c.choose(`card:${card}`);
      expect(c.view.trayChooser ?? false).toBe(false);
      // Walk the card's taps (first lit target each time) and any module list it shows.
      let steps = 0;
      for (let i = 0; i < 4; i++, steps++) {
        const t = c.view.targets[0];
        const cp = c.view.choices?.items.find(it => it.id.startsWith('cpModule:'));
        if (cp) c.choose(cp.id);
        else if (t && !c.view.confirmBar?.confirm) c.tap(t);
        else break;
        expect(c.view.trayChooser ?? false).toBe(false);
      }
      expect(steps).toBeGreaterThan(0);
    });
  }

  it('the round end: an upgrade there also uses the chooser', () => {
    const found = findState((st, pl) => st.phase === 'roundEnd' && active(st) === pl
      && legalActions(st, pl).some(a => a.type === 'UPGRADE_BUILDING' && !a.fromProductionIncrease), { seeds: [1, 2, 3, 4, 5, 6], players: [2, 3] });
    const up = legalActions(found.state, found.player).find(a => a.type === 'UPGRADE_BUILDING' && !a.fromProductionIncrease)!;
    if (up.type !== 'UPGRADE_BUILDING') throw new Error('upgrade');
    const { c, sent } = harness(found.state, found.player);
    c.tap({ kind: 'piece', pieceId: up.pieceId });
    c.choose(`menu:upgrade:${up.fromMineCredit ? 'mineCredit' : 'endOfRound'}`);
    if (c.view.choices?.items.some(i => i.id === `old:${up.oldModule}`)) {
      expect(c.view.trayChooser ?? false).toBe(false);
      c.choose(`old:${up.oldModule}`);
    }
    expect(c.view.step).toBe('roundEnd');
    expect(c.view.trayChooser).toBe(true);
    c.choose(`module:${up.newModule}`);
    expect(sent).toEqual([up]);
  });
});
