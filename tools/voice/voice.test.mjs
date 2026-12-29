// node --test (in tools/voice). Pure parts only: no model, no espeak.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineToPhonemes, splitOverrides, toKokoro } from './phonemes.mjs';
import { buildIndex, differences, validateLines } from './generate.mjs';
import { checkSpeed, gapsOf, limitPeak, markPauses, splitPhonemes, splitSentences, stretchPauses, trimSilence } from './voice.mjs';
import { take } from './samples.mjs';
import { pauses, snap } from './cues.mjs';

test('words begin at the end of the pause before them, when there is one near', () => {
  const rate = 1000, clip = new Float32Array(2000).fill(.5);
  clip.fill(0, 600, 800); // a comma
  clip.fill(0, 1500, 1550); // the stop inside a word
  assert.deepEqual(pauses(clip, rate), [[600, 800]]);
  assert.equal(snap(500, [[600, 800]]), 800);
  assert.equal(snap(1500, [[600, 800]]), 1500);
});

test('ch and j become the single symbols Kokoro was trained on', () => {
  assert.equal(toKokoro('tʃˈɪp'), 'ʧˈɪp');
  assert.equal(toKokoro('dʒˈʌmp'), 'ʤˈʌmp');
  assert.equal(toKokoro('lˈɛvɚɹɪdʒ'), 'lˈɛvəɹɪʤ');
});

test('American and British vowels follow Kokoro spelling', () => {
  assert.equal(toKokoro('ɡˈoʊ'), 'ɡˈO');
  assert.equal(toKokoro('wˈɔːɾɚ'), 'wˈɔTəɹ');
  assert.equal(toKokoro('fˈæktɚɹi'), 'fˈæktəɹi');
  assert.equal(toKokoro('kəntɹˈəʊl', { british: true }), 'kəntɹˈQl');
  assert.equal(toKokoro('tˈɜːn', { british: true }), 'tˈɜːn');
  assert.equal(toKokoro('skwˈeə', { british: true }), 'skwˈɛː');
});

// Stands in for espeak: U (American) or B (British) and the length of the text.
const fakeEspeak = async (text, lang) => [`${lang === 'en' ? 'B' : 'U'}${text.length}`];

test('punctuation is kept between phonemized stretches', async () => {
  const out = await lineToPhonemes('Welcome to Factory Spaghetti. Build belts, power them.', { voice: 'af_bella', phonemize: fakeEspeak });
  assert.equal(out, 'U28. U11, U10.');
  assert.equal(await lineToPhonemes('Your turn.', { voice: 'bm_george', phonemize: fakeEspeak }), 'B9.');
});

test('pronunciation overrides replace whole words in any case', async () => {
  const overrides = { meeple: { phonemes: 'mˈipᵊl' }, 'Control Module': { phonemes: 'X', phonemesGb: 'Y' } };
  assert.deepEqual(splitOverrides('place your Meeple now', overrides).map(p => p.text), ['place your ', 'Meeple', ' now']);
  assert.equal(splitOverrides('meeples', overrides).length, 1);
  assert.equal(await lineToPhonemes('Place your meeple, then a control module.', { voice: 'af_bella', overrides, phonemize: fakeEspeak }),
    'U10 mˈipᵊl, U6 X.');
  assert.equal(await lineToPhonemes('A Control Module.', { voice: 'bf_emma', overrides, phonemize: fakeEspeak }), 'B1 Y.');
});

test('long phoneme strings are split after sentences, short ones are not', () => {
  assert.deepEqual(splitPhonemes('ab. cd.', 10), ['ab. cd.']);
  assert.deepEqual(splitPhonemes('aaaa. bbbb. cccc.', 12), ['aaaa. bbbb.', 'cccc.']);
  assert.deepEqual(splitPhonemes('aaaa, bbbb, cccc.', 12), ['aaaa, bbbb,', 'cccc.']);
  assert.throws(() => splitPhonemes('aaaaaaaaaaaaaaaaaaa.', 12), /too long/);
});

