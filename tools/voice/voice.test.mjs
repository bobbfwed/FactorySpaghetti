// node --test (in tools/voice). Pure parts only: no model, no espeak.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineToPhonemes, splitOverrides, toKokoro } from './phonemes.mjs';
import { buildIndex, differences, validateLines } from './generate.mjs';
import { checkSpeed, limitPeak, sha256, splitPhonemes, trimSilence } from './voice.mjs';
import { take } from './samples.mjs';
import { gapNear, jointOf, loudnessOf, partsOf, plainOf, setPauses } from './pauses.mjs';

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

test('the pauses of a line are marks in its text; a changed pause or timed word is reported', () => {
  const say = 'With Ore, {0.4}2; {0.7}with a Plate {0.4}5.';
  assert.equal(plainOf(say), 'With Ore, 2; with a Plate 5.');
  assert.deepEqual(partsOf(say), [{ text: 'With Ore,', ms: 400 }, { text: '2;', ms: 700 }, { text: 'with a Plate', ms: 400 }, { text: '5.', ms: null }]);
  assert.equal(jointOf('tˈu;').body, 'tˈu');
  assert.equal(jointOf('tˈu;').joints[0], ';');
  assert.deepEqual([jointOf('plˈAt').body, jointOf('plˈAt').joints[0]], ['plˈAt', ',']); // no mark in the text: a comma for the voice
  const line = { id: 'one', text: plainOf(say), say, cues: ['with a Plate'] };
  assert.deepEqual(validateLines([line]), [line]);
  assert.throws(() => validateLines([{ ...line, say: 'With Ore, {0.4}3.' }]), /say must be the text/);
  assert.throws(() => validateLines([{ ...line, say: line.text + '{0.4}' }]), /words on both sides/);
  assert.throws(() => validateLines([{ ...line, cues: ['a Sphere'] }]), /words of the text/);
  const index = buildIndex('af_bella', 1, { one: { file: 'one-1.mp3', text: line.text, ms: 1, said: sha256(say).slice(0, 8), cues: { 'with a Plate': 900 } } });
  const check = l => differences([l], index, { voice: 'af_bella', speed: 1 }, () => true);
  assert.deepEqual(check(line), []);
  assert.equal(check({ ...line, say: say.replace('0.7', '0.6') }).length, 1);
  assert.equal(check({ ...line, cues: ['Plate'] }).length, 1);
  assert.equal(check({ id: 'one', text: line.text }).length, 1);
});

test('a pause becomes as long as wanted where the voice stops, and moments of the clip move with it', () => {
  const rate = 1000, clip = new Float32Array(3000).fill(.5);
  clip.fill(0, 500, 600); clip.fill(.01, 1200, 1500); clip.fill(0, 2500, 2700); // a pause, a long one with a breath in it, the stop inside a word
  const loud = loudnessOf(clip, rate);
  assert.deepEqual(gapNear(loud, 530, 560), [500, 600]);
  assert.deepEqual(gapNear(loud, 1150, 1190), [1200, 1500]);
  assert.equal(gapNear(loud, 900, 950), null);
  const before = clip.slice(), out = setPauses(clip, [[500, 600], [1200, 1500]], [400, 200], rate);
  assert.equal(out.samples.length, 3000 + 300 - 100);
  assert.deepEqual(gapNear(loudnessOf(out.samples, rate), 600, 700), [500, 900]);
  assert.deepEqual(gapNear(loudnessOf(out.samples, rate), 1600, 1650), [1500, 1700]);
  assert.deepEqual([out.at(100), out.at(800), out.at(2000), out.at(0, 0), out.at(0, 1)], [100, 1100, 2200, 900, 1700]);
  assert.deepEqual(clip, before);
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
