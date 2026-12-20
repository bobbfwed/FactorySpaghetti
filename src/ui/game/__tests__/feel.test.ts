// Feel settings: defaults, remembered per device, broken or missing storage never throws.

import { describe, it, expect } from 'vitest';
import { FEEL_KEY, defaultFeel, loadFeel, onFeelChange, saveFeel } from '../feel';

function memory(init: Record<string, string> = {}): { getItem(k: string): string | null; setItem(k: string, v: string): void; data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: (k: string): string | null => data[k] ?? null, setItem: (k: string, v: string): void => { data[k] = v; } };
}

describe('feel settings', () => {
  it('defaults to Normal speed with sound, vibration, the turn reminder and the voice, or Off for reduced motion', () => {
    expect(defaultFeel(false)).toEqual({ speed: 'normal', sound: true, vibrate: true, reminder: true, voice: true, voiceOff: [] });
    expect(defaultFeel(true).speed).toBe('off');
    expect(loadFeel(memory(), true).speed).toBe('off');
    expect(loadFeel(null, false)).toEqual(defaultFeel(false));
  });

  it('remembers the choice under fs.feel', () => {
    const m = memory();
    saveFeel(m, { speed: 'fast', sound: false, vibrate: true, reminder: false, voice: true, voiceOff: [] });
    expect(JSON.parse(m.data[FEEL_KEY]!)).toEqual({ speed: 'fast', sound: false, vibrate: true, reminder: false, voice: true, voiceOff: [] });
    // A saved choice wins over reduced motion.
    expect(loadFeel(m, true)).toEqual({ speed: 'fast', sound: false, vibrate: true, reminder: false, voice: true, voiceOff: [] });
  });

  it('turns the reminder on for settings stored before it existed, or stored damaged', () => {
    const old = memory({ [FEEL_KEY]: '{"speed":"fast","sound":false,"vibrate":false}' });
    expect(loadFeel(old, false)).toEqual({ speed: 'fast', sound: false, vibrate: false, reminder: true, voice: true, voiceOff: [] });
    expect(loadFeel(memory({ [FEEL_KEY]: '{"reminder":"no"}' }), false).reminder).toBe(true);
    expect(loadFeel(memory({ [FEEL_KEY]: '{"reminder":false}' }), false).reminder).toBe(false);
  });

  it('reads settings stored before the voice existed as Voice on, nothing switched off', () => {
    const old = memory({ [FEEL_KEY]: '{"speed":"normal","sound":true,"vibrate":true,"reminder":true}' });
    expect(loadFeel(old, false)).toMatchObject({ voice: true, voiceOff: [] });
  });

  it('keeps Voice independent of Sound and round-trips the kinds switched off', () => {
    const m = memory();
    saveFeel(m, { ...defaultFeel(false), sound: false, voice: true, voiceOff: ['turn', 'card'] });
    expect(loadFeel(m, false)).toMatchObject({ sound: false, voice: true, voiceOff: ['turn', 'card'] });
    saveFeel(m, { ...defaultFeel(false), sound: true, voice: false, voiceOff: [] });
    expect(loadFeel(m, false)).toMatchObject({ sound: true, voice: false, voiceOff: [] });
  });

  it('drops unknown or repeated kinds and damaged voice values', () => {
    const m = memory({ [FEEL_KEY]: '{"voice":"yes","voiceOff":["card","nonsense","card",3,"intro"]}' });
    expect(loadFeel(m, false)).toMatchObject({ voice: true, voiceOff: ['intro', 'card'] });
    expect(loadFeel(memory({ [FEEL_KEY]: '{"voiceOff":"turn"}' }), false).voiceOff).toEqual([]);
  });

  it('tells listeners about every save, even when storage fails', () => {
    const seen: boolean[] = [];
    const off = onFeelChange(f => seen.push(f.reminder));
    const broken = { getItem: (): string => { throw new Error('blocked'); }, setItem: (): void => { throw new Error('blocked'); } };
    saveFeel(memory(), { ...defaultFeel(false), reminder: false });
    saveFeel(broken, defaultFeel(false));
    off();
    saveFeel(memory(), defaultFeel(false));
    expect(seen).toEqual([false, true]);
  });

  it('ignores damaged values and storage that throws', () => {
    expect(loadFeel(memory({ [FEEL_KEY]: '{not json' }), false)).toEqual(defaultFeel(false));
    expect(loadFeel(memory({ [FEEL_KEY]: '{"speed":"warp","sound":"yes"}' }), false)).toEqual(defaultFeel(false));
    const broken = { getItem: (): string => { throw new Error('blocked'); }, setItem: (): void => { throw new Error('blocked'); } };
    expect(loadFeel(broken, false)).toEqual(defaultFeel(false));
    expect(() => saveFeel(broken, defaultFeel(false))).not.toThrow();
  });
});
