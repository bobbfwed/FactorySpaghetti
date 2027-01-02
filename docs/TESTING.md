# Trying Factory Spaghetti on your own devices

About 30 minutes. You need an Android phone with Chrome, and a second device (another phone, a tablet, or a computer). Open the game at its web address (the one ending in `/FactorySpaghetti/`). Button names below are the ones on screen.

For every step: **do** it, check that the **expected** thing happens, and if it does not, **write down** the step number, which device, what you saw (a screenshot helps), and the version number shown at the bottom of the start menu.

## 1. Install and play offline (Android phone)

1. Open the game in Chrome. *Expected:* the start menu shows **Install app** near the bottom. Tap it. *Expected:* the app installs under the name "Factory Spaghetti" (the phone may shorten a long name), opens full screen, without an address bar, and the install hint is gone.
2. Leave the app open on the start menu for about 10 seconds, while online.
3. Turn on airplane mode. Close the app completely, then open it from the home screen. *Expected:* the start menu appears.
4. Tap **Host a game**. *Expected:* at once, a message that hosting needs an internet connection.
5. Tap **Play solo vs bots**, then **Start**. *Expected:* the 3D table appears. Play for two minutes (or turn on **Autoplay my seat** in the game menu) without touching the screen. *Expected:* the screen does not dim or lock.
6. Use **Leave game** in the game menu. *Expected:* the screen dims on its usual timeout again.
7. On the start menu, tap **Resume** next to the game you just left, then **Host this game** and **Continue game**. *Expected:* the game continues, still in airplane mode.
8. Turn airplane mode off. Rotate the phone during a game. *Expected:* both upright and sideways work, and nothing hides under the camera notch or the bottom gesture bar.
9. Pull down on the lobby and on the game. *Expected:* the page does not reload.
10. Next time a new version is published, open the app while online. *Expected:* **Update ready** with **Reload** appears; tapping it switches to the new version.

Write down: which step failed, and for 5 whether the screen dimmed.

## 2. Two devices on different networks

Use the phone on mobile data (wifi off) and the second device on home wifi.

1. Device A: enter a name, tap **Host a game**. Note the five-letter room code. Tap **Copy invite link** and send it to device B (message or email).
2. Device B: open the link. *Expected:* the code is filled in; enter a name and tap **Join a game**. Both devices show both players in the lobby.
3. Both tap **Ready**; device A taps **Start**. Play a few turns. *Expected:* every move appears on the other device within a second or two.
4. Chat: on device B tap the chat button (speech bubble: beside **Leave** in the lobby; at the right end of the row of players at the top of the game on a phone). Type a message and tap **Send**. *Expected:* it appears on both devices with B's name in B's colour; on device A, with its chat closed, the chat button shows **1** and the message appears as a see-through line "B's name: text" on the screen (under the top row on a phone held upright, at the lower left elsewhere) for 30 seconds, without covering any button or panel; a tap on the line goes through to the table, and the chat button opens the chat (which clears the lines). Send four messages quickly from B: a phone shows the newest 3 (a larger screen up to 5). The chat keeps the last 100 messages. On the phone, the text field stays above the keyboard, and a half-typed message is still there after the other player makes a move. Turn on **Mute** on one device: new messages then show no line and no count there, but are listed when the chat is opened.

5. Leverage cards played: when device A plays a Leverage card from the hand, *expected:* device B shows a short notice on the table, "A's name played <card>: …" saying how it was used; device A shows none. On either device tap the discard pile beside the Leverage deck (its top card lies face up): a panel shows that card large, "Played by …" and how it was used, and below it the earlier plays of the game; tap one to see it large. **Close** goes back to the table exactly as it was. The Rules tab has the same panel under **Leverage cards played**.

   Information cards: on device B, while it is A's turn, tap a building, a Mine, one of a Mine's two meeple points, a belt, and the stacks. *Expected:* each opens a short card (on a phone just above the bottom sheet) saying what it is doing right now and how it works, with a small picture for buildings and a "Game guide: …" link that opens the guide at that part; a second tap on the same part closes it. Press **Don't show these again** on one: taps then only give the short notice, and **Information cards** in the game menu turns the cards back on.

6. Turn reminder: when it is device A's turn, put A down and do not touch it for 45 seconds. *Expected:* the edges of A's screen glow twice in A's colour, a soft three-note chime plays (if **Sound** is on in the game menu), the phone vibrates (if **Vibration** is on), "It's your turn" shows briefly at the top, and the browser tab's title starts with "Your turn". It comes again every 45 seconds until A touches the screen; device B shows nothing. Then switch A to another app or tab while it is A's turn: after 45 seconds the chime still plays. Turn **Turn reminder** off in A's game menu. *Expected:* no more glow or chime.

7. The round end, taken together: play until the last turn of a round ends. *Expected:* both devices can make their round-end moves straight away (upgrade, run the meeple building, break materials down, **Done**) without waiting for each other; each device counts down its own time limit, and a move restarts only that device's countdown. If both players have a meeple on a Mine's upgrade point, the second player in the round-end order cannot claim a building until the first has claimed, spent those credits, or pressed **Done**, and has no countdown while waiting. Let one device's countdown run out: only that player's round-end steps end. The next round starts when both have finished.

Write down: whether the chat button covers anything on either device, whether the reminder's glow or chime was too strong or too faint, how long joining took, and any error message word for word (it says whether the room was not found, the matchmaking service could not be reached, or the room was found but the devices could not connect).

## 3. Two devices on the same wifi

Repeat section 2 with both devices on the same wifi network.

**This is the case most likely to fail**: some home routers do not let two devices on the same network reach each other this way. Since 0.1.09 the game has a relay server of its own for exactly this case (set up in `src/net/relay.ts`), so it should now work, but it has not yet been tried on real devices. If it fails, the joining device waits and shows *"Found the room, but could not connect to the host"*. Then open **Network check** (link at the bottom of the start menu) on both devices and write down what it reports as reachable (above all the line "our relay"), plus the router make if you know it.

## 4. The host leaves and comes back

Use three devices if you can (two will also work).

1. Start a game. On another player's turn, close the host's tab or app completely. *Expected:* the others see *"Lost the connection to the host. Reconnecting…"*, then the game continues with another player as host, under the same room code, usually within half a minute.
2. When it is the absent player's turn, wait. *Expected:* after the away time chosen in the lobby (90 seconds unless changed), a bot plays that seat.
3. Reopen the game on the old host's device, enter the same name and the room code, tap **Join a game**. *Expected:* that player gets their seat back from the bot.

Write down: how long the takeover took, and whether any move made just before the host left was lost (if so, a message says so).

## 5. Continue a game on another device

1. During a game, open the game menu and tap **Copy save link**. Send the link to the other device and open it there. *Expected:* a "Resume a game" screen with the players' names. Choose who you are and tap **Host this game**; the game waits until **Continue game** is tapped. The others join with the new room code and the same names.
2. Do the same with **Download save file**: send the file and, on the other device, use **Load a save (link or file)** → **Choose a save file**.

Write down: whether the link arrived complete (some apps cut long links; the file always works).

## 6. Replays and reporting a rules problem

1. During a game, open the game menu → **Report a rules problem**. Write what you expected and what happened, then tap **Save the report file**. *Expected:* a file ending in `.fsreport` is saved. It holds the whole game, including every hand; send it to whoever checks the rules.
2. At the end of a game, tap **Save replay**. On any device, use **Watch a replay** on the start menu and choose the file. *Expected:* the game can be stepped through move by move, ending on the same final scores. A report file opens the same way, at the moment it was made, with the note shown.

Write down: anything shown in the replay that does not match what happened at the table.
