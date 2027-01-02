## What we're building
**Factory Spaghetti Online**: an online, isometric 3D version of the physical board game **Factory Spaghetti** (2–6 players) that looks and plays like the printed game, runs from GitHub Pages with no server of our own, and installs on an Android phone. The full plan is in `docs/PLAN.md`; read it before starting any milestone.

Priorities, in order:
1. **Correct, rule-enforced gameplay** — players physically cannot make illegal moves. The existing engine and its tests are the source of truth.
2. **Online play with a room code** — one player hosts in their browser, others join with a 5-letter code or invite link. A game can be saved, sent to another device as a link or file, and resumed on a later day.
3. **Looks and feels like the physical game** — every printed component is a 3D piece on the table; the turn follows the rulebook's steps; only legal moves can be chosen.
4. **Phone-friendly and installable** (Android, from the browser).
5. **Still a playtest tool** — bots, headless balance simulation, config-driven tuning, replays.

The earlier 2D prototype (Canvas 2D client + LAN WebSocket server) lives on the `vite-prototype` branch. Milestone N0 removes those two folders (`src/client`, `src/server`) from the online version; to read the old code use `git show vite-prototype:<path>`.

## Tech stack (decided)
- **Language:** TypeScript everywhere. **Build:** Vite. **Tests:** Vitest.
- **Engine:** pure, deterministic, zero-IO module. No DOM, no sockets, no `Math.random` (seeded PRNG only).
- **3D:** Three.js, orthographic (isometric) camera. Piece models are converted from the designer's `.3mf` print files.
- **Interface:** plain HTML/CSS over the 3D canvas. No UI framework.
- **Online:** WebRTC through PeerJS. The **host's browser** runs the authoritative engine; clients send *move requests*, the host validates and broadcasts the full room state. Modelled on the reference game "No Receipt, No Mercy" (`github.com/bobbfwed/No-Receipt-No-Mercy`), without its real-time stream.
- **Hosting:** GitHub Pages, built and deployed by a GitHub Actions workflow on push to `main`.
- **Install:** web app manifest + service worker (offline solo play, always-fresh when online).

## Non-negotiable architecture
The entire ruleset lives behind one pure function:

```ts
applyAction(state: GameState, action: Action): { ok: true; state: GameState } | { ok: false; error: RulesError }
```

- **No randomness inside the engine.** Dice rolls, shuffles, and deals are inputs (the action carries the roll; setup takes a seed). This makes every game reproducible and replayable from `(seed, action[])`.
- Rendering, networking, sessions, and bots are all *consumers* of the engine. They never contain rules.
- All tunables live in `engine/config.ts` as data (stack composition, card counts, prices, feature toggles), never hardcoded in logic — this is how we tune balance without code changes and how we sim variants.
- **The room is one plain JSON object** (`Room` in `docs/PLAN.md` §4.1): seats, settings, the engine's `GameState`, a move counter, and the dice seed. Anything that must survive a host change or a save goes in it; nothing that must survive lives only in memory.
- **Online, the host rolls the dice.** A client's roll request carries no dice; the host fills them in from the seeded dice stream stored in the room.
- **The interface gets its options from `legalActions`.** It never decides on its own what is allowed.
- **A save is a snapshot of the room**, compressed into a link (`#save=…`) or a file. Keep the room small and versioned; a 4-player save link must stay under 6,000 characters, and so must the end-of-game link of a 6-player game.

## Layout (target for `main`)
```
factory-spaghetti/
  CLAUDE.md  README.md  CHANGELOG.md  RULES.md  RULES_CHANGES.md
  docs/
    PLAN.md            # the plan: architecture, look and feel, milestones, open decisions
    mockups/           # visual mock-ups of the table and interface
    screenshots/       # screenshots of the 2D prototype
  src/
    engine/            # UNCHANGED rules engine
      config.ts        # ALL tunables + feature toggles (data only)
      rng.ts           # seeded PRNG — determinism
      state.ts  actions.ts  reducer.ts  routing.ts  connectivity.ts
      rules/           # setup, pieces, production, flow, buildings, cards, scoring, recipes, ...
      index.ts         # public API: createGame, applyAction, legalActions
      __tests__/       # one spec file per rules/ module
    bots/              # greedyBot ("Hard Bot"), levelBots (Medium, Easy), smart/ (their procedure), styles/, classic/, randomBot (the fuzzer)
    sim/               # headless N-game runner -> stats
    session/           # NEW host + client sessions, lobby, protocol, dice, save format
    text/              # listWords: a list in words, with the Oxford comma
    net/               # NEW transports (PeerJS, same-browser tabs, in-memory), chunking, room codes
    table/             # NEW Three.js scene: board, pieces, camera, picking, animation
    ui/                # NEW menu, lobby, player tray, turn bar, prompts, log, reference sheets
    app/main.ts        # NEW wiring
  public/              # manifest, service worker, icons, models (.glb), textures
  tools/               # 3MF-to-GLB converter, network check page
```

