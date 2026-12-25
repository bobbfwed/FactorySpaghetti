// Changing the look of the table: the last call wins, looks that were overtaken are let go, and a
// look that cannot be loaded leaves the one shown.

import { describe, expect, it } from 'vitest';
import type { ThemeId } from '../../themes';
import { ThemeSwitch } from '../themeSwitch';

interface Fake { id: ThemeId }
function setup(): {
  sw: ThemeSwitch<Fake>; log: string[];
  loads: { id: ThemeId; ok(): void; no(): void; alive(): boolean }[];
} {
  const log: string[] = [], loads: { id: ThemeId; ok(): void; no(): void; alive(): boolean }[] = [];
  const sw = new ThemeSwitch<Fake>({
    prepare: (id, alive): Promise<Fake> => new Promise((ok, no) => { loads.push({ id, alive, ok: () => { ok({ id }); }, no: () => { no(new Error('offline')); } }); }),
    show: (id, look): void => { log.push(`show ${id}${look ? '' : ' (printed)'}`); },
    drop: (l): void => { log.push(`drop ${l.id}`); },
    failed: (id): void => { log.push(`failed ${id}`); },
  });
  return { sw, log, loads };
}

describe('changing the look of the table', () => {
  it('keeps the present look until the new one is ready', async () => {
    const { sw, log, loads } = setup();
    const done = sw.set('colony');
    expect([sw.shown, sw.wanted, log]).toEqual(['printed', 'colony', []]);
    loads[0]!.ok();
    await done;
    expect([sw.shown, log]).toEqual(['colony', ['show colony']]);
  });

  it('the last call wins, whichever is ready first; every caller waits for the last', async () => {
    const { sw, log, loads } = setup();
    const a = sw.set('colony'), b = sw.set('frost');
    expect(loads[0]!.alive()).toBe(false);
    loads[1]!.ok();
    await b;
    loads[0]!.ok();
    await a;
    expect(log).toEqual(['show frost', 'drop colony']);
    expect(sw.shown).toBe('frost');
  });

  it('back to the printed set at once, also while another look is loading', async () => {
    const { sw, log, loads } = setup();
    const a = sw.set('survey');
    void sw.set('printed');
    loads[0]!.ok();
    await a;
    expect([sw.shown, log]).toEqual(['printed', ['drop survey']]);
    const b = sw.set('survey');
    loads[1]!.ok();
    await b;
    void sw.set('printed');
    expect(log).toEqual(['drop survey', 'show survey', 'show printed (printed)']);
  });

  it('asking for the same look again does not load it twice', async () => {
    const { sw, loads } = setup();
    const a = sw.set('frost'), b = sw.set('frost');
    expect(loads).toHaveLength(1);
    loads[0]!.ok();
    await Promise.all([a, b]);
    void sw.set('frost');
    expect(loads).toHaveLength(1);
  });

  it('a look that cannot be loaded leaves the one shown, says so once, and can be tried again', async () => {
    const { sw, log, loads } = setup();
    const a = sw.set('frost');
    loads[0]!.no();
    await a;
    expect([sw.shown, sw.wanted, log]).toEqual(['printed', 'printed', ['failed frost']]);
    const b = sw.set('frost');
    loads[1]!.ok();
    await b;
    expect(sw.shown).toBe('frost');
  });

  it('a failure of a look nobody wants any more is not reported', async () => {
    const { sw, log, loads } = setup();
    const a = sw.set('frost'), b = sw.set('colony');
    loads[0]!.no(); loads[1]!.ok();
    await Promise.all([a, b]);
    expect(log).toEqual(['show colony']);
  });

  it('after the table is gone nothing is shown', async () => {
    const { sw, log, loads } = setup();
    const a = sw.set('frost');
    sw.dispose();
    loads[0]!.ok();
    await a;
    await sw.set('colony');
    expect(log).toEqual(['drop frost']);
  });

  it('says whether the look asked for is the one shown in the end', async () => {
    const { sw, loads } = setup();
    const a = sw.set('colony'), b = sw.set('frost');
    loads[1]!.ok(); loads[0]!.ok();
    expect(await Promise.all([a, b])).toEqual([false, true]);
    const c = sw.set('survey');
    loads[2]!.no();
    expect(await c).toBe(false);
    // Asking again after the failure tries again.
    const d = sw.set('survey');
    loads[3]!.ok();
    expect([await d, await sw.set('survey'), await sw.set('printed')]).toEqual([true, true, true]);
    expect(loads).toHaveLength(4);
  });
});
