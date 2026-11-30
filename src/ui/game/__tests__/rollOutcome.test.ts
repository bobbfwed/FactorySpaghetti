// The one-line roll outcome, built from the room's events.

import { describe, it, expect } from 'vitest';
import type { LogEntry, TableEvent } from '../../../session/room';
import { outcomeOf, outcomeText, outcomesOf, rollSeqsIn, update } from '../rollOutcome';

const names = ['Ann', 'Bea'];
const nameOf = (s: number): string => names[s] ?? `Player ${s + 1}`;

describe('roll outcome', () => {
  it('says plainly when nothing was activated', () => {
    const o = outcomeOf(12, [{ kind: 'roll', seat: 1, dice: [6], total: 6 }])!;
    expect(outcomeText(o, nameOf, 0)).toBe('Bea rolled 6: no Control Module 6 is on a building, so nothing was activated.');
  });

  it('names each activated building, its owner and what it did', () => {
    const events: TableEvent[] = [
      { kind: 'roll', seat: 0, dice: [2, 4], total: 6 },
      { kind: 'activated', seat: 1, pieceId: 'p1', building: 'plateFact', outcome: 'awaiting-choice', amount: 1 },
      { kind: 'activated', seat: 0, pieceId: 'p2', building: 'powerPlant', outcome: 'power', amount: 2 },
      { kind: 'activated', seat: 0, pieceId: 'p3', building: 'sphereFact', outcome: 'input-missing', amount: 0 },
    ];
    const o = outcomeOf(30, events, 2)!;
    expect(outcomeText(o, nameOf, 0)).toBe(
      "You rolled 6: Bea's Plate Factory is activated: Bea decides whether to run it; your Power Plant gave 2 Power Tokens; your Sphere Factory did nothing: its input is not complete. Ore flowed from the Mines into 2 inputs.");
  });

  it('follows a factory being run or skipped after the roll', () => {
    const o = outcomeOf(30, [
      { kind: 'roll', seat: 0, dice: [6], total: 6 },
      { kind: 'activated', seat: 1, pieceId: 'p1', building: 'plateFact', outcome: 'awaiting-choice', amount: 1 },
      { kind: 'activated', seat: 0, pieceId: 'p4', building: 'plateFact', outcome: 'awaiting-choice', amount: 1 },
    ])!;
    const later = update(o, [
      { kind: 'operated', seat: 1, pieceId: 'p1', building: 'plateFact', product: 'plate', powerChange: -1, teleported: false },
      { kind: 'skipped', seat: 0, pieceId: 'p4', building: 'plateFact' },
    ]);
    expect(outcomeText(later, nameOf, 0)).toBe("You rolled 6: Bea's Plate Factory made 1 Plate; your Plate Factory was not run.");
    // Unrelated events change nothing.
    expect(update(o, [{ kind: 'cardPlayed', seat: 0, card: 'scoutingDrone' }])).toBe(o);
  });

  it('uses the last roll of a burst, and none when there was no roll', () => {
    const o = outcomeOf(50, [
      { kind: 'roll', seat: 0, dice: [3], total: 3 },
      { kind: 'activated', seat: 0, pieceId: 'p2', building: 'powerPlant', outcome: 'power', amount: 1 },
      { kind: 'roll', seat: 1, dice: [5], total: 5 },
    ])!;
    expect(o.roller).toBe(1);
    expect(o.items).toHaveLength(0);
    expect(outcomeOf(1, [{ kind: 'cardPlayed', seat: 0, card: 'scoutingDrone' }])).toBeNull();
  });
});

describe('each roll note is filed under the roll\'s own move number', () => {
  // One broadcast carried an instant bot's roll (move 41) and the rest of its turn and round end (to move 47).
  const log: LogEntry[] = [
    { seq: 40, seat: 0, text: 'Ann ended their turn' },
    { seq: 41, seat: 1, text: 'Bea rolled 5' },
    { seq: 42, seat: 1, text: 'Bea finished their actions' },
    { seq: 47, seat: 1, text: 'Bea finished their round-end steps' },
  ];
  const roll = (seat: number, total: number): TableEvent => ({ kind: 'roll', seat, dice: [total], total });

  it('from the journal of moves: the note sits at the roll, not at the last move of the broadcast', () => {
    const moves = [{ type: 'END_TURN' }, { type: 'ROLL_DICE' }, { type: 'END_ACTIONS' }, { type: 'PLACE_MEEPLE' }, { type: 'END_TURN' }, { type: 'END_ACTIONS' }, { type: 'END_ACTIONS' }];
    const seqs = rollSeqsIn(40, 47, { from: 39, moves }, log);
    expect(seqs).toEqual([41]);
    const all = outcomesOf(47, [roll(1, 5)], seqs);
    expect(all.map(o => o.seq)).toEqual([41]);
  });

  it('from the log when the journal does not cover the moves', () => {
    expect(rollSeqsIn(40, 47, null, log)).toEqual([41]);
    expect(rollSeqsIn(40, 47, { from: 45, moves: [] }, log)).toEqual([41]);
  });

  it('two rolls in one broadcast (two instant bots in a row): each at its own roll, with its own activations', () => {
    const events: TableEvent[] = [
      roll(1, 5),
      { kind: 'activated', seat: 1, pieceId: 'a', building: 'powerPlant', outcome: 'power', amount: 2 },
      roll(2, 3),
      { kind: 'activated', seat: 2, pieceId: 'b', building: 'powerPlant', outcome: 'power', amount: 1 },
    ];
    const twoLog: LogEntry[] = [...log, { seq: 49, seat: 2, text: 'Cy rolled 3' }, { seq: 50, seat: 2, text: 'Cy finished their actions' }];
    const seqs = rollSeqsIn(40, 50, null, twoLog);
    expect(seqs).toEqual([41, 49]);
    const all = outcomesOf(50, events, seqs, 3);
    expect(all.map(o => [o.seq, o.roller, o.items.map(i => i.pieceId), o.ore])).toEqual([[41, 1, ['a'], 0], [49, 2, ['b'], 3]]);
  });

  it('a roll without a known move number falls back to the broadcast\'s', () => {
    expect(outcomesOf(47, [roll(1, 5)], []).map(o => o.seq)).toEqual([47]);
  });
});
