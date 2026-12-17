# Work package "fixes" (rules v0.71 review) — progress

Briefs: `c:\Apps\Factory Spaghetti\.claude\reports\2026-12-16-rules-071\brief-common.md` and `brief-fixes.md`.

## Done
1. Random discard has its own seeded stream (`src/session/discard.ts` `discardRng(seed, seq, seat)`;
   `randomDiscard(game, seat, seq)` now returns only the move). `diceRng` untouched. Tests:
   `src/session/__tests__/randomDiscard.test.ts` (seed 5 autopilot game, seed 6 timeout game, save/resume,
   takeover, two seats).

## Next
2. Material settle at the end of the round's last turn (production.ts applyEndTurn gate).
3. Turn bar / card reasons in `cardDeal`.
4. Back-to-actions record and a discard.
5. Card flight timing at 2/4/6 players.
6. RULES.md free-card text.
7. Missing tests.

## Notes for a successor
- Commit messages end with `(0.2.00)` and the Co-Authored-By line.
