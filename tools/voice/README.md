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

`node samples.mjs` renders six sample lines in seven voices and writes `samples/index.html`.
Double-click that file to open it in a browser and press play. Other voices:
`node samples.mjs --voices af_sky,bm_fable` (the full list is in `voice.mjs`).

## Change the game's voice

`node generate.mjs --voice bm_george` saves the voice in `voice.json` and renders every clip again.

## After the lines changed

The lines the game says are in `lines.json` (`id` and `text`). Run `node generate.mjs`: it renders
only new or changed lines, deletes clips no longer used and rewrites the index. Commit
`public/voice/` and `src/ui/voice/voice-index.json` together. `node generate.mjs --check` renders
nothing and fails when the clips do not match `lines.json`.

To hear every clip with its text: `node review-server.mjs`, then open http://127.0.0.1:4401.

## Fix a word that sounds wrong

1. See what the model is given: `node generate.mjs --phonemes "Tesseract"`
   (add `--voice bf_emma` for a British voice).
2. Add the word to `pronunciations.json` under `words`, with the phonemes in Kokoro's symbols,
   for example `"meeple": { "phonemes": "mˈipᵊl", "why": "..." }`. An optional `"phonemesGb"`
   is used by the British voices instead.
3. Render the lines that use it again: `node generate.mjs --only intro.03,turn.yours`, or every
   line with `node generate.mjs --force`.

`npm test` checks the tool itself (no model needed).