## Build order
The engine milestones M0–M7 and bot milestones B0–B3 of the prototype are complete (245 engine, bot, and simulator tests; the prototype's 19 LAN-server tests left with the server). The new work follows milestones **N0–N11 in `docs/PLAN.md` §6**. Each milestone ends runnable and tested before the next starts. N1–N3 (online) and N4–N5 (3D) do not depend on each other and may be built in parallel; N6 needs both.

| # | Milestone |
|---|---|
| N0 | Restructure, GitHub Pages deploy pipeline, install shell |
| N1 | Session layer without network (room, host/client sessions, host-rolled dice, timers, save format) |
| N2 | Transports (in-memory, same-browser tabs, PeerJS), room codes, join errors |
| N3 | Menu and lobby, resume from device / link / file |
| N4 | Asset pipeline (3MF → GLB) and piece gallery |
| N5 | The 3D table, read-only |
| N6 | Making moves: picking, lit legal targets, one gesture per engine action |
| N7 | Player area, opponents, log, rules reference, bonus cheat sheet |
| N8 | Animation and feel |
| N9 | Phone and install hardening |
| N10 | Online hardening: away players, host hand-over, TURN relay |
| N11 | Playtest tools: replay export/load, rules-problem snapshot, config variants |

## Physical reference
The printed game is the visual reference. The designer's files are outside the repo at `G:\My Drive\Factory Speghetti` (note the spelling). **`Factory Speghetti AMS.3mf` in that folder is the one up-to-date source for the current 3D models and colours.** Many of the other `.3mf` files and the photos in `Factory Spaghetti\2025*.jpg` are out of date (older tile symbols, gold and purple inlays, the old starting mine); use them only for pieces the AMS file does not contain. Renders of the current tiles and mines are in `docs/reference/`. `docs/PLAN.md` §5.4 describes each piece. Do not commit the designer's source files; convert what is needed through `tools/`.

## Setup Algorthm (ordered)
- **S1 — Hand out components.** Give each player the PLAYER_COMPONENTS set. All 18 Control Modules start in the tray (none on a building). Belts and teleporters start unplaced. Reference/assistant cards (cost & points summaries) are physical aids only — the engine doesn't model them.
- **S2 — Prepare the Leverage deck.** Build the deck from the (post-change) card-count config, shuffle with the seeded RNG, place as the draw pile.
- **S3 — Build the three stacks.** Using STACK_COMPOSITION[playerCount], assemble stacks 1/2/3 from the piece pool and shuffle each with the seeded RNG.
  Mine 2 covers stack 2; mine 3 covers stack 3. In engine terms: mines 2 and 3 are not on the board, and stacks 2 and 3 are locked until their mine enters play (by purchase or stack-exhaustion auto-drop — see the mines change).
  The starting draw pile is the remainder of stack 1 after S5.
- **S4 — Place the first mine.** Put mine 1 at the board origin in a canonical orientation. Location/orientation is arbitrary by the rules; fix it deterministically (e.g., origin, rotation 0) so games are reproducible. Mine count is now 1 ⇒ 1 die.
- **S5 — Pull and place the starting pieces.**
  Remove STARTING_PIECES_PER_PLAYER × playerCount pieces from stack 1: per player, 1 Power Plant + 1 Plate Factory + 2 blanks (= 4 each).
  Shuffle these starting pieces together (seeded) and randomize each one's rotation (seeded).
  Place them clockwise around the first mine, filling adjacent cells in a clockwise ring/spiral until all are placed. Implementation: maintain an ordered list of open cells adjacent to the placed cluster, sorted clockwise starting from a canonical edge of the mine; pop and fill in that order. (Depends on the hex coordinate system chosen in M1 — reference that; the mine is a 2-hex footprint with 10 external edges, so a ring of single-hex neighbors wraps around it.)
  Whatever remains in stack 1 after this removal is the active draw pile for turn 1.
- **S6 — Determine the starting player.** Derive deterministically from the seed (model the "roll dice to see who starts" as a seeded roll). Set startingPlayerIndex and the starting-player marker.
- **S7 — Initial building claims (two phases, opposite directions).** This is a special setup-only claim: it uses fixed Control Modules, not the normal "initial = mine count" rule. No power/material cost.
  Phase A — Plate Factories (forward order). Order = normal turn order, beginning with the starting player, clockwise. Each player in turn claims one of the placed Plate Factories by placing their "3" Control Module on it.
  Phase B — Power Plants (reverse order). Order = the normal turn order reversed, i.e. begins with the last player and proceeds counter-clockwise, ending on the starting player. Each player claims one placed Power Plant with their "2" Control Module.
  (Order confirmed by the owner on 2026-11-24: this is what the engine and `RULES.md` do; the printed rulebook has the two phases the other way round.)

## Smart Bot Creation (ordered)
- **B0 — Bot scaffolding.** The chooseAction interface, a randomBot that picks uniformly from legalActions, and a way to run bot-vs-bot in the simulator. Tests: a full game completes start to finish with no engine errors. This is also your fuzzer — let it run thousands of games and shake out engine bugs before the smart bot exists.
- **B1 — Belt router, standalone.** findRoute on hand-constructed board fixtures. Tests: routes correctly across blank pieces, respects the >2-apart rule, returns the cheapest path, returns null when blocked by another player's buffers or locked points, honors one-belt-per-mine. No bot involved yet.
- **B2 — evaluateState skeleton + first features.** Just winProgress and inventoryValue. Tests: a state with 3 Tesseracts scores higher than one with 1; the function is deterministic. Nothing chooses moves yet — you're testing the scorer in isolation.
- **B3 — Minimal greedy bot.** Wire chooseAction to one-ply lookahead over evaluateState with just those two features. Test: it reliably beats randomBot over N games. Now you have a playable, improving opponent.
- **B4 onward — one feature per milestone.** Add expectedProduction, then supplyConnectivity (now it consumes the router), then powerBalance, etc. The rule for each: it only stays if it raises self-play win rate. That's your regression test for strategy.
- **Later milestones** for the action-specific policies (meeple, cards, claim/upgrade, mine) and finally the weight-tuning sweep.

## Conventions
- Pure functions in `engine/`; never mutate `state` — return new state.
- Every rule change updates **both** `RULES.md` and `RULES_CHANGES.md` in the same commit.
- Prefer many small `rules/` functions with focused tests over one mega-reducer.
- `legalActions(state, playerId)` powers both the interface (only legal moves can be chosen) and the bots.
- Use the seeded RNG for *everything* random. A game is fully described by `(seed, action[])`.
- Session and network code is tested through the in-memory transport in Vitest; a feature that only works over real WebRTC is not done.
- Interface text uses the rulebook's words (Control Module, Power Token, Leverage card), never internal names such as `placePiece`.
- Interface text, the guide, the introduction, and the release notes use American spelling (color, center, toward; the owner, 2026-12-29); `src/ui/__tests__/spelling.test.ts` checks it.
- **Oxford comma everywhere** (the owner, 2027-01-01): "red, white, and blue", in the game's texts, the guide, the introduction, the documents, code comments, and commit messages. A list the code puts together goes through `listWords` in `src/text/listWords.ts`; never join one by hand with " and ". Words quoted from the owner or the designer and the license texts in `LICENSES/` stay as they are.
- In the introduction, pauses for the voice are written in the captions as `{0.4}` (seconds; `src/ui/intro/pauses.ts`): after every sentence, around words set off by commas, and between the parts of a list. After changing a caption, write `lines.json` and render the clips again (`tools/voice/README.md`).
- Design for a phone first: every touch target at least 44 px, no hover-only information.
- **Always commit after each round of code changes.** When a piece of work is finished and its checks pass, commit it before starting the next; do not leave finished work uncommitted in the working tree.
- **Version number:** see the section "Version number" below, and "Release tags" after it. The owner usually pushes by hand, so before saying whether something has been pushed, run `git fetch origin` and compare `main` with `origin/main` instead of assuming.
- **Rules version:** the rules version is `RULES_VERSION` in `src/engine/config.ts` (today 0.72; the printed rulebook is 0.61). It is shown on the start menu and in the guide. Treat a rule the owner describes as a clarification of the current rules version unless the owner says it is a new rule, and raise `RULES_VERSION` only then (updating `RULES.md` line 1, the "Rule versions" section of `RULES_CHANGES.md` and `README.md` in the same commit). The app version in `package.json` tracks the digital game and follows its own bullet.
- **Guide change log:** the guide's "What changed" topic is a change log of the rules by rules version (newest first; the oldest section compares with the printed rulebook). It lists only differences in how the game is played; changes of the digital version and corrections that make the digital game follow the rules do not go there. When a rule changes, update the section of the current rules version in the same commit, or add a new section when the owner raises the rules version.
- **Old saves:** `SAVES_BROKEN_THROUGH` in `src/session/save.ts` is the newest app version whose saves no longer load (today 0.1.14); the start menu states it. Raise it in the same commit as any change that makes older saves unusable; refused saves are not listed, and no other explanation is shown.
- Branches: `main` is the online version and is what GitHub Pages serves. `vite-prototype` is the frozen 2D prototype. Work directly on `main` (one developer, no pull requests). Every push to `main` redeploys the live site. Commit locally after each round of changes; the owner pushes, with a plain push, when a round is finished and checked, or asks Claude to push (see "Pushing" below).
- Git: there is no GitHub CLI on this machine; use plain `git` over HTTPS.

## Version number

The game's version is `version` in `package.json` (the start menu shows 0.1.4 as "0.1.04"). The same
number must stand in `package-lock.json` (its two top `version` fields) and in the two places
`README.md` names the current version; change all of them together. The README's "Release history"
and `CHANGELOG.md` must have an entry for that number (see "Release notes"). It goes up by one patch number
at most once per push to `main`, and only when the product's code changed since the last push.
"Product code" means what ships to players: `src/` (without the `__tests__` folders and without
`src/sim/`), `public/`, `index.html`, `net-check.html` and `vite.config.ts`, plus a change to the
`dependencies` in `package.json`. Docs, `RULES.md`, `RULES_CHANGES.md`, tests, `tools/`, `dev/`,
`.github/` and `CLAUDE.md` are not product code.

Do not try to remember whether a push has happened. You cannot know that from the conversation, and
the owner pushes by hand. Ask git instead, before every commit:

1. Read the pushed number: `git show origin/main:package.json` (the `version` line).
2. Read the local number in the working copy.
3. Check whether product code differs from the pushed copy, counting the changes you are about to
   commit: `git diff --stat origin/main -- src public index.html net-check.html vite.config.ts ":(exclude)src/**/__tests__/**" ":(exclude)src/sim/**"`
4. Decide:
   - Product code differs and the local number equals the pushed number: add one, in this commit.
   - The local number is already the pushed number plus one: leave it alone, however many commits follow.
   - Product code does not differ: do not bump. The local number must equal the pushed number.
   - The local number is more than one above the pushed number: that is a mistake. Set it back to the
     pushed number plus one.

Rules that follow from this:
- Never bump twice between two pushes. Never bump because a new session, task, or day started.
- Everything done between two pushes belongs to one release: the pushed number plus one. Comments,
  plans, and commit messages name that number, not a number per commit.
- Every commit message ends with that number in brackets, written as the start menu shows it, for
  example `(0.1.04)`. This includes commits that change no product code and commits made before the
  one that bumps the number.
- If a push carries no product code, the number does not go up, and later commits keep the same number.
- Never run `git pull` yourself, and never push on your own initiative: see "Pushing" below.
- When work is handed to helper agents or done on other branches or worktrees, the helpers do not
  touch the version. The session that commits or merges onto `main` applies the steps above there.
- One exception, already applied: the pushes of 24 and 27 November 2026 went out without a bump and
  showed 0.1.01. They count as 0.1.02 and 0.1.03, so the release after the pushed 0.1.1 is 0.1.4.
  Once 0.1.4 is pushed, the steps above apply with no exception.
- A second exception, decided by the owner on 2026-12-16: the release after the pushed 0.1.14 is
  **0.2.0** (shown as "0.2.00"), not 0.1.15, because it carries rules v0.71 (the free Leverage card at
  the end of a round, the hand limit, up to 6 players) and breaks older saves. Until 0.2.0 is pushed,
  the local number 0.2.0 is correct although it is more than one patch above the pushed number, and
  commit messages end with `(0.2.00)`. Once 0.2.0 is pushed, the steps above apply again: the next
  release is 0.2.1.
- A third exception, decided by the owner on 2026-12-17: 0.2.0 was pushed twice on that day under
  the same number. After the first push (commit 885065f) the owner had the rule "Ore instead of the
  free Leverage card" (RULES_CHANGES.md #68) included "as part of 0.2.00 and 0.71", so the second
  push carried product code without a bump. A third push under 0.2.0 followed on the same day, again
  by the owner's decision ("include this in v0.2.00 since this doesn't affect gameplay"): the start
  menu's backdrop on a desktop (the play centred behind the menu, the board larger, no shade). The
  tag `v0.2.00` stays on the first of these commits (tags are never moved). From then on the steps
  above apply with no exception: the next release is 0.2.1.
- A fourth exception, decided by the owner on 2026-12-19: 0.2.1 was pushed twice on that day under
  the same number. After the first push (commit a774cb5) the owner had two to-dos completed "under
  version 0.2.01": the Control Module tray on a phone (it scrolls to a choosable Control Module and
  lights its edge) and new screenshots in the README, so the second push carried product code
  without a bump. The tag `v0.2.01` stays on the first of the two commits. From then on the steps
  above apply with no exception: the next release is 0.2.2.
