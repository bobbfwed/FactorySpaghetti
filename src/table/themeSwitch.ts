// Changing the look of the table (Table.setTheme): the new look is loaded and got ready while the
// present one stays; then it is shown at once. The last call wins, a look overtaken by a later call
// is thrown away, and one that cannot be loaded leaves the present one. Pure, no Three.js.

import type { ThemeId } from '../themes';

export interface ThemeSwitchOptions<L> {
  /** Get a look ready. `alive()` turns false when a later call has overtaken this one: stop then. */
  prepare(id: Exclude<ThemeId, 'printed'>, alive: () => boolean): Promise<L>;
  /** Show it (null: the printed set, always ready), and let go of the one shown before. */
  show(id: ThemeId, look: L | null): void;
  /** Overtaken before it was shown. */
  drop(look: L): void;
  failed(id: ThemeId, error: unknown): void;
}

export class ThemeSwitch<L> {
  private at: ThemeId = 'printed';
  private want: ThemeId = 'printed';
  private ticket = 0;
  private busy: Promise<void> = Promise.resolve();
  private over = false;

  constructor(private readonly o: ThemeSwitchOptions<L>) {}

  /** The look shown now, and the one asked for last. */
  get shown(): ThemeId { return this.at; }
  get wanted(): ThemeId { return this.want; }

  /** Resolves when the look asked for last is shown, or could not be loaded. Never rejects. */
  set(id: ThemeId): Promise<void> {
    if (this.over || id === this.want) return this.busy;
    const mine = ++this.ticket;
    this.want = id;
    const alive = (): boolean => mine === this.ticket && !this.over;
    if (id === this.at || id === 'printed') {
      if (id !== this.at) { this.at = id; this.o.show(id, null); }
      return this.busy = Promise.resolve();
    }
    return this.busy = this.load(id, alive);
  }

  private async load(id: Exclude<ThemeId, 'printed'>, alive: () => boolean): Promise<void> {
    try {
      const look = await this.o.prepare(id, alive);
      if (!alive()) { this.o.drop(look); return this.busy; }
      this.at = id;
      this.o.show(id, look);
    } catch (e) {
      if (!alive()) return this.busy;
      this.want = this.at;
      this.o.failed(id, e);
    }
  }

  /** The table is gone: whatever is still loading is thrown away. */
  dispose(): void { this.over = true; this.ticket++; this.busy = Promise.resolve(); }
}
