# Changelog

This is the list of changes to **Factory Spaghetti Online**, the digital game, one entry per release, newest first. Each entry says what a player will notice.

The version number is shown on the start menu. It reads like "0.1.12": the last two digits count the releases.

Changes to how the game is played (the rules) are listed separately in [RULES_CHANGES.md](RULES_CHANGES.md) and in the "What changed" topic of the game guide. Where a release changed the rules, it says so below in one line.

## 0.2.07 · 30 December 2026

This release plays rules v0.72: see RULES_CHANGES.md, #74.

**New**
- At the end of a round all your upgrades are one amount: one for each Mine, plus those of a Mine's upgrade point if your meeple is there. Spend them on any of your buildings, in any order. With your meeple on an upgrade point you may also claim one building with them.
- **Move meeple**: after placing your meeple you have 10 seconds to pick it up again and place it somewhere else, before the turn ends.
- The introduction has an **Autoplay** button: it goes through the pages by itself, with a short pause between them. The start menu says how long it takes: about 9 minutes.
- The introduction explains the four steps of a turn, and that placing a building does not make it yours: you claim it with a Mine's upgrade point or a Leverage card.

**Fixed**
- The installed app is now called "Factory Spaghetti" under its icon, not "Spaghetti". An app you already installed takes the new name by itself, usually within a few days of opening it.
- At the end of a round, a move no longer shortens your time. Before, only 20 seconds were left after each move, even when the host had set several minutes, so a free upgrade could be lost while you were still choosing it. Now you keep the time you have left, and always have at least 20 seconds after a move.
- The third Mine now comes into play when stack 2 runs out. Before, it also dropped when stack 1 ran out after someone had bought the second Mine. See RULES_CHANGES.md, #73.

## 0.2.06 · 26 December 2026

**Better**
- In Regolith Colony and Frost Moon, a barrier now also stands between two buildings that line up but cannot use each other's material, such as a Sphere Factory's output against a Plate Factory's input. A barrier always means: these ends don't connect.
- In Regolith Colony and Frost Moon, a claimed building shows its owner's color on the building itself, and a Power Plant is now a field of solar panels.
- The introduction explains several things more clearly: what a building does and where its input is, how a Sphere is made, that what a building makes stays on its output until a connection, a Teleporter, or your meeple takes it away, that materials are what you pay with, and what a Teleporter costs and looks like. A new page shows that a building can carry up to 3 of your Control Modules, and the simple strategy now comes before the Bonus Tesseracts.
- The voice of the introduction pauses after every sentence and between the parts of a list, so there is time to take in each idea.
- The network check page shows how fast each helper server is and which one the game uses.

## 0.2.05 · 25 December 2026

**New**
- Three new looks of the board, beside the 3D-printed one. The host chooses "Look of the board" for everyone in the lobby, and can change it during the game in the game menu:
  - **Orbital Survey**: printed board pieces, like those of a boxed game, with the asteroid photographed from above.
  - **Regolith Colony** and **Frost Moon**: 3D worlds with their own belts, Control Modules, meeples, and materials. A moon base with real conveyors, and an ice moon at night with belts of light.
- New games start with Regolith Colony, or with the look you chose last as a host. Saved games keep their look: games saved before this version stay 3D-printed.
- The board behind the start menu shows the looks in turn, starting with Regolith Colony. In the lobby and the solo set-up it shows the look chosen for the game.

**Better**
- The introduction shows Regolith Colony, and the game guide shows the look of the game you are in.
- In Regolith Colony and Frost Moon, a belt that crosses a building's piece runs under the ground, so it no longer looks as if it goes into the building. Its path shows faintly through the ground.
- In the new looks, belts, buildings, and Mines join in one smooth curve.
- In Regolith Colony and Frost Moon, a barrier stands at every belt end, input, and output that connects to nothing. You see it while you try a board piece, before you place it: turn the piece, and the barriers show at once what would connect and what would not.
- In the same two looks, a building's conveyor ends in the Teleporter that stands on it, so you can see that nothing arrives there from the next piece any more.
- Laying a belt on a crowded board is smoother.

## 0.2.04 · 23 December 2026

