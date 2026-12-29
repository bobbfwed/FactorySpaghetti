# Voice clips

The game's spoken prompts are short MP3 clips made on this computer with the Kokoro speech model
(Kokoro-82M, the same way WordShip makes its voice). This folder is a tool for making them; nothing
in it ships with the game. Only the clips in `public/voice/` and the list
`src/ui/voice/voice-index.json` do.

## Install (once)

In this folder (`tools/voice`), run `npm install`. The first render downloads the speech model
(about 310 MB) into `node_modules`; it is not committed. To skip the download, copy WordShip's
`scripts/voice/node_modules/@huggingface/transformers/.cache` folder to the same place here.

## Listen to the voices and choose one

`node samples.mjs` renders six sample lines in seven voices, plus the chosen voice (Fenrir at
1.1x), and writes `samples/index.html`. Double-click that file to open it in a browser and press
play. Other voices: `node samples.mjs --voices af_sky,bm_fable,am_fenrir@1.2` (`@` sets a speed;
the full list of voices is in `voice.mjs`).

## Change the game's voice or speed

The game's voice is in `voice.json`: `{ "voice": "am_fenrir", "speed": 1.15 }` (no `speed` means
normal speed, 1).

- `node generate.mjs --voice bm_george` changes the voice.
- `node generate.mjs --speed 1.2` changes the speed (from 0.7 to 1.4). The model itself speaks
  faster or slower; the sound is not stretched.

Either one saves `voice.json` and renders every clip again.

## After the lines changed

The lines the game says are in `lines.json` (`id` and `text`; an optional `pauseMs` reads the line
sentence by sentence with that much silence between, set by `pauseMs` of the step in `src/ui/intro/content.ts`; `commaPauseMs` adds a silence at each comma, and
the line is then spoken in one go and its own pauses are made longer, so that a lone number sounds like the
rest of the sentence; the tool stops when it cannot tell where the voice pauses). Run `node generate.mjs`: it renders
only new or changed lines, deletes clips no longer used and rewrites the index. Commit
`public/voice/` and `src/ui/voice/voice-index.json` together. `node generate.mjs --check` renders
nothing and fails when the clips do not match `lines.json`.

To hear every clip with its text: `node review-server.mjs`, then open http://127.0.0.1:4401.

## Pictures that follow the voice

Some pictures of the introduction wait for words of their caption (`src/ui/intro/cues.ts`). After
such a line was rendered again, measure the words again and put the times and the new clip's name
there: `node cues.mjs --text "<the line>" "two Plate Factories" "a Sphere Factory"`. A test of the
game fails until that is done.

## Fix a word that sounds wrong

1. See what the model is given: `node generate.mjs --phonemes "Tesseract"`
   (add `--voice bf_emma` for a British voice).
2. Add the word to `pronunciations.json` under `words`, with the phonemes in Kokoro's symbols,
   for example `"meeple": { "phonemes": "mˈipᵊl", "why": "..." }`. An optional `"phonemesGb"`
   is used by the British voices instead.
3. Render the lines that use it again: `node generate.mjs --only intro.03,turn.yours`, or every
   line with `node generate.mjs --force`.

`npm test` checks the tool itself (no model needed).