- A fifth exception, decided by the owner on 2026-12-24: after 0.2.4 was pushed (commit 24f46a7) the
  owner had three changes to the introduction (its pages 38, 39, and 41) included "in 0.2.04", pushed as
  b1ea8c3 without a bump. Later that day a third push followed "as part of 0.2.04": the numbered belts
  of the Belt Weaver example and clearer words about 5 or more players in the introduction. The tag `v0.2.04` stays on the first commit. From
  then on the steps above apply with no exception: the next release is 0.2.5.
- A sixth exception, decided by the owner on 2026-12-25: after 0.2.5 was pushed (commit eb6a6f0; 9de1221
  with only a test helper and the README) the owner had more changes made "part of the previous (already
  released version)": Regolith Colony as the default look and the first behind the start menu, smooth joins
  between belts, buildings, and Mines in the new looks, and barriers only at belt ends that connect to
  nothing; and then, in a second round, belts that run under buildings in the 3D looks, clearer belt
  connection points in Regolith Colony, the look of the game in the guide and Regolith Colony in the
  introduction, and the look Mainboard taken out; and on 2026-12-26, in a third round ("include all of
  these changes in 0.2.05"), barriers in the 3D looks at every input and output that connects to nothing,
  also while a piece is tried, and conveyors that end at a Teleporter. The pushes of the first two rounds
  have product code without a bump. The third round is listed under 0.2.05 in the release notes, but went
  out in one push with the closer relay for online games, which is release 0.2.6. The tag `v0.2.05` stays
  on the first commit. From 0.2.6 on the steps above apply with no exception.
- A seventh exception, decided by the owner on 2026-12-26: after 0.2.6 was pushed (commit a5c23c1) the
  owner had one more change released "as the same version": in the 3D looks a barrier also stands between
  two buildings that line up but cannot use each other's material (commit 334acac). Later that day a
  third push followed "as an update to 0.2.06": the closer relay (Metered) switched off with the constant
  `USE_METERED_RELAY` in `src/net/relay.ts`, and its line taken out of the release notes. On
  2026-12-28 a fourth push followed ("Release this as 0.2.06"): changes to the introduction only (material
  stays on a building's output, pauses in the voice, the order on the material value pages), and a fifth on the same day (slower amounts on its Power Plant page, what
  the material values are for). On 2026-12-29 the owner had more changes made with "Keep on 0.2.06": clearer
  pages and pauses in the introduction, the owner's colour on the buildings of the 3D looks, and Power Plants as
  solar fields (a local commit that had raised the number to 0.2.7 was taken back before it was pushed). Later that day came new README pictures (no product code) and, again "keep in 0.2.06", an introduction page on up to 3 Control Modules on a building, with the strategy pages before the Bonus Tesseracts. These pushes have
  product code without a bump. The tag `v0.2.06` stays on the first commit. From then on the steps above apply with no exception:
  the next release is 0.2.7.
- An eighth exception, decided by the owner on 2027-01-01: after 0.2.7 was pushed (commit 2f3ac6a) the owner
  asked for two changes "in the same version as the current release": the Oxford comma in all texts and
  documents, and the installed app named "Factory Spaghetti" instead of "Spaghetti". They have product code
  without a bump. The tag `v0.2.07` stays on the first commit. From then on the steps above apply with no
  exception: the next release is 0.2.8.

## Release tags

Each pushed release gets a git tag so any earlier version can be found later.
- Before the first commit of a piece of work, read the pushed version (step 1 above). If
  `git tag -l v<version as the start menu shows it>` (for example `v0.1.04`) prints nothing, tag the
  pushed commit: `git tag -a v0.1.04 origin/main -m "Release 0.1.04"`.
- Never move or delete a tag. A push with no product code keeps the existing tag where it is.
- Tags reach the remote only when they are pushed (`git push --follow-tags`), by the owner or by
  Claude when the owner asked for a push.

## Release notes

Every release has an entry in `CHANGELOG.md` and one line in the "Release history" section of
`README.md`, so a player can see what changed in each version.
- Write or update both in the same commit that raises the version number. Before every push that
  carries product code, bring them up to date, so that what goes live is described.
- Everything between two pushes is one release and has one entry. A push with no product code adds
  no entry.
- Write for players, not developers: plain words, the game's own terms (Control Module, Mine, belt,
  Teleporter, Leverage card), what a player notices. No file names, function names, or technical terms.
