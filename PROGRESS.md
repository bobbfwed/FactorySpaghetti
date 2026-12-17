# Work package "fixes" (rules v0.71 review) — progress

Briefs: `c:\Apps\Factory Spaghetti\.claude\reports\2026-12-16-rules-071\brief-common.md` and `brief-fixes.md`.

## Done
1. Random discard has its own seeded stream (`src/session/discard.ts` `discardRng(seed, seq, seat)`;
   `randomDiscard(game, seat, seq)` now returns only the move). `diceRng` untouched. Tests:
   `src/session/__tests__/randomDiscard.test.ts` (seed 5 autopilot game, seed 6 timeout game, save/resume,
   takeover, two seats).

2. Whole-board settle at the end of the round's last turn, unconditional (production.ts applyEndTurn);
   RULES.md, RULES_CHANGES #65, #63 trimmed. Tests: src/engine/__tests__/roundEndSettle.test.ts, free-card-off
   lockstep in roundEndEquivalence. Full suite passed (2503) with no hash re-pinned. Root cause: card played
   in the meeple step of the round's last turn leaves the ending player's part unsettled; 3 of 2097 starts
   with card on (seeds 1288 2p, 1496 2p, 1108 4p, random bots), 0 of 2899 with card off (same 120 games).
3. cardDeal in the interface: turn bar chip/whose/primary (turnBar.ts cardDealWait), queue (play/queue.ts),
   seat plates (seats.ts cardDealState), tutor waitingFor, text view header (gameView.ts), card reason
   (controller.ts handItems), helper play/roundEnd.ts cardDealFacts. Test: src/play/__tests__/cardDealView.test.ts.
4. Discard while a Back-to-actions record exists: handLimit.ts withDiscard also writes the card into the record's
   discard pile / whole players list when present (latent: END_ACTIONS never records them today). Tests in goBack.test.ts.
5. Free card flights (table/transition.ts freeCardFlights, phase P_DEAL, DUR.freeGap 160 / freeSpread 600): dealing
   order, deck->player then (play-on-draw) player->discard, dealt while the other player flights run.
   Measured (Normal): all into hands 2p 720 / 4p 1040 / 6p 1160 ms; last card played at once 1200 / 1520 / 1640 ms.
   Before: 650 / 830 / 1010 ms in seat order, play-on-draw only player->discard before the deal; with Solar Flare
   last the whole move reached 2660 ms at 6p before the P_DEAL start fix. Test: src/table/__tests__/freeCardFlight.test.ts.
6. RULES.md (Turn structure free-card sentence, Winning board-exhaustion line), guide cards#free-card and winning tie-break details.
7. Tests: src/session/__tests__/cardDealHost.test.ts (host change x2, save file/link x2, other-seat moves x2),
   src/engine/__tests__/roundEndCardMore.test.ts (Overstock with nothing left, board used up -> one more round, 6p).
   Nothing uncovered.
8a-c done: discard prompt (.body scrolls vertically, button outside, ×N badge, overflow-x hidden),
   notices on phone stop at right:60px and close on tap, about card / tutor tip held back while
   hurriedBetweenRounds (aboutCard.ts). Tests: discardPrompt.test.ts, layout.test.ts, hurriedBetweenRounds.test.ts.
   No browser here: layout checked by CSS reasoning only.
8d done (changes.ts intro). 8e checked, no code change: the save's fingerprint 025a91d6 = the six-players worktree's
   (the script imports ../../../worktrees/six-players/src, pre-merge, no hand limit); main/fixes give 1bfc26f7.
   Script: reports/.../fixes/fingerprint.ts. Side findings: PLAY_ON_DRAW_CARDS (a Set) serialises as {} in the
   fingerprint; ROUND_END_CARD is not in it; RULES_REVISION not raised for #62/#63/#65.

## Next
Final checks (typecheck, lint, test, build) and the report.

## Notes for a successor
- Commit messages end with `(0.2.00)` and the Co-Authored-By line.
