// The recorded clips match the spoken lines: every line of tools/voice/lines.json has a clip in
// voice-index.json with the same text, the index names no clip for a line that is gone, and every
// file the index names is in public/voice/.
//
// When this fails, render the clips again (in tools/voice): node generate.mjs
// and commit public/voice/ together with src/ui/voice/voice-index.json.

import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readIndex } from '../clips';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const LINES_FILE = resolve(ROOT, 'tools/voice/lines.json');
const INDEX_FILE = resolve(ROOT, 'src/ui/voice/voice-index.json');
const CLIP_DIR = resolve(ROOT, 'public/voice');
const FIX = 'Render the clips again: node generate.mjs (in tools/voice), then commit public/voice and src/ui/voice/voice-index.json.';

interface Line { readonly id: string; readonly text: string }
interface RawClip { readonly file?: unknown; readonly text?: unknown }

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));

describe('the recorded voice clips', () => {
  const lines = readJson(LINES_FILE) as Line[];
  const raw = readJson(INDEX_FILE) as { clips?: Record<string, RawClip> };
  const clips = raw.clips ?? {};
  const files = existsSync(CLIP_DIR) ? new Set(readdirSync(CLIP_DIR)) : new Set<string>();

  it('have a clip for every line of tools/voice/lines.json', () => {
    const missing = lines.filter(l => !clips[l.id]).map(l => l.id);
    expect(missing, `Lines without a clip: ${missing.join(', ')}. ${FIX}`).toEqual([]);
  });

  it('were rendered from the text each line has now', () => {
    const changed = lines.filter(l => clips[l.id] && clips[l.id]!.text !== l.text).map(l => l.id);
    expect(changed, `Clips whose text differs from lines.json: ${changed.join(', ')}. ${FIX}`).toEqual([]);
  });

  it('name no clip for a line that is no longer in lines.json', () => {
    const ids = new Set(lines.map(l => l.id));
    const extra = Object.keys(clips).filter(id => !ids.has(id));
    expect(extra, `Clips for lines that are gone: ${extra.join(', ')}. ${FIX}`).toEqual([]);
  });

  it('have every indexed file in public/voice/', () => {
    const absent = Object.entries(clips)
      .filter(([, c]) => typeof c.file !== 'string' || !files.has(c.file))
      .map(([id, c]) => `${id} (${String(c.file)})`);
    expect(absent, `Indexed clip files missing from public/voice/: ${absent.join(', ')}. ${FIX}`).toEqual([]);
  });

  it('are all accepted by the game\'s reader of the index', () => {
    expect(Object.keys(readIndex(raw).clips).sort()).toEqual(Object.keys(clips).sort());
  });
});
