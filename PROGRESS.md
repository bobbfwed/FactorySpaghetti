# Progress: work package "hand-limit" (rules v0.71, #62)

Branch `wp/hand-limit`. Commit messages end with `(0.2.00)` (owner's change; the first commit said 0.1.15 nowhere, all say 0.2.00).

## Done
- Engine: `LEVERAGE_HAND = { limit: 5 }` (config.ts); `rules/handLimit.ts` (overHandLimit,
  playersOverHandLimit, discardMoves, handLimitGate, applyDiscardCard); `DISCARD_CARD { cardType, by? }`
  (actions.ts); reducer gate before everything (DISCARD_PENDING / NO_DISCARD_DUE / CARD_NOT_IN_HAND);
  legalActions: discards only while anyone is over; isListedMove ROLL_DICE blocked too; listedForm
  fills `by` = active player on a discard without one. A discard keeps the go-back record (and
  patches the discarder's hand in it). Tests: engine/__tests__/handLimit.test.ts. Two sweep tests
  (listedSweep, modules) lift the limit while they give a hand of all 13 cards.
- Session: normalize.ts, journal.ts ACTION_TYPES, describe.ts log line ("Bea discarded a Leverage
  card: Sink Hole"), events.ts `cardDiscarded` event (room.ts TableEvent + save.ts isTableEvent),
  cardPlays.ts entry with `discarded: true`, hostSession (onAct fills `by` from the seat and refuses
  another seat's; bots/autopilot discard first in nextBotTurn; fallback defaultDiscard; the op timer
  does not run while a discard is due), session/discard.ts `defaultDiscard` (newest card), rules
  fingerprint includes the limit. heavyLink lengths updated. Tests: session/__tests__/handLimit.test.ts.
- Bots: bots/handLimit.ts (leastWorthDiscard, cardGain); smart + style bots discard least worth and
  weigh purchases with a full hand; random/classic/show guard the roll. Drivers (sim runGames,
  tournament, table/botGame, backdrop reel, advice/moments) let the over-limit player move first.
  Tests: bots/__tests__/handLimit.test.ts.
- Interface: play/controller.ts buildDiscard + view.discard (types.ts DiscardView), words.ts,
  ui/game/discardPrompt.ts + .css (wired in tableGameView.ts), lockedView busyView hides it,
  gameText.ts (text view group 'discard', no roll / no operate prompts while due), gameView waiting
  line, cardPlaysPanel "Discarded by", table/transition.ts animates the card to the pile, advice
  explain/marks. Tests: play/__tests__/discard.test.ts.
- Docs: RULES.md (Leverage cards), RULES_CHANGES.md #62, guide cards.ts (#hand-limit section),
  basics.ts, turn.ts, changes.ts v0.71 entry, ui/game/rules.ts reference.
- Browser-check script: `.claude/reports/2026-12-16-rules-071/hand-limit/makeSaves.ts`
  (run `npx vite-node "<that path>"` from a repo root; prints two #save= links, writes two .fsgame files).

- Time limit (owner's change): `DISCARD_TIMEOUT_MS = 40_000` (config.ts, fixed: not a lobby
  setting). hostSession `updateDiscardTimers` (one timer per person over the limit, present or away;
  restarts when a further discard leaves them over), `onDiscardTimeout` -> `discardAtRandom` ->
  session/discard.ts `randomDiscard` (card index drawn from room.diceRng, which advances). Autopilot
  seats draw at random at once (botStep); bot seats use their own rule. `Room.discardDeadlines`
  (per seat; dropped by toSave, by a host takeover/resume via withoutSeatDeadlines, refused by
  linkCodec, checked in checkRoom). Timeout event `{ kind: 'timeout', what: 'discard' }`. Prompt shows a
  countdown ring + "If you do not choose in time, a card is discarded at random." Docs and guide
  (cards, changes, more.ts timers table, rules reference) say 40 seconds.

## Next (for the follow-up package "round-end card")
- A free card at the round end puts several non-active players over the limit at once: the engine,
  bots, host (nextBotTurn), drivers and the controller already handle any player in any phase.
- The discard time limit already covers several players at once (each their own timer).
- In a round end taken together, check the round-end seat timers while a discard is due
  (today a timer that fires then is refused with DISCARD_PENDING and re-armed).

## Places where a new action type must be registered
- engine/actions.ts (interface + Action union), engine/reducer.ts dispatch switch
- engine/rules/legalActions.ts listedForm (if the move names its player)
- session/normalize.ts, session/journal.ts ACTION_TYPES, session/describe.ts describeVerb (+ activeOf for `by`)
- session/events.ts (table events), session/room.ts TableEvent + session/save.ts isTableEvent (new event kinds)
- session/hostSession.ts onAct (who may send it, `by`) and applyMove (bot/timer checks)
- app/gameText.ts labelFor (+ GroupId/GROUPS), advice/explain.ts, advice/marks.ts (exhaustive switches; typecheck finds them)
- play/__tests__/helpers.ts gesturesFor (and ALL_ACTION_TYPES if random games reach it)
