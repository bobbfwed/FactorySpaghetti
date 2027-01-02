# Smart Bot improvement log

**Since 2026-11-28 the Smart Bot is the Hard Bot**, and the lobby offers three levels built on its procedure: Hard, Medium, and Easy. See the section "Hard, Medium, and Easy" at the end of this file.

Started 2026-11-27 on branch `wp/bots`. The Smart Bot is the bot with id `greedy` (`src/bots/greedyBot.ts`, procedure in `src/bots/smart/`). The bot as it was before this work is kept in the simulator as `greedy-classic` (`src/bots/classic/`); the lobby does not offer it.

## Where I am / what is next

Finished 2026-11-28. Kept: attempts 1, 3e, 4d, 5a, 5e, 6d, 7b, 8f, 9c, 10c, 11e. The final tables on fresh seeds are at the end of this file and in `docs/BOT_FINDINGS.md` (dated section). Improvements had levelled off (the last two rounds gained +0.04 and +0.03 x share), so I stopped. Open ideas not tried: a real search over the round-end combination of claims and upgrades (the simple version, 3g, was worse; done on 2026-12-30 for rules v0.72, a clear gain), opponent modelling for The Investor race, and a separate "easy" bot.

## What the Smart Bot does now

- **Draw and placement.** It draws from the stack whose remaining kinds it wants most (a Tesseract Factory while it has none, a Sphere Factory, a Power Plant when short of power), and puts the piece where its inputs face a Mine ore exit or a fitting output of its own buildings and its output faces one of its own inputs. A touching building of another player counts as neutral, since nothing crosses between players.
- **Claims and Control Modules.** At the round end it chooses its claim and its upgrades together as one plan (since 2026-12-30, rules v0.72, see "One amount of upgrades at the round end" at the end; before, the best claim first and then the best upgrades), by the change in what its modules are worth: expected runs over the remaining rounds (dice odds for each module with the current and, as the next Mine nears, the next number of Mines; numbers below the number of Mines never fire) × what a run is worth × how much of the recipe actually reaches the building (a Mine, its own building or belts, its own teleporter) × whether the output is carried away; plus the Bonus Tesseracts: The Investor (highest module, 10+; it climbs one module towards 18), Factory Empire (six or more buildings; one more building is worth extra), and its first Tesseract Factory.
- **Belts.** It lays a planned shortest route (from any Mine ore exit, any output of its own without a teleporter, or the open end of its own chain) to the most valuable input nothing feeds yet, at most 4 belts, continuing the same chain over several turns; and, for Belt Weaver, a deliberately long chain when it has the belts for one (search capped at 1,500 steps).
- **Meeple.** It goes where the round end pays most: collecting and running one of its own buildings (it completes a recipe from the inventory when the product is worth more than what goes in), a Mine's resource point, or a Mine's upgrade point (valued by the best claim or upgrade the credits buy).
- **Teleporters** (one per input): only where they add something — an input its belts and Mines do not reach, or the output of a building whose output nothing carries away — and reluctantly (appetite 0.2).
- **Leverage cards** (since 2026-12-16, see "Leverage cards from the position" at the end). It judges every card by what it does in the current position, now and over its next turn or two, and uses that one worth to play, buy, discard, and (simulator variant) choose between the free card and Ore. Until then: it rarely bought them (only when the cards left were worth well over the price on average); a card in hand was played when its exact effect was worth it (a claim by Short Sale, an upgrade with Production Increase, a teleporter by R&D Tax Write-Off, a Sphere, and so on).
- **Mines.** It buys the next Mine when the change of dice favours its modules over its opponents', it wants the stacks the Mine opens, and it can pay while keeping the materials for its next recipe.
- **Activated factories.** On a roll it runs a factory only when the product is worth more than the inputs and Power Tokens it uses, and chooses what a teleporter supplies.
- **One Tesseract from the win** it values Power Tokens and the last run's inputs much more.

## How every attempt is measured

**The yardstick.** The six play-style bots (Planner, Mine Rusher, Card Shark, Bonus Hunter, Hoarder, Teleporter), unchanged during this work apart from the Teleporter fix in their belt routes, which was made first, before any measurement.

**The test (`--mode gauntlet`).** The bot under test sits alone at a table of play-style bots: at 2 players against one style, at 3 against two, at 4 against three. Each seed uses one table of distinct styles (the tables are cycled in order, so every combination comes up equally often) and the bot under test sits in every seat of it. So one seed is 2 + 3 + 4 = 9 games.

**Paired.** The candidate and the current Smart Bot play exactly the same games: same seed (board, stacks, and dice), same opponents in the same seats, same seat for the bot under test. The difference is measured game by game.

**The score.** A win counts as "times the even share": a win at 2 players is worth 2, at 3 players 3, at 4 players 4 (a shared win is split), so a bot exactly as good as its table scores 1.0 at every player count and every game weighs alike. The pooled score over all three player counts is the main number; the per-player-count rates are reported too.

**Noise** (measured before the decision rule was fixed): see the table below.

**Decision rule** (fixed after the noise measurement below, before any attempt after attempt 2 was judged):

1. Stage 1: the candidate and the current bot play the paired gauntlet on 120 seeds (1,080 pairs: 240 at 2 players, 360 at 3, 480 at 4). Tuning seeds start at 400000 and every stage uses a block not used before.
2. If the pooled paired difference is at or below 0, the candidate is **dropped**.
3. If the 95% interval of the pooled paired difference lies wholly above 0, the candidate is **kept**.
4. Otherwise (positive but the interval includes 0) it gets a stage 2 on 120 fresh seeds, and is kept only if the interval over both stages together (2,160 pairs) lies wholly above 0. No third stage.
5. A kept change must also not make any single player count clearly worse (its own 95% interval wholly below 0), must not cause a single unfinished game or refused move, and must keep the decision time within the limits (median under 25 ms, worst under 200 ms on this machine).
6. Several candidates may be measured in one run against the same current bot. Only the best qualifying one is kept; the others are measured again on top of the new bot, since changes interact.

The two-stage rule raises the chance of keeping a useless change somewhat above 2.5%; that is accepted for speed and stated here. The final tables are played on fresh seeds (from 900000) that no attempt used.

## Noise

