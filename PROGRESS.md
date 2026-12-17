# PROGRESS (work package three-to-win; remove in the last commit)

Brief: c:\Apps\Factory Spaghetti\.claude\reports\2026-12-16-rules-071\brief-three-to-win.md

## Done
- Engine/config: TESSERACTS_TO_WIN table + tesseractsToWin(); BonusKind, BONUS_KINDS, BONUS_TESSERACTS_NOT_USED + bonusInPlay(); new stacks and pool (123); ROUND_END_CARD.oreInstead 'minesPlusOne'.
- Bots: src/bots/winTarget.ts (tessNearness, withBonusesInPlay) used by smartBot (Hard/Medium/Easy) and styleBot; classic evaluateState uses tesseractsToWin.
- Interface, guide, introduction, advice, menu, log texts; memo keys include the player count.
- Tests: winTarget.test.ts (new), roundEndCard minesPlusOne, fingerprint, UI tesseracts, guide content and change log; re-pins and found cases for the new stacks (v070Stacks.ts helper for old files and pinned bot games).
- Docs: RULES.md, RULES_CHANGES.md #66/#67 (+ #63, #64 pointers), PLAN.md.
- Simulator reproduction: identical to the study (scratch three-to-win/sim-mirror-1001.json; summ.mjs).

## Next
- Full checks (typecheck, lint, test, build), H2H Hard/Medium/Easy at 5 and 6, control-character scan, remove this file, final commit.
