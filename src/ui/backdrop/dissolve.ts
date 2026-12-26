// A soft change of the look behind the start menu. The table changes its look in one step (from one
// frame to the next), as soon as the new one is ready. So while a look is got ready, the picture of
// every frame is copied to a second canvas lying over the table's, out of sight; at the moment of the
// change that copy, the very picture on the screen, covers the table and then fades away over the
// first pictures of the new look. The game behind goes on all the while.

import type { ThemeId } from '../../themes';

export interface DissolveDeps {
  /** Ask the table for a look: true once it is shown. */
  show(id: ThemeId): Promise<boolean>;
  /** After each frame the table draws; returns the way to stop. */
  onFrame(fn: () => void): () => void;
  /** Draw a frame now. */
  renderNow(): void;
  /** `fn` once the table's next frame is on the screen; returns the way to cancel. */
  whenDrawn(fn: () => void): () => void;
  picture: {
    /** Copy the table's picture (right after a frame was drawn). */
    copy(): void;
    /** Lay the copy over the table at once. */
    cover(): void;
    /** Let it fade away over `ms`, then `done`; returns the way to cancel. */
    fade(ms: number, done: () => void): () => void;
    /** Take it away at once and let go of its memory. */
    drop(): void;
  };
}

export class Dissolve {
  private ticket = 0;
  private offCopy: (() => void) | null = null;
  /** Running while the old picture covers the table or fades: the way to stop. */
  private cancel: (() => void) | null = null;
  private free: (() => void)[] = [];

  constructor(private readonly d: DissolveDeps) {}

  /** The old picture still lies over the table. */
  get fading(): boolean { return this.cancel !== null; }

  /**
   * Change the look. `fadeMs()`, asked at the moment of the change: how long the old picture fades
   * (0: the board is out of sight, no fade). A later call overtakes this one.
   */
  async change(id: ThemeId, fadeMs: () => number): Promise<boolean> {
    const mine = ++this.ticket;
    this.stopCopy();
    // A change still fading ends first: two old pictures cannot lie over the table.
    while (this.fading) await new Promise<void>(res => { this.free.push(res); });
    if (mine !== this.ticket) return false;
    this.offCopy = this.d.onFrame(() => this.d.picture.copy());
    // A board at rest draws no frames: one now, for the copy.
    if (fadeMs() > 0) this.d.renderNow();
    const ok = await this.d.show(id);
    if (mine !== this.ticket) return false;
    // No frame has been drawn since the change (what follows a promise runs before the next frame).
    this.stopCopy();
    const ms = ok ? fadeMs() : 0;
    if (ms <= 0) { this.d.picture.drop(); return ok; }
    this.d.picture.cover();
    this.cancel = this.d.whenDrawn(() => { this.cancel = this.d.picture.fade(ms, () => this.end()); });
    return true;
  }

  /** The board goes out of sight (black, another screen): no old picture any more. A look being got ready still comes. */
  drop(): void {
    this.cancel?.();
    this.end();
  }

  /** The table is gone. */
  stop(): void {
    this.ticket++;
    this.stopCopy();
    this.drop();
  }

  private end(): void {
    this.cancel = null;
    if (!this.offCopy) this.d.picture.drop();
    for (const go of this.free.splice(0)) go();
  }

  private stopCopy(): void { this.offCopy?.(); this.offCopy = null; }
}
