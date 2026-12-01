# Factory Spaghetti Online

An online, isometric 3D version of the board game **Factory Spaghetti** (2–4 players). The aim is a game that looks and plays like the physical, 3D-printed game: the same pieces on the table and the same steps in a turn, with only legal moves on offer.

![A Mine seen from above, with belts of all four players winding around it](docs/screens/v0111-belts-mine.png)

**Play it now: https://bobbfwed.github.io/FactorySpaghetti/**

The version there to play is **0.1.12**, an early playtest build, and it plays **rules v0.70**. Two numbers are kept: the game's own version (0.1.x) follows the digital game, and the rules version follows the rules themselves. The printed rulebook is rules v0.61 (its footer says so), and every rule change since is listed in [RULES_CHANGES.md](RULES_CHANGES.md); the start menu and the guide show the rules version so you can compare it with your printed copy. The site is rebuilt from the `main` branch on every push, and the start menu shows the version under the title, a large "0.1" followed by a small ".12" for version 0.1.12 (the game menu shows it too), so you can always tell which one you have; save files, replays and rules-problem reports record the exact build.

Versions 0.1.2 (24 Nov 2026) and 0.1.3 (27 Nov 2026) went live still showing 0.1.01, because the version was not raised with those pushes; the release that follows them is 0.1.4.

**Status: playable, in development.** A full game can be played against bots or online with a room code on the 3D table, with animation and sound, saved as a link or a file, resumed on another device, and replayed move by move afterwards. It installs from the browser and plays solo offline. It has not yet been tested on real phones or between real networks: [docs/TESTING.md](docs/TESTING.md) is the checklist for that. The plan is in [docs/PLAN.md](docs/PLAN.md).

## The game today

The built game on a desktop, on your Actions step with a building's menu open:

![The game screen on a desktop](docs/screens/n6-desktop-actions.png)

The spaghetti: late in a game the belts of all four players wind from the Mines through factories and across each other. (This board and the one at the top of the page were made up for the pictures, with every belt laid as a legal move; `dev/spaghetti.html` rebuilds them.)

![A late-game board with belts of four colours crossing between two Mines](docs/screens/v0111-belts-wide.png)

On a phone: placing a piece with the legal spaces lit, the bottom sheet pulled up to show the Control Module tray, components and the bank, and the end of a round late in a game, where all players take their round-end steps at the same time.

<p>
<img src="docs/screens/n6-phone-place.png" width="32%" alt="Phone: placing a piece">
<img src="docs/screens/n6-phone-sheet.png" width="32%" alt="Phone: tray and bank">
<img src="docs/screens/v0111-phone-round-end.png" width="32%" alt="Phone: the end of a round">
</p>

New in 0.1.11: at the end of a round each building you can act on shows symbols for what can be done there (here: run and collect, and upgrade); a tap on any part of the board that offers no move opens a short information card with a link into the game guide; and a tap on the discard pile shows the Leverage cards that were played and how.

<p>
<img src="docs/screens/v0111-round-end-symbols.png" width="32%" alt="The end of a round with symbols above the buildings">
<img src="docs/screens/v0111-information-card.png" width="32%" alt="An information card for a Plate Factory">
<img src="docs/screens/v0111-cards-played.png" width="32%" alt="The Leverage cards played">
</p>

More screens of the built game are in [docs/screens](docs/screens); the converted piece models are shown in [docs/models/gallery.png](docs/models/gallery.png).

## What it does and what is planned

- **Play online with a room code.** One player hosts in their browser; the others join with a 5-letter code or an invite link. There is no game server: browsers connect to each other directly.
- **Chat with the others at the table.** In an online room everyone can send short text messages to everyone, in the lobby, during the game and at game over: a chat button with an unread count, new messages shown on the screen for 30 seconds without opening the chat, and **Mute** per device. The last 100 messages are kept in the saved game.
- **A turn reminder in online games.** When the game has waited 45 seconds for you and you have not touched it, the screen's edges glow in your colour, a soft chime plays and the tab's title says "Your turn", again every 45 seconds until you do something. Only on your own device; a **Turn reminder** switch in the game menu turns it off.
- **Save and resume anywhere.** A game can be saved as a link or a small file, sent to another device, and resumed on a later day.
- **A 3D table that matches the printed game.** Hex tiles with belt holes, black belt stubs, green material symbols and yellow power bolts, numbered Control Modules in a tray, chain-link belts, meeples and materials, modelled from the designer's own print files.
- **An interface that follows the rulebook.** The four steps of a turn are always on screen, the pieces you may touch light up, and each move is "pick up, see where it can go, put down, confirm".
- **Tap the board to learn about it.** A tap on any part that offers no move (a building, a Mine and its meeple points, a blank tile, a belt, a teleporter, a stack, the deck) opens a short card: what it is doing right now, how it works, a small example picture for buildings, and a link into the game guide. It works off turn and for visitors, and can be turned off for a game.
- **See the Leverage cards played.** Tap the discard pile (or **Leverage cards played** in the Rules tab) to see the last card played, who played it and how it was used, and the earlier plays of the game. When another player plays a card, a short notice on the table says what it did.
- **A game guide in the app** (start menu and in the game): a table of contents, a page per topic written for how you play on screen, "How exactly does this work?" fine print taken from the rules engine, and "What changed", a change log of the rules by rules version that starts from the printed rulebook. Its text lives in `src/ui/guide/content`, with every number read from the engine's config.
- **Phone-friendly and installable** from the browser on Android.
- **Hosted on GitHub Pages**, updated on every push to `main`.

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

To try two players on one computer, open the game in two tabs with `?t=local` added to the address, host in one and join with the code in the other. The chat button (speech bubble, beside **Leave** in the lobby) works between the two tabs too.

## License

Copyright (c) 2025-2026 Brandon Nimon.

Factory Spaghetti is free to use, share and build on for **non-commercial** purposes, as long as you **credit Brandon Nimon**. Selling it, or any part of it, is not allowed without written permission. This applies to every version of this repository, including all earlier commits.

- The software is under the [PolyForm Noncommercial License 1.0.0](LICENSES/PolyForm-Noncommercial-1.0.0.md).
- The game's design, rules, artwork, 3D models and documents are under [CC BY-NC-SA 4.0](LICENSES/CC-BY-NC-SA-4.0.txt).

[LICENSE.md](LICENSE.md) says which license covers what, how to give credit, and how to ask about commercial use.