test('a line with a pause is read sentence by sentence, and a changed pause is reported', () => {
  assert.deepEqual(splitSentences('ab, cd; ef. gh.'), ['ab, cd.', 'ef.', 'gh.']);
  const index = buildIndex('af_bella', 1, { one: { file: 'one-1.mp3', text: 'One.', ms: 1, pauseMs: 700 } });
  const check = line => differences([line], index, { voice: 'af_bella', speed: 1 }, () => true);
  assert.deepEqual(check({ id: 'one', text: 'One.', pauseMs: 700 }), []);
  assert.equal(check({ id: 'one', text: 'One.' }).length, 1);
  assert.throws(() => validateLines([{ id: 'one', text: 'One.', pauseMs: 20 }]), /pauseMs/);
  assert.throws(() => validateLines([{ id: 'one', text: 'One.', commaPauseMs: 500 }]), /needs pauseMs/);
  assert.equal(check({ id: 'one', text: 'One.', pauseMs: 700, commaPauseMs: 500 }).length, 1);
});

test('a line with comma pauses is spoken in one go: marks to pause at, then the gaps there are made longer', () => {
  // Every part counts 3 sounds more than it has: 5, 10, 15 and 20 of 20.
  assert.deepEqual(markPauses('ab, cd; ef. gh.', 700, 400),
    { marked: 'ab. — cd." ef." gh.', wanted: [{ ms: 400, at: .25 }, { ms: 700, at: .5 }, { ms: 700, at: .75 }] });
  // A pause, a pause with a breath in it, and near the end a longer stop inside a word.
  const rate = 1000, clip = new Float32Array(3000).fill(.5);
  clip.fill(0, 500, 600); clip.fill(.01, 1200, 1300); clip.fill(0, 2500, 2700);
  const wanted = [{ ms: 400, at: .2 }, { ms: 700, at: .42 }], before = clip.slice(), out = stretchPauses(clip, wanted, rate);
  assert.equal(out.length, 3000 + 300 + 600);
  assert.deepEqual(gapsOf(out, rate), [[500, 900], [1500, 2200], [3400, 3600]]);
  assert.deepEqual(clip, before);
  // No gap where a pause should be, or two alike: refused.
  assert.throws(() => stretchPauses(clip, [...wanted, { ms: 700, at: .6 }], rate), /pause 3 of 3/);
  clip.fill(0, 1350, 1450);
  assert.throws(() => stretchPauses(clip, wanted, rate), /pause 2 of 2/);
});

test('trimming keeps 60 ms around the speech and drops a lone click in the silence', () => {
  const rate = 24000, ms = n => Math.round(rate * n / 1000);
  const samples = new Float32Array(ms(2000));
  for (let i = ms(500); i < ms(1000); i++) samples[i] = Math.sin(i / 5) * .5;
  samples[ms(1600)] = .03; // a click 600 ms after the speech
  const out = trimSilence(samples, rate);
  assert.ok(Math.abs(out.length - ms(500 + 120)) <= ms(20), `length ${out.length / rate * 1000} ms`);
});

test('a clip louder than full scale is scaled down instead of clipping', () => {
  const out = limitPeak(Float32Array.from([0, 1.2, -0.6]));
  assert.ok(Math.abs(out[1] - .95) < 1e-6 && Math.abs(out[2] + .475) < 1e-6);
  const quiet = Float32Array.from([0, .5]);
  assert.equal(limitPeak(quiet), quiet);
});

test('lines are checked for ids and text', () => {
  assert.throws(() => validateLines([{ id: 'Turn_Yours', text: 'x' }]), /a-z/);
  assert.throws(() => validateLines([{ id: 'a', text: 'x' }, { id: 'a', text: 'y' }]), /twice/);
  assert.throws(() => validateLines([{ id: 'a', text: ' ' }]), /text is missing/);
  assert.doesNotThrow(() => validateLines([{ id: 'intro.03', text: 'x' }, { id: 'turn-yours', text: 'y' }]));
});