**New**
- Until you roll, you can take back the board piece (or Mine) you just placed and place it again: "Move the piece", beside the Roll button. This changed the rules of the digital game: see `RULES_CHANGES.md`.
- New pages at the end of the introduction: the Bonus Tesseracts and how to take each one (a belt chain counts on through your buildings), a simple factory line that makes a Tesseract, built up while the voice explains it, and how you win. They show the numbers of the game you are in: 4 Tesseracts with 2 to 4 players, 3 with 5 or 6.

**Better**
- Belts no longer hide the numbers on Control Modules. A Control Module in the way of a belt moves to a free spot on its building, or lies on top of the belts when there is none.
- At the end of a round, a building that will get its Ore from a Mine anyway no longer glows just because you could load Ore into it. If you load it all the same, the game asks first.
- While a Leverage card waits for its target, the big button says so, and an opened card always says why it cannot be played.
- With a time limit for each step, your actions now always start with the full time, also when you ran out of time earlier in the turn.
- In Tutorial mode, suggested belts are a light blue outline, so they no longer look as if they were already laid.

**Fixed**
- A Plate or Sphere waiting in a building's output no longer disappears while the dice are thrown. It stays there until it moves on.
- A quick second tap on "Roll", "Place belts", or "Back to actions" no longer ends your actions. "Done with actions" waits a moment before it can be pressed.
- On a phone, one tap on a building could also press an entry of the menu it opened.
- A dropped Mine is now placed before Overstock Supplies pieces from the stack under it, and Scouting Drone cannot take a piece from under it. A message says when a Mine has dropped. This corrects the rules of the digital game: see `RULES_CHANGES.md`.
- Drawing a second Overstock Supplies while pieces of the first were still waiting no longer loses those pieces.
- Leverage cards and tools no longer lock up for a moment each time another player answers about a building.
- Tutorial mode no longer suggests a wrong move while other players are still deciding.

## 0.2.03 · 20 December 2026

**New**
- A voice. It reads the introduction aloud and calls out a few moments of the game: "Your turn.", "End of the round.", "Last round.", "Game over.", "The other players are waiting for you.", "Ten seconds left." on a longer time limit, and a Leverage card played on you. Two calls never talk over each other.
- You choose what is spoken: a Voice switch beside Sound in the game menu, with a switch for each kind of call. The small notice that shows a spoken call has "Don't say this again", and the introduction has its own speaker button.
- The introduction has four new pages: how Ore becomes Plates, Spheres, and Tesseracts and which material may stand in for another, and how a Power Plant makes the Power Tokens that pay for running factories.

**Better**
- Online games hold together better on phones. A host whose phone locks no longer drops everyone, and the others wait up to a minute for it to come back. A lobby seat is kept for 30 seconds when you switch to another app.
- A host who is cut off from the other players no longer plays on alone into a second game. The game waits, with its clocks standing still, until the host is connected again, and a host whose place was taken over joins that game with its seat back.
- Opening the game a second time gives you your own seat back instead of a second one; the other tab offers "Play here instead".
- A press that does not reach the host says "Sending…", then the game reconnects by itself and sends it again.
- Everyone in a game must be on the same version. If not, joining says which versions differ and offers a Refresh button.
- Every information card now starts with one line saying what the part does and what it costs or gives. On a phone the card no longer covers the part you tapped.
- Easier on a phone's battery while you wait, on the menu, and with a game paused. A board with a Teleporter no longer redraws all the time: the portals come to rest after 15 seconds and swirl again at the next touch. Long names on small chips scroll three times and then rest, and the glow at the edge of the board pulses a few times and then stays lit.
- The game playing behind the start menu now fades in smoothly once it is ready, together with the menu's glass look, instead of popping in.

**Fixed**
- A player the host removed while away no longer comes back by themselves.
- On a phone, the gold ring in "Leverage cards played" no longer stays on the wrong row after a tap.

## 0.2.02 · 19 December 2026

**New**
- Pause a solo game from the game menu. The bots and every timer stop until you press Resume. A solo game also pauses by itself when you switch to another app or the screen turns off.
- When rolling the dice is what is left, they roll by themselves after 20 seconds, and when "End turn" is what is left, the turn ends after 10 seconds. The button counts down, and "Wait" stops it for that step. Not in Tutorial mode.
- Finishing the end of a round with a free upgrade you could still use asks first: "You still have 1 free upgrade. Finish without using it?"