The unchanged bot (attempt 1's version, which plays like the Planner) in the gauntlet on disjoint blocks of 100 seeds (900 games each: 200 at 2 players, 300 at 3, 400 at 4). `npm run sim -- --mode gauntlet --bots greedy --players 2,3,4 --seeds 100 --start S --jobs 4`, S = 200000, 201000, 202000, 203000; plus the same bot's games in two other runs.

| Seeds | 2 players | 3 players | 4 players | Pooled (x share, ± 95%) |
|---|---|---|---|---|
| 200000–200099 | 48.5% | 28.7% | 26.0% | 0.964 ± 0.097 |
| 201000–201099 | 51.5% | 32.7% | 26.8% | 1.031 ± 0.099 |
| 202000–202099 | 53.5% | 36.0% | 25.3% | 1.047 ± 0.098 |
| 203000–203099 | 54.0% | 35.0% | 27.5% | 1.079 ± 0.100 |
| 300000–300099 (attempt 2 run) | 51.5% | 32.3% | 23.8% | 0.974 ± 0.096 |

The same bot moves by 5.5 points at 2 players, 7.3 points at 3 players, and 3.7 points at 4 players between seed blocks of this size (pooled 0.964 to 1.079), purely on the seeds. One block of 100 seeds cannot tell apart changes smaller than about 0.1 x share.

The paired test removes part of that: in attempt 2 (900 pairs) the 95% interval of the paired pooled difference was about ± 0.12 x share; the unpaired intervals of the two bots were each ± 0.10, so an unpaired comparison would have had about ± 0.14. The gain from pairing is modest because a changed decision soon makes the two games different; most of the noise is in the play itself, not in the seed.

## Randomness in the bots (checked 2026-11-28, on a note from the conductor)

What I found, by searching `src/` for `Math.random`:
- **The classic Smart Bot** (`greedyBot.ts` before this work) put `Math.random` dice into its roll request. Fixed at the start of this work (commit 99d27e8): its dice now come from the state (`styles/dice.ts` `stateDice`), as the style bots' already did.
- **Random Bot** (`randomBot.ts`) used `Math.random` both for its roll request and to pick its move. Now the move is picked by a generator seeded with a hash of the state, and the dice come from `stateDice`. Because the choice is a function of the state, taking back a belt laid this turn (which restores the state exactly) would make it lay the same belt again forever, so this-turn take-backs (`REMOVE_BELT` of a belt laid this turn, `UNDO_BELTS`) are left out of its choices when anything else is listed.
- `styles/dice.ts` and `styles/styleBot.ts` only *mention* `Math.random` in comments (saying it is not used). `src/table/botGame.ts` (the dev harness, left alone) already rolls seeded dice. `src/ui/game/sound.ts` uses it for a sound offset, which is not game state.

Where a bot's dice really come from:
- **Live game**: the host fills in the dice from the seeded stream in the room; a bot's roll request carries dice that are ignored (`hostSession.botStep` even sends `rolls: []` as its fallback).
- **Tournament runner** (`sim/tournament.ts` `playGame`): rolls from `diceStream(seed)` itself and never asks the bot.
- **Headless runner** (`sim/runGames.ts`, used by older engine tests): used the bot's own dice, so games of the classic Smart Bot and of Random Bot differed from run to run. Now it rolls from `diceStream(seed)` like the tournament.

Guards: `src/bots/__tests__/determinism.test.ts` plays the same seed twice for every bot kind (lobby and simulator-only) and checks the two games are identical, checks the same for `runGames`, and scans every source file in `src/bots` and `src/sim` (comments removed) for a call to `Math.random`.

**Does anything have to be re-measured?** No. Every measurement in this log was made with the tournament runner, which rolls the dice itself from the seed, and none of the bots measured (the play styles, the new Smart Bot, the classic Smart Bot) used `Math.random` for anything but the ignored roll request; Random Bot was never measured. The paired runs are reproducible: the determinism test confirms it for each bot.

Also from the note: the classic bot's `!claims.some(c => c.ownerId !== me)` (its `bestUnlockableClaimValue`) counts an unclaimed Tesseract Factory as one it could claim. That is what the function means ("a Tesseract Factory I may claim": unclaimed or already mine), so it is intended; the classic bot is kept frozen for comparison either way.

## Attempts

| # | What was tried | Command (seeds) | Before → after | Kept? |
|---|---|---|---|---|
| 1 | Replace the one-move look-ahead (score every legal move with a 7-term state score, take the best) with the plan-following procedure of the play-style bots, copied into `src/bots/smart/` with the balanced weights. This is the B4–B6 step of the plan in one go, because that procedure already scores expected production (dice odds for each Control Module with the current and the next number of Mines), supply connectivity (what reaches each input: a Mine, my own building, my own belts, my Teleporter, through the engine's own predicates) and power balance (a Power Token is worth more when short) — attempt 2 checks each part separately. | `--mode gauntlet --bots greedy,greedy-classic --seeds 60 --start 100000 --jobs 6 --timing` (540 pairs) | classic 0.198 → 1.102 x share; 2p 5.8% → 58.3%, 3p 6.1% → 36.1%, 4p 6.3% → 27.1%; paired difference +0.904 (95% +0.758 to +1.049) | **kept** |
| 2a | Ablation: expected production without the dice odds (every reachable sum equally likely) | `--mode gauntlet --bots greedy,no-dice,no-supply,no-power --seeds 100 --start 300000` (900 pairs each) | with 0.974 → without 0.730 x share; the dice odds are worth +0.244 (95% +0.122 to +0.367) | the feature stays |
| 2b | Ablation: supply connectivity off (every building counted as half fed) | same run | with 0.974 → without 0.847; worth +0.128 (95% +0.007 to +0.249) | the feature stays |
| 2c | Ablation: power balance off (a flat Power Token value) | same run | with 0.974 → without 1.042; worth −0.068 (95% −0.184 to +0.049) | not shown to help, not shown to hurt; left as it is (removing it would itself be a change that must clear the rule) |
| 3a | End-game thrift: in the last 1.5 rounds buy no belts, teleporters, cards, or Mines | batch 1: `--mode gauntlet --bots greedy,thrift,epower,bonus,bonusfull,deny --import cand/batch1.ts --seeds 120 --start 400000 --jobs 6` (1,080 pairs each) | 0.988 → 0.975; candidate − current −0.013 (95% −0.037 to +0.011) | dropped (not better) |
| 3b | End-game power value: Power Tokens worth less as the board runs out (they score no points) | batch 1 | 0.988 → 1.019; +0.031 (95% +0.001 to +0.062) | qualified, but a smaller gain than 3e; measured again on top of 3e (attempt 4) |
| 3c | Bonus weights of the Bonus Hunter without Belt Weaver (Investor 1.5, Factory Empire 1.3, one more building worth 4, meeple upgrade point +3) | batch 1 | 0.988 → 1.331; +0.344 (95% +0.222 to +0.465) | superseded by 3e |
| 3d | Take a Bonus Tesseract away from another player: extra worth 0.5 × a Tesseract × (0.5 + 0.25 × their count) | batch 1 | 0.988 → 1.010; +0.022 (95% −0.035 to +0.079) | inconclusive; measured again on top of 3e |
| **3e** | **The Bonus Hunter's weights in full** (3c plus Belt Weaver 1.2: long chains, routes up to 6 belts) | batch 1 | 0.988 → **1.450**; **+0.462 (95% +0.341 to +0.583)**; 2p 49.6% → 82.1%, 3p 33.1% → 51.1%, 4p 24.6% → 32.3% | **kept** (commit 77aa802). Worst decision 175 ms in a 4-player game with the machine fully loaded; median 0.35 ms |
| 3f | Hurry when ahead: empty the shortest stack when 4+ points ahead | batch 2 (same seeds, paired with batch 1's games: `--merge b1.json,b2.json`) | 0.988 → 0.974; −0.014 (95% −0.073 to +0.046) | dropped |
| 3g | Plan the Mine credits: judge a claim together with the upgrade its leftover credits buy, against upgrades only | batch 2 | 0.988 → 0.867; **−0.121 (95% −0.218 to −0.024)**, 2p −10.8 points | dropped (worse) |
| 3h | End-game points: in the last round value materials at their points only | batch 2 | 0.988 → 0.965; −0.023 (95% −0.050 to +0.004) | dropped |
| 3i | Placement denial: keep a drawn building away from where it fits another player (weight 0.5) | batch 2 | 0.988 → 0.995; +0.007 (95% −0.072 to +0.087) | inconclusive; measured again on top of 3e |
| 4a | End-game power value (3b) again, on top of 3e | batch 3: `--mode gauntlet --bots greedy,epower,deny,placedeny,closer,bonusplus --import cand/batch3.ts --seeds 120 --start 401000 --jobs 7` | 1.440 → 1.422; −0.018 (95% −0.048 to +0.012) | dropped (its earlier small gain did not survive 3e) |
| 4b | Bonus denial (3d) again | batch 3 | 1.440 → 1.459; +0.019 (95% −0.001 to +0.040) | inconclusive; again on top of 4d |
| 4c | Placement denial (3i) again | batch 3 | 1.440 → 1.470; +0.031 (95% −0.051 to +0.112); at 4 players 27.9% → 31.9% (+4.0, 95% +0.3 to +7.7) | inconclusive; again on top of 4d |
| **4d** | **Closer**: holding 3 Tesseracts (real + bonus) and a Tesseract Factory, a Power Token is worth twice as much when short of the 3 the last run needs, and a missing Sphere / Plate for it is worth more | batch 3 | 1.440 → **1.501**; **+0.061 (95% +0.010 to +0.112)** | **kept** (commit 3703693) |
| 4e | Stronger bonus weights (Investor 2.0, Factory Empire 1.7, a building 5) | batch 3 | 1.440 → 1.519; +0.080 (95% −0.007 to +0.167) | inconclusive; again on top of 4d |
| 4f | Investor lock: extra 0.4 × the Investor's worth for reaching 18 while leading | batch 4 (same seeds, `--merge b3.json,b4.json`) | 1.440 → 1.488; +0.048 (95% −0.019 to +0.115) | inconclusive; again on top of 4d |
| 4g | End-game thrift (3a) again | batch 4 | 1.440 → 1.424; −0.016 (95% −0.030 to −0.002) | dropped (worse) |
| 4h | End-game points (3h) again | batch 4 | 1.440 → 1.348; **−0.092 (95% −0.127 to −0.056)** | dropped (worse: the bot needs its plan premium to the very end) |
| **5a** | **Stronger bonus weights** (4e) on top of 4d | batch 5: `--mode gauntlet --bots greedy,bonusplus,lock,placedeny,deny,weave1500 --import cand/batch5.ts --seeds 120 --start 402000 --jobs 8` | 1.468 → **1.580**; **+0.112 (95% +0.025 to +0.199)**; 3p +4.7, 4p +3.5 points | **kept** (commit 6b788f3) |
| 5b | Investor lock (4f) on top of 4d | batch 5 | 1.468 → 1.563; +0.095 (95% +0.026 to +0.165), but 2p −2.9 points (95% −5.6 to −0.2) | not kept: makes 2 players clearly worse (rule 5); again on top of 5a |
| 5c | Placement denial (3i, 4c) on top of 4d | batch 5 | 1.468 → 1.499; +0.031 (95% −0.048 to +0.111) | dropped: third inconclusive measurement |
| 5d | Bonus denial (3d, 4b) on top of 4d | batch 5 | 1.468 → 1.494; +0.026 (95% −0.000 to +0.052) | inconclusive (small but always positive); again on top of 5a |
| **5e** | **Belt Weaver search budget 1500 steps instead of 6000** (speed) | batch 5 | 1.468 → 1.465; −0.003 (95% −0.014 to +0.008) | **kept for speed** (commit 07d5c34): no measurable loss, and failed Belt Weaver searches were the slowest decisions |

### Weight sweep (each tunable one step up and one step down from the current bot)

| # | What was tried | Command (seeds) | Before → after | Kept? |
|---|---|---|---|---|
| 6a | Mine appetite 0.4 → 0.7 | batch 6: `--mode gauntlet --bots greedy,mine+,mine-,tele+,tele-,card+,card-,deny,lock --import cand/sweep1.ts --seeds 120 --start 403000 --jobs 8` | 1.610 → 1.601; −0.009 (95% −0.032 to +0.014) | dropped |
| 6b | Mine appetite 0.4 → 0.1 | batch 6 | 1.610 → 1.604; −0.006 (95% −0.016 to +0.003) | dropped |
| 6c | Teleporter appetite 0.5 → 0.8 | batch 6 | 1.610 → 1.569; −0.042 (95% −0.107 to +0.024) | dropped |
| **6d** | **Teleporter appetite 0.5 → 0.2** | batch 6 | 1.610 → **1.756**; **+0.146 (95% +0.084 to +0.208)**; 3p +6.1, 4p +4.8 points | **kept** (commit 2fd2f69) |
| 6e | Card appetite 0.35 → 0.6 | batch 6 | 1.610 → 1.466; **−0.144 (95% −0.216 to −0.073)** | dropped (worse) |
| 6f | Card appetite 0.35 → 0.1 | batch 6 | 1.610 → 1.747; +0.137 (95% +0.044 to +0.230); 4p +6.3 points | qualified, smaller than 6d; measured again on top of 6d |
| 6g | Bonus denial, fourth time | batch 6 | 1.610 → 1.617; +0.006 (95% −0.007 to +0.020) | dropped: never shown to help in four measurements |
| 6h | Investor lock, third time | batch 6 | 1.610 → 1.637; +0.027 (95% −0.041 to +0.094) | dropped: inconclusive again |
| 7a | Card appetite 0.35 → 0.1, on top of 6d | batch 8: `--mode gauntlet --bots greedy,card-,card0,tele0 --import cand/batch8.ts --seeds 120 --start 404000 --jobs 6` | 1.677 → 1.801; +0.124 (95% +0.034 to +0.214) | qualified; 7b slightly better |
| **7b** | **Card appetite 0.35 → 0** (a card is bought only when the cards left are worth more than 1.7 times the price on average) | batch 8 | 1.677 → **1.809**; **+0.132 (95% +0.041 to +0.224)**; 3p +6.4 points | **kept** (commit below) |
| 7c | Teleporter appetite 0.2 → 0.05 | batch 8 | 1.677 → 1.715; +0.038 (95% −0.012 to +0.088) | inconclusive; measured again on top of 7b |
| 8a | Power Token value 1.2 → 1.6 | batch 9: `--mode gauntlet --bots greedy,power+,power-,look+,look-,upg+,upg-,bonus++,weaver+,weaver-,tele0 --import cand/sweep2.ts --seeds 120 --start 405000 --jobs 8` | 1.821 → 1.955; +0.133 (95% +0.025 to +0.242) | qualified, smaller than 8f; again on top of 8f |
| 8b | Power Token value 1.2 → 0.9 | batch 9 | 1.821 → 1.773; −0.048 (95% −0.154 to +0.058) | dropped |
| 8c | Next-Mine dice look-ahead 0.5 → 0.9 | batch 9 | 1.821 → 1.844; +0.022 (95% −0.028 to +0.072) | dropped (inconclusive) |
| 8d | Next-Mine dice look-ahead 0.5 → 0.2 | batch 9 | 1.821 → 1.805; −0.017 (95% −0.057 to +0.024) | dropped |
| 8e | Meeple upgrade-point bias 3 → 5 | batch 9 | 1.821 → 1.648; **−0.173 (95% −0.262 to −0.084)** | dropped (worse) |
| **8f** | **Meeple upgrade-point bias 3 → 1** | batch 9 | 1.821 → **2.074**; **+0.253 (95% +0.161 to +0.345)**; 3p +5.3, 4p +10.4 points | **kept** (commit below) |
| 8g | Bonus weights up again (Investor 2.5, Factory Empire 2.1, a building 6) | batch 9 | 1.821 → 1.867; +0.045 (95% −0.032 to +0.122) | dropped (inconclusive) |
| 8h | Belt Weaver weight 1.2 → 1.6 | batch 9 | identical games (the weight above 1 changes no decision) | dropped |
| 8i | Belt Weaver weight 1.2 → 0.6 (no deliberate long chains) | batch 9 | 1.821 → 1.779; −0.043 (95% −0.146 to +0.061) | dropped |
| 8j | Teleporter appetite 0.2 → 0.05 (7c again) | batch 9 | 1.821 → 1.935; +0.114 (95% +0.060 to +0.168) | qualified, smaller than 8f; again on top of 8f |
| 9a | Meeple upgrade-point bias 1 → 0 | batch 10: `--mode gauntlet --bots greedy,upg0,upgneg,power+,tele0 --import cand/batch10.ts --seeds 120 --start 406000 --jobs 8` | 1.936 → 1.894; −0.042 (95% −0.112 to +0.029) | dropped |
| 9b | Meeple upgrade-point bias 1 → −1 | batch 10 | 1.936 → 1.840; −0.096 (95% −0.190 to −0.003) | dropped (worse) |
| **9c** | **Power Token value 1.2 → 1.6** (8a again) | batch 10 | 1.936 → **2.092**; **+0.156 (95% +0.060 to +0.251)**; 4p +5.6 points | **kept** (commit below) |
| 9d | Teleporter appetite 0.2 → 0.05 (third time) | batch 10 | 1.936 → 2.053; +0.117 (95% +0.069 to +0.165) | qualified, smaller than 9c; again on top of 9c |
| 10a | Teleporter appetite 0.2 → 0.05 (fourth time) | batch 11: `--mode gauntlet --bots greedy,tele0,power++,route4,route8 --import cand/batch11.ts --seeds 120 --start 407000 --jobs 8` | 2.087 → 2.106; +0.019 (95% −0.029 to +0.066) | dropped (its gain was taken by 9c) |
| 10b | Power Token value 1.6 → 2.0 | batch 11 | 2.087 → 2.117; +0.030 (95% −0.077 to +0.136) | dropped (inconclusive) |
| **10c** | **Belt routes of at most 4 belts instead of 6** | batch 11 | 2.087 → **2.130**; **+0.043 (95% +0.005 to +0.080)** | **kept** (commit below) |
| 10d | Belt routes of at most 8 belts | batch 11 | identical but for one game: +0.000 (95% −0.018 to +0.018) | dropped |
| 11a | Belt routes of at most 3 belts | batch 12: `--mode gauntlet --bots greedy,route3,breadth6,breadth4,inv1.6,emp1.4,nocloser --import cand/batch12.ts --seeds 120 --start 408000 --jobs 8` | 2.159 → 2.208; +0.049 (95% −0.000 to +0.098) | not kept: the interval touches 0 (stopped before a stage 2, see below) |
| 11b | One more building worth 5 → 6 | batch 12 | 2.159 → 2.074; −0.085 (95% −0.161 to −0.010) | dropped (worse) |
| 11c | One more building worth 5 → 4 | batch 12 | 2.159 → 2.122; −0.037 (95% −0.093 to +0.019) | dropped |
| 11d | The Investor weight 2.0 → 1.6 | batch 12 | 2.159 → 2.053; −0.106 (95% −0.194 to −0.019) | dropped (worse) |
| **11e** | **Factory Empire weight 1.7 → 1.4** | batch 12 | 2.159 → **2.192**; **+0.032 (95% +0.005 to +0.060)** | **kept** (commit 04eb859) |
| 11f | Check: closer (4d) switched off again, after all the weight changes | batch 12 | 2.159 → 2.156; −0.004 (95% −0.042 to +0.035) | closer stays: switching it off is not better (its effect is now too small to see) |

**Stopping.** The last two rounds gained +0.043 and +0.032 x share, against +0.13 to +0.25 for the sweep steps before them, and most candidates in them were dropped; the sweep has reached a plateau around these weights. The final tables below are played on fresh seeds (from 900000) that no attempt used.

## Final tables (fresh seeds, the bot as committed in 4407bf5)

Commands (all with `--jobs 8`):
- Gauntlet: `npm run sim -- --mode gauntlet --bots greedy,greedy-classic --players 2,3,4 --seeds 150 --start 900000` (2,700 games)
- Head-to-head: `npm run sim -- --mode h2h --bots greedy,greedy-classic --players 2,3,4 --seeds 60 --start 910000` (960 games)
- Mixed field: `npm run sim -- --mode all --bots planner,mineRusher,cardShark,bonusHunter,hoarder,teleporter,greedy --players 2,3,4 --seeds 3 --start 920000` and the same with `greedy-classic` (861 games each, the same seeds and tables)
- Stand-in: `npm run sim -- --mode takeover --bots greedy,greedy-classic --players 2,3,4 --seeds 40 --start 930000` (720 games)

Cells: win rate (95% Wilson interval), games. Every one of the 6,102 games finished (2,206 + 880 + 678 + 632 + 549 by four Tesseracts, the rest by the board running out); none hit the move limit and no bot sent a move the engine refused.

Paired, in the gauntlet: new minus classic +82.7 points at 2 players (95% +78.4 to +87.0), +70.2 at 3 (+65.9 to +74.6), +46.8 at 4 (+42.4 to +51.3); pooled 2.079 against 0.176 x share, +1.902 (95% +1.809 to +1.995), 1,350 pairs.

### Against the play styles (gauntlet)

| Bot | 2 players | 3 players | 4 players |
|---|---|---|---|
| Smart Bot (new) | 88.7% (85–92), 300 | 75.1% (71–79), 450 | 52.5% (49–56), 600 |
| Smart Bot (classic) | 6.0% (4–9), 300 | 4.9% (3–7), 450 | 5.7% (4–8), 600 |

### By opponent style (games in which that style sat at the table)

| Style | new 2p | classic 2p | new 3p | classic 3p | new 4p | classic 4p |
|---|---|---|---|---|---|---|
| planner | 98.0% (90–100), 50 | 8.0% (3–19), 50 | 74.7% (67–81), 150 | 6.0% (3–11), 150 | 55.9% (50–61), 320 | 5.3% (3–8), 320 |
| mineRusher | 98.0% (90–100), 50 | 2.0% (0–10), 50 | 82.0% (75–87), 150 | 2.7% (1–7), 150 | 53.4% (48–59), 296 | 5.1% (3–8), 296 |
| cardShark | 90.0% (79–96), 50 | 0.0% (0–7), 50 | 76.0% (69–82), 150 | 6.0% (3–11), 150 | 53.7% (48–59), 296 | 5.7% (4–9), 296 |
| bonusHunter | 46.0% (33–60), 50 | 0.0% (0–7), 50 | 58.0% (50–66), 150 | 4.7% (2–9), 150 | 37.5% (32–43), 296 | 6.4% (4–10), 296 |
| hoarder | 100.0% (93–100), 50 | 22.0% (13–35), 50 | 80.0% (73–86), 150 | 4.0% (2–8), 150 | 55.4% (50–61), 296 | 6.4% (4–10), 296 |
| teleporter | 100.0% (93–100), 50 | 4.0% (1–13), 50 | 80.0% (73–86), 150 | 6.0% (3–11), 150 | 58.8% (53–64), 296 | 5.1% (3–8), 296 |

### Head-to-head, new against classic (share of games won by the new bot's seats; each fills half the seats)

| Players | Games | New wins | 95% CI | 2p seat order / 3–4p tables |
|---|---|---|---|---|
| 2 | 120 | 120.0 (100.0%) | 96.9–100.0% | new starting: 100.0% of 60; new second: 100.0% of 60 |
| 3 | 360 | 353.0 (98.1%) | 96.0–99.1% | new alone vs classics: 99.4% of 180; classic alone vs news: 3.3% of 180 |
| 4 | 480 | 439.0 (91.5%) | 88.6–93.6% | new alone vs classics: 91.7% of 240; classic alone vs news: 8.8% of 240 |

### Mixed field (new): every table of distinct bots among the six styles and the Smart Bot (new), every seat

| Bot | 2 players | 3 players | 4 players |
|---|---|---|---|
| greedy | 86.1% (71–94), 36 | 83.0% (76–88), 135 | 49.6% (43–56), 240 |
| bonusHunter | 80.6% (65–90), 36 | 52.6% (44–61), 135 | 31.3% (26–37), 240 |
| planner | 41.7% (27–58), 36 | 24.4% (18–32), 135 | 22.5% (18–28), 240 |
| mineRusher | 36.1% (22–52), 36 | 24.4% (18–32), 135 | 21.3% (17–27), 240 |
| cardShark | 44.4% (30–60), 36 | 18.5% (13–26), 135 | 17.5% (13–23), 240 |
| hoarder | 27.8% (16–44), 36 | 18.5% (13–26), 135 | 20.8% (16–26), 240 |
| teleporter | 33.3% (20–50), 36 | 11.9% (7–18), 135 | 12.1% (9–17), 240 |

### Mixed field (classic): every table of distinct bots among the six styles and the Smart Bot (classic), every seat

| Bot | 2 players | 3 players | 4 players |
|---|---|---|---|
| bonusHunter | 86.1% (71–94), 36 | 68.1% (60–75), 135 | 39.6% (34–46), 240 |
| planner | 55.6% (40–70), 36 | 37.8% (30–46), 135 | 30.4% (25–37), 240 |
| cardShark | 61.1% (45–75), 36 | 34.8% (27–43), 135 | 26.7% (21–33), 240 |
| mineRusher | 52.8% (37–68), 36 | 39.3% (31–48), 135 | 27.1% (22–33), 240 |
| hoarder | 44.4% (30–60), 36 | 23.0% (17–31), 135 | 27.5% (22–33), 240 |
| teleporter | 50.0% (34–66), 36 | 23.0% (17–31), 135 | 18.8% (14–24), 240 |
| greedy-classic | 0.0% (0–10), 36 | 7.4% (4–13), 135 | 5.0% (3–9), 240 |

### Stand-in: taking over a seat of a play-style table at a seeded move 150–450

| Bot | 2 players | 3 players | 4 players | unfinished | refused moves |
|---|---|---|---|---|---|
| greedy | 58.8% (48–69), 80 | 53.3% (44–62), 120 | 34.4% (27–42), 160 | 0 | 0 |
| greedy-classic | 33.8% (24–45), 80 | 17.5% (12–25), 120 | 13.1% (9–19), 160 | 0 | 0 |

Stand-in, paired (the same game, the same seat, the same move to take over): new minus classic +25.0 points at 2 players (95% +15.5 to +34.5), +35.8 at 3 (+26.3 to +45.3), +21.3 at 4 (+12.8 to +29.7); 360 pairs. No stand-in game was left unfinished or had a refused move.

### Speed

One process on an otherwise idle machine, the gauntlet on seeds 940000–940005 with `--timing` (milliseconds per decision; decisions per own turn include the round-end turns' decisions):

| Bot | Players | Decisions | Median | 95th percentile | Worst | Decisions per turn |
|---|---|---|---|---|---|---|
| new | 2 | 1,929 | 0.13 | 1.30 | 11.3 | 8.3 |
| classic | 2 | 1,735 | 0.10 | 10.16 | 83.6 | 6.4 |
| new | 3 | 2,657 | 0.11 | 1.64 | 16.5 | 8.5 |
| classic | 3 | 2,342 | 0.08 | 12.34 | 116.2 | 6.6 |
| new | 4 | 3,751 | 0.18 | 3.14 | 29.4 | 8.9 |
| classic | 4 | 2,818 | 0.09 | 16.95 | 133.7 | 6.7 |

Twenty more 4-player games (the new bot against three styles) gave a median of 0.20 ms, a 95th percentile of 3.1 ms, and a worst decision of 22.6 ms. On a machine running 12 simulator processes at once the worst decisions were several times slower (before attempt 5e and the memoised long-route search, failed Belt Weaver searches took up to about 560 ms there; after them the worst seen under that load was about 75 ms). The bot makes about 2 more decisions per turn than the classic bot: it takes more of the round-end steps (claims, Mine-credit upgrades, free upgrades, collect, run) one by one; it never repeats a move pair (no game stalled).

## After the review (2026-11-28): card purchases judged on public knowledge only

An independent review of the merge found one thing: the Smart Bot and the play-style bots valued a Leverage card purchase by averaging over the cards left in the deck. The deck's order was never read, but its contents are not public either, because the other players' hands are hidden. The bots now average over the deck and the other players' hands together (`cardsABuyMayBring` in `src/bots/styles/analysis.ts`), which is exactly what a player who watched the discard pile can know. Test: `src/bots/__tests__/hiddenCards.test.ts`.

The final gauntlet replayed on the same seeds (`npm run sim -- --mode gauntlet --bots greedy --players 2,3,4 --seeds 150 --start 900000`, 1,350 games, none unfinished, no refused move):

| | 2 players | 3 players | 4 players |
|---|---|---|---|
| Before the change | 88.7% | 75.1% | 52.5% |
| After the change | 88.7% (85–92) | 74.9% (71–79) | 51.8% (48–56) |

No measurable change. The other tables above were not rerun.

## Hard, Medium, and Easy (2026-11-28, branch `wp/levels`)

### Progress

Done. The lobby offers exactly three bots: **Easy Bot** (`easy`), **Medium Bot** (`medium`), and **Hard Bot** (`greedy`, the Smart Bot above under a new name, move for move unchanged). The six play styles, Random Bot, and the classic bot stay in the simulator and keep playing in older rooms and saves. Two strength targets are not met (Hard against Medium, and the 3-player split); the reason and the owner's choice are under "What the targets need" below.

### What the levels do differently

All three run the same procedure (`src/bots/smart/smartBot.ts`). The differences are switches in `SmartConfig` (`src/bots/smart/config.ts`); at the Hard Bot's values (`HARD_LEVEL`) they change nothing, and `src/bots/__tests__/hardBotFingerprint.test.ts` checks that six fixed Hard Bot games are identical move for move to the bot before this work (hashes taken at commit 1e70cf0).

| Switch | What it does | Hard | Medium | Easy |
|---|---|---|---|---|
| `bonusWeight` | Bonus Tesseracts as a multiple of 23 (a real Tesseract is worth 37 + 6 per Tesseract held to the bot) | Investor 2.0, Belt Weaver 1.2, Factory Empire 1.4 | 1.5 / 0.6 / 1.4 | 0.25 / 0.2 / 0.25 |
| Belt Weaver chain | a deliberately long chain when Belt Weaver ≥ 1 | yes | no | no |
| `investorClimb` | The Investor is worth something on the way up to Control Module 18 (1), or only while the bot holds the highest module (0: it races the leader but does not climb for its own sake) | 1 | 0 | 0 |
| `breadth` | worth of one more building | 5 | 5 | 1.5 |
| `home` | a narrow view: buildings farther than `radius` from its two starting buildings count `outside` × their worth (claims, belts, Teleporters, and where it puts a new building) | whole board | radius 6, × 0.8 | radius 2, × 0.25 |
| `mistakeRate`, `mistakeMargin` | a good-but-not-best choice (placement, draw, claim or upgrade, the meeple, the Mine's place, setup claim): at this rate, one of the options within the margin × the best score | 0 | 10%, 15% | 65%, 70% |
| `forgetRate` | overlooks a card play, the next Mine, a Teleporter, or a belt for now (may notice it after its next move) | 0 | 5% | 20% |
| `missRunRate` | lets a roll of its Plate or Sphere Factory or Power Plant pass on another player's turn (never a Tesseract run) | 0 | 0 | 30% |
| `saveForRecipes` | keeps the materials of the next recipe back and values its inputs fully | yes | yes | no (keeps nothing back; inputs at half their premium) |
| `diceSharpness` | Control Modules judged by the true dice odds (1) or a blend with "every reachable sum equally likely" | 1 | 0.9 | 0.4 |
| `maxRouteBelts` | longest belt route it plans | 4 | 3 | 2 |
| `lookAheadDice` | how much the next Mine's dice weigh | 0.5 | 0.5 | 0 |
| `closer` | one Tesseract from the win: saves Power Tokens and inputs for the last run | yes | yes | no |

Every imperfect choice is deterministic: it comes from a hash of the public state, the player, and the kind of choice (`chance` in `smartBot.ts`), never from `Math.random` or the clock. A mistake picks only among scored, listed options; a claim or upgrade picked by mistake must still gain something; a Production Increase already played is always spent; a Tesseract run is never missed. The levels read nothing a player at the table cannot see (the same reading as the Hard Bot: no stack order, no deck order, no other hands).

How they play (from the tables below):
- **Hard Bot**: plays the whole board, climbs to Control Module 18 for The Investor (holds it at the end in 98–100% of games), lays long belt chains for Belt Weaver, and claims about 8 buildings; wins mostly with 2 real Tesseracts and 2 bonuses.
- **Medium Bot**: a broad economy like the Hard Bot's (about 8 buildings of every kind, the most real Tesseracts of the three, 1.8–2.0 a game), but it lays few belts (0.4–0.8 bought), never builds a Belt Weaver chain, and races for The Investor only while it can lead; its bonus is mostly Factory Empire.
- **Easy Bot**: works a small cluster around its start (about 6 buildings, rarely more than one Sphere Factory), almost never holds a Bonus Tesseract, keeps nothing back for its recipes, and often takes a weaker move; it still makes Tesseracts (1.1–1.4 a game; 70–80% of its games include at least one) and buys a Mine more often than the others.

### Method

The paired, seat-rotated head-to-head of the simulator (`--mode h2h`: at 2 players each seed in both seat orders) and the table runs (`--mode all`: every seat rotation of one table). Tuning seeds: 2000000–2040599 (each round its own block, listed below). Final tables: fresh seeds 2100000–2130199 that no tuning round used. The earlier blocks (900000–940005, 1100000–1500199) were not used. Candidates were loaded with `--import` from files outside the repository; the commands below show the run, `<cand>` is the candidate file. Every tuning run: no unfinished game, no refused move, no bot error.

### Tuning rounds

Win rates are the first bot's share of the games at 2 players, both seat orders.

| Round | Seeds | Games per pair | What was tried | Result | Decision |
|---|---|---|---|---|---|
| 1 | 2000000–2000049 | 100 | First guess. Medium: bonus 0.9 / 0.6 / 0.9, breadth 3, home radius 4 × 0.6, mistakes 15% within 20%, forget 8%, dice 0.8, look-ahead 0.3, routes 3. Easy: bonus 0.25 / 0.2 / 0.25, breadth 1.5, home radius 2 × 0.25, mistakes 35% within 35%, forget 20%, dice 0.4, no closer, routes 2. `--mode h2h --bots greedy,medium --players 2 --seeds 50 --start 2000000` (and medium,easy; greedy,easy) | Hard–Medium 90%, Medium–Easy 57%, Hard–Easy 97% | Medium too weak, Easy too close to Medium |
| 2 | 2001000–2001049, 2002000–2002199 | 100, then 400 | Medium B: bonus 1.0 / 0.6 / 1.0, breadth 4, home 6 × 0.8, mistakes 10% within 15%, forget 5%, dice 0.9, look-ahead 0.5, routes 4. Easy B: bonus 0.1, breadth 1, home 1 × 0.15, mistakes 50% within 50%, forget 30%, dice 0.2 | 400 games: Hard–Medium B 87.0% (83–90), Medium B–Easy 67.5% (63–72), Medium B–Easy B 66.0% (61–71), Hard–Easy 98.0%, Hard–Easy B 99.5% | Easy B no weaker against Medium: the narrow view and mistakes cost little |
| 3 | 2003000–2003149 | 300 each | What each switch costs on its own, on top of the Hard Bot, against the Hard Bot: `--mode gauntlet --bots greedy,<variants> --field greedy --players 2 --seeds 150 --start 2003000 --import <cand>` | Variant's win rate: short planning (routes 2, look-ahead 0, no closer) 52.7%; home 4 × 0.6 50.7%; mistakes 15%/20% 49.3%; mistakes 35%/35% 48.7%; dice 0.4 46.3%; home 2 × 0.25 44.7%; forget 20% 41.3%; **no Investor climb 32.0%**; **Medium bonus weights 18.7%**; **Easy bonus weights 4.7%** (each ± about 5.6 points) | The strength is almost all in the Bonus Tesseracts, above all the climb to Control Module 18 |
| 4 | 2004000–2004149 | 300 | Medium with larger bonus weights (1.4 / 0.6 / 1.3 and 1.7 / 0.6 / 1.4, breadth 5); Easy C (bonus 0.3, forget 30%, mistakes 50%/50%) | Hard–Medium 82.7% / 83.0%; same without forgetting 84.3%; Medium–Easy 65.3% / 65.0%; Medium–Easy C 62.7% | Larger weights barely help Medium while it does not climb |
| 5 | 2005000–2005149 | 300 | The strongest Medium the design allows: the Hard Bot without the climb and without the Belt Weaver chain (m0), and m0 with small shortcomings (m1). Easy without recipe planning (`saveForRecipes` off), with missed runs (`missRunRate` 30%), both | Hard–m0 85.7%, Hard–m1 83.3%; m1–Easy 63.7%, m1–no planning 69.3%, m1–missed runs 63.3%, m1–both 69.7% | Recipe planning is the Easy lever that matters; both kept for Easy |
| 6 | 2006000–2006149 | 300 | Medium as finally chosen (bonus 1.5 / 0.6 / 1.4, the rest above); Easy with bonus 0.1 and breadth 1; also mistakes 50%/50% and missed runs 50%; also home radius 1 | Hard–Medium 84.7%; Medium–those Easy variants 65.0%, 63.7%, 57.3% | Narrower Easy is not weaker (it focuses on real Tesseracts) |
| 7 | 2010000–2010399 | 800 | One Easy lever at a time against the chosen Medium: `--mode h2h --bots mF,<easy> --players 2 --seeds 400 --start 2010000 --import <cand>` | Medium's win rate against: Easy with planning off and missed runs 69.6%; + dice 0 99.8% (not human: it stops judging modules at all); + mistakes 70% within 80% 84.3%; + home 1 × 0 68.0%; + forget 50% 67.0%; + mistakes 50% within 60% 67.9%; + mistakes 60% within 60% 73.1%; + mistakes 50%/50%, dice 0.3 68.6% | Mistakes 65% within 70% chosen (between 73% and 84%) |
| 8 | 2020000–2020399; 2030000–2030199; 2040000–2040149 | 800; 600; 600 | The levels as committed, at 2, 3, and 4 players | Hard–Medium 83.8% (81–86), Medium–Easy 76.9% (74–80), Hard–Easy 98.9%; 3 players 76.0 / 22.8 / 1.2; 4 players (H, M, M, E) 58.5 / 18.7 + 20.0 / 2.8 | Medium–Easy on target; Hard–Medium and the 3-player split not |
| 9 | 2020000–2020399 | 800 | Can a Medium that does not climb come closer to Hard? Factory Empire 2.0 and breadth 6; no shortcomings at all (only no climb and no Belt Weaver chain); Investor weight 3 | Hard wins 82.0%, 81.0%, 83.8% | No: about 81% is the floor while Medium does not climb |
| 10 | 2020000–2020399; 2030000–2030199 | 800; 600 | What-if for the owner: Medium that climbs for The Investor fully (`investorClimb` 1) or partly (0.3, 0.5) | Climb 1: Hard–Medium 62.4%, Medium–Easy 97.9%, 3 players 59.0 / 39.0 / 2.0. Climb 0.3: Hard 80.6%; 0.5: 81.1% | The climb works only whole (the race is to 18); not adopted, see below |

### What the targets need

The Hard Bot wins against the Medium Bot mainly by The Investor: it climbs to Control Module 18 and keeps it for good (it holds it at the end of 98–100% of games against Medium). A Medium Bot that does not climb towards 18 cannot take it from the Hard Bot, and no other setting brought Hard's share under about 81% at 2 players (rounds 3, 4, 9). Letting Medium climb (round 10) brings Hard–Medium to 62%, but then Medium beats Easy 98% of the time, and Easy would have to be made much stronger again. So with the design as given (Medium does not climb for The Investor), Hard–Medium stays at about 84% and the 3-player table at about 80 / 19 / 1. **Owner's choice:** keep this (Hard clearly above Medium), or allow Medium to climb (Hard–Medium about 62%, and Easy retuned to come closer to Medium). The switch is one value, `investorClimb` in `MEDIUM_STYLE`.

### Final tables (fresh seeds, the bots as committed)

Commands (all with `--jobs 8`):
- `npm run sim -- --mode h2h --bots greedy,medium --players 2 --seeds 500 --start 2100000` (and `medium,easy`, `greedy,easy`; `easy,random` with `--seeds 200`)
- `npm run sim -- --mode all --bots greedy,medium,easy --players 3 --seeds 300 --start 2110000`
- `npm run sim -- --mode all --bots greedy,medium,medium2,easy --players 4 --seeds 200 --start 2120000 --import alias.ts` (`medium2` is a second Medium Bot under its own id)
- `npm run sim -- --mode mirror --bots greedy,medium,easy --players 2,3,4 --seeds 200 --start 2130000`

Head to head at 2 players (each seed in both seat orders):

| Pair | Games | First bot wins | 95% CI | Target |
|---|---|---|---|---|
| Hard against Medium | 1,000 | 84.4% | 82.0–86.5% | 70–80% (not met) |
| Medium against Easy | 1,000 | 78.1% | 75.4–80.6% | 70–80% (met) |
| Hard against Easy | 1,000 | 98.5% | 97.5–99.1% | at least 90% (met) |
| Easy against Random Bot | 400 | 100.0% | 99.0–100.0% | at least 95% (met) |

One of each at 3 players (900 games, every seat rotation): **Hard 80.2% (77.5–82.7), Medium 19.2% (16.8–21.9), Easy 0.6% (0.2–1.3)**; target 60 / 30 / 10, not met (see above).

Hard, Medium, Medium, Easy at 4 players (800 games, every seat rotation): **Hard 59.3% (55.8–62.6), Medium 18.6% (16.1–21.5) and 18.4% (15.8–21.2), Easy 3.8% (2.6–5.3)**; the order holds.

What each level does (per game; from the 2-player head-to-heads, 2,000 seats each; 3 and 4 players in brackets where they differ):

| | Hard | Medium | Easy |
|---|---|---|---|
| Real Tesseracts at the end | 1.73 | 1.91 | 1.18 (3p 1.09, 4p 1.37) |
| Bonus Tesseracts held at the end | 2.15 (Investor 100%, Belt Weaver 36%, Factory Empire 80%) | 0.92 (27% / 0% / 65%) | 0.28 (23% / 0% / 5%) |
| Buildings at the end (Plate / Sphere / Tesseract Factory / Power Plant) | 7.9 (2.1 / 2.0 / 1.3 / 2.5) | 8.2 (2.4 / 2.1 / 1.4 / 2.3) | 5.9 (2.4 / 1.0 / 1.0 / 1.5) |
| Highest Control Module | 18.0 | 13.9 | 13.6 |
| Belts bought / on the board | 2.9 / 7.1 (3p 4.3 / 9.0) | 0.4 / 3.7 | 0.1 / 1.9 |
| Teleporters placed | 1.43 | 1.80 | 1.23 |
| Leverage cards bought | 0.02 | 0.04 | 0.00 |
| Mines bought | 0.13 | 0.33 | 0.53 |
| Meeple: Mine resource / Mine upgrade / Plate F. / Sphere F. / Tesseract F. / Power Plant | 21 / 48 / 4 / 5 / 11 / 11% | 23 / 37 / 7 / 5 / 12 / 17% | 36 / 31 / 8 / 3 / 7 / 15% |
| First real Tesseract (round; share of games with one) | 16.6; 100% | 16.4; 94% | 17.3; 70% |

Tables of one level only (mirror games, 200 seeds per player count, 1,800 games; seeds 2130000–2130199). No game hit the action limit and no bot sent a refused move:

| Level | Players | Ended by four Tesseracts | Rounds (mean) | Real Tesseracts per player |
|---|---|---|---|---|
| Hard | 2 / 3 / 4 | 99.5% / 98.5% / 81.0% | 21.8 / 21.2 / 20.2 | 1.61 / 1.70 / 1.74 |
| Medium | 2 / 3 / 4 | 100% / 94.0% / 78.0% | 24.0 / 22.4 / 20.4 | 1.92 / 2.15 / 2.12 |
| Easy | 2 / 3 / 4 | 98.0% / 87.5% / 54.5% | 22.9 / 22.2 / 20.8 | 1.92 / 1.96 / 1.86 |

Easy-only games are about a round longer than Hard-only games at 2 and 3 players and the same at 4; at 4 players nearly half of them end on points when the stacks run out. Easy against Random Bot: 400 of 400 won, in 25.6 rounds on average (Random Bot makes no Tesseracts).

Speed: one process, `npm run sim -- --mode gauntlet --bots greedy,medium,easy --players 2,3,4 --seeds 6 --start 2140000 --timing` (each level alone at tables of play styles; 162 games). The machine was running other workers' simulations at the same time, so every figure is several times the idle figures above (the Hard Bot's worst decision there was 29 ms idle); compare the levels with each other:

| Players | Hard: median / 95th / worst (ms) | Medium | Easy |
|---|---|---|---|
| 2 | 0.15 / 1.71 / 13.5 | 0.14 / 2.40 / 20.5 | 0.13 / 2.71 / 15.2 |
| 3 | 0.24 / 5.66 / 136.1 | 0.26 / 8.80 / 88.8 | 0.20 / 7.50 / 108.9 |
| 4 | 0.37 / 12.60 / 150.2 | 0.28 / 9.45 / 97.0 | 0.26 / 9.92 / 159.0 |

The levels do the same work as the Hard Bot plus a hash and a distance check per choice; their decisions are as fast (the worst decisions are the same rare long searches, and vary with the machine's load).

### Choices made without the owner

- The lobby picker is three buttons (Easy, Medium, Hard), easiest first, with the chosen level's line under the seat and a "Bot levels" list of all three lines below the seats (host only) and on the solo set-up. A seat from an older save that names a bot no longer offered shows that bot as a fourth, lit button until the host picks a level.
- A new bot seat and the stand-in for an away or removed player are the Medium Bot (`DEFAULT_BOT_ID` in `src/bots/registry.ts`, `STAND_IN_BOT` in `src/session/room.ts`). An unknown id plays as the Medium Bot.
- Names older rooms gave their bots ("Smart Bot 2", "Random Bot") still count as automatic names, so they are renamed when the host changes the level; names stored in old saves are kept otherwise.
- The network test bench and the dev table (`autoplay`, `dev/table.html`) keep using the Hard Bot by default.
- `investorClimb` became a number (0–1) rather than on/off, so the owner's choice above is one value; partial values were measured (round 10) and change little.

## Leverage cards from the position (2026-12-16, branch `wp/hand-limit`, rules v0.71)

### Why
Rules v0.71 give every player a free Leverage card at the end of every round (#63) and limit a hand to 5 cards (#62). Before, the Hard Bot bought almost no cards and valued a card in hand by a fixed number per kind (Sink Hole 0.5, Short Sale 5, ...); with a card every round, the cards are a large part of the game. The owner asked for a bot that "looks at the current situation and determines which cards are useful to play (or least useful in the near future)".

### What changed
One valuation (`cardView` in `src/bots/smart/smartBot.ts`) gives every card kind two numbers in the unit of the bot's economy (resource points with its plan premiums): **now**, what its best play does in this position, and **hold**, what keeping it for a later turn is worth. Its worth is the larger of the two, and all four card decisions use it:
- **Play**: a card is played when its best play now is worth more than keeping it (and at least the play threshold). With a full hand and the free card coming at the round end, the card it values least would be thrown away there, so keeping any card is worth that much less: a marginal card is then played instead of lost. Cards whose effect does not wait for what the roll produces (Production Increase, Changing Priorities, Net Surplus Sell Off, Embezzlement, Sink Hole, R&D Tax Write-Off) are played in the place-a-piece step, the last step before the roll in which the simulator asks the bot; Personal Jet Pack and Asset Forfeiture after the roll, in the actions step.
- **Discard**: the card worth least; between equals the newest (as before).
- **Buy**: the expected worth of the card drawn (over the cards a purchase may bring, as before) against what the price takes from the inventory; a card kept is still in the hand when the free card comes, so with a hand that would then be over the limit a card counts only for what it adds over the least valued one.
- **Card or Ore** (simulator variant): the same expected worth against the Ore's worth to the bot.

Per card: Short Sale and Changing Priorities by the change in what its Control Modules are worth (the claim valuation); Production Increase by the best claim or upgrade it pays for; R&D Tax Write-Off by the best Teleporter spot plus the price saved; Embezzlement a Sphere (nothing with the Spheres at the limit, but kept for later); Net Surplus Sell Off the tokens taken plus the rivals' loss; Personal Jet Pack the material in its output buffers plus the runs a freed factory makes; Asset Forfeiture the Plates taken plus the rivals' loss; Sink Hole the belts and routes cut and the open building denied (a rival's loss counted at (0.5 + 0.25 × their Tesseracts) / (players − 1), its own loss fully); Scouting Drone the most wanted piece kind left in an open stack; Mine Inspection, Solar Flare, and Overstock Supplies by their effect when drawn. Keeping a card: the same with a discount, or for Personal Jet Pack and Asset Forfeiture what the next turn is expected to find in the output buffers; near the end of the game (two rounds of pieces left, or a player one Tesseract from the win) keeping is worth half.

The play-style bots take all their card decisions from the same valuation with their own priorities (`cardSenseFor`). The Easy Bot keeps the fixed table (`cardValuation: 'table'`): a casual player does not read the position for its cards. The Hard Bot as it was is kept in the simulator as `greedy-table` (Hard Bot (card table)); `src/bots/__tests__/hardBotFingerprint.test.ts` pins its games to the Hard Bot's earlier hashes.

### Measurements
Head-to-head with seat rotation, the free card on (default config): `npm run sim -- --mode h2h --bots <a>,greedy-table --players 2,3,4 --seeds S --start B --jobs 4`. No game unfinished, no refused move. Share of games won by the first bot's seats:

| Candidate (seeds) | 2 players | 3 players | 4 players |
|---|---|---|---|
| All four decisions new (3000000, 60) | 48.3% of 120 | 51.9% of 360 | 52.5% of 480 |
| Buying as before (3000000, 60) | 54.2% | 57.2% | 51.7% |
| No plays before the roll (3000000, 60) | 54.2% | 53.9% | 52.7% |
| Playing as before (the table's threshold), buying and discarding new (3000000, 60) | 46.7% | 45.6% | 49.6% |
| All four new (3100000, 80) | 50.6% of 160 | 55.2% of 480 | 51.2% of 640 |
| Buying as before (3100000, 80) | 49.4% | 54.0% | 53.6% |
| Buying and plays before the roll as before (3100000, 80) | 54.4% | 53.8% | 53.3% |
| Buying more strictly (appetite −0.3) (3100000, 80) | 51.9% | 54.6% | 52.5% |

Every variant was within the noise of the others except playing by the table's threshold, the weakest. Directly, all four new against buying and pre-roll plays as before: 52.5% (95% 48.5–56.5%) of 600 games at 2 players (`--bots c-full,c-nobuy-nopre --players 2 --seeds 300 --start 3200000`). So all four decisions use the new valuation.

**Final, fresh seeds** (`--mode h2h --bots greedy,greedy-table --players 2,3,4 --seeds 150 --start 4000000`):

| Players | Games | New Hard Bot wins | 95% CI |
|---|---|---|---|
| 2 | 300 | 58.0% | 52.3–63.4% |
| 3 | 900 | 56.0% | 52.7–59.2% |
| 4 | 1,200 | 53.3% | 50.5–56.1% |
| 6 (information; `--players 6 --seeds 25`) | 300 | 50.7% | 45.0–56.3% |

**Levels, free card on** (fresh seeds): Hard against Medium 77.8% (73.4–81.6) of 400 at 2 players; Medium against Easy 74.8% (70.3–78.8) of 400; one of each at 3 players (150 games, every seat) Hard 67.3%, Medium 24.0%, Easy 8.7%; Hard, Medium, Medium, Easy at 4 players (400 games) Hard 45.3%, Medium 22.0% and 21.3%, Easy 11.5%. The order holds.

**Use of the cards** (mirror games, 50 seeds per player count, `--mode mirror --bots greedy,greedy-table --players 2,4,6 --seeds 50 --start 4300000`), per player and game:

| | 2 players new / table | 4 players | 6 players |
|---|---|---|---|
| Cards played | 14.3 / 10.8 | 12.0 / 10.0 | 10.1 / 9.3 |
| Cards bought | 2.3 / 0.0 | 1.8 / 0.0 | 1.7 / 0.0 |
| Discards for the limit | 0.18 / 0.30 | 0.17 / 0.15 | 0.11 / 0.04 |
| Left in hand at the end | 2.8 / 3.0 | 2.7 / 2.9 | 2.5 / 2.2 |
| Sink Hole played, of those received | 85 of 160 / 0 of 130 | 113 of 276 / 0 of 249 | 60 of 316 / 0 of 293 |

Still mostly kept: **Personal Jet Pack** (played 7 of 121 at 2 players): on its own turn this bot's output buffers are nearly always empty, because Teleporters and belts carry the material away, so the card has nothing to collect; that is the card's weakness against a well-connected economy, not a blind spot. **Sink Hole** is played when an open piece carries a rival's belts or route, or would feed a rival; with more players a single rival's loss counts less, so at 6 players it is mostly kept. **Asset Forfeiture** needs Plates sitting in output buffers, which are rare for the same reason as for the Jet Pack.

Least valued on average (the worth the bot gave each card it held, valued at every hand-out of the free cards; cards played at once are held less often, so these are the worths of cards waiting in a hand): at 2 players Personal Jet Pack 0.5, Asset Forfeiture 0.5, Sink Hole 0.8, Changing Priorities 1.4, Scouting Drone 3.2, Net Surplus Sell Off 3.4, R&D Tax Write-Off 7.4, Embezzlement 9.6, Short Sale 9.7, Production Increase 13.0; at 4 players Sink Hole 0.7, Jet Pack 0.9, Asset Forfeiture 1.3, Changing Priorities 1.4, Net Surplus Sell Off 2.8, Scouting Drone 3.3, Short Sale 7.7, Embezzlement 9.0, R&D Tax Write-Off 12.9, Production Increase 13.6; at 6 players Sink Hole 0.5, Jet Pack 1.6, Changing Priorities 1.8, Net Surplus Sell Off 1.9, Asset Forfeiture 2.4, Scouting Drone 3.3, Short Sale 9.0, Embezzlement 9.6, Production Increase 13.4, R&D Tax Write-Off 14.4.

**Speed** (one process, the machine shared with other simulations, so every figure is above the idle figures earlier in this log; compare the two bots with each other): `npm run sim -- --mode mirror --bots greedy,greedy-table --players 2,4,6 --seeds 6 --start 4400000 --timing`.

| Players | New: median / 95th / worst (ms) | Table: median / 95th / worst | Seconds per game, new / table |
|---|---|---|---|
| 2 | 0.41 / 5.6 / 34.5 | 0.26 / 4.2 / 33.6 | 0.49 / 0.34 |
| 4 | 0.43 / 8.1 / 56.0 | 0.32 / 4.5 / 32.2 | 1.30 / 0.73 |
| 6 | 0.56 / 12.4 / 90.9 | 0.42 / 8.8 / 97.5 | 2.51 / 1.82 |

The seconds per game include the simulator's new valuation of every held card at each hand-out. Two speed changes that leave every move the same (the fixed games' hashes did not change) lowered the 6-player median (0.69 to 1.11 ms in runs before them, with the load varying; 0.56 ms after): the gains of the listed Short Sale, Changing Priorities, and Sink Hole plays are computed once, and the other players' highest Control Module and building count once per decision.

### Choices made without the owner
- All four decisions use the new valuation; none was shown to be weaker (the brief allowed keeping the old behaviour per decision).
- The Easy Bot keeps the fixed table; the Medium Bot uses the new valuation with its usual forgetting.
- The simulator's card table gained a column "worth held" and is sorted by it, because discards are rare (about 0.2 per player and game), so the worth at a discard rests on few cases.

## One amount of upgrades at the round end (2026-12-30, rules v0.72, app 0.2.07)

### Why
Rules v0.72 (RULES_CHANGES.md #74) add the 1 upgrade per Mine and the 2, 3, or 4 of a Mine's upgrade point up to one amount. A player spends it on any of their buildings, and one claim may be paid from it when the meeple stood on an upgrade point. The bots took the best claim first and then the best upgrade, one at a time. With one amount that can waste it: a claim with a 5 costs as much as moving a 4 up to 5 and claiming with the 4 it frees, but the 5 may be worth more on the building that already runs.

### What changed
- **The round end as one plan** (`src/bots/roundEndPlan.ts`, switch `roundEndUpgrades: 'plan'`). The bot compares whole plans, a claim and any upgrades in any order, by what its Control Modules are worth at the end (the valuation of claims and upgrades is the same as before). It follows every first step and the 10 best positions after each later one. The best plan's claim is made as soon as its Control Module is free. If the claim has to wait for an earlier player, the bot does not spend what the claim needs. The test `roundEndPlan.test.ts` checks the plan against every legal order of steps, tried through the engine.
- The Hard, Medium, and Easy Bots and the six play styles use it. The Medium and Easy Bots choose among the plans with their usual mistakes. The classic bot only reads the new amount when it asks whether an upgrade point lets it claim a first Tesseract Factory.
- **The meeple** values a Mine's upgrade point as before: the best single claim or upgrade its 2, 3, or 4 pay for (`upgradePoint: 'single'`). Valuing it by what it adds to the best plan was measured and is weaker (below).
- With the switch off (`ROUND_END_UPGRADES.oneBucket`, rules v0.71) every bot plays exactly as before: all 18 recorded games keep their hashes. Six games under v0.72 are recorded beside them.
- The simulator counts the round-end claims, the upgrades spent, and the upgrades lost per seat. `--import src/sim/variant-two-amounts.ts` plays a run under the two amounts of v0.71.

### Strength
Head-to-head with seat rotation (`--mode h2h`), one amount on. "Adapted" is the Hard Bot as it was, only reading the new amount (`roundEndUpgrades: 'steps'`). Shares are games won by the first bot's seats; the intervals are 95% and count each seed once, because the games of a seed are alike. The pooled figure weighs the player counts by their precision. No game was unfinished and no move was refused in any run of this section.

| Pair (first seed) | 2 players | 3 players | 4 players | Pooled |
|---|---|---|---|---|
| Plan at the round end, meeple as before, against adapted (5100000) | 66.8% of 400 | 58.8% of 240 | 53.8% of 240 | 60.6% ± 2.8 |
| Plan at the round end and for the meeple, against adapted (5100000) | 59.8% of 400 | 57.5% of 240 | 55.8% of 240 | 58.0% ± 3.1 |
| Plan for the meeple only, against adapted (5100000) | 52.5% of 200 | 43.3% of 120 | 46.7% of 120 | 48.4% ± 3.8 |
| Plan for the meeple too, against meeple as before; both plan the round end (5800000) | 50.0% of 800 | 47.6% of 672 | 47.0% of 704 | **48.0% ± 1.8** |
| **Final, fresh seeds: the Hard Bot against adapted (5900000)** | 60.0% (56.3 to 63.7) of 640 | 59.9% (56.3 to 63.6) of 624 | 54.2% (50.9 to 57.5) of 640 | **57.8% ± 2.1 of 1,904 games (1,105 won)** |

The plan at the round end is a clear gain. The plan for the meeple was dropped because it lost to the simpler valuation by about 2 points (with two smaller blocks from seeds 5200000 and 5300000, where it won 49.0% ± 4.8 of 360 games and 49.6% ± 3.4 of 544, 48.4% ± 1.5 together). Other biases for the upgrade point (`meepleUpgrade`, 1 today) were no better against the meeple as before, at 2 and 4 players (seeds from 5200000 and 5300000): with the plan valuation +4 won 43.2% ± 4.8 of 360 games, +8 26.4% ± 4.7 of 360, -2 45.6% ± 3.4 of 544, and -5 42.8% ± 3.7 of 544; with the simple valuation +4 won 42.7% ± 5.5 of 280 and -2 48.2% ± 3.9 of 408 (an earlier block of 180 games had -2 at 53.5% ± 6.2).

**Levels**, fresh seeds 5930000 to 5970200, 2 players: Hard against Medium 75.5% (71.2 to 79.8) of 400 games, Medium against Easy 70.5% (66.0 to 75.0) of 400, Hard against Easy 94.0% (89.5 to 98.5) of 100, Easy against Random Bot 100 of 100. (Hard against Easy on seeds 5001 to 5150, the block of `levelBots.test.ts`: 92.0% ± 3.2 of 300 games, and 93.3% ± 2.7 of the same games under v0.71.) One of each at 3 players (180 games, every seat: Hard 60.6%, Medium 31.7%, Easy 7.8%). The order holds, and both neighboring pairs are inside the 70 to 80% target.

**Speed** (one process, the machine in use, `--mode mirror --players 2,4,6 --seeds 6 --start 5700000 --timing`), median / 95th percentile / worst decision in ms:

| Players | Hard Bot | Adapted |
|---|---|---|
| 2 | 0.55 / 6.0 / 40 | 0.47 / 6.0 / 34 |
| 4 | 0.96 / 15.7 / 73 | 0.79 / 12.4 / 45 |
| 6 | 0.67 / 12.4 / 92 | 0.57 / 10.6 / 43 |

What reaches each building and leaves it is now worked out once per decision, which makes both faster and changes no move.

### What the new rule does to the game
The Hard Bot in every seat, the same seeds with two amounts (v0.71) and one amount (v0.72): `--mode mirror --bots greedy --players <n> --seeds 50 --start <5600000 + 10000 n + 50 k>`, with and without `--import src/sim/variant-two-amounts.ts`. 1,000 seeds per player count under each rule, 10,000 games. Each cell gives v0.71 to v0.72, then the difference with its 95% interval (paired by seed). **Bold: the interval does not include 0.** With 90 comparisons in the table, a handful of bold ones are expected by chance alone, so only the differences that repeat across player counts are taken as real.

| | 2 players | 3 players | 4 players | 5 players | 6 players |
|---|---|---|---|---|---|
| Rounds (mean) | 15.23 to 15.18 (-0.05 ± 0.14) | **16.35 to 16.17 (-0.19 ± 0.16)** | 15.89 to 15.96 (+0.07 ± 0.14) | **11.81 to 11.97 (+0.16 ± 0.12)** | 11.80 to 11.91 (+0.11 ± 0.11) |
| Games ended by the board running out (%) | 13.0 to 13.6 (+0.6 ± 2.7) | 9.2 to 8.1 (-1.1 ± 2.3) | 16.1 to 17.9 (+1.8 ± 3.2) | 8.6 to 8.4 (-0.2 ± 2.4) | 10.3 to 9.4 (-0.9 ± 2.5) |
| Games won with a Bonus Tesseract among the Tesseracts (%) | 86.6 to 85.9 (-0.7 ± 2.7) | 84.3 to 86.6 (+2.3 ± 2.9) | 73.2 to 72.6 (-0.6 ± 3.7) | 73.7 to 74.3 (+0.6 ± 3.7) | 66.6 to 64.8 (-1.8 ± 4.1) |
| The same, of the games won by Tesseracts (%) | 99.5 to 99.4 (-0.1 ± 0.7) | 92.8 to 94.2 (+1.4 ± 2.3) | 87.2 to 88.4 (+1.2 ± 3.1) | 80.6 to 81.1 (+0.5 ± 3.6) | 74.2 to 71.5 (-2.7 ± 4.1) |
| The Investor's holder at the end won (%) | 76.9 to 74.4 (-2.5 ± 3.6) | 63.3 to 62.7 (-0.6 ± 4.2) | 48.8 to 47.0 (-1.8 ± 4.3) | **54.6 to 49.1 (-5.5 ± 4.3)** | 47.9 to 43.6 (-4.3 ± 4.4) |
| Factory Empire's holder at the end won (%) | 72.2 to 69.9 (-2.3 ± 3.9) | **54.9 to 60.7 (+5.8 ± 4.2)** | 44.8 to 44.9 (+0.1 ± 4.3) | 45.7 to 45.4 (-0.3 ± 4.3) | 38.5 to 36.7 (-1.8 ± 4.2) |
| One player holds both at the end (%) | 58.7 to 55.1 (-3.6 ± 4.3) | 42.1 to 42.2 (+0.1 ± 4.3) | 32.4 to 31.3 (-1.1 ± 4.1) | **31.3 to 24.5 (-6.8 ± 3.9)** | **25.6 to 20.7 (-4.9 ± 3.7)** |
| The starting player holds The Investor at the end (%) | 50.0 to 47.2 (-2.8 ± 4.1) | 29.5 to 32.9 (+3.4 ± 3.7) | 24.9 to 27.7 (+2.8 ± 3.5) | 17.3 to 18.6 (+1.3 ± 3.1) | 12.7 to 12.1 (-0.6 ± 2.7) |
| The starting player holds Factory Empire at the end (%) | 47.9 to 48.9 (+1.0 ± 4.2) | 34.6 to 33.9 (-0.7 ± 4.1) | 31.0 to 29.1 (-1.9 ± 3.9) | 31.9 to 29.2 (-2.7 ± 3.8) | **27.3 to 21.7 (-5.6 ± 3.7)** |
| The Investor changes hands (times a game) | **1.15 to 1.92 (+0.78 ± 0.12)** | **1.49 to 3.14 (+1.65 ± 0.14)** | **2.44 to 4.09 (+1.66 ± 0.16)** | **3.38 to 4.89 (+1.52 ± 0.18)** | **3.88 to 5.43 (+1.55 ± 0.17)** |
| Claims at the round end, per player | **4.22 to 4.31 (+0.09 ± 0.06)** | 4.58 to 4.60 (+0.02 ± 0.06) | 4.38 to 4.33 (-0.05 ± 0.05) | **3.34 to 3.26 (-0.08 ± 0.05)** | **3.17 to 3.08 (-0.10 ± 0.04)** |
| Buildings at the end, per player | 7.56 to 7.52 (-0.04 ± 0.07) | **7.80 to 7.64 (-0.16 ± 0.07)** | **7.43 to 7.30 (-0.14 ± 0.06)** | **6.28 to 6.09 (-0.19 ± 0.06)** | **6.09 to 5.90 (-0.18 ± 0.06)** |
| Meeple on an upgrade point, per player | **5.64 to 5.53 (-0.11 ± 0.08)** | **5.47 to 5.59 (+0.12 ± 0.07)** | **4.96 to 5.10 (+0.14 ± 0.05)** | **3.69 to 3.84 (+0.14 ± 0.05)** | **3.47 to 3.57 (+0.10 ± 0.04)** |
| Round-end upgrades spent, per player | **41.6 to 43.2 (+1.7 ± 0.5)** | **42.6 to 45.0 (+2.3 ± 0.5)** | **41.5 to 44.3 (+2.8 ± 0.4)** | **31.8 to 33.9 (+2.1 ± 0.5)** | **31.7 to 33.4 (+1.7 ± 0.4)** |
| Round-end upgrades lost unspent, per player | **3.0 to 1.3 (-1.7 ± 0.2)** | **4.8 to 2.3 (-2.5 ± 0.2)** | **5.0 to 2.8 (-2.2 ± 0.2)** | **1.6 to 0.5 (-1.1 ± 0.1)** | **1.7 to 0.6 (-1.2 ± 0.1)** |
| Real Tesseracts at the end, per player | 1.80 to 1.78 (-0.02 ± 0.04) | 1.86 to 1.82 (-0.04 ± 0.04) | 1.82 to 1.80 (-0.02 ± 0.04) | 1.11 to 1.13 (+0.02 ± 0.03) | 1.08 to 1.09 (+0.01 ± 0.03) |
| Starting player won (%) | 49.9 to 47.4 (-2.5 ± 4.2) | 33.8 to 33.7 (-0.1 ± 3.9) | **31.9 to 27.7 (-4.2 ± 3.8)** | 27.3 to 25.2 (-2.1 ± 3.7) | 20.8 to 18.0 (-2.8 ± 3.3) |
| Last player won (%) | 50.1 to 52.6 (+2.5 ± 4.2) | 30.8 to 30.1 (-0.7 ± 3.7) | 18.9 to 18.5 (-0.4 ± 3.3) | 17.4 to 18.5 (+1.1 ± 3.4) | 10.8 to 11.3 (+0.5 ± 2.7) |

At the end of every game someone held The Investor, and someone held Factory Empire in all but two games (with 5 players, v0.72).

**Real differences** (they repeat at most player counts):
- Hardly any upgrades are lost: 1.1 to 2.5 fewer per player and game, and 1.7 to 2.8 more are spent. This is the purpose of the rule.
- The Investor changes hands more often, by 0.8 (2 players) to 1.7 times a game. With 5 and 6 players the same player holds both bonuses at the end less often, and the holder of The Investor wins a little less often: 2.9 points ± 1.9 over all player counts together.
- Buildings per player at the end: 0.14 to 0.19 fewer with 3 to 6 players. Claims at the round end move by 0.1 at most.
- The starting player's share of wins falls a little: 2.4 points ± 1.7 over all player counts together, towards the even share. On its own it is clear only with 4 players (31.9% to 27.7%; the even share is 25%).

**No difference found:**
- The board runs out as often as before: the largest change is +1.8 points (± 3.2) with 4 players. The aim is 10 to 20% of the games: 2 and 4 players are inside it; 3 players (8.1%), 5 (8.4%), and 6 (9.4%) are just below it; under v0.71 they were at 9.2%, 8.6%, and 10.3%.
- The games are as long as before: between 0.19 rounds shorter (3 players) and 0.16 longer (5 players).
- Wins with a Bonus Tesseract, and real Tesseracts per player.

**How much depends on the bot.** Two other Hard Bots played the new rule on the same seeds, against the two amounts of v0.71:

The bot that only reads the new amount (300 seeds per player count):

| | 2 players | 3 players | 4 players | 5 players | 6 players |
|---|---|---|---|---|---|
| Rounds (mean) | 15.41 to 15.26 (-0.14 ± 0.27) | 16.29 to 16.02 (-0.27 ± 0.30) | **15.92 to 15.57 (-0.34 ± 0.27)** | **11.92 to 11.34 (-0.57 ± 0.25)** | **11.79 to 11.31 (-0.48 ± 0.22)** |
| Games ended by the board running out (%) | 13.7 to 13.0 (-0.7 ± 4.7) | 8.3 to 9.3 (+1.0 ± 4.1) | 14.3 to 16.0 (+1.7 ± 5.4) | 8.7 to 8.3 (-0.3 ± 4.1) | 9.7 to 7.0 (-2.7 ± 4.1) |
| Games won with a Bonus Tesseract among the Tesseracts (%) | 86.3 to 85.3 (-1.0 ± 4.9) | 86.3 to 85.0 (-1.3 ± 5.3) | 74.0 to 76.3 (+2.3 ± 6.9) | **75.0 to 83.3 (+8.3 ± 6.2)** | **67.0 to 78.3 (+11.3 ± 6.7)** |
| Claims at the round end, per player | **4.20 to 4.89 (+0.69 ± 0.12)** | **4.57 to 4.90 (+0.33 ± 0.12)** | **4.43 to 4.76 (+0.33 ± 0.10)** | **3.40 to 3.52 (+0.12 ± 0.10)** | **3.16 to 3.26 (+0.10 ± 0.08)** |
| Starting player won (%) | 53.3 to 52.7 (-0.7 ± 7.8) | **34.0 to 45.0 (+11.0 ± 7.4)** | 31.3 to 26.3 (-5.0 ± 6.7) | 23.3 to 26.0 (+2.7 ± 6.7) | 22.7 to 19.7 (-3.0 ± 6.6) |

The bot that also plans for the meeple, not used because it is weaker; it goes to the upgrade points more often (500 to 600 seeds per player count):

| | 2 players | 3 players | 4 players | 5 players | 6 players |
|---|---|---|---|---|---|
| Rounds (mean) | **15.26 to 15.54 (+0.28 ± 0.19)** | **16.35 to 16.59 (+0.23 ± 0.21)** | **15.85 to 16.22 (+0.37 ± 0.19)** | **11.83 to 12.06 (+0.23 ± 0.16)** | **11.76 to 12.00 (+0.23 ± 0.16)** |
| Games ended by the board running out (%) | 12.7 to 14.7 (+2.0 ± 3.8) | **9.7 to 14.5 (+4.8 ± 3.3)** | **14.0 to 24.2 (+10.2 ± 4.5)** | 9.1 to 9.8 (+0.7 ± 3.3) | 10.7 to 11.8 (+1.1 ± 3.7) |
| Games won with a Bonus Tesseract among the Tesseracts (%) | 87.0 to 84.2 (-2.8 ± 3.9) | 83.3 to 79.7 (-3.7 ± 4.1) | **74.7 to 67.8 (-6.9 ± 5.2)** | 74.4 to 72.0 (-2.4 ± 5.0) | 67.3 to 63.1 (-4.2 ± 5.5) |
| Claims at the round end, per player | **4.20 to 5.34 (+1.14 ± 0.09)** | **4.58 to 5.46 (+0.88 ± 0.08)** | **4.38 to 4.95 (+0.57 ± 0.08)** | **3.34 to 3.52 (+0.18 ± 0.07)** | **3.16 to 3.28 (+0.13 ± 0.06)** |
| Meeple on an upgrade point, per player | **5.63 to 7.00 (+1.37 ± 0.11)** | **5.48 to 6.56 (+1.08 ± 0.08)** | **4.96 to 5.72 (+0.76 ± 0.07)** | **3.70 to 4.12 (+0.41 ± 0.06)** | **3.45 to 3.78 (+0.33 ± 0.06)** |
| Starting player won (%) | 49.2 to 48.8 (-0.3 ± 5.5) | 34.5 to 36.7 (+2.2 ± 5.3) | **32.2 to 26.2 (-6.0 ± 5.2)** | 27.8 to 23.3 (-4.5 ± 4.9) | 22.0 to 19.6 (-2.4 ± 4.8) |

So the rule by itself does not make games longer or end them on points more often. Players who go for the upgrade points much more than the Hard Bot does would: with 4 players about a quarter of the games then end by the board running out.

### Choices made without the owner
- The meeple's valuation of the upgrade point stays the simple one, by strength.
- All levels and styles use the same plan. An Easy Bot without it was no weaker or stronger (50.6% ± 7.9 of 160 games), so it has no switch of its own.
