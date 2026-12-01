# Factory Spaghetti Online

An online, isometric 3D version of the board game **Factory Spaghetti** (2–4 players). The aim is a game that looks and plays like the physical, 3D-printed game: the same pieces on the table and the same steps in a turn, with only legal moves on offer.

![A Mine seen from above, with belts of all four players winding around it](docs/screens/v0111-belts-mine.png)

**Play it now: https://bobbfwed.github.io/FactorySpaghetti/**

The version there to play is **0.1.11**, an early playtest build, and it plays **rules v0.70**. Two numbers are kept: the game's own version (0.1.x) follows the digital game, and the rules version follows the rules themselves. The printed rulebook is rules v0.61 (its footer says so), and every rule change since is listed in [RULES_CHANGES.md](RULES_CHANGES.md); the start menu and the guide show the rules version so you can compare it with your printed copy. The site is rebuilt from the `main` branch on every push, and the start menu shows the version under the title, a large "0.1" followed by a small ".11" for version 0.1.11 (the game menu shows it too), so you can always tell which one you have; save files, replays and rules-problem reports record the exact build.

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

## Mock-ups

These were drawn before the game was built, as the target for its look. They are not screenshots of the game; those are above. The pages that produced them are in [docs/mockups](docs/mockups) (serve that folder with any static web server and open `index.html`).

**The table on a desktop**, on your Actions step, with a building's menu open and the game menu showing the save options.

![Desktop game mock-up](docs/mockups/shots/01-game-desktop.png)

**On a phone.** Left: placing a piece, with the legal spaces lit and confirm, rotate and cancel beside the preview. Middle: the bottom sheet pulled up to show your Control Module tray and hand. Right: the start menu.

<p>
<img src="docs/mockups/shots/02-game-phone.png" width="32%" alt="Phone: placing a piece">
<img src="docs/mockups/shots/03-phone-tray.png" width="32%" alt="Phone: tray and hand">
<img src="docs/mockups/shots/06-menu-phone.png" width="32%" alt="Phone: start menu">
</p>

**A roll activates your factory on someone else's turn**: operate or skip, with a countdown.

![Operate prompt mock-up](docs/mockups/shots/04-operate-prompt.png)

**The room lobby**: room code, invite link, save link, seats and settings.

![Lobby mock-up](docs/mockups/shots/05-lobby.png)

**Every piece**, as it will appear on the table. Gold labels mark pieces that have no printed version yet.

![Piece gallery mock-up](docs/mockups/shots/07-pieces.png)

## What exists today

| Part | State |
|---|---|
| Rules engine (`src/engine`) | Complete. One pure function, `applyAction`, enforces every rule. |
| Bots (`src/bots`) | Three levels chosen per seat in the lobby (the host can change a level at any time during the game, also for the stand-in of an away player): **Hard Bot** (plans ahead and goes for the Bonus Tesseracts), **Medium Bot** (a steady all-round player; the default and the stand-in for an away player) and **Easy Bot** (plays a small corner of the board and misses things), all one decision procedure ([docs/SMART_BOT_LOG.md](docs/SMART_BOT_LOG.md)). The simulator also keeps a random bot, six play-style bots and the classic one-move-lookahead bot. |
| Simulator (`src/sim`) | Seeded bot tournaments from the command line (`npm run sim`) with win rates, confidence intervals and seat effects; findings in [docs/BOT_FINDINGS.md](docs/BOT_FINDINGS.md). |
| Sessions and saves (`src/session`) | The host's browser runs the engine and rolls seeded dice; clients send move requests. Bots, stand-in bots for players who are away, timers, host take-over, save links and save files. |
| Network (`src/net`, `src/online`) | Browser-to-browser connections through PeerJS with 5-letter room codes, automatic host hand-over under the same code, a same-browser transport for testing, and a network check page (`net-check.html`). |
| Menu, lobby, resume (`src/app`, `src/ui`) | Host, join, solo, invite link, seats, colours, settings; resume from this device, a save link or a save file. |
| Chat (`src/session/chat.ts`, `src/ui/chat`) | Text messages to everyone in an online room (lobby, game, game over; not in solo games). The host keeps the last 100 in the room; save links carry the newest 10. Unread count, recent messages on the screen for 30 seconds, **Mute** per device. A look at the panel without two browsers: `/dev/chat.html` with `npm run dev`. |
| Piece models (`tools`, `public/models`) | 18 pieces converted from the designer's print file with its colours. |
| 3D table (`src/table`) | Draws any game state with those models; pan, zoom, rotate, top-down. |
| Move logic (`src/play`) | Turns the engine's list of legal moves into what may be touched and what each touch does. |
| Game screen (`src/ui/game`) | The table with the interface over it, on desktop and phone, with a text view as a fallback. |
| 2D client and LAN server | The earlier prototype. Preserved on the [`vite-prototype`](../../tree/vite-prototype) branch, whose README has screenshots of every screen. |