**Better**
- Laying a belt: a tap near a glowing connection point now picks the nearest one, and no information card opens while you lay belts.
- On a phone, a planned belt route is cancelled with the round ✕, as with other placements. When part of the route is already down, it says the laid belts stay.
- A new solo game starts with no timers at all. You can switch on the operate, round-end, and step timers in the solo set-up.

**Fixed**
- On a phone, the question before finishing the end of a round no longer hides behind the pulled-up bar.
- On a phone held sideways, the Finish buttons at the end of a round (and every other button) now always fit on the screen. Held upright, text that does not fit at the bottom of the bar ends on a whole line and fades out, so you can see there is more to scroll.

## 0.2.01 · 19 December 2026

**New**
- A time limit for each step: the host of a game can give every step of a turn a time limit (90 seconds unless changed, from 40 seconds to 5 minutes, or off). When it runs out, the game makes the simplest move for the player: it rolls the dice, ends the actions, or places the piece or meeple. In a solo game against bots it is off unless you switch it on in the set-up. With "wait for the player", a dropped player's steps are not timed. Games saved with 0.2.00 continue without a limit.
- When something you can choose is off the screen, a soft glow with a small arrow appears at the edge of the board, and at the end of a round the symbols of your buildings that are out of view (upgrade, run, claim) wait there. Tap one to slide the board to it.
- On a phone you can hide the bottom bar (or, held sideways, the side panel) with a swipe to see the whole board. It comes back with a swipe or a tap, and by itself when it is your turn or the game asks you something.

**Better**
- Belts that cross now arch over each other on the table: the belt laid later lies on top, so busy crossings are easy to follow.
- On a phone, the bottom bar follows your finger. A short swipe on its handle, the turn line, or the tabs opens or closes it. At rest it is only as tall as what it shows, and the board stays put when your turn starts or ends.
- On a phone, "Run it or skip it" and the supply choice now pop up above the bar, in full, so they cannot be missed. The countdown at the end of a round is always in view.
- Holding a phone sideways, the side panel is narrower and the Control Modules fit in one row that you swipe sideways.
- On a phone, the Control Module tray scrolls by itself to a Control Module you can choose, and its edge glows when more of them are out of view (tap the arrow to see them).
- Tutorial mode suggests a whole line of belts at once: it shows the line on the table and marks where it starts and ends, so two taps lay all of it. On a phone each tip starts as a short line that keeps clear of what it points at; tap "Why" for the reasons.
- The board behind the start menu appears almost at once. The first game behind the menu begins from a freshly set-up table, and games further along follow it.

**Fixed**
- On a phone, the label pointing at your activated building shows again.
- On a phone, the Done key closes the keyboard after you type your name.

## 0.2.00 · 17 December 2026

This release changes how the game is played: it follows rules v0.71. The rule changes are listed in [RULES_CHANGES.md](RULES_CHANGES.md) and in the "What changed" topic of the game guide. Games saved with 0.1.14 or earlier can no longer be opened.

**New**
- At the end of each round every player takes a free Leverage card from the deck. A notice shows the card you drew.
- Instead of the free card you can take Ore: 1 Ore plus 1 for each Mine in play. You choose before the card is drawn, with a second button when you finish your round-end steps.
- A hand holds at most 5 Leverage cards. With a sixth you see the new card and choose one to discard, while the table waits. The time for this is the host's round-end time limit; when it runs out, a card is discarded at random.
- Games of up to 6 players. The lobby has six seats, and the fifth and sixth players are purple and teal.
- With 5 or 6 players, 3 Tesseracts win the game and the Belt Weaver Bonus Tesseract is not used. The game shows the number that applies to your game.
- The stacks of board pieces have new sizes for 2, 4, 5, and 6 players, so that the board runs out in about the same share of games at every table size.
- The Hard Bot and the Medium Bot now judge each Leverage card by the position on the board. They buy and play far more cards than before.

**Better**
- The turn line says what the table is waiting for between two rounds: who is choosing a card to discard, and who is placing the pieces of a free Overstock Supplies.
- The lobby says that the round-end time limit also covers discarding a Leverage card.
- On a computer, the game that plays behind the start menu is now in the middle of the screen behind the menu, drawn larger, and no longer darkened.

