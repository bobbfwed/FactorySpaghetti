# Progress: packages "hand-limit" (#62, done) and "round-end card" (#63, in progress)

Branch `wp/hand-limit`. Commit messages end with `(0.2.00)`. main (six players) merged at 37699fa.

## hand-limit (#62): done
- Engine `rules/handLimit.ts` (`playersOverHandLimit`, `discardMoves`, `whoseMove`), `DISCARD_CARD { cardType, by? }`,
  `LEVERAGE_HAND = { limit: 5 }`. Host discard timer = the room's round-end time limit
  (`settings.roundEndTimeoutMs`, full time; off = no limit); random card from `room.diceRng`
  (`session/discard.ts randomDiscard`); `Room.discardDeadlines`. UI `ui/game/discardPrompt.ts`.

## round-end card (#63)
Order of work (conductor): (1) engine, (2) session/host/log, (3) interface, (4) bot valuation,
(5) simulator statistics + variant scripts + smoke runs, (6) documents and guide.

Done:
- (1) Engine: `ROUND_END_CARD = { enabled, oreInstead: 'none'|'one'|'perMine' }` (config.ts);
  `rules/cardDeal.ts` (`startNextRound`, `dealFreeCards`, `settleCardDeal`, `oreChoiceOffered`,
  `oreInsteadAmount`); phase `'cardDeal'`; state `cardDeal?: { overstock: PlayerId[] }`,
  `freeCards?: { round, dealt: { player, card|null, ore }[] }` (kept until the next hand-out),
  `oreInstead?: PlayerId[]` (variant); `END_ACTIONS.take?: 'card'|'ore'`. Hooked in reducer
  (one-at-a-time path) and roundEndTogether.advance. PLACE_OVERSTOCK_PIECE allowed in cardDeal.
  applyEndTurn settles the ending player's own board part when the rule is on (equivalence).
  Tests: engine/__tests__/roundEndCard.test.ts (rule-off pinned against f8e386e: random bots seed 31 3p).
- (2 partial) save checks (PHASES, cardDeal/freeCards/oreInstead), link layout 5, normalize `take`,
  refusal words. Bots: smart/style `case 'cardDeal'` -> decideActions (Overstock placement).
  Test drivers everywhere use `whoseMove`/`playersOverHandLimit` first.

Next:
- (2) describe.ts log lines for the hand-out; events (free card animation); host: timer for a person's
  round-end Overstock placement (round-end time limit; timeout = stand-in bot's placement); pause the
  round-end seat timers while a discard is due (resume remaining time); session tests.
- (5) sim: per-player and per-card statistics, `roundEndTake` bot switch, three variant scripts in
  docs/bot-study/scripts/ (relative import), smoke runs with --players 2,3,4,5,6.
- (3) UI: free card notice, Overstock waiting line (done in controller words), Done button text.
- (4) situational card valuation (bots), strength comparison.
- (6) RULES.md, RULES_CHANGES.md #63 (between #62 and #64), guide.

Places where a new action type/field must be registered: see the hand-limit list in git history
(actions.ts, reducer.ts, legalActions listedForm, normalize, journal ACTION_TYPES, describe, events,
room TableEvent + save isTableEvent, hostSession onAct/applyMove, gameText labelFor, advice
explain/marks, play/__tests__/helpers gesturesFor).