test('the index has sorted keys, the voice and speed, and a version from the sorted id:file list', () => {
  const index = buildIndex('am_fenrir', 1.1, { 'turn.yours': { file: 't-1.mp3', text: 'Your turn.', ms: 640 }, 'a.b': { file: 'a-2.mp3', text: 'A.', ms: 300 } });
  assert.deepEqual(Object.keys(index), ['version', 'voice', 'speed', 'clips']);
  assert.equal(index.speed, 1.1);
  assert.deepEqual(Object.keys(index.clips), ['a.b', 'turn.yours']);
  assert.match(index.version, /^[0-9a-f]{12}$/);
  assert.equal(index.version, buildIndex('af_bella', 1, { 'a.b': { file: 'a-2.mp3', text: 'other', ms: 1 }, 'turn.yours': { file: 't-1.mp3', text: 'x', ms: 2 } }).version);
  assert.notEqual(index.version, buildIndex('am_fenrir', 1.1, { 'a.b': { file: 'a-3.mp3', text: 'A.', ms: 300 }, 'turn.yours': { file: 't-1.mp3', text: 'Your turn.', ms: 640 } }).version);
});

test('the check names every disagreement', () => {
  const settings = { voice: 'af_bella', speed: 1 };
  const index = buildIndex('af_bella', 1, { one: { file: 'one-1.mp3', text: 'One.', ms: 1 }, gone: { file: 'gone-1.mp3', text: 'Gone.', ms: 1 }, two: { file: 'two-1.mp3', text: 'Two.', ms: 1 } });
  const lines = [{ id: 'one', text: 'One.' }, { id: 'two', text: 'Two!' }, { id: 'new', text: 'New.' }];
  const problems = differences(lines, index, settings, file => file !== 'one-1.mp3');
  assert.equal(problems.length, 4);
  assert.ok(problems.some(p => p.startsWith('one: file')));
  assert.ok(problems.some(p => p.startsWith('two: text changed')));
  assert.ok(problems.some(p => p.startsWith('new: no clip')));
  assert.ok(problems.some(p => p.startsWith('gone:')));
  const good = buildIndex('af_bella', 1, { one: { file: 'one-1.mp3', text: 'One.', ms: 1 } });
  assert.deepEqual(differences([{ id: 'one', text: 'One.' }], good, settings, () => true), []);
  assert.ok(differences([], buildIndex('af_bella', 1, {}), { voice: 'bm_george', speed: 1 }, () => true)[0].includes('voice'));
});

test('the check reports a speed that differs from voice.json; an index without speed is at 1', () => {
  const lines = [{ id: 'one', text: 'One.' }];
  const index = buildIndex('am_fenrir', 1, { one: { file: 'one-1.mp3', text: 'One.', ms: 1 } });
  assert.deepEqual(differences(lines, index, { voice: 'am_fenrir', speed: 1.1 }, () => true), ['the index is at speed 1, voice.json says 1.1']);
  const { speed: _dropped, ...withoutSpeed } = index;
  assert.deepEqual(differences(lines, withoutSpeed, { voice: 'am_fenrir', speed: 1 }, () => true), []);
  assert.equal(differences(lines, withoutSpeed, { voice: 'am_fenrir', speed: 1.1 }, () => true).length, 1);
});

test('speeds from 0.7 to 1.4 are accepted, others refused', () => {
  for (const ok of [0.7, 1, 1.1, 1.4]) assert.equal(checkSpeed(ok), ok);
  for (const bad of [0.69, 1.41, 2, 0, NaN, Number('fast'), '1.1', undefined]) assert.throws(() => checkSpeed(bad), /not allowed/);
});

test('a sample column can name a speed', () => {
  assert.deepEqual(take('am_fenrir@1.1'), { voice: 'am_fenrir', speed: 1.1, key: 'am_fenrir-1.1x', id: 'am_fenrir at 1.1x', name: 'Fenrir at 1.1x' });
  assert.deepEqual(take('bf_emma'), { voice: 'bf_emma', speed: 1, key: 'bf_emma', id: 'bf_emma', name: 'Emma' });
  assert.throws(() => take('am_fenrir@3'), /not allowed/);
  assert.throws(() => take('xx_nobody'), /Unknown voice/);
});
