// Turns the introduction's scenes (content.ts) into what the player shows: one guide example per
// board (a board may run over several scenes), replayed through the engine with the guide's own
// buildTimeline (every move goes through applyAction; a refused move throws PlayError), and the
// flat list of steps, each pointing at its picture. Pure: no DOM, no Three.js.

import { buildTimeline, type Timeline } from '../guide/figures/play';
import type { PlayExample, PlayStep } from '../guide/figures/types';
import type { BoardPart, FlatPicture, IntroBoard, IntroGroup, IntroScene, IntroStep } from './types';
import { introLineId } from '../voice/kinds';
import { VOICE_INDEX } from '../voice/clips';

/** One board: the example the guide's stage plays, and its replay. */
export interface BuiltBoard {
  readonly example: PlayExample;
  readonly timeline: Timeline;
  /** How long each example step rests when it is a still part (null: the usual time). */
  readonly holds: readonly (number | null)[];
  /** When each example step may start: ms from the start of the caption's reading (null: at once). */
  readonly cues: readonly (number | null)[];
  /** Each example step's share of the usual animation time (BoardPart.pace). */
  readonly paces: readonly number[];
  /** The view's turn on a picture taller than wide (IntroBoard.portraitTurn). */
  readonly portraitTurn?: number;
  readonly closeUp?: IntroBoard['closeUp'];
}

export type StepPicture =
  /** Example steps first..last of board `board` (inclusive), played one after another. */
  | { readonly kind: 'board'; readonly board: number; readonly first: number; readonly last: number }
  | { readonly kind: 'flat'; readonly flat: FlatPicture; /** When each row appears, with IntroStep.rowCues (ms from the start of the caption's reading). */ readonly rowsAt?: readonly number[] };

export interface BuiltStep {
  /** 0-based position in the whole introduction. */
  readonly index: number;
  readonly sceneId: string;
  readonly sceneTitle: string;
  readonly caption: string;
  readonly alt: string;
  readonly picture: StepPicture;
  /** The voice line that reads this step's caption in this version ("intro.37", "intro.37.few"). */
  readonly lineId: string;
}

export interface BuiltIntro {
  readonly boards: readonly BuiltBoard[];
  readonly steps: readonly BuiltStep[];
  /** The version (the number of players of the game it was opened in: winning.ts introGroup). */
  readonly group: IntroGroup;
}

/** A step's words in a version: its own for 'few' and 'many' when it has them, else the 'any' ones. */
export function stepWords(step: IntroStep, group: IntroGroup): { caption: string; alt: string } {
  return group !== 'any' && step.variants ? step.variants[group] : { caption: step.caption, alt: step.alt };
}

/**
 * The voice line of step `index` in a version. A caption equal to another version's shares its clip:
 * the 'any' line ("intro.37") when equal to the 'any' caption; 'many' uses the 'few' line when the two
 * are equal; else the version's own ("intro.37.few", "intro.37.many").
 */
export function stepLineId(step: IntroStep, index: number, group: IntroGroup): string {
  const base = introLineId(index);
  if (group === 'any' || !step.variants) return base;
  const c = step.variants[group].caption;
  if (c === step.caption) return base;
  if (group === 'many' && c === step.variants.few.caption) return `${base}.few`;
  return `${base}.${group}`;
}

/** When the clip of line `line` reaches `words` (null: the line has no clip, or the words were not timed; the part then starts at once). */
export function cueMs(line: string, words: string): number | null {
  return VOICE_INDEX.clips[line]?.cues?.[words] ?? null;
}

const MODULE_MOVES: ReadonlySet<string> = new Set(['SETUP_CLAIM', 'CLAIM_BUILDING', 'UPGRADE_BUILDING']);

