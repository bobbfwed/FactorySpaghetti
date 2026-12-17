# Progress: packages "hand-limit" (#62, done) and "round-end card" (#63, steps 1-3, 5, 6 done; 4 open)

Branch `wp/hand-limit`. Commit messages end with `(0.2.00)`. main (six players) merged at 37699fa.

## hand-limit (#62): done
- Engine `rules/handLimit.ts` (`playersOverHandLimit`, `discardMoves`, `whoseMove`), `DISCARD_CARD { cardType, by? }`,
  `LEVERAGE_HAND = { limit: 5 }`. Host discard time = the room's round-end time limit
  (`settings.roundEndTimeoutMs`, full time; off = no limit; commit d1c49fa); random card from `room.diceRng`
  (`session/discard.ts randomDiscard`); `Room.discardDeadlines`. UI `ui/game/discardPrompt.ts`.

## round-end card (#63)
Done:
- (1) Engine: `ROUND_END_CARD = { enabled, oreInstead: 'none'|'one'|'perMine' }`; `rules/cardDeal.ts`
  (`startNextRound`, `dealFreeCards`, `settleCardDeal`, `oreChoiceOffered`, `oreInsteadAmount`); phase
  `'cardDeal'`; state `cardDeal?: { overstock: PlayerId[] }`, `freeCards?: { round, dealt: { player, card|null, ore }[] }`,
  `oreInstead?: PlayerId[]`; `END_ACTIONS.take?: 'card'|'ore'`. Tests engine/__tests__/roundEndCard.test.ts.
- (2) Session: save checks, link layout 5, normalize `take`, refusal words, log lines (describe.ts
  `roundLines(before, after, names)`, `freeCardLines`, `dealtBy`), events `freeCard`, card record of free
  play-on-draw cards, host: a person's free Overstock under the round-end time limit (`timedTurnOf`,
  stand-in places on timeout), round-end limits pause while a discard is due (`roundEndPaused`,
  `seatPausedLeft`). Tests session/__tests__/roundEndCard.test.ts.
- (3) Interface (part): controller cardDeal step (Overstock placement, waiting line), `ui/game/freeCardNotice.ts`
  (notice strip), transition: free play-on-draw cards fly to the pile. The round-end Done label is unchanged
  (no room on a phone); the guide says what follows.
- (5) Simulator: `src/sim/cardStats.ts` (per player and per card kind; `GameRecord.cards`; report tables; JSON
  `cards`), bots' `cardWorth` property (BotFn), `Style.roundEndTake`, scripts
  docs/bot-study/scripts/variant-{no-free-card,ore-instead-one,ore-instead-per-mine}.ts. Tests src/sim/__tests__/cardStats.test.ts.
- (6) RULES.md, RULES_CHANGES.md #63, guide (cards #free-card, turn round-end, changes v0.71).
- Browser-check script: .claude/reports/2026-12-16-rules-071/round-end-card/makeSaves.ts.

Open:
- (4) Situational card valuation for the bots (one function for play/buy/discard/ore), speed measurement,
  strength comparison (`npm run sim -- --mode h2h`), Medium/Easy order. Today the bots use the fixed
  `cardWorth` table (smartBot.ts / styleBot.ts) for discard, buy (with `cardGain`) and the Ore choice.
- Interface: the 3D "card travels to each player" is the existing hand-growth animation; not tuned for 6 players.
