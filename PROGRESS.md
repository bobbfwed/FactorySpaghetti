# Progress: work package "hand-limit" (rules v0.71, #62)

Branch `wp/hand-limit`. Commit messages end with `(0.2.00)` (owner's change; earlier ones say 0.1.15).

## Done
- Engine: `LEVERAGE_HAND = { limit: 5 }` (config.ts); `rules/handLimit.ts` (overHandLimit,
  playersOverHandLimit, discardMoves, handLimitGate, applyDiscardCard); `DISCARD_CARD { cardType, by? }`
  (actions.ts); reducer gate before everything (DISCARD_PENDING / NO_DISCARD_DUE / CARD_NOT_IN_HAND);
  legalActions: discards only while anyone is over; isListedMove ROLL_DICE blocked too.
  A discard keeps the go-back record (and patches the discarder's hand in it). Tests: engine/__tests__/handLimit.test.ts.
- Session: normalize.ts, journal.ts ACTION_TYPES, describe.ts log line, hostSession (onAct fills `by`,
  bots discard first in nextBotTurn, fallback defaultDiscard, op timer paused while a discard is due),
  session/discard.ts `defaultDiscard` (newest card).
- Interface: gameText.ts (text view group 'discard'), play/controller.ts buildDiscard + view.discard
  (types.ts DiscardView), words.ts, advice explain/marks.

## Next
- Bots (smart, style, classic, showcase, random), session tests, UI prompt (table view), turn bar,
  rules docs (RULES.md, RULES_CHANGES.md #62, guide), fingerprint, browser-check script.

## Places where a new action type must be registered (for the next package)
- engine/actions.ts (interface + Action union), engine/reducer.ts dispatch switch
- session/normalize.ts, session/journal.ts ACTION_TYPES, session/describe.ts describeVerb
- app/gameText.ts labelFor, advice/explain.ts, advice/marks.ts (exhaustive switches; typecheck finds them)
