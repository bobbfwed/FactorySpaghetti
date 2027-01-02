# Factory Spaghetti Online — plan

This is the plan for turning the existing playtest prototype into an online, isometric 3D version of Factory Spaghetti that looks and plays like the physical game, runs from GitHub Pages, and installs on an Android phone.

Status: plan only. Nothing below is built yet except the parts marked "exists today".

## 1. Goals, in priority order

1. **Rules stay correct.** The existing rules engine and its tests carry over unchanged (245 tests for engine, bots, and simulator; the prototype's other 19 tested its LAN server). Players still cannot make an illegal move.
2. **Online play with a room code.** One player hosts, the others join with a 5-letter code or an invite link. No server of our own. A game can be saved, sent to another device as a link or a file, and resumed on a later day.
3. **It feels like the physical game.** Someone who knows the printed game recognises every piece and every step, and someone who learns here can sit down at the real table.
4. **Phone-friendly and installable.** Works in portrait on an Android phone and can be added to the home screen.
5. **Still a playtest tool.** Bots, the headless simulator, config-driven tuning, and replays keep working.

Not goals for now: accounts, matchmaking with strangers, cheat-proofing against a determined player, iOS-specific polish.

## 2. What exists today and what happens to it

| Part | Where | Size | Decision |
|---|---|---|---|
| Rules engine (`createGame`, `applyAction`, `legalActions`) | `src/engine` | 5,666 lines + 4,047 lines of tests | **Keep as is.** It is pure, deterministic, and its state is plain JSON. |
| Bots (random and "smart" greedy) | `src/bots` | 407 lines | **Keep.** They already run in the browser. |
| Headless simulator | `src/sim` | 134 lines | **Keep.** |
| Local session (timers, bot turns, log) | `src/client/GameSession.ts` | 531 lines | **Port** into the new host session (section 4). |
| Canvas 2D board and action panel | `src/client` | ~3,800 lines | **Replace** with the 3D table and new interface. The geometry tables and the "filter `legalActions` to find valid targets" approach are reused. |
| LAN WebSocket server | `src/server` | 728 lines | **Retire on `main`.** Its seat, token, and reconnect ideas are reused in the new session layer. |

The whole prototype stays available on the `vite-prototype` branch, so the 2D client and the LAN server can be picked up again at any time.

Two facts about the current code shape the plan:

- **Dice are rolled by whoever sends the move.** The `ROLL_DICE` action carries the dice, and today the browser fills them in with `Math.random`. Online, the host must roll, or any player could choose their own dice.
- **The full state, including every hand and the deck order, is sent to every player.** The LAN server already works this way.

## 3. Technology choices

| Area | Choice | Why |
|---|---|---|
| Language and build | TypeScript + Vite (as today) | The engine and tests are TypeScript. A build step also gives hashed file names, which makes caching safe. |
| Hosting | GitHub Pages, deployed by a GitHub Actions workflow on every push to `main` | The reference game serves raw files with no build. We need a build, so the workflow runs tests, builds, and publishes. A push to `main` still updates the live site in a couple of minutes. |
| 3D | Three.js with an orthographic (isometric) camera | Real 3D lets us use the actual printed-piece models, rotate the table, and pick pieces by touch. One hundred tiles and a few hundred small pieces is a light scene. |
| Piece models | Converted from the designer's own `.3mf` print files | The digital pieces are then the same shapes as the printed ones. |
| Interface | Plain HTML and CSS drawn over the 3D canvas | Menus, the player tray, and prompts need text, accessibility, and phone layouts, which the browser does better than WebGL. No UI framework. |
| Networking | WebRTC through PeerJS, host-authoritative | Same approach as the reference game, minus its real-time stream. |
| Install | Web app manifest + service worker | Makes the site installable on Android and lets solo play work offline. |

Rejected: pre-rendered isometric sprites on Canvas 2D. They are lighter, but every piece would need six rotations times several camera angles, belts bend freely between holes, and the table could not rotate. Three.js is the simpler route to "looks like the real thing".

## 4. Architecture

```
src/
  engine/      unchanged rules engine + tests
  bots/        unchanged
  sim/         unchanged
  session/     NEW  host and client game sessions, lobby, protocol, dice, save
  net/         NEW  transports (PeerJS, same-browser tabs, in-memory), chunking, room codes
  table/       NEW  Three.js scene: board, pieces, camera, picking, animation
  ui/          NEW  menu, lobby, player tray, turn bar, prompts, log, reference sheets
  app/main.ts  NEW  wiring
public/        manifest, service worker, icons, models (.glb), textures
tools/         3MF-to-GLB converter, network check page
docs/          this plan, mock-ups, screenshots
```

The existing rule still holds and is the reason this port is cheap: **all rules live behind `applyAction`. Rendering, networking, and bots are consumers and never contain rules.**

### 4.1 The room: one JSON object the host owns

```ts
interface Room {
  v: 1;
  code: string;                 // 5 letters, no I or O
  phase: 'lobby' | 'playing' | 'finished';
  hostSeat: number;
  seats: Seat[];                // name, colour, human or bot, connected, ready, awaySince
  settings: RoomSettings;       // player count, bonuses on/off, timeouts, away policy
  game: GameState | null;       // the engine's state, untouched
  seq: number;                  // goes up by one for every accepted move
  diceRng: number;              // seeded dice stream, so a new host continues the same stream
  recent: { seat: number; id: string }[];  // last ~32 accepted move ids
  log: LogEntry[];              // capped
  lastEvents: TableEvent[];     // what just happened, for animation (roll, card drawn, production)
  opDeadline: number | null;    // host clock: an off-turn operate-or-skip choice defaults then
  roundEndDeadline: number | null;            // host clock: the round-end time limit (taken together: the earliest of the next)
  roundEndDeadlines?: Array<number | null>;   // a round end taken together (#61): each seat's own limit, by seat; null = none running
  chat: ChatEntry[];            // the last 100 chat messages (section 4.9); never part of the game
  cardPlays?: CardPlay[];       // the last 20 Leverage cards played and how each was used (below); absent = none recorded
}
```

Everything is plain JSON with the random seeds inside, so any browser holding a copy can continue the game. That is what makes host hand-over and resume possible.

**Leverage cards played** (`src/session/cardPlays.ts`, app 0.1.11, the owner's request: "allow players to click on the discard pile to see the card that was played and also the game should show how it was used"). The engine's discard pile is only a list of card kinds, so the host keeps a record beside it: for every accepted move that puts a card on the discard pile (`PLAY_CARD`, and buying a card that is played as soon as it is drawn) one `CardPlay` `{ seq, seat, card, how }`, where `how` says in short sentences of the rulebook's words what the card was used on and what came of it, worked out from the move and the states before and after it ("Removed the blank tile 2 spaces to the left of the first Mine from the board. The belt on it went back to the bank (Bea's)."). Moves that carry a card out later are added to its entry as they happen: the claims and upgrades paid by Production Increase, the pieces of Overstock Supplies. The newest 20 are kept, `how` at most 300 characters. Only public information goes in: a card bought into a hand is never named, and nothing is said about a stack beyond the piece taken from it. The log line of the move uses the same words ("Bea played Sink Hole: removed …"). On the table a tap on the discard pile, or **Leverage cards played** in the Rules tab, shows the last card played large, who played it and how, with the earlier plays below it; when another player plays a card, everyone else gets a short notice on the table. A room read from a save or another host keeps the well-formed entries and drops the rest.

**Information cards** (`src/play/about.ts` for the facts and words, `src/ui/game/aboutCard.ts` for the card; app 0.1.11, the owner's item 14: "allow the player to click on parts of the board to get more information … even if it's not their turn … and a link to the area in the game guide"). Nothing of it is in the room: a card is built on the device from the game state and the engine's config. A tap on a part that offers no move right now (not lit; any tap off turn, for a visitor, at game over) opens a card about it: every building type of the engine, blank tiles, Mines and each of their two meeple points, belts, teleporters, the stacks, and the Leverage deck (the discard pile keeps its own panel). The card says "Right now" (the reason the tap did nothing, which the short notice used to say, comes first; then owner and Control Modules, what is in the buffers, teleporters, meeples), "How it works" in two to four sentences with numbers from the config, a small example picture for buildings and Mines (a chain drawn with the game's icons, worked out from the recipes), and "Game guide: …", which opens the guide at that heading (one table of links, tested against the guide). A lit part does what it did; its menu ends with **About the …**. The card never sends a move or changes a choice; an operate-or-skip decision and the Control Module chooser come first. **Don't show these again** turns tapped cards off for that game on that page only (in memory, never stored); the game menu's **Information cards** turns them back on.

### 4.2 Moves

1. A player's browser sends an **intent**: `{ t: 'act', id, action }`. For a dice roll the intent carries no dice.
2. The host checks the sender owns that seat, fills in the dice from `diceRng` if it is a roll, and calls `applyAction`.
3. If the engine accepts it, the host adds one to `seq`, records the id in `recent`, saves, and sends the new room to everyone. If not, it replies `{ t: 'nope', id, error }` to the sender only.

After every accepted move the host sends the **whole room** (cut into parts, since PeerJS refuses messages near 16 KB). Turn-based states are small and moves are rare, so there is no stream, no checksum, and no replay to keep in step.

**A move sent just as the host drops.** The client keeps its last unanswered intent. After it reconnects (to the old host or a new one) it looks for the intent's id in `room.recent`. If the id is there, the move was applied; if not, the client sends it again. The host validates every move anyway, so a duplicate can only be refused, never applied twice.

**Decisions that are not the active player's.** When a roll activates another player's factory, that owner must choose operate or skip. These arrive in any order, so the host does not demand a strict sequence number; the engine's own legality check is the gate.

**Timers** stay outside the engine, on the host's clock, as today: 16 seconds to answer an operate-or-skip prompt off-turn, for every kind of building (defaults to operate when affordable); on a round-end turn, 40 seconds to start with; a move never takes time away, and leaves at least 20 seconds (`ROUND_END_FOLLOW_UP_MS`, never longer than the setting). Both are host-adjustable, in the lobby and, for a saved game, in its lobby before it continues. Broadcasts carry "time remaining" so clients count down without clock differences. In a round end taken together (#61, below) every person has a limit of their own (`room.roundEndDeadlines`, by seat): the full time from the start of the round end, at least the follow-up length after each of their own moves; none for a bot or autopilot seat, a player who has finished, or one whose claim waits for an earlier player (they get the full time again when it no longer waits); on expiry only that seat's round-end steps end. The host's Done on expiry is the plain one: the player takes the free Leverage card, never the Ore they could have taken instead (`RULES_CHANGES.md` #68); the countdown says so when the choice is theirs. `roundEndDeadline` then shows the earliest running one. A save keeps none of them: a resumed game, or a new host, starts them again.

**The round end taken together** (owner's request 2026-11-29; `RULES_CHANGES.md` #61; config `ROUND_END_PROCEDURE.together`, on). All players take their round-end steps at the same time, with exactly the results of one-at-a-time play. Engine (part 1, done): the room's game holds `roundEnd = { done, base }` during a round end (`done`: the players who have finished; `base`: each player's three Bonus Tesseract measures at its start); `activePlayerIndex` is the **pointer**, the first player in `turnOrder` who has not finished, so everything that reads "the active player" reads the pointer. Round-end moves carry an optional `by` (the player making it; absent = the pointer player); `legalActions(state, p)` gives every unfinished player their own moves, each with `by: p`. A free claim waits while an earlier unfinished player may still claim; breaking down a Tesseract waits for the pointer. Each move touches only the actor's own buildings (the Mine fill after a run, the flow after Done). **Ordered settling:** the bonus measures of the players after the pointer count as `base` until the pointer reaches them; after every move the pointer advances one player at a time over finished players (their own flow, the next player, bonuses again, a 4-Tesseract check), so the bonus holders and the winner are those of one-at-a-time play; the last finish settles the whole board and ends the round as before. `roundEndStatus(state)` (engine index) tells the interface and the host who has finished, whose claim waits for whom, who may not break down a Tesseract yet, and whose upgrades do not count yet. Host (part 2a, done): a round-end move is taken from any seat whose player has it listed; the host fills in `by` from the seat (a move naming anyone else: `NOT_YOUR_MOVE`); one time limit per person (above); bot-played seats act whenever they have moves, the earliest in round-end order first; the log line and events name the mover; the record travels everywhere the game does (device saves, save files, links of layout revision 3, the room every client holds, a new host) and is checked on load (a bad one is dropped). A re-sent move (after a reconnect) is judged again when only round-end moves were made since it was sent; one already applied is recognised by its id. After a host change, a lost round-end move is looked for anywhere after its place and made again by its own device. `src/session/roundEndSeats.ts` (`roundEndSeats`, `seatMayAct`, `seatsMayAct`) gives the same by seat. Interface and guide: part 2b.
### 4.3 Hidden information

Default: every client receives the full state, and the interface simply does not show other players' hands or the deck order. This keeps hand-over trivial (any client can become host) and matches the current LAN server. The cost is that a player who opens the browser developer tools can see hidden cards. For a playtest tool among friends this is the right trade. See open decision D1.

### 4.4 Lobby and joining

- **Menu:** Host a game, Join a game, Play solo against bots, Resume (saved games on this device), Load a save (link or file). A version label built from the commit is shown, so players can tell whether they have the newest build.
- **Host:** gets a room code and a "Copy invite link" button (`?join=ABCDE`). Picks player count (2–6), fills empty seats with bots (Easy, Medium, or Hard Bot; a new bot seat is a Medium Bot) or leaves them open, sets bonuses on or off and the timers.
- **Join:** enter name and code. Messages go `hello {name, token}` → `welcome {seat, room}`.
- **Seats and colours:** each player picks a seat colour: the colours of the printed set (blue, red, orange, green), and purple and teal for games of 5 and 6 players (`RULES_CHANGES.md` #64; all six are offered in every room, and are defined once, in `src/session/playerColors.ts`).
- **Ready:** each human marks ready; the game starts when every connected human is ready. Changing a setting clears the ready flags.
- **Identity:** a name plus a random token kept in the browser's storage. The token gets a player's seat back automatically after a reload. A matching name can claim a seat that is currently away, which covers switching devices. The token closes the reference game's weakness where anyone could take a seat by typing the same name while its owner is still connected.
- **Errors say which kind of failure it was:** no room with that code, matchmaking service unreachable, or "found the room but could not connect" (usually a router or firewall problem).
- **Full room:** a fifth joiner is told the game is full. Spectators are a later option.

### 4.5 When someone leaves

**A client leaves.** The host marks the seat away and tells everyone.

- If the away player owes an off-turn operate-or-skip decision, the normal operate timer (16 seconds by default) applies.
- If it is their turn, the game waits for a grace period (default 90 seconds, host-adjustable) with a visible banner. After that a bot (the Medium Bot, unless the host chose another level in the player's seat details) plays the seat until the player returns. The host can also skip the wait with **Remove player** beside the countdown, or keep waiting. See open decision D2.
- A returning player takes the seat back at the next move boundary.
- In a round end taken together (#61) a seat a bot plays (a bot seat, or an away player's seat once the bot stands in) makes its round-end moves as soon as it has some, alongside the people; an away player whose seat waits keeps their own round-end time limit.

**A connected player who has stopped touching the game** is not away and the rules above do not apply. Their own device gives a **turn reminder** (`src/ui/reminder`): when an online game (never a solo game, the lobby, a replay, or game over) has waited 45 seconds for this device's player (their turn, or an off-turn decision they owe; not a visitor, not on autoplay) and there was no tap, click, drag, zoom, or key press, the screen's edges glow twice in their colour, a soft chime plays (if Sound is on), the phone vibrates (if Vibration is on), "It's your turn" is announced, and the tab title reads "Your turn · …"; it repeats every 45 seconds until they do something or the game stops waiting for them. It is purely local: nothing is sent, nothing goes into the room or saves, and no one else sees it. A **Turn reminder** switch (on by default, per device, in `fs.feel`) is in both views' game menus.

**The host removes a player.** At any time during a game (also while a resumed game is on hold) the host can press **Remove player** for any other player: beside an away player's countdown, or in a player's details for one still connected. The seat then looks exactly like an away seat whose grace period has run out (a bot plays it at once, whatever the away rule), and a connected player's device is closed with a "removed" message and does not reconnect by itself. It is not a ban: the player may join again with the room code, from the same device or under the same name, and gets the seat back like any returning player. In the lobby, removing a player opens their seat instead. Nothing about it is stored in the room or in saves.

**The host leaves.** Every client sees its connection close and applies the same rule to the same seat list: the successor is the first connected human seat that is not the old host. No vote is needed. The successor turns its copy of the room into a host session and registers the same room code again, retrying every 2 seconds for up to a minute because the matchmaking service frees the old id slowly. The others wait briefly and then rejoin the same code, getting their seats back by token. This is easier than in the reference game because every client already holds the exact state after the last move.

### 4.6 Saving a game and resuming it later, on any device

A game with several people can run for hours, so stopping and continuing another day, possibly from a different device, is a requirement and not an extra. Because the whole room is one plain JSON object with its random seeds inside, a save is simply a copy of that object. There are three ways to carry it, from least to most effort for the players:

1. **Automatic, on every player's device.** The host saves after every accepted move, and every client also stores the latest room it received. Anyone who was in the game can open the menu later and see it listed ("Room KQMTV · round 12 · Brandon, Alex, Sam · saved Tuesday") and press Resume to host it. The usual case — the same people continuing next week — needs no link and no file. These saves, and the move journals of the five newest games, are kept in the browser's localStorage (about 5 million characters per site). Since app 0.1.6 they are stored packed by a small synchronous compressor of our own (`src/session/textPack.ts`: LZW, 15 bits to a character, headed by the text's length and a 32-bit checksum; a finished 4-player save 27,900 → 4,700 characters, its journal 39,200 → 4,300), written only after the packed form has been checked to unpack to exactly the same text, and otherwise plain as before. Entries written plain by earlier versions still read, and saves become packed when the game next writes them; a packed entry that does not unpack to text of the stated length and checksum is treated as an unreadable save. Journals moved to a new key, `fs.journal2.<code>`, because version 0.1.05, still open in another tab, removes `fs.journal.` journals whose save it cannot read; old-key journals are still read, and a room's journal is moved to the new key before its save is first written packed.
2. **Save link.** "Copy save link" packs the room into the part of the address after `#` (`…/#save=v2.<text>`). Opening the link on any device offers to resume that game. The part after `#` is never sent to GitHub or any other server; it stays in the browser. A link carries no log, no journal, and no record of Leverage cards played (to keep it short); device saves and save files keep all three. A game continued from a link starts a new record, and the card then on top of the discard pile says that how it was used is not recorded.
3. **Save file.** "Download save" writes a small `.fsgame` file, and on Android "Share" hands it to the share sheet (Drive, email, messages). "Load a save" on the menu reads it back. This is the fallback that always works. Since app 0.1.6 the file is compressed: plain text `fsgame.2.` followed by the save's JSON (room, log, and the journal of every move) deflated and written as URL-safe text, about a quarter to an eighth of the plain JSON (a finished 4-player game 54 KB → 6.5 KB). Being text, it downloads, shares, and opens exactly as before, and when downloading is not available the same text can be copied by hand or pasted into "Load a save". Files of plain JSON (all files up to 0.1.05) still open; the reader tells the two apart by the text, not the file name. Replays and rules-problem reports stay plain JSON, to be readable in a text editor.

**How a link is packed.** The first links (`v1.`) held the save as JSON text, compressed with the browser's built-in deflate. That reached 5,500 to 7,100 characters for a heavy but legal 4-player game (30 to 60 belts per player), over the 6,000-character limit. Links are now written in a compact form (`v2.`, `src/session/linkCodec.ts`): the save field by field as packed bits. Pieces are numbered (setup names each piece by its stack and a running number, so the number gives the id and the type), a belt is its owner, piece, and two points (17 bits), coordinates use only the bits the board's width needs, and cards, phases, and colours are small numbers. A length and a checksum let the game tell a cut-off link from a damaged one. The first field of the packed bits is a layout revision: any change to the order or width of the fields raises it, so an older build refuses a newer link as "made by a newer version" instead of misreading it (a link stored as text in `linkCodec.test.ts` pins the current layout). A save is written this way only when it reads back as exactly the same save; anything the compact form cannot hold is written as a `v1.` link, and `v1.` links still open. Layout revision 3 (#61) adds the record of a round end taken together (who has finished, in order, and each player's three base measures); links of revisions 1 and 2 still read (without it, which is right for a game saved one at a time). The per-seat round-end deadlines are not in a link: a save never keeps them. Layout revision 4 (app 0.2.0, games of up to 6 players, #64) writes a player id and a seat colour in 3 bits instead of 2; links of revisions 1 to 3 were made by app 0.1.14 or older, whose saves no longer load (`SAVES_BROKEN_THROUGH`), and are refused with the old-saves sentence.

**Measured sizes** (characters after `#save=`; the page address adds about 50):

| Game | Old `v1.` link | `v2.` link |
|---|---|---|
| 4 players, new game | 2,515 | 523 |
| 4 players, round 6 (Smart Bots) | 2,861 | 650 |
| 2 / 3 players, round 6 (Smart Bots) | 2,338 / 2,603 | 438 / 533 |
| 4 players, late game, 30 / 40 / 60 belts per player, all Teleporters, cards, full buffers | 5,523 / 6,077 / 7,134 | 1,267 / 1,381 / 1,607 |
| 4 players, the heaviest game the rules allow (upper bound, see below) | 11,761 | 2,789 (3,447) |

The upper bound (`src/session/__tests__/heavyLink.test.ts`) has all 105 pieces of a 4-player game on the board in the widest layout (the stacks of `RULES_CHANGES.md` #67), a belt on every belt point (475 belts: the bank's belts are unlimited, so the board's points are the limit), all 16 Teleporters, all 62 Leverage cards in hand, every building claimed three times and waiting for a decision, every buffer full, 20-character names in 3-byte characters, and the largest counters; several of these go beyond what legal play can reach. Its link is 2,969 characters, or 3,695 if every belt is listed one by one as laid this turn (legal play only ever needs a count there), so every 4-player link stays well under 6,000. The same bound for 6 players (123 pieces, 575 belts, 24 Teleporters) is 3,621 characters, or 4,591 with every belt listed; a finished 6-player game of Hard Bots takes about 1,300. Browsers, email, WhatsApp, and most messengers handle that easily. Two limits to design around: Discord's 2,000-character message limit (only a board carrying several hundred belts could pass it now), and SMS, which may split a long link. The interface therefore offers the link first and the file beside it, and says which to use if a link gets cut off.

The save is a snapshot of the state, not a list of moves. A list of moves grows with the game (up to about 15,000 characters in the measured games) and stops working if a rule changes between saving and resuming; a snapshot does neither. The move list is still kept for the replay tool (milestone N11).

**Resuming** opens a lobby showing the saved seats. The game stays paused until each human seat is taken again: players join with the new room code and get their seat back by name, and the host can assign a joiner to a seat, hand an empty seat to a bot, or start anyway. Timers restart from full.

**Details that keep saves safe to use:**

- Every save carries a format version and the rules-config values it was played with. Loading a save from an older build runs a migration step; loading one made with different rule settings shows a warning before resuming.
- A save is validated before use (shape, piece counts, seat count), so a truncated link gives a clear "this save link is incomplete" message instead of a broken game.
- A save holds the full state, including every hand (see D1), and nothing stops two groups from resuming the same save separately. Both are acceptable for a playtest tool.
- Any player can copy a save link at any time, not only the host, because every client holds the full state.

### 4.7 Connecting browsers

- PeerJS's free public service introduces the browsers; the host registers as `factory-spaghetti-v1-<CODE>`. After the introduction, traffic goes directly between browsers.
- Public STUN servers (Google, Cloudflare) handle most home connections.
- A TURN relay passes traffic when a direct link fails. **This matters more for this game than for the reference game**, whose notes record that a phone on the same wifi as the host could not join. In-person game nights, with everyone on one wifi, are a main use here. The plan keeps a slot for a relay of our own and treats choosing one as required before in-person play is relied on. The slot was filled on 2026-11-29 (decision D5).
- A second transport links tabs of one browser (BroadcastChannel), and a third links two sessions in memory. Both hand the session the same connection object as PeerJS, so multiplayer can be tested without the internet and inside Vitest.
- A network check page reports which servers can be reached from a given device.

### 4.8 Install and offline

- Manifest with name, icons (192, 512, maskable), `display: standalone`, relative start URL.
- Service worker: cache the hashed build files, fetch the page itself from the network first. Reloading online always gets the newest version; solo play against bots works offline.
- When a newer version is available, a small "Update ready — reload" notice appears.
- The screen is kept awake during a game (Wake Lock) where the browser allows it.

### 4.9 Chat

Built for app 0.1.10 (decided by the owner on 2026-11-29). Everyone in a room can send short text messages that everyone in the room sees: in the lobby (also the lobby of a resumed game), during the game, while a resumed game waits for the host, and at game over. No private messages, reactions, emoji picker, or quick phrases.

- **In the room.** The host keeps the last 100 messages in `room.chat` (40 before 0.1.11; older saves with 40 load unchanged) (`ChatEntry`: id 1, 2, 3 … within the room, the sender's seat or none for a visitor, the sender's name, the text, the host's clock). Chat is not a move: a message never changes `seq`, the game, the log, the dice, or the move journal, and a chat-only broadcast replays no animation.
- **Protocol.** One new client message, `{ t: 'chat', text }` (at most 1,000 characters before cleaning; protocol version 3, so builds of different versions are kept apart at `hello` and told to reload). No new host message: the host adds the entry and sends the room as usual.
- **Who sent it** comes from the connection, never from the message: a seated player's seat and name, or a waiting visitor's shown name (visitors may chat). Bots never chat. A message before `hello` is refused.
- **Cleaning** (`src/session/chat.ts`): control characters and line breaks become spaces; direction embeddings, overrides, and isolates, the zero-width space, the word joiner, and the byte-order mark are removed (the zero-width non-joiner and joiner, needed in Persian and in emoji sequences, and the direction marks stay); runs of spaces become one; trimmed; cut to 200 characters (by character, never splitting one). No visible character left: ignored without an answer. Sender names in chat entries lose direction controls too.
- **Rate limit:** at most 5 messages in any 10 seconds per connection. The host refuses more with `CHAT_TOO_FAST`; the client applies the same limit first, over a slightly longer window (10.5 seconds, so the host's refusal stays rare), and says "You are sending messages too quickly." while keeping the draft. If the host still refuses a message, the chat says so ("Your message was not sent." for other reasons) and puts the text back in an empty input.
- **Saves.** Device saves and save files keep the whole chat (up to 100; at most about 103 KB of JSON for 100 messages of 200 characters outside the basic plane, against 8 MB for a room message and 2 MB for a save). A save link carries only the newest messages: at most 10, whose texts total at most 600 characters (`LINK_CHAT_MAX`, `LINK_CHAT_CHARS` in `save.ts`); the compact link form carries them since layout revision 2, and revision 1 links still open, with no chat. Saves from before chat load with an empty chat, so no save stopped loading. The heaviest 4-player link (3,449 characters) grows to 4,981 with a full chat of 200-character messages of text that compresses badly, still under 6,000.
- **Solo games** (bots only, on one device) have no chat; their saves carry an empty chat.
- **Interface** (`src/ui/chat/`): one chat button, one panel, and one feed of recent lines, made once in their own layer and updated in place, so a redraw of the screen never loses the typed draft, the focus, or a phone's keyboard. The button moves into a place each screen keeps for it: the lobby's top bar beside Leave, the end of the phone table's row of player chips, left of the desktop table's camera buttons, the text view's top bar beside the game menu. It shows the unread count (9+ above 9). **Mute** in the panel, remembered per device, turns off the recent lines and the count. The first room seen counts as read, so a resumed game never shows old messages as unread. Names in the player's colour, plain text only, links not made clickable.
- **Recent lines on the main screen** (0.1.11, the owner's request: "show recent chats on the main screen without having people click on the chat window"; replaces the 4-second toast). While the panel is closed, each message from someone else that arrives on this device shows as a see-through line "Name: text" (name in the player's colour, light text on a soft dark backing, at most two rows then "…") for 30 seconds from its arrival, then fades out. At most 3 lines on a phone and 5 on a larger screen, newest at the bottom; a new line over the limit sends the oldest away early. Arrival on this device counts, never the host's time stamp: messages already in the first room this device sees (joining, reloading, resuming) are history and never appear. Opening the panel empties the lines (they are read) and none appear while it is open, so a player's own messages never do; muted, none appear. The lines take no tap, click, wheel, or drag (a tap goes through to the table) and are not a button; the Chat button opens the panel. They are a polite live region (a new line is read out once, a line that leaves is not). Placement measures the screen and covers no other interface: on a phone held upright at the left edge under the top row and whatever is stacked under it; on a phone held sideways and on a desktop at the lower left above the bottom panels; in the lobby and the text view at the bottom left, above the global notice and the lobby's sticky buttons. When a panel or dialog leaves no room, the lines stay unseen until there is room again. The rules are a pure model (`src/session/chatFeed.ts`) and a pure placement function (`src/ui/chat/feedPlace.ts`), both tested in Vitest; the dock uses one timer, for the next line due to leave.

## 5. Look and feel

### 5.1 The rule: if it is a piece on the real table, it is a piece on this table

Every physical component is a 3D object, either on the board or in front of a player. Nothing exists only as a number in a panel. Counts are shown as small badges beside the pieces for legibility, not instead of them.

| Physical component | On screen |
|---|---|
| Hex board tiles (blank, factories, power plants) | 3D tiles from the print models, with the same holes at the edges where belts clip in |
| Mines (double-hex) | 3D double tile; mines 2 and 3 lie on top of stacks 2 and 3 until they enter play, as on the table |
| Three face-down stacks | Three stacks beside the board; locked stacks are visibly covered by their mine |
| Belts | Chain-link belts in the owner's colour, bending between two holes of one tile |
| Control Modules (1–18) | Numbered square tiles in the owner's colour; unused ones sit in a 3×6 tray, used ones sit on buildings and leave an empty slot in the tray |
| Meeple | 3D meeple in the owner's colour, standing on a building or a mine slot |
| Ore, Plate, Sphere, Tesseract | 3D pieces in the print shapes (triangle, parallelogram, disc, cube) on buffers and in the player's area |
| Power Tokens | Round lightning-bolt tokens |
| Teleporters | The designer's teleporter piece in the owner's colour, standing on the stub of the input it is on (each input of a Sphere or Tesseract Factory has its own, RULES_CHANGES.md #55) or of the output, near the tile edge, its portal facing the building; the portal glows with a slowly swirling rainbow (see D4) |
| Leverage cards | A deck and discard pile on the table; your hand fanned at the bottom of the screen |
| Bonus Tesseract cards | Face-up cards in front of the holder |
| Dice | One die per mine, rolled on the table |
| Starting-player piece | Sits in front of the starting player |

The table surface is dark wood, like the desk in the designer's photos.

### 5.2 Screen layout

**Desktop and landscape tablet**

- Centre: the table in isometric view.
- Top edge: one compact "seat plate" per opponent — colour, name, connection state, Tesseract progress (one pip per Tesseract to win: 4, or 3 with 5 or 6 players), and a count beside an icon of each component. Click one to see that player's full tray.
- Bottom edge: your area — module tray, meeple, power tokens, belts, teleporters, materials, and your hand of cards.
- Above your area: the **turn bar**. It shows the rulebook's steps as a row: ① Place a piece → ② Roll → ③ Actions → ④ Place meeple, plus the round-end step when it applies. The current step is highlighted and worded as an instruction ("Place a board piece next to the board").
- Bottom right: one **primary button** whose label is always the next thing to do ("Roll 2 dice", "Done with actions", "End turn").
- Right edge, collapsible: game log, rules reference, bonus cheat sheet, card list.

**Phone, portrait**

- Top 60%: the table. Opponents shrink to coloured chips along the top edge.
- Bottom: a sheet. Collapsed, it shows the turn bar, the primary button, and a one-line strip of your materials and power. Dragged up, it shows the module tray, your hand, and tabs for log and reference.
- Every touch target is at least 44 px. The primary button sits in the thumb zone.

**Camera:** drag to pan, pinch or wheel to zoom, two buttons turn the table in 30° steps, one each way (twelve views, among them every seat's own side, so a player seated at the side can reach the straight-on view), another re-centres. A "top-down" toggle gives a flat view for precise belt work.

### 5.3 How a move is made

One pattern for every move: **pick up → see where it can go → put down → confirm.**

1. When it is your step, everything you may legally touch glows softly in your colour. Everything else does not react.
2. Touch a piece (a tile on a stack, a belt in your area, a module in your tray, a card in your hand). The places it can legally go light up on the board. These come straight from `legalActions`, so the interface can never offer an illegal move.
3. Touch a target. A translucent preview appears with ✓ confirm, ✕ cancel, and ⟳ rotate where rotation applies.
4. Confirm. The piece animates into place.

The other players see each preview live, in the player's colour (a piece over its space, the meeple on its spot, and belts being planned: the start point chosen, the route under the mouse, and the planned route waiting for Place, see-through). A preview is never game state; when the move is made the real piece or belt takes its place. Laying a belt with a mouse or pen, hovering a lit end point after choosing the start shows the route a tap there would plan, lighter than a planned route; a phone shows the same route after the tap.

Touching a building you own opens a small menu on the building listing only what is possible right now, each with its cost: Claim or Upgrade (opens the module tray with only legal modules lit), Load input (only materials that keep a valid recipe), Collect output, Place teleporter (input or output), Operate.

Every engine action has exactly one gesture:

| Engine action | Gesture |
|---|---|
| `SETUP_CLAIM` | Touch a lit Plate Factory, then Power Plant; your "3" then "2" module flies from the tray |
| `PLACE_PIECE` | Touch an available stack → the top tile flips face-up in your hand → touch a lit cell → rotate → confirm |
| `ROLL_DICE` | Primary button "Roll N dice" (or touch the dice) |
| `OPERATE_BUILDING` / `SKIP_FACTORY_ROLL` | A prompt attached to the activated factory: "Operate: −1 power, ore → plate" or "Skip", with a countdown ring off-turn |
| `PLACE_BELT` | Touch a belt in your area → touch a lit hole → touch a second lit hole on the same tile. A route helper can lay a multi-tile chain from A to B using the existing router |
| `REMOVE_BELT`, `UNDO_BELTS` | Touch one of your belts → Remove; "Undo belts" button until the turn ends |
| `BUY_BELT`, `BUY_CARD`, `BUY_MINE`, `EXCHANGE_MATERIALS` | The bank area: touch the item; the price and what you will pay with are shown before confirming |
| `PLACE_MINE` | The mine lifts off its stack → touch a lit pair of cells → rotate → confirm |
| `PLACE_TELEPORTER` | Building menu → Teleporter → an input (each input of a Sphere or Tesseract Factory is its own lit target) or the output, with the current global price |
| `CLAIM_BUILDING`, `UPGRADE_BUILDING` | Building menu → tray opens → touch a lit module; cost shown in upgrade units |
| `LOAD_BUILDING_INPUT`, `COLLECT_OUTPUT` | Building menu, or drag a material from your area onto the input buffer |
| `PLAY_CARD` | Touch a card in your hand → it enlarges with its text → Play → follow the lit targets for that card |
| `PLACE_OVERSTOCK_PIECE` | Same as placing a piece, three times |
| `PLACE_MEEPLE` | Touch your meeple → touch a lit building or mine slot |
| `END_ACTIONS`, `END_TURN` | Primary button |

Feedback that makes the game readable:

- **Dice** tumble on the table. Buildings whose module matches the total flash, and the matching modules pulse.
- **Material moves visibly**: ore slides from the mine along belts into input buffers, products drop into output buffers, teleported material flies to its owner's area.
- **Why not?** Touching something that is not lit shows a one-line reason where the engine provides one ("Needs 2 power, you have 1").
- **Speed:** normal, fast, or no animation; bots can be instant.
- Haptic tick on confirm on phones that support it.

### 5.4 What the printed game looks like (the reference for every visual)

**The authoritative source is `G:\My Drive\Factory Speghetti\Factory Speghetti AMS.3mf`**, the designer's current multi-colour print file. Renders of the current tiles and mines are in `docs/reference/`. The photos of earlier prints (`Factory Spaghetti\2025*.jpg`) and many of the other `.3mf` files are out of date: they show gold buffer stubs, purple icons, and the old starting mine. Sizes are from the print files.

| Piece | Current look | Size |
|---|---|---|
| Board tile | Light grey-white hexagon, 3 mm thick, with 12 half-round holes: two near each edge. The holes are the belt connection points. | 68.8 mm across flats |
| Blank tile | Plain, holes only | |
| Factory tile | A black square outline in the centre where the Control Module sits. **Black** belt stubs with arrow barbs run to the tile edges: inputs on one side pointing in (one for a Plate Factory, two for a Sphere Factory, three for a Tesseract Factory) and one output on the other side pointing out. **Light-green** icons show the materials: triangle = ore, parallelogram = plate, circle = sphere, four-point star = tesseract; the inputs are drawn as one combined shape. **Yellow lightning bolts** inside the square show the power cost (1, 2, or 3). | |
| Power Plant tile | Six black-outlined rectangles (solar panels), one black input stub, and a yellow bolt with a black "+" | |
| Mine 1 (starting mine) | Double hexagon. The first half has a black disc with tapered black rays running to the edges and fine engraved rings. The second half carries two black curved belt tracks running from the rays out to the far edges, a light-green double-triangle "+" (meeple slot: take ore) and a blue double-square "+" (meeple slot: Control Module upgrade). | 137.7 mm long |
| Mines 2 and 3 | Same rayed first half. The second half is plain apart from the two meeple slots: mine 2 has a green parallelogram "+" (plate) and a blue triple-square "+"; mine 3 has a green circle "+" (sphere) and a blue quadruple-square "+". | |
| Control Module | Matte square tile in the player's colour with a black numeral; 6 and 9 carry a bar. Eighteen sit in a black 3×6 tray; taking one out leaves an empty pocket. | ~15 mm |
| Belt | A flexible chain of arrow-shaped links in the player's colour, with an arrowhead at each end | 74 × 6.7 mm |
| Meeple | Flat silhouette in the player's colour | 19 mm |
| Ore | Light-green rounded triangle | 12 mm |
| Plate | Green parallelogram | 16 mm |
| Sphere | Lime-green disc with a bevelled edge | 14 mm |
| Tesseract | Yellow-green open cross made of intersecting square frames | 10 mm |
| Power Token | Yellow disc with an inlaid black lightning bolt | 22 mm |
| Starting-player piece | Tall yellow-green piece in the tesseract's shape | 46 mm |
| Teleporter | A small arched block in the player's colour, like a tunnel, with a round swirl-shaped portal on one end and a shallow foot under it. It has its own print file, `Teleporter.3mf`, in one colour. On the table it is drawn at three quarters of its printed size, standing on the stub of the input (or output) it is on, near the tile edge where the stand-in ring used to be, lying along the stub's printed black line (the slanted stubs of the Sphere and Tesseract Factories included) with the portal facing the building (owner's decisions, 2026-11-27); that stub's material lies beside it, and each input of a Sphere or Tesseract Factory has its own spot (RULES_CHANGES.md #55). Unlike the print, the portal is drawn as a glowing, slowly swirling rainbow disc (unlit, so it glows in shadow too; still with reduced motion); the body stays plainly the owner's colour. | 15 × 10.4 × 11.9 mm |

The material pieces are the same greens as the symbols on the tiles, so a symbol and the piece it stands for match by sight.

Player colours in the printed set: **blue, red, orange, green**. Games of 5 and 6 players add **purple** (#8a4fd0) and **teal** (#12a8b8).

No model exists yet for the leverage cards. The mock-ups use placeholders for these.

Milestone N4 converts these pieces from the AMS file into `public/models/`, with a gallery image in `docs/models/`.

The grey lunar-crater artwork in the rulebook diagrams does not appear on the printed tiles. The other looks of the board: decision D3 and `src/themes`.

### 5.5 Asset pipeline

- **Models.** A script (`tools/convert-3mf`) reads the `.3mf` print files, simplifies each mesh, and writes compact `.glb` files into `public/models`. The print files have 2,000–8,000 triangles per tile; engraved detail that is too fine for a phone is moved into a texture.
- **Colour.** `Factory Speghetti AMS.3mf` holds each colour as a separate part together with the filament colours, so models and colours both come from that one file. The single-piece print files carry no colour and are used only for pieces the AMS file lacks. Colour values are collected in one theme file.
- **Tile faces.** Regolith Colony by default (the plain printed look for a game that names none); the host can choose another look for the table (decision D3).
- **Control Modules** are drawn as a rounded tile with a number texture rather than the 70,000-triangle engraved set. No belt ever covers one (`src/table/modulePlace.ts`): when a belt would, a building's modules move together to the nearest clear place on their tile, or lie on top of the belts when there is none.
- **Budget for a mid-range Android phone:** under 150 draw calls (instanced meshes per piece type), under 300,000 triangles on screen, pixel ratio capped at 2, and the scene redraws only while something moves or is touched, to save battery.

## 6. Milestones

Each milestone ends runnable and tested, as in the original build order.

| # | Milestone | Done when |
|---|---|---|
| N0 | **Restructure and deploy pipeline.** New folder layout on `main`, retire the 2D client and LAN server there, relative base path, version label, Pages workflow, install shell. | A placeholder page is live on GitHub Pages and installable; all engine, bot, and simulator tests still pass in CI. |
| N1 | **Session layer, no network.** Room object, host session, client session, protocol, host-rolled seeded dice, seat checks, timers, bot seats, and the save format (pack, unpack, validate, version). | Vitest plays full bot games through a host and clients over the in-memory transport; tests cover refused moves, the re-send rule, both timeouts, and saving a game mid-way then resuming it to the same end result. A test fails if a 4-player save link exceeds 6,000 characters. |
| N2 | **Transports.** In-memory, same-browser tabs, PeerJS; message splitting; room codes; the three join errors; relay slot; network check page. | Two tabs play a game; two devices on different networks play a game. |
| N3 | **Menu and lobby.** Host, join, solo, invite link, seats, colours, bots, ready flags, settings; resume from this device, from a save link, and from a save file; the resume lobby. Uses a plain text view of the game so it can be tested before the 3D table exists. | A full online game can be started, left, rejoined, and handed over to a new host using only the lobby and the text view; a game saved on a computer is resumed on a phone from a pasted link. |
| N4 | **Asset pipeline and piece gallery.** Convert the print files, build the theme, and show every piece on a gallery page. | The gallery page shows each piece type in each player colour and is approved against the photos. |
| N5 | **The table, read-only.** Render any game state in 3D with camera controls. | Bot-versus-bot games can be watched on a phone at a steady frame rate within the budget. |
| N6 | **Making moves.** Picking, lit legal targets, one gesture per engine action, previews (shared with the other players, belt plans included), confirm and undo, prompts, timers. | A human can play a complete game against bots making every kind of move, and a scripted test confirms every action type is reachable from the interface. |
| N7 | **Player area and information.** Tray, hand, opponents, log, rules reference, bonus cheat sheet, game-over screen. | A new player can tell what they own, what others own, and whose turn it is without opening the log. |
| N8 | **Animation and feel.** Dice, material flow, placement, sound, haptics, speed settings. | Each roll's consequences can be followed by eye. |
| N9 | **Phone and install hardening.** Portrait sheet, install prompt, offline solo, wake lock, performance pass on a real Android phone. | Installed from Chrome on Android, a full solo game is comfortable one-handed. |
| N10 | **Online hardening.** Away policy and bot stand-in, hand-over tested with three browsers, relay decision implemented. | A 4-player game survives the host closing their tab mid-turn, and same-wifi players can join. |
| N11 | **Playtest tools.** Export and load a replay `(seed, moves)`, "report a rules problem" snapshot, config variants selectable in the lobby. | A disputed game can be replayed move by move from a pasted file. |

Order notes: N1–N3 (online) and N4–N5 (3D) do not depend on each other and can be built in parallel. N6 needs both.

## 7. Open decisions

Each has a default the work will follow unless changed.

| # | Decision | Default | Alternative |
|---|---|---|---|
| D1 | Hidden cards: send the full state to every player? | Yes. Simple, and any client can take over as host. A player using developer tools could peek. | Send each player a redacted copy; hand-over then needs an escrow scheme and is noticeably more work. |
| D2 | A disconnected player's turn | Wait 90 seconds, then a bot plays until they return. Host can override either way. | Always pause until they return; or skip their turn. |
| D3 | Tile faces | **Decided 2026-12-25:** the host chooses the look of the board for everyone (`RoomSettings.theme`, `src/themes`): the digital 3D looks Regolith Colony (default for new games, app 0.2.5) and Frost Moon, the chit-board look Orbital Survey, and 3D-printed (the look of saves that name none). The other designs are kept in `dev/designs`, among them Mainboard, a second chit-board look that left the game (app 0.2.5): it did not fit the names of the board pieces or anything in the rules. What names it shows Orbital Survey. | — |
| D4 | Teleporter piece | Closed: the designer provided `Teleporter.3mf` (2026-11-27). The table draws that model in the owner's colour beside the buffer, in place of the stand-in ring used until then. | — |
| D5 | TURN relay for same-wifi and strict networks | Closed (2026-11-29, 0.1.09): the slot in `src/net/relay.ts` holds the free relay of ExpressTURN, tried before the free PeerJS relays. Its user name and password ship to every browser, so the provider's free allowance is the only limit; a same-wifi game on real devices is still to be tested (`docs/TESTING.md` section 3). | Keep the LAN WebSocket server from `vite-prototype` as the in-person option. |
| D6 | GitHub Pages on a private repository | Assumed available on the account's plan. | Make the repository public, or publish from a separate public repository. |
| D7 | Rules values that differ between `RULES.md` and the card-text spreadsheet | Follow `RULES.md` and the engine: mines cost 6 and 18, Investor ≥10, Factory Empire ≥6, no "draw a card" step. | The spreadsheet lists 5 and 15, Investor 14+, Factory Empire 8+, and a card-draw step each turn. |
| D8 | Rules questions in `RULES_CHANGES.md` (OQ-1 to OQ-9) | Closed: the designer answered all of them on 2026-11-24; the engine follows the answers (`RULES_CHANGES.md` #35–#43). | — |
| D9 | Spectators | Not in the first version. | Read-only joiners beyond four. |
| D11 | Chat | Closed (2026-11-29, 0.1.10; 0.1.11: 100 kept instead of 40, and recent lines on the main screen instead of a toast): everyone to everyone, in the lobby, the game, and at game over; the last 100 messages kept in the room, device saves, and save files; links carry the newest 10 (600 characters at most); 5 messages in 10 seconds per connection; visitors without a seat may chat; no chat in solo games; mute per device; messages from others show for 30 seconds as see-through lines on the screen while the chat is closed (section 4.9). | Private messages, reactions, or quick phrases; chat in the game log. |
| D10 | How a save travels between devices | Save link first (about 400–1,700 characters, never more than about 2,800), save file beside it, and automatic saves on every player's device. | Link only; or a short code backed by a small paid storage service, which would make links short but adds a server. |

## 8. Some day

Features the owner wants later. None is scheduled and none belongs to a milestone in section 6. Each entry records what was asked, what was found out, and what is still to decide, so the work can start from here.

### 8.1 Several people on one device

**Asked by the owner on 2026-11-28. Not built.** Today one device holds exactly one seat.

**The goal.** Any mix of devices and people in one room of 2 to 6 players: one host with three guests who share a single remote device; two people on the host's device and two on one remote device; all four on the host's device; or any other split. A device holds one to six seats.

**Why the game suits it.**
- The only hidden thing is the Leverage hand. Everything else (inventories, tokens, Control Modules, the board) is on public display, as on the real table.
- Leverage cards are played only in the owner's own turn, never in another player's turn and never in a round-end turn. So a hand has to be readable only while its owner holds the device for their own turn.
- Every device already receives the whole game state (section 4.3, decision D1). Sharing a device needs no new privacy or network work, only a change in what the interface shows.

**Who must touch the device, and when.** In every step of the game the player who decides is the player whose turn it is, with one exception: after a dice roll, the owner of a building the roll activated answers an operate-or-skip prompt. Setup claims and round-end turns are turns like any other.

Measured on 2026-11-28 with 200 Hard Bot games per player count (averages per game, rounded; people will play differently, so read these as sizes, not promises):

| | 2 players | 3 players | 4 players |
|---|---|---|---|
| Normal turns | 42 | 60 | 76 |
| Round-end turns | 40 | 58 | 74 |
| Operate-or-skip prompts answered in another player's turn | 2 | 6 | 10 |
| Share of normal turns with such a prompt | 5% | 9% | 13% |
| Everyone on one device: times the device changes hands, in total | 68 | 134 | 177 |
| ... of which because a turn starts | 63 | 122 | 157 |
| ... of which for a prompt and back | 5 | 11 | 20 |

Two people sharing one device in a 3- or 4-player game with the others remote: the device changes hands about 72 times a game, about 65 of them because the other person's turn starts, and 6 to 8 around prompts. One of the two has to answer a prompt in the middle of the other's turn about twice a game.

What follows from the numbers:
- Decisions outside a player's own turn are rare. They are not what makes sharing a device laborious.
- The ordinary turns are. Every player has a normal turn and a round-end turn in each of about 20 rounds, and the round-end turns are half of all hand-overs. Passing over round-end turns in which the player has nothing they can do would cut the passing most; whether that is acceptable is a rules-adjacent question for the owner. The engine now lets the round end be taken together (#61, §4.2); once the host allows it too (part 2), the round-end steps no longer wait for each other online, and on a shared device the players of that device take theirs in turn.
- A device lying on the table (a tablet, a laptop) needs no passing for prompts at all, since a prompt shows nothing private. Four people on one phone means a pass about every four moves for a whole game, which is possible but tiring.

**How it would work (proposal, to be confirmed before building).**
- *Lobby.* An open seat gets **Add a player on this device** beside **Add bot**, asking for a name and a colour. The host's device and every joined device can do this. One **Ready** press covers all seats of a device.
- *All four on one device.* This needs no network and no room code. Offer it from **Play solo vs bots**, which becomes "play on this device" with any mix of people and bots.
- *Cards.* On a device with more than one seat the hand lies face down. The player whose turn it is taps it to look, and it turns face down again by itself at the dice roll (prompts for other players can follow a roll), when a prompt for another player appears, and when the turn ends. With that, no "pass the device" screen has to block the game.
- *Whose view.* The device shows the tray and the moves of whichever of its seats must decide, under a banner in that player's colour and name. While none of its seats must decide, the players can switch between their seats' areas, all of which are public.
- *Prompts.* An operate-or-skip prompt for a seat on the device appears with the player's name and colour, over whatever is on screen, with the hand face down.
- *Timers.* The operate timer (16 s by default) and the round-end timer (40 s) are too short when the device is in someone else's hands. For a seat on a shared device the countdown should be longer, or start when that player taps to show they have the device.
- *Leaving.* When a device drops, all its seats are away together and the away rule applies to each; coming back returns all of them. One person leaving a shared device hands their seat to a bot (**Autoplay my seat** becomes a choice per seat). **Remove player** stays per seat.
- *Per-device settings that are really per person.* Tutorial mode and Autoplay are per device today; on a shared device they must be per seat.

**What it changes in the code (sizes are estimates, nothing was prototyped).**
- Session: identity is one token and one seat per device (`hello {name, token}` then `welcome {seat, room}`). It becomes one token and a list of seats; the host accepts a move for a seat only from the device that holds it. Rules, engine, save format, and dice are untouched. Whether a save remembers which seats shared a device is to be decided (simplest: it does not, and the resume lobby asks again).
- Interface: the game view assumes one seat for "me" throughout (tray, hand, prompts, legal moves, tutorial mode, autoplay). It has to follow the deciding seat instead. This is the larger part of the work.
- Tests: full games over the in-memory transport with two and four seats on one session, including a prompt for one seat during another seat's turn on the same device, a device dropping with two seats, and a resume.

**To decide before building.**
1. Whether a blocking "pass the device to …" screen is wanted anyway, or the face-down hand and the banner are enough (proposal: no blocking screen).
2. Timers for seats on a shared device: longer, started by a tap, or off.
3. Whether round-end turns with nothing to do are passed over on a shared device (once the host lets the round end be taken together, #61, nobody online waits for them; nothing is passed over automatically).
4. Whether any joined device may add people, or only when the host allows it with a lobby setting.
