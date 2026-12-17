# Progress: packages "hand-limit" (#62), "round-end card" (#63) and "bot-card-valuation": all done

Branch `wp/hand-limit`. Commit messages end with `(0.2.00)`. main (six players) merged at 37699fa.

## hand-limit (#62): done
- Engine `rules/handLimit.ts` (`playersOverHandLimit`, `discardMoves`, `whoseMove`), `DISCARD_CARD { cardType, by? }`,
  `LEVERAGE_HAND = { limit: 5 }`. Host discard time = the room's round-end time limit
  (`settings.roundEndTimeoutMs`, full time; off = no limit; commit d1c49fa); random card from `room.diceRng`
  (`session/discard.ts randomDiscard`); `Room.discardDeadlines`. UI `ui/game/discardPrompt.ts`.

## round-end card (#63): done (see git log up to bc6dc81)

## bot-card-valuation: done (brief: .claude/reports/2026-12-16-rules-071/brief-bot-card-valuation.md)
- `SmartConfig.cardValuation: 'position' | 'table'` (Hard, Medium 'position'; Easy 'table'), `tableFor` measurement
  switch; `TABLE_STYLE`/`tableBot` registered as simulator-only `greedy-table` (pinned to the old Hard Bot hashes).
- smartBot.ts end: `cardView` (now/hold per kind, memoised per decision), `cardValue`, `playCardPosition`
  (pressure with a full hand and a free card coming), `buyCardPosition`, pre-roll plays in the place-a-piece
  step (`BEFORE_THE_ROLL`), `cardViewFor` (tests), `cardSenseFor` (style bots).
- Simulator: per-card "worth held" (valued at each free-card hand-out), card table sorted by it.
- Tests: bots/__tests__/cardValue.test.ts; fingerprint hashes updated; determinism with the rule on/off.
- Results, commands and choices: docs/SMART_BOT_LOG.md "Leverage cards from the position"; raw output in
  .claude/reports/2026-12-16-rules-071/bot-card-valuation/ (final-h2h.txt, mirror.txt, lv-*.txt, timing*.json).
