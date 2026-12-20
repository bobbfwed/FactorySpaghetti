// node --test (in tools/voice). Pure parts only: no model, no espeak.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineToPhonemes, splitOverrides, toKokoro } from './phonemes.mjs';
import { buildIndex, differences, validateLines } from './generate.mjs';
import { limitPeak, splitPhonemes, trimSilence } from './voice.mjs';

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

test('the index has sorted keys and a version from the sorted id:file list', () => {
  const index = buildIndex('af_bella', { 'turn.yours': { file: 't-1.mp3', text: 'Your turn.', ms: 640 }, 'a.b': { file: 'a-2.mp3', text: 'A.', ms: 300 } });
  assert.deepEqual(Object.keys(index.clips), ['a.b', 'turn.yours']);
  assert.match(index.version, /^[0-9a-f]{12}$/);
  assert.equal(index.version, buildIndex('af_bella', { 'a.b': { file: 'a-2.mp3', text: 'other', ms: 1 }, 'turn.yours': { file: 't-1.mp3', text: 'x', ms: 2 } }).version);
  assert.notEqual(index.version, buildIndex('af_bella', { 'a.b': { file: 'a-3.mp3', text: 'A.', ms: 300 }, 'turn.yours': { file: 't-1.mp3', text: 'Your turn.', ms: 640 } }).version);
});

test('the check names every disagreement', () => {
  const index = buildIndex('af_bella', { one: { file: 'one-1.mp3', text: 'One.', ms: 1 }, gone: { file: 'gone-1.mp3', text: 'Gone.', ms: 1 }, two: { file: 'two-1.mp3', text: 'Two.', ms: 1 } });
  const lines = [{ id: 'one', text: 'One.' }, { id: 'two', text: 'Two!' }, { id: 'new', text: 'New.' }];
  const problems = differences(lines, index, 'af_bella', file => file !== 'one-1.mp3');
  assert.equal(problems.length, 4);
  assert.ok(problems.some(p => p.startsWith('one: file')));
  assert.ok(problems.some(p => p.startsWith('two: text changed')));
  assert.ok(problems.some(p => p.startsWith('new: no clip')));
  assert.ok(problems.some(p => p.startsWith('gone:')));
  assert.deepEqual(differences([{ id: 'one', text: 'One.' }], buildIndex('af_bella', { one: { file: 'one-1.mp3', text: 'One.', ms: 1 } }), 'af_bella', () => true), []);
  assert.ok(differences([], buildIndex('af_bella', {}), 'bm_george', () => true)[0].includes('voice'));
});
