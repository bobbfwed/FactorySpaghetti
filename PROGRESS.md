# Progress: packages "hand-limit" (#62, done), "round-end card" (#63, done) and "bot-card-valuation" (in progress)

Branch `wp/hand-limit`. Commit messages end with `(0.2.00)`. main (six players) merged at 37699fa.

## hand-limit (#62): done
- Engine `rules/handLimit.ts` (`playersOverHandLimit`, `discardMoves`, `whoseMove`), `DISCARD_CARD { cardType, by? }`,
  `LEVERAGE_HAND = { limit: 5 }`. Host discard time = the room's round-end time limit
  (`settings.roundEndTimeoutMs`, full time; off = no limit; commit d1c49fa); random card from `room.diceRng`
  (`session/discard.ts randomDiscard`); `Room.discardDeadlines`. UI `ui/game/discardPrompt.ts`.

## round-end card (#63): done (see git log up to bc6dc81)

## bot-card-valuation (brief: .claude/reports/2026-12-16-rules-071/brief-bot-card-valuation.md)
Done:
- `SmartConfig.cardValuation: 'position' | 'table'` (Hard/Medium/Easy 'position' for now), `tableFor` measurement
  switch; `TABLE_STYLE` + `tableBot` registered as simulator-only `greedy-table` (verified: same game hashes as
  the old Hard Bot, free card off and on).
- smartBot.ts end: `cardView` (now/hold per kind, memoised per decision), `cardValue`, `playCardPosition`
  (pressure: full hand + free card coming → keep worth less), `buyCardPosition`, pre-roll plays in the
  place-a-piece step (`BEFORE_THE_ROLL`), `cardViewFor` for tests; discard/Ore/cardWorth use `cardValueFor`.
- Simulator: per-card "worth held" (valued at each free-card hand-out), table sorted by it.
- Tests: src/bots/__tests__/cardValue.test.ts.
Next:
- Ablations vs greedy-table (scratch cands.ts: c-nobuy, c-nopre, c-tableplay), then final h2h 2/3/4 (+6 info),
  mirror card tables 2/4/6 × 50 seeds, timing, Medium/Easy order, update fingerprint hashes (+ greedy-table
  hashes), style bots, SMART_BOT_LOG entry.
- Scratch/results: .claude/reports/2026-12-16-rules-071/bot-card-valuation/