/** The examples of the scenes (without replaying them), with which intro step each example step belongs to. */
export function introExamples(scenes: readonly IntroScene[], group: IntroGroup = 'any'): { examples: PlayExample[]; holds: (number | null)[][]; cues: (number | null)[][]; paces: number[][]; pictures: StepPicture[]; turns: (number | undefined)[]; closeUps: IntroBoard['closeUp'][] } {
  const examples: PlayExample[] = [];
  const holds: (number | null)[][] = [];
  const cues: (number | null)[][] = [];
  const paces: number[][] = [];
  const pictures: StepPicture[] = [];
  const turns: (number | undefined)[] = [];
  const closeUps: IntroBoard['closeUp'][] = [];
  let board: { look: IntroBoard; steps: PlayStep[]; holds: (number | null)[]; cues: (number | null)[]; paces: number[]; index: number; id: string } | null = null;
  let at = 0;
  const finish = (): void => {
    if (!board) return;
    const { portraitTurn, startFor, closeUp, ...look0 } = board.look;
    // A board that depends on the number of players starts as its version says.
    const look = startFor ? { ...look0, start: startFor(group) } : look0;
    // The introduction's way with the side panel: holdings as piles, Control Modules travelling as
    // one piece, the tray only in the steps that move one.
    const side = look.side ? { ...look.side, piles: !!look.side.holdings?.length, travel: look.side.travel ?? true, trayUsedOnly: true } : undefined;
    examples[board.index] = { ...look, ...(side ? { side } : {}), id: `intro-${board.id}`, steps: board.steps };
    turns[board.index] = portraitTurn;
    closeUps[board.index] = closeUp;
    holds[board.index] = board.holds;
    cues[board.index] = board.cues;
    paces[board.index] = board.paces;
    board = null;
  };
  for (const scene of scenes) {
    if (scene.board === 'continues') {
      if (!board) throw new Error(`intro scene ${scene.id}: continues a board, but none came before`);
    } else {
      finish();
      if (scene.board) {
        board = { look: scene.board, steps: [], holds: [], cues: [], paces: [], index: examples.length, id: scene.id };
        examples.push(undefined as unknown as PlayExample);
        holds.push([]);
        cues.push([]);
        paces.push([]);
      }
    }
    for (const step of scene.steps) {
      const line = stepLineId(step, at++, group);
      if (board) {
        if (step.flat) throw new Error(`intro scene ${scene.id}: a flat picture on a board scene`);
        const own = step.partsFor?.(group) ?? step.parts;
        const parts: readonly BoardPart[] = own?.length ? own : [{}];
        const first = board.steps.length;
        // A step that puts a Control Module on a building (or swaps one) shows the tray in all its parts.
        const tray = parts.some(x => x.moves?.some(m => MODULE_MOVES.has(m.act.type)));
        for (const { holdMs, cue, pace, ...part } of parts) {
          board.steps.push({ ...part, caption: step.caption, ...(tray ? { tray: true } : {}) });
          board.holds.push(holdMs ?? null);
          board.cues.push(cue === undefined ? null : cueMs(line, cue));
          board.paces.push(pace ?? 1);
        }
        pictures.push({ kind: 'board', board: board.index, first, last: board.steps.length - 1 });
      } else {
        if (!step.flat) throw new Error(`intro scene ${scene.id}: a step without a picture`);
        pictures.push({ kind: 'flat', flat: step.flat, ...(step.rowCues ? { rowsAt: step.rowCues.map(words => cueMs(line, words) ?? 0) } : {}) });
      }
    }
  }
  finish();
  return { examples, holds, cues, paces, pictures, turns, closeUps };
}

/** The whole introduction, every board replayed through the engine. Throws PlayError on a refused move. */
export function buildIntro(scenes: readonly IntroScene[], group: IntroGroup = 'any'): BuiltIntro {
  const { examples, holds, cues, paces, pictures, turns, closeUps } = introExamples(scenes, group);
  const boards: BuiltBoard[] = examples.map((example, i) => ({
    example, timeline: buildTimeline(example), holds: holds[i]!, cues: cues[i]!, paces: paces[i]!, ...(turns[i] !== undefined ? { portraitTurn: turns[i] } : {}), ...(closeUps[i] ? { closeUp: closeUps[i] } : {}),
  }));
  const steps: BuiltStep[] = [];
  let k = 0;
  for (const scene of scenes) {
    for (const step of scene.steps) {
      const words = stepWords(step, group);
      steps.push({ index: k, sceneId: scene.id, sceneTitle: scene.title, caption: words.caption, alt: words.alt, picture: pictures[k]!, lineId: stepLineId(step, k, group) });
      k++;
    }
  }
  return { boards, steps, group };
}
