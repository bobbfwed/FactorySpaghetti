# PROGRESS (work package ore-choice; remove in the last commit)

Brief: .claude/reports/2026-12-16-rules-071/brief-ore-choice.md. Scratch: .claude/reports/2026-12-16-rules-071/ore-choice/.

## Done
- Engine default minesPlusOne; oreChoiceFor (not offered at the Ore cap); tests (engine/__tests__/roundEndCard.test.ts).
- Sim reproduction: mirror.txt equals the conductor's numbers exactly (and equals mirror-baseline.txt, the old switch).
- Bots: withRoundEndTake only when listed; pins switched off where needed; new pins TODAY_GAMES.
- Session: PROTOCOL 6; link layout 6 (oreInstead; revision 5 still read); RULES_REVISION 7; session/__tests__/oreInstead.test.ts.
- Interface: Ore button (turnBar oreInsteadButton, PlayView.oreInstead), note, countdown text, notice, log, text view, advice, rules reference, guide, change log.
- RULES.md, RULES_CHANGES.md #68 (+ pointer in #63), PLAN timers; sim scripts bots-ore-or-card.ts, variant-no-ore-choice.ts.
- Test links: makeLinks.ts and links.txt in the scratch folder.

## Next
- Full test run, build, head-to-head (Hard > Medium > Easy at 2/4/6), screenshots via headless Edge of dev/roundend.html, control-character scan, remove this file.

## Note
- [IO.File] with a relative path resolves against c:\Apps\Factory Spaghetti (not the worktree): one accidental edit of the main folder's src/ui/game/yourArea.ts was reverted at once (git checkout of that file only). Always use absolute paths.
