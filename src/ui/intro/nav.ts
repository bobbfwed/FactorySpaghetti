// What the introduction's controls say and do, as plain functions (the viewer draws them).
// Next is always available; on the last step it finishes. Back goes one step back and is not
// offered on the first. The close control skips: it reads "Skip introduction" at the start of a
// game, "Close" anywhere else (the lobby, the start menu, the guide).

export interface NavLabels {
  /** The large primary button. */
  readonly next: string;
  readonly nextAria: string;
  readonly close: string;
  readonly backDisabled: boolean;
  /** "4 of 26". */
  readonly position: string;
  /** 0-1, for the thin progress bar. */
  readonly progress: number;
}

export function navLabels(index: number, count: number, atGameStart: boolean): NavLabels {
  const last = index >= count - 1;
  const next = last ? (atGameStart ? 'Start playing' : 'Done') : 'Next';
  return {
    next,
    nextAria: last ? (atGameStart ? 'Start playing' : 'Done: close the introduction') : 'Next step',
    close: atGameStart ? 'Skip introduction' : 'Close',
    backDisabled: index <= 0,
    position: `${Math.min(count, index + 1)} of ${count}`,
    progress: count > 0 ? Math.min(1, (index + 1) / count) : 0,
  };
}

export type NavKey = 'next' | 'back' | 'skip' | null;

/** What a key does (Right, Space or Enter: next; Left: back; Escape: skip with no question). */
export function navKey(key: string): NavKey {
  if (key === 'ArrowRight' || key === ' ' || key === 'Spacebar' || key === 'Enter') return 'next';
  if (key === 'ArrowLeft') return 'back';
  if (key === 'Escape' || key === 'Esc') return 'skip';
  return null;
}

/** Clamp a step index asked for from outside (a link, the development page). */
export function clampStep(step: number | undefined, count: number): number {
  if (step === undefined || !Number.isFinite(step)) return 0;
  return Math.max(0, Math.min(count - 1, Math.floor(step)));
}
