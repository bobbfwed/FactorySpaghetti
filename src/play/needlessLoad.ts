// A needless Ore load at the end of the round (owner's request, 2026-12-23): with the meeple on a
// building a Mine supplies, loading an Ore by hand gives away an Ore for nothing, because the
// material flow fills that very input from the Mine before the next round begins.
// Such a load is not lit and carries no symbol, but stays possible after a question. One source for
// the table (controller.ts, tileSymbols.ts), the text view (textAuto.ts) and Tutorial mode. Every
// fact comes from the engine: where the load goes, what the flow brings, and what is listed after.

import type { Action, LoadBuildingInputAction } from '../engine/actions';
import { applyAction } from '../engine/reducer';
import { mineOreArrivals } from '../engine/rules/flow';
import { piecesExhausted } from '../engine/rules/pieces';
import type { GameState, PlayerId } from '../engine/state';
import type { FinishQuestion } from './finishQuestion';
import { actionKey, legalFor } from './info';
import { W } from './words';

const cache = new WeakMap<GameState, Map<string, boolean>>();

/** Whether `a` is a needless Ore load for `me` now: the Mine fills that input by itself, and the load lets me do nothing more in this round end. */
export function needlessOreLoad(g: GameState, me: PlayerId, a: Action): boolean {
  if (g.phase !== 'roundEnd' || a.type !== 'LOAD_BUILDING_INPUT' || a.material !== 'ore') return false;
  let m = cache.get(g);
  if (!m) { m = new Map(); cache.set(g, m); }
  const k = `${me}|${a.pieceId}`;
  let out = m.get(k);
  if (out === undefined) { out = isNeedless(g, me, a); m.set(k, out); }
  return out;
}

function isNeedless(g: GameState, me: PlayerId, a: LoadBuildingInputAction): boolean {
  const r = applyAction(g, a);
  if (!r.ok) return false;
  const slots = (s: GameState): readonly unknown[] => s.board.find(p => p.id === a.pieceId)?.input?.slots ?? [];
  const before = slots(g);
  const into = slots(r.state).findIndex((x, i) => x !== before[i]);
  if (into < 0 || !mineOreArrivals(g, a.pieceId).includes(into)) return false;
  const there = (s: GameState): Action[] => legalFor(s, me).filter(x => 'pieceId' in x && x.pieceId === a.pieceId);
  const listed = new Set(there(g).map(actionKey));
  if (there(r.state).some(x => !listed.has(actionKey(x)))) return false;
  return !canStillRun(r.state, me, a.pieceId);
}

/** The building can be run in this round end from `s`, at once or after loading more into it. */
function canStillRun(s: GameState, me: PlayerId, pieceId: string): boolean {
  const legal = legalFor(s, me);
  if (legal.some(x => x.type === 'OPERATE_BUILDING' && x.pieceId === pieceId && x.ownerId === undefined)) return true;
  // Each load fills an input, so this ends after at most three.
  return legal.some(x => {
    if (x.type !== 'LOAD_BUILDING_INPUT' || x.pieceId !== pieceId) return false;
    const r = applyAction(s, x);
    return r.ok && canStillRun(r.state, me, pieceId);
  });
}

/** The question to ask before the load `a` is sent, or null to send it at once. */
export function loadQuestion(g: GameState, me: PlayerId, a: Action): FinishQuestion | null {
  if (!needlessOreLoad(g, me, a)) return null;
  // With the pieces gone this is the last round: there is no next one to speak of.
  return { title: W.loadAskTitle(piecesExhausted(g)), yes: W.loadAskYes, yesDetail: W.loadAskYesDetail, no: W.finishBothNo, noDetail: W.loadAskNoDetail };
}