| Animation and feel (`src/table`, `src/ui/game`) | Each move plays as a short transition; sound is made in code; speed, sound and vibration settings; "Bot speed" so bots do not outrun the picture. |
| Turn reminder (`src/ui/reminder`) | Online games: after 45 s without input while the game waits for you, a glow around the screen, a chime, a vibration and "Your turn" in the tab title, every 45 s. Per-device switch. A look without waiting: `/dev/reminder.html` with `npm run dev` (5 s). |
| Replays and reports (`src/session`, `src/ui/replayView.ts`) | Every device keeps the list of moves. "Save replay", a replay viewer on the 3D table, and "Report a rules problem", which writes one file and sends nothing anywhere. |
| Install and offline (`public/sw.js`, `src/app`) | "Install app" on the start menu; after one online visit a solo game works with no connection; the screen stays on during a game. |
| Tutorial mode (`src/advice`, `src/ui/game/tutor.ts`) | A per-device switch (start menu, lobby, bulb button in the game): at each of your decisions the Hard Bot's move is suggested and marked, with reasons built from facts of the position. |

A relay server is set up (`src/net/relay.ts`) for networks where browsers cannot reach each other directly; two phones on the same wifi are the likely case. The "Network check" link on the start menu says whether it answers.

Not done yet: testing on real phones and networks (a same-wifi game through the relay included), and choosing rule variants per game.

The prototype this builds on, mid-game:

![The 2D prototype, mid-game](docs/screenshots/04-mid-game.png)

## Documents

- [docs/PLAN.md](docs/PLAN.md) — architecture, look and feel, milestones, and the decisions still open.
- [RULES.md](RULES.md) — the rules as implemented.
- [RULES_CHANGES.md](RULES_CHANGES.md) — every confirmed rule change and the open rules questions.
- [CLAUDE.md](CLAUDE.md) — working notes for AI-assisted development.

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

## Branches

- `main` — the online version. GitHub Pages serves the game from here at https://bobbfwed.github.io/FactorySpaghetti/.
- `vite-prototype` — the frozen 2D prototype with LAN play.

To try two players on one computer, open the game in two tabs with `?t=local` added to the address, host in one and join with the code in the other. The chat button (speech bubble, beside **Leave** in the lobby) works between the two tabs too.

## License

Copyright (c) 2025-2026 Brandon Nimon.

Factory Spaghetti is free to use, share and build on for **non-commercial** purposes, as long as you **credit Brandon Nimon**. Selling it, or any part of it, is not allowed without written permission. This applies to every version of this repository, including all earlier commits.

- The software is under the [PolyForm Noncommercial License 1.0.0](LICENSES/PolyForm-Noncommercial-1.0.0.md).
- The game's design, rules, artwork, 3D models and documents are under [CC BY-NC-SA 4.0](LICENSES/CC-BY-NC-SA-4.0.txt).

[LICENSE.md](LICENSE.md) says which license covers what, how to give credit, and how to ask about commercial use.
