# Progress: package "six-players" (games of 2 to 6 players)

## Stage 1 (engine, bots, simulator): DONE, committed (da9dda5), all four checks pass
(full suite after the commit: 249 files, 2378 tests passed; typecheck, lint, build pass)
- `src/engine/config.ts`: `MIN_PLAYERS`, `MAX_PLAYERS`, `PLAYER_COUNTS`, `PlayerCount`, `isPlayerCount`;
  pool 129 pieces; `STACK_COMPOSITION` for 5 and 6 (provisional numbers from the brief).
- `PlayerId` is `0..5`; `GameState.playerCount` and `RoomSettings.playerCount` are `PlayerCount`.
- `createGame` throws a RangeError for any count outside 2-6.
- Piece ids are per stack (`s<stack>-<type>-<n>`), so 2-4 player ids did not change.
- Tests: `src/engine/__tests__/playerCounts.test.ts` (5/6 setup + pinned hashes of 2-4 player setup
  from main f2d94b0), `src/bots/__tests__/sixPlayers.test.ts`, 5/6 random games in `sim.test.ts`.
- Simulator: `--players` takes 2-6 (rejects others); modes warn when they need more bots than seats.
- The rules fingerprint changed (pool and stacks are in it): heavyLink v1 lengths re-pinned.

## Stage 2 (session, network, save): DONE, committed, all four checks pass (251 files, 2402 tests)
- `src/session/playerColors.ts`: the one colour table (6 colours); room, link codec, icons, table,
  guide figures read it.
- `SAVES_BROKEN_THROUGH = '0.1.14'`; link layout revision 4 (3-bit player ids and colours), older
  revisions refused with the old-saves statement (no old reader). PROTOCOL 5.
- Bug fixed: `normalize.ts` refused `by`/`ownerId` 4 and 5 (seat range 0..3), so bots and people in
  seats 5-6 could not make round-end moves through the host.
- Tests that used fixture saves from 0.1.x now either expect the refusal or use app 'dev'.
- Measured links: 4p end-of-game 925, 6p end-of-game 1274 / 1125; heaviest 4p 2842 (3515 listed),
  heaviest 6p 3942 (4889 listed); heaviest 6p with full chat 6406 (over 6000, beyond legal play).

## Stage 3 (interface, 3D table, guide): pending
## Stage 4 (documents): pending

Scratch files: `c:\Apps\Factory Spaghetti\.claude\reports\2026-12-16-rules-071\six-players\`.
