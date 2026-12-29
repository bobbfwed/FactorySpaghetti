// Renders Factory Spaghetti's voice clips with Kokoro.
//
//   node generate.mjs                       render the lines that are new or whose text changed
//   node generate.mjs --voice bm_george     change the voice (saved in voice.json) and render every line again
//   node generate.mjs --speed 1.1           change the speaking speed (0.7 to 1.4, saved in voice.json) and render every line again
//   node generate.mjs --force               render every line again (after a pronunciation fix)
//   node generate.mjs --only turn.yours     render only these lines (ids, separated by commas)
//   node generate.mjs --check               render nothing; fail when lines.json and the clips disagree
//   node generate.mjs --phonemes "Tesseract" "Control Module"   print what Kokoro is given, render nothing
//
// For trying the tool without touching the game:
//   --lines lines.example.json   read another list of lines
//   --root <folder>              write <folder>/public/voice and <folder>/src/ui/voice/voice-index.json instead
//
// Input: lines.json, [{ "id": "turn.yours", "text": "Your turn." }, ...].
// Output: public/voice/<id>-<hash8>.mp3 (named by their content, because the
// service worker keeps them forever) and src/ui/voice/voice-index.json, which
// the game imports. Clips the index no longer names are deleted.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSpeed, checkVoice, here, loadOverrides, phonemesFor, readJson, render, sha256 } from './voice.mjs';
import { partsOf, plainOf } from './pauses.mjs';

export const ID = /^[a-z0-9.-]+$/;
const VOICE_FILE = here('./voice.json');

export function paths(root = here('../../')) {
  return { clips: join(root, 'public', 'voice'), index: join(root, 'src', 'ui', 'voice', 'voice-index.json') };
}

/** Checks the shape of lines.json; returns the lines or throws with every problem. */
export function validateLines(lines) {
  if (!Array.isArray(lines)) throw new Error('lines.json must be a list of { "id", "text" }.');
  const problems = [], seen = new Set();
  lines.forEach((line, i) => {
    if (!line || typeof line.id !== 'string' || !ID.test(line.id)) problems.push(`line ${i + 1}: id ${JSON.stringify(line?.id)} must use only a-z, 0-9, dots and hyphens`);
    else if (seen.has(line.id)) problems.push(`line ${i + 1}: id "${line.id}" is used twice`);
    else seen.add(line.id);
    if (!line || typeof line.text !== 'string' || !line.text.trim()) problems.push(`line ${i + 1}: text is missing`);
    if (line?.say !== undefined && (typeof line.say !== 'string' || plainOf(line.say) !== line.text)) problems.push(`line ${i + 1}: say must be the text with marks such as {0.4}`);
    if (typeof line?.say === 'string' && partsOf(line.say).some(p => !p.text || (p.ms !== null && (p.ms < 150 || p.ms > 3000)))) problems.push(`line ${i + 1}: a pause must have words on both sides and last from 0.15 to 3 seconds`);
    if (line?.cues !== undefined && !(Array.isArray(line.cues) && line.cues.every(c => typeof c === 'string' && line.text?.includes(c)))) problems.push(`line ${i + 1}: cues must be words of the text`);
  });
  if (problems.length) throw new Error(`lines.json has problems:\n  ${problems.join('\n  ')}`);
  return lines;
}

/** What stands in the index for a line's pauses: a short hash of the text with them (nothing when it has none). */
const saidOf = line => (line.say ? sha256(line.say).slice(0, 8) : undefined);
/** Whether a clip has the pauses and the timed words its line asks for. */
const sameVoice = (clip, line) => clip.said === saidOf(line) && Object.keys(clip.cues ?? {}).sort().join('|') === [...(line.cues ?? [])].sort().join('|');
const extras = clip => ({ ...(clip.said ? { said: clip.said } : {}), ...(clip.cues ? { cues: clip.cues } : {}) });

/** The index the game imports: keys sorted, version from the sorted "id:file" list. */
export function buildIndex(voice, speed, clips) {
  const ids = Object.keys(clips).sort();
  const sorted = Object.fromEntries(ids.map(id => [id, { file: clips[id].file, text: clips[id].text, ms: clips[id].ms, ...extras(clips[id]) }]));
  const version = sha256(ids.map(id => `${id}:${clips[id].file}`).sort().join('\n')).slice(0, 12);
  return { version, voice, speed, clips: sorted };
}

export const indexJson = index => `${JSON.stringify(index, null, 2)}\n`;

/** The speed an index was rendered at (an index without the field is at normal speed). */
export const speedOf = index => index?.speed ?? 1;

/** Every way the index disagrees with the lines and the clip folder (empty when all is well). */
export function differences(lines, index, { voice, speed }, clipExists) {
  const out = [];
  const clips = index?.clips ?? {};
  if (!index) return ['the index does not exist yet'];
  if (index.voice !== voice) out.push(`the index is in voice ${index.voice}, voice.json says ${voice}`);
  if (speedOf(index) !== speed) out.push(`the index is at speed ${speedOf(index)}, voice.json says ${speed}`);
  const wanted = new Map(lines.map(line => [line.id, line]));
  for (const [id, line] of wanted) {
    const { text } = line;
    const clip = clips[id];
    if (!clip) out.push(`${id}: no clip`);
    else {
      if (clip.text !== text) out.push(`${id}: text changed (clip says ${JSON.stringify(clip.text)})`);
      if (!sameVoice(clip, line)) out.push(`${id}: its pauses or timed words changed`);
      if (!clipExists(clip.file)) out.push(`${id}: file ${clip.file} is missing`);
    }
  }
  for (const id of Object.keys(clips)) if (!wanted.has(id)) out.push(`${id}: clip for a line that is no longer in lines.json`);
  const expected = buildIndex(index.voice, speedOf(index), clips).version;
  if (index.version !== expected) out.push(`the index version is ${index.version}, its clips give ${expected}`);
  return out;
}