- The README line names only one or two key features. The changelog stays short: a few bullets under
  New, Better, and Fixed, newest release first, with no details.
- A release that changed how the game is played says so in one line and points to
  `RULES_CHANGES.md`; the rule details are not repeated.

## Pushing

The owner decides when the game goes live (decided 2026-11-27; it is a preference, not a security
rule).
- Push only when the owner asks for it in the conversation, for example "push when this round is
  done". The request covers the push it names, not later ones. Without a request, commit locally and
  say that nothing was pushed.
- Before pushing: every change is committed; `npm run typecheck`, `npm run lint`, `npm test`, and
  `npm run build` pass on `main`; the version follows the section "Version number"; the release notes are up to date (see
  "Release notes"); `git fetch origin`
  shows `origin/main` is an ancestor of `main` (if it is not, stop and tell the owner; never pull,
  merge, or rebase to make a push fit).
- Push with `git push --follow-tags origin main`. Never force-push and never push any other branch.
- Afterwards, tag the pushed commit as described under "Release tags" if its tag is missing, say
  which commit and version went out, and remember that every push redeploys the live site.
- If a check fails or anything looks risky, do not push; report it and leave the push to the owner.

## Getting the owner's attention

The owner often has VS Code in the background while Claude works (asked for on 2026-12-18). Play one
simple ding on this PC when, and only when:
- Claude needs an answer from the owner (just before asking the question), or
- the full round of work the owner asked for is complete (just before the final message).

Do not play it when a single helper agent finishes, at a merge, at a status update, or at any other
step in between. One ding per occasion, not a series.

How (PowerShell tool): `[console]::beep(880,400)`. This plain beep is the only method the owner could
hear when it was tested on 2026-12-18: playing a `.wav` file (`System.Media.SoundPlayer`), the Windows
system sounds (`System.Media.SystemSounds`), and `System.Windows.Media.MediaPlayer` all ran without an
error but stayed silent on this PC, so do not use them.

## To-do:
- Nothing open. (Done in 0.2.01: fresh screenshots in the README, and on a phone the Control Module tray scrolls to a choosable Control Module and lights its edge when more are out of view.)
