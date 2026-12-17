# PROGRESS (work package three-to-win; remove in the last commit)

Brief: c:\Apps\Factory Spaghetti\.claude\reports\2026-12-16-rules-071\brief-three-to-win.md

## Done
- config.ts: TESSERACTS_TO_WIN table + tesseractsToWin(); BonusKind, BONUS_KINDS, BONUS_TESSERACTS_NOT_USED + bonusInPlay(); new stacks and pool (123); ROUND_END_CARD.oreInstead 'minesPlusOne'.
- Engine: scoring.ts (tesseractCount ignores unused bonus, recomputeBonuses no holder, checkTesseractVictory), reducer END_TURN check, cardDeal oreInsteadAmount.
- save.ts: helpers on FINGERPRINT_EXCLUDED; revision 6 comment mentions #66/#67 (RULES_REVISION stays 6). Fingerprint test extended.
- Hard Bot port (smartBot.ts: tessNearness, styleForPlayerCount, endNear).
- advice (plan, explain, advise), play/words gameOverHow(reason, toWin), controller, roundEnd notes, app/gameText, hostSession log text.
- Variant script docs/bot-study/scripts/variant-ore-instead-mines-plus-one.ts.
- Sim run started: scratch three-to-win/sim-mirror-1001.json (300 games per count, seeds 1001-1300).

## Next
- UI: bonusInfo, pieces, rules, seats, tesseractFanfare, gameView, replayView, menuView, guide content (basics, more, turn, morePlays, changes, figures, factory), intro (content, flat), dev pages.
- Other bots (levelBots, styles, classic, greedy-table) check.
- Tests: new engine tests, re-pins (playerCounts, heavyLink, hardBotFingerprint, ...), UI text tests.
- RULES.md, RULES_CHANGES.md #66 #67 (+ pointers in #63, #64), PLAN.md, README body.
- Checks, H2H 5/6 players, control-char scan, remove this file.