**Fixed**
- A Leverage card played after "Done with actions" in the last turn of a round could leave material on the board that had not moved along when the round-end steps began. It now moves first.

## 0.1.14 · 12 December 2026

**New**
- The start menu and the lobby show a game being played by bots on the board behind them, with a new game every half minute or so. The view slowly follows the play. It makes no sound, and it stands still when Animation is set to Off.
- When a new game starts, everything but the first Mine lifts away, the view moves to the Mine, and the board is set up around it.

**Better**
- In the introduction the dice are thrown: a die bounces and rolls onto its number before a building runs, so it is clear that the roll is what starts it.
- In the introduction your Power Tokens and materials are shown as small piles next to their count. Each piece travels between its pile and the board when it is paid or collected.
- In the introduction a Control Module travels from its own place in your tray to the building, and back again in an upgrade, instead of appearing and disappearing.
- The small picture of a Mine, in the introduction and on the bank, now looks like the Mine piece.

## 0.1.13 · 1 December 2026

**New**
- An introduction for new players: about 30 short animated steps with the real 3D pieces. It explains the Mine, how Ore enters a building, how a building runs when its number is rolled, belts, what the materials are worth, upgrades at the end of a round, the two meeple points of a Mine, Teleporters, why more Mines mean more dice, and Leverage cards.
- You can open the introduction from the start menu, from the lobby, and from the game guide.
- The host can switch on "Start with the introduction" in the lobby. Then every player watches it before the first move, and the game waits until all have finished or skipped it. The host can start without waiting.
- When a game starts, the setup of the board is shown: the starting pieces lift off the first stack onto a small pile and are placed around the first Mine one by one, in the order the rules give. A tap skips it.

**Fixed**
- Two tabs of the same browser playing together: when the host's tab is busy for a while, the other tab no longer takes the room over and splits the game in two.

## 0.1.12 · 1 December 2026

**Fixed**
- The bottom of the game screen no longer jumps a little with every move.
- A menu entry, a choice, or a Control Module that has just appeared now reacts to a firm tap straight away instead of ignoring it.
- The instruction text in the turn bar always fits its box: short text is centered, long text scrolls.
- On a phone, the panels over the table no longer cover the buttons at the top.
- When all players take their round-end steps at the same time, every tap now acts at once on the newest state of the game, even while an earlier move is still animating.

## 0.1.11 · 29 November 2026

**New**
- Tap any part of the board that offers no move (a building, a Mine, a blank tile, a belt, a Teleporter, a stack, the deck) to open a short card. It says what the part is doing now, how it works, and links into the game guide. It can be turned off.
- At the end of a round, each building you can act on shows symbols for what can be done there (run, collect, claim, upgrade).
- A "Run and collect" choice at the end of a round does both in one go.
- Tap the discard pile to see the Leverage cards that were played, by whom and how.
- A game setting lets all players take their round-end steps at the same time, each with their own countdown. See `RULES_CHANGES.md`.
- Chat messages appear on the main screen for 30 seconds, and the game keeps the last 100.
- Belt plans of other players are shown live while they lay belts.
- When a claim or an upgrade needs a Control Module, the tray opens in the middle of the screen with the choices glowing.
- Buttons to turn the table in either direction, 30 degrees per press.

**Better**
- In the meeple step only the Mine points you may take glow, and one tap chooses a point.
- The lobby shows the game settings as a plain list to players who cannot change them.
- Many small layout fixes for phones held upright or sideways.

## 0.1.10 · 29 November 2026

**New**
- Chat: everyone at the table can send short text messages in the lobby, during the game, and at game over. A button shows how many messages you have not read, and you can mute chat.

**Better**
- If a message is refused (for example because you are sending too many), you are told, and your text stays in the box.

## 0.1.09 · 29 November 2026

**Better**
- Players on the same wifi, or behind strict home or office networks, can now join online games much more often.

## 0.1.08 · 28 November 2026

**Fixed**
- The start menu no longer takes a whole screen of height for the Tutorial mode row, so your saved games and the buttons to load a save or watch a replay sit right under it again.

