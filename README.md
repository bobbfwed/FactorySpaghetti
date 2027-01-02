# Factory Spaghetti Online

An online, isometric 3D version of the board game **Factory Spaghetti** (2–6 players). The aim is a game that looks and plays like the physical, 3D-printed game: the same pieces on the table and the same steps in a turn, with only legal moves on offer.

![A Mine in the look Regolith Colony: conveyor belts of all four players curve out of it, arch over each other, and run underground where a building is in their way](docs/screens/v0206-belts-mine.png)

**Play it now: https://bobbfwed.github.io/FactorySpaghetti/**

The digital version is **0.2.07** and it plays **Factory Spaghetti rules v0.72**.

**Status: playable, in development.** A full game can be played against bots or online with a room code on the 3D table, with animation and sound, saved as a link or a file, resumed on another device, and replayed move by move afterward. It installs from the browser and plays solo offline. A full solo game has been played on one real Android phone (0.2.01); it has not yet been tested on other phones or between real networks: [docs/TESTING.md](docs/TESTING.md) is the checklist for that. The plan is in [docs/PLAN.md](docs/PLAN.md).

## The game today

The start menu, with a game of bots being played on the table behind it. The background shows the four looks of the board in turn, starting with Regolith Colony:

![The start menu on a desktop, with a game in the look Regolith Colony on the table behind it](docs/screens/v0207-menu-desktop.png)

The game on a desktop, in the middle of a game on your Actions step: the other players along the top, the turn order and the bank at the sides, and your Control Modules, components, materials, and Leverage cards along the bottom.

![The game screen on a desktop, in the look Regolith Colony](docs/screens/v0206-desktop-actions.png)

The spaghetti: late in a game the belts of all four players wind from the Mines through factories and across each other, and where belts cross, the one laid later arches over the others. In the 3D worlds, a belt that crosses a building's piece runs under the ground there, and you can still see its path faintly. The picture shows the look Orbital Survey, where belts lie on top. (This board and the one at the top of the page were made up for the pictures, with every belt laid as a legal move; `dev/spaghetti.html` makes a board like this one.)

![A late-game board in the look Orbital Survey, with belts of four colors crossing between two Mines](docs/screens/v0206-belts-wide.png)

### Looks of the board

The host chooses one of four looks for everyone at the table, in the lobby or during the game: two are 3D worlds, one is like printed cardboard, and one is the original 3D-printed game. The pictures show the same board in each look.

3D worlds: **Regolith Colony** (the look of new games) and **Frost Moon**. In both, a claimed building shows its owner's color, and a Power Plant is a field of solar panels.

<p>
<img src="docs/screens/v0206-look-colony.png" width="49%" alt="Regolith Colony: the board as a moon base with white buildings striped in their owners' colors, solar fields, and conveyor belts">
<img src="docs/screens/v0206-look-frost.png" width="49%" alt="Frost Moon: the same board on a blue ice moon at night, with glowing belts">
</p>

Like printed cardboard: **Orbital Survey**. The original pieces: **3D-printed**.

<p>
<img src="docs/screens/v0206-look-survey.png" width="49%" alt="Orbital Survey: the same board as a base on an asteroid, photographed from above">
<img src="docs/screens/v0206-look-printed.png" width="49%" alt="3D-printed: the same board with the light hex tiles and black symbols of the printed game">
</p>

### On a phone and up close

On a phone: a question that pops up above the compact bottom bar when another player's roll activates one of your buildings (run it or skip it, with its countdown); the bar pulled up to show the Control Module tray, components, and the bank; and the end of a round with the bar swiped down for a full view of the board, where symbols above your buildings show what you can still do there (this one in the look Frost Moon).

<p>
<img src="docs/screens/v0206-phone-question.png" width="32%" alt="Phone: run it or skip it, a question above the bottom bar">
<img src="docs/screens/v0206-phone-tray.png" width="32%" alt="Phone: the bar pulled up on the tray and the bank">
<img src="docs/screens/v0206-phone-round-end.png" width="32%" alt="Phone: the end of a round with the bar hidden, in the look Frost Moon">
</p>