function option(args, name) {
  const at = args.indexOf(name);
  if (at < 0) return undefined;
  const value = args[at + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} needs a value.`);
  return value;
}

async function main(args) {
  const settings = readJson(VOICE_FILE, { voice: 'af_bella' });
  const voiceArg = option(args, '--voice'), speedArg = option(args, '--speed');
  const voice = checkVoice(voiceArg ?? settings.voice);
  const speed = checkSpeed(speedArg !== undefined ? Number(speedArg) : settings.speed ?? 1);

  if (args.includes('--phonemes')) {
    const overrides = loadOverrides();
    const texts = args.slice(args.indexOf('--phonemes') + 1).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--voice' && all[i - 1] !== '--speed');
    for (const text of texts)
      console.log(`${text.padEnd(24)} ${await phonemesFor(text, voice, overrides)}`);
    return 0;
  }

  const linesFile = resolve(here('.'), option(args, '--lines') ?? 'lines.json');
  if (!existsSync(linesFile)) throw new Error(`${linesFile} does not exist.`);
  const lines = validateLines(JSON.parse(readFileSync(linesFile, 'utf8')));
  const root = option(args, '--root');
  const out = paths(root ? resolve(root) : undefined);
  const old = readJson(out.index, null);
  const clipExists = file => existsSync(join(out.clips, file));

  if (args.includes('--check')) {
    const problems = differences(lines, old, { voice, speed }, clipExists);
    if (problems.length) {
      console.error(`The voice clips do not match ${linesFile}:\n  ${problems.join('\n  ')}\nRun: node generate.mjs`);
      return 1;
    }
    console.log(`The voice clips match lines.json (${lines.length} lines, voice ${voice} at speed ${speed}).`);
    return 0;
  }

  const force = args.includes('--force');
  const onlyArg = option(args, '--only');
  const only = onlyArg ? new Set(onlyArg.split(',')) : null;
  if (only) {
    const unknown = [...only].filter(id => !lines.some(line => line.id === id));
    if (unknown.length) throw new Error(`--only: no line with id ${unknown.join(', ')}.`);
    if (old && old.voice !== voice) throw new Error(`--only cannot change the voice (the clips are in ${old.voice}); run without --only.`);
    if (old && speedOf(old) !== speed) throw new Error(`--only cannot change the speed (the clips are at ${speedOf(old)}); run without --only.`);
  }

  const overrides = loadOverrides();
  // A changed voice or speed renders every line again.
  const previous = old && old.voice === voice && speedOf(old) === speed ? old.clips : {};
  const clips = {};
  const failed = [];
  let rendered = 0, kept = 0;
  mkdirSync(out.clips, { recursive: true });
  for (const line of lines) {
    const prev = previous[line.id];
    const current = prev && prev.text === line.text && sameVoice(prev, line) && clipExists(prev.file);
    if (only && !only.has(line.id)) {
      if (prev && clipExists(prev.file)) { clips[line.id] = prev; kept++; }
      else console.warn(`${line.id}: has no clip yet (not rendered because of --only)`);
      continue;
    }
    if (current && !force && !only) { clips[line.id] = prev; kept++; continue; }
    let clip;
    try { clip = await render(line.text, voice, overrides, speed, line.say ?? null, line.cues ?? []); } catch (error) {
      console.error(`${line.id}: ${error.message}`);
      failed.push(line.id);
      if (prev && clipExists(prev.file)) clips[line.id] = prev;
      continue;
    }
    const file = `${line.id}-${clip.sha256.slice(0, 8)}.mp3`;
    writeFileSync(join(out.clips, file), clip.mp3);
    clips[line.id] = { file, text: line.text, ms: clip.ms, ...extras({ said: saidOf(line), cues: line.cues ? clip.times : undefined }) };
    rendered++;
    console.log(`${line.id}: ${(clip.ms / 1000).toFixed(1)} s, ${(clip.mp3.length / 1024).toFixed(1)} KB${clip.parts > 1 ? ` (rendered in ${clip.parts} parts)` : ''}`);
    if (clip.rms < 0.01) console.warn(`${line.id}: WARNING, the clip is nearly silent`);
  }

  const index = buildIndex(voice, speed, clips);
  mkdirSync(join(out.index, '..'), { recursive: true });
  writeFileSync(out.index, indexJson(index));
  if (voiceArg || speedArg !== undefined) writeFileSync(VOICE_FILE, `{ "voice": "${voice}", "speed": ${speed} }\n`);

  const names = new Set(Object.values(clips).map(clip => clip.file));
  let removed = 0;
  for (const name of readdirSync(out.clips)) if (name.endsWith('.mp3') && !names.has(name)) { rmSync(join(out.clips, name)); removed++; }

  let bytes = 0, ms = 0;
  for (const clip of Object.values(clips)) { bytes += readFileSync(join(out.clips, clip.file)).length; ms += clip.ms; }
  console.log(`done: ${lines.length} lines in voice ${voice} at speed ${speed}, ${rendered} rendered, ${kept} kept, ${removed} old clips removed; `
    + `${Object.keys(clips).length} clips, ${(bytes / 1024 / 1024).toFixed(2)} MB, ${(ms / 1000).toFixed(1)} s of speech; index version ${index.version}`);
  if (failed.length) console.error(`Not rendered: ${failed.join(', ')}`);
  return failed.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try { process.exitCode = await main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 2; }
}