## 0.1.07 · 28 November 2026

**Better**
- The Belt Weaver bonus now counts the longest chain of belts the way material really travels, and a Teleporter breaks a chain. The game guide and the Tutorial mode explain it. This changed the rules: see `RULES_CHANGES.md`.
- On phone chips, each Bonus Tesseract is shown once, as a small letter tag.
- Bots no longer put their meeple on a lower Mine's upgrade point while a higher one is free.

## 0.1.06 · 28 November 2026

**New**
- Tutorial mode: on each of your decisions the game suggests a move and gives its reasons. It can be switched on from the start menu, the lobby, or the game screen.
- Hard, Medium, and Easy bots in the lobby. The host can change a bot's level during the game.
- Back to actions: after "Done with actions" you can go back one step from the meeple step. This changed the rules: see `RULES_CHANGES.md`.
- The piece you are about to place and the dice that were rolled stay on the screen.
- Bonus Tesseract cards, green Tesseract markers, and a fanfare for Tesseracts and for the last round.

**Better**
- Longer time limits: 16 seconds for operating, and for the round-end turn 40 seconds before the first move and 35 seconds after each.
- Save links are much shorter, and saved games and save files take less space. Older files still open.
- On desktop, no panel covers another any more.

**Fixed**
- A save file that holds a save link opens again, and damaged save files give a clear message.

## 0.1.05 · 28 November 2026

**Better**
- The Hard Bot is much stronger, and it judges Leverage card purchases using only what any player could know.
- A big round of fixes for phones: thirteen problems found in the final checks, and 25 small fixes across the whole game.
- More animated examples in the game guide.
- Each running Power Plant shows its own Power Tokens, not the player's whole total.

**Fixed**
- A planned belt route is dropped when the seat on your device changes.
- Escape or the cross no longer stop a belt being laid or taken back half way.
- A Sink Hole no longer moves the camera or the piles.
- A Control Module staying on a building moves with its new spot.

## 0.1.04 · 27 November 2026

**New**
- Animated examples in the game guide, showing how the rules work step by step.

**Better**
- The materials are shown in one set of greens, from light to dark by value: Ore, Plate, Sphere, Tesseract.
- The guide's "What changed" topic now lists the rule changes by rules version.

## 0.1.03 · 27 November 2026

**New**
- The host can remove a player during a game.
- Teleporters use the designer's model, with a glowing swirl, and stand on their input beside the building. Material slides aside when one lands. A switch in the game menu turns the moving swirl off.
- The log says what paid for each claim and upgrade, and marks the end and start of each round.
- The game guide has pictures drawn from the game's own pieces.
- A Control Module that can never be rolled (its number is below the number of Mines) is grayed out.
- The rules version (0.70) is shown on the start menu, in the game menu, and in the guide.

**Better**
- Several rule answers from the designer are built in: one owner per building, a Teleporter sits on one input, a removed belt goes back to the bank, and more. See `RULES_CHANGES.md`.

**Fixed**
- Saved games from 0.1.00 or older can no longer be opened.

## 0.1.02 · 24 November 2026

**New**
- A game guide inside the app, from the start menu and during the game.
- Six bot play styles and a tournament between bots.
- A choice of which way to run a building when you have an input Teleporter.
- Leverage cards can be played in every step of your own turn.

**Better**
- The game says what a purchase leaves you, for example "Paid 3. You keep 1 Plate and 2 Ore." You can pay with change.
- The last round, the reason a game ended, and a reshuffle of the Leverage deck are now shown clearly.
- The table's camera is calmer, starts on your side, and belts point along the flow.
- The designer's second set of rule answers is built in: see `RULES_CHANGES.md`.

## 0.1.01 · 21 November 2026

**New**
- The first online version of Factory Spaghetti, replacing the earlier flat 2D prototype.
- A 3D table with isometric view, hex tiles, belts, Control Modules, and materials modelled on the printed game.
- Play online with a 5-letter room code or an invite link, with no game server.
- Play against bots on your own.
- Save a game as a link or a file, send it to another device, and continue another day.
- Installs on an Android phone from the browser, and plays solo offline.
- Only legal moves can be chosen, and the four steps of a turn are always on screen.