At the end of a round each building you can act on shows symbols for what can be done there (here: run and collect, and upgrade); a tap on any part of the board that offers no move opens a short information card with a link into the game guide (here: another player's Tesseract Factory); and a tap on the discard pile shows the Leverage cards that were played and how.

<p>
<img src="docs/screens/v0206-round-end-symbols.png" width="32%" alt="The end of a round with symbols above the buildings">
<img src="docs/screens/v0206-information-card.png" width="32%" alt="An information card for a Tesseract Factory">
<img src="docs/screens/v0206-cards-played.png" width="32%" alt="The Leverage cards played">
</p>

More screens of the built game are in [docs/screens](docs/screens); the converted piece models are shown in [docs/models/gallery.png](docs/models/gallery.png).

## Release history

- **0.2.07** (30 December 2026): at the end of a round all upgrades are one amount to spend as you like (rules v0.72), and the introduction can play by itself.
- **0.2.06** (26 December 2026): a significantly improved introduction for new players; in the two 3D worlds, buildings show their owner's color, Power Plants are solar fields, and a barrier also shows where two buildings line up but cannot use each other's material.
- **0.2.05** (25 December 2026): three new looks of the board (one like printed cardboard, two 3D worlds), chosen by the host for everyone at the table; new games start with Regolith Colony.
- **0.2.04** (23 December 2026): the board piece just placed can be taken back until you roll; belts no longer hide Control Modules; a quick second tap no longer ends your actions.
- **0.2.03** (20 December 2026): a voice reads the introduction and calls out your turn; online games hold together better on phones (a locked host phone, a second tab, a dead connection).
- **0.2.02** (19 December 2026): a solo game can be paused; laying belts on a phone is easier (taps find the nearest connection point, an ✕ cancels a route).
- **0.2.01** (19 December 2026): a phone interface that is easier to use (a bottom bar that follows your finger, questions that pop up above it), and a time limit for each step that the host can set.
- **0.2.00** (17 December 2026): rules v0.71: a free Leverage card for every player at the end of each round, and games of up to 6 players.
- **0.1.14** (12 December 2026): the start menu shows a game being played by bots on the board behind it; in the introduction the dice are thrown, and pieces travel between your tray, your piles, and the board.
- **0.1.13** (1 December 2026): an introduction for new players; the setup of the board is shown at the start of a game.
- **0.1.12** (1 December 2026): fixes only: the screen no longer jumps with every move, and quick taps on menus work.
- **0.1.11** (29 November 2026): tap any part of the board to read about it; symbols show what you can do at the end of a round.
- **0.1.10** (29 November 2026): chat with the other players at the table.
- **0.1.09** (29 November 2026): players on the same wifi or behind strict networks can connect more often.
- **0.1.08** (28 November 2026): a small fix to the start menu.
- **0.1.07** (28 November 2026): the Belt Weaver bonus counts belts the way material really travels; fixes on phone.
- **0.1.06** (28 November 2026): Tutorial mode with suggested moves; Hard, Medium, and Easy bots; a way to go back one step.
- **0.1.05** (28 November 2026): a much stronger Hard Bot; a big round of phone fixes.
- **0.1.04** (27 November 2026): animated examples in the game guide; materials shown in one set of greens.
- **0.1.03** (27 November 2026): Teleporters look and work like the printed ones; the host can remove a player.
- **0.1.02** (24 November 2026): a built-in game guide; six bot play styles; new rule answers from the designer.
- **0.1.01** (21 November 2026): the first online version: a 3D table, play with a room code, saving and resuming games.

The full list of changes is in [CHANGELOG.md](CHANGELOG.md).

## What it does

- **Play online with a room code.** One player hosts in their browser; the others join with a 5-letter code or an invite link. There is no game server: browsers connect to each other directly.
- **Chat with the others at the table.** In an online room everyone can send short text messages to everyone, in the lobby, during the game, and at game over: a chat button with an unread count, new messages shown on the screen for 30 seconds without opening the chat, and **Mute** per device. The last 100 messages are kept in the saved game.
- **Save and resume anywhere.** A game can be saved as a link or a small file, sent to another device, and resumed on a later day.
- **A 3D table that matches the printed game.** Hex tiles with belt holes, black belt stubs, green material symbols and yellow power bolts, numbered Control Modules in a tray, chain-link belts, meeples, and materials, modeled from the designer's own print files. The host can also choose one of three other looks for everyone at the table.
- **An interface that follows the rulebook.** The four steps of a turn are always on screen, the pieces you may touch light up, and each move is "pick up, see where it can go, put down, confirm".
- **Tap the board to learn about it.** A tap on any part that offers no move (a building, a Mine and its meeple points, a blank tile, a belt, a teleporter, a stack, the deck) opens a short card: what it is doing right now, how it works, a small example picture for buildings, and a link into the game guide. It works off turn and for visitors, and can be turned off for a game.
- **A game guide in the app** (start menu and in the game): a table of contents, a page per topic written for how you play on screen, "How exactly does this work?" fine print taken from the rules engine, and "What changed", a change log of the rules by rules version that starts from the printed rulebook. Its text lives in `src/ui/guide/content`, with every number read from the engine's config.
- **Phone-friendly and installable** from the browser on Android.

## Running what exists

Requires Node 20 or newer.

```
npm install
npm test           # all tests (engine, bots, simulator, sessions, network, app, table, move logic)
npm run dev        # the game at http://localhost:5173 ("Play solo vs bots", or host a room)
npm run build      # static site into dist/ (what GitHub Pages serves)
npm run preview    # serve dist/ at http://localhost:4173 (service worker and install work here)
npm run typecheck
npm run lint
npm run sim -- --players 2,3,4 --seeds 10 --jobs 4   # bot tournament; options at the top of src/sim/cli.ts
```

## License

Copyright (c) 2025-2026 Brandon Nimon.

Factory Spaghetti is free to use, share, and build on for **non-commercial** purposes, as long as you **credit Brandon Nimon**. Selling it, or any part of it, is not allowed without written permission. This applies to every version of this repository, including all earlier commits.

- The software is under the [PolyForm Noncommercial License 1.0.0](LICENSES/PolyForm-Noncommercial-1.0.0.md).
- The game's design, rules, artwork, 3D models, and documents are under [CC BY-NC-SA 4.0](LICENSES/CC-BY-NC-SA-4.0.txt).

[LICENSE.md](LICENSE.md) says which license covers what, how to give credit, and how to ask about commercial use.
