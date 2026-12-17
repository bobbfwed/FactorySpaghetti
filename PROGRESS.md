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
- Style bots use `cardSenseFor` (smartBot.ts) for all card decisions. Easy Bot: `cardValuation: 'table'`.
- Fingerprint hashes updated (greedy-table pinned to the old ones); determinism test with the rule on/off.
- Ablations (h2h vs greedy-table, seeds 3000000/3100000/3200000): all variants within noise; table *play* worst;
  full vs no-buy-no-pre-roll direct 52.5% (600 games, 2p) → all four decisions kept on the new valuation.
- FINAL strength (seeds 4000000, 150/pc): 2p 58.0% (52.3–63.4, 300 g), 3p 56.0% (52.7–59.2, 900 g),
  4p 53.3% (50.5–56.1, 1200 g). Results in scratch final-h2h.txt.
Next:
- 6p info, level order (scratch lv-*.txt), mirror card tables 2/4/6 × 50 seeds (greedy and greedy-table),
  timing (one process, --timing), SMART_BOT_LOG entry, the four checks, report.
- Scratch/results: .claude/reports/2026-12-16-rules-071/bot-card-valuation/
