// What a roll produced, in one short line: which buildings the total activated, for whom, and
// what each did, plus ore flowing out of the Mines. Built from the room's events (and later
// updated when an activated factory is run or skipped), never from the rules themselves.

import type { Material, PieceType } from '../../engine/config';
import type { ActivationOutcome, LogEntry, TableEvent } from '../../session/room';
import { BUILDING_NAME, MATERIAL_NAME } from '../../session/describe';

export interface OutcomeItem {
  pieceId: string;
  owner: number;
  building: PieceType;
  state: ActivationOutcome | 'made' | 'skipped';
  amount: number;
  product: Material | null;
}

export interface RollOutcome {
  /** Move number of the roll. */
  seq: number;
  roller: number;
  total: number;
  dice: number[];
  items: OutcomeItem[];
  /** Input slots filled with ore from the Mines by this roll. */
  ore: number;
}

/** The outcome of the last roll among `events` (a move or a burst of moves), or null when there was no roll. */
export function outcomeOf(seq: number, events: readonly TableEvent[], ore = 0): RollOutcome | null {
  let at = -1;
  events.forEach((e, i) => { if (e.kind === 'roll') at = i; });
  if (at < 0) return null;
  const roll = events[at] as Extract<TableEvent, { kind: 'roll' }>;
  const o: RollOutcome = { seq, roller: roll.seat, total: roll.total, dice: [...roll.dice], items: [], ore };
  for (const e of events.slice(at + 1)) {
    if (e.kind === 'activated') {
      o.items.push({ pieceId: e.pieceId, owner: e.seat, building: e.building, state: e.outcome, amount: e.amount, product: null });
    }
  }
  return update(o, events.slice(at + 1));
}

/**
 * Every roll among `events` (one broadcast can carry several moves: an instant bot's roll and the
 * rest of its turn, or two bots' turns), each with what it produced and filed under ITS OWN move
 * number: `rollSeqs` are the move numbers of the rolls of this broadcast, in order (rollSeqsIn).
 * When they cannot be matched one to one, the last rolls take the last numbers and a roll without
 * one falls back to `seq` (the room's move number). `ore` belongs to the last roll.
 */
export function outcomesOf(seq: number, events: readonly TableEvent[], rollSeqs: readonly number[], ore = 0): RollOutcome[] {
  const at: number[] = [];
  events.forEach((e, i) => { if (e.kind === 'roll') at.push(i); });
  return at.map((start, k) => {
    const end = at[k + 1] ?? events.length;
    const fromEnd = at.length - k;
    const own = rollSeqs.length - fromEnd >= 0 ? rollSeqs[rollSeqs.length - fromEnd]! : seq;
    return outcomeOf(own, events.slice(start, end), k === at.length - 1 ? ore : 0)!;
  });
}

/** A move as the journal holds it (only its kind matters here). */
interface MoveLike { readonly type: string }

/**
 * The move numbers of the rolls made after move `after` up to move `upTo`: from this device's
 * journal of moves when it covers them (`from`: the move number before its first move), else from
 * the log's roll lines ("Bea rolled 5", one per move). Ascending.
 */
export function rollSeqsIn(after: number, upTo: number, journal: { from: number; moves: readonly MoveLike[] } | null, log: readonly LogEntry[]): number[] {
  if (journal && journal.from <= after && journal.from + journal.moves.length >= upTo) {
    const out: number[] = [];
    for (let s = after + 1; s <= upTo; s++) if (journal.moves[s - journal.from - 1]?.type === 'ROLL_DICE') out.push(s);
    return out;
  }
  const seen = new Set<number>();
  for (const e of log) {
    if (e.seq <= after || e.seq > upTo || e.seat === null || seen.has(e.seq)) continue;
    if (/ rolled \d/.test(e.text)) seen.add(e.seq);
  }
  return [...seen].sort((a, b) => a - b);
}

/** Fold later events (a factory run or skipped after the roll) into the outcome. */
export function update(o: RollOutcome, events: readonly TableEvent[]): RollOutcome {
  let items = o.items;
  for (const e of events) {
    if (e.kind !== 'operated' && e.kind !== 'skipped') continue;
    const i = items.findIndex(x => x.pieceId === e.pieceId && x.owner === e.seat && x.state === 'awaiting-choice');
    if (i < 0) continue;
    items = items.map((x, k) => (k !== i ? x
      : e.kind === 'skipped' ? { ...x, state: 'skipped' as const }
        : { ...x, state: 'made' as const, product: e.product }));
  }
  return items === o.items ? o : { ...o, items };
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

function what(it: OutcomeItem, owner: string, you: boolean): string {
  switch (it.state) {
    case 'power': return `gave ${plural(it.amount, 'Power Token', 'Power Tokens')}`;
    case 'power-capped': return 'gave nothing (Power Tokens already at the limit)';
    case 'awaiting-choice': return you ? 'is activated: run it or skip' : `is activated: ${owner} decides whether to run it`;
    case 'made': return it.product ? `made 1 ${MATERIAL_NAME[it.product]}` : 'ran';
    case 'skipped': return 'was not run';
    case 'output-full': return 'did nothing: its output is still full';
    case 'input-missing': return 'did nothing: its input is not complete';
    case 'no-power': return 'did nothing: not enough Power Tokens';
  }
}

/** "Bea rolled 6: Bea's Plate Factory made 1 Plate; your Power Plant gave 2 Power Tokens." */
export function outcomeText(o: RollOutcome, nameOf: (seat: number) => string, me: number | null): string {
  const who = o.roller === me ? 'You' : nameOf(o.roller);
  const head = `${who} rolled ${o.total}`;
  const parts = o.items.map((it) => {
    const you = it.owner === me;
    const owner = you ? 'your' : `${nameOf(it.owner)}'s`;
    return `${owner} ${BUILDING_NAME[it.building]} ${what(it, nameOf(it.owner), you)}`;
  });
  const ore = o.ore > 0 ? ` Ore flowed from the Mines into ${plural(o.ore, 'input', 'inputs')}.` : '';
  if (parts.length === 0) {
    return `${head}: no Control Module ${o.total} is on a building, so nothing was activated.${ore}`;
  }
  const body = parts.join('; ');
  return `${head}: ${body.charAt(0).toUpperCase()}${body.slice(1)}.${ore}`;
}
