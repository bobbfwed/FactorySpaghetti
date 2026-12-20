# Work package F (battery) — progress

Brief: `c:\Apps\Factory Spaghetti\.claude\reports\2026-12-20-voice\brief-F-battery.md`.
Evidence folder: `c:\Apps\Factory Spaghetti\.claude\reports\2026-12-20-voice\battery\`.

## Status (14:40) - done
- [x] Stage 1: tools/perf (power.mjs, states.ts, serve.mjs, frametime.mjs, shadowcheck.mjs, spotshots.mjs); before numbers (before.md)
- [x] Item 2 graphics: powerPreference 'default' on touch devices; AA / ratio screenshots on the PC (phone locked)
- [x] Item 3 drawing: 60 fps cap (timer only on fast screens), shadow map reused on camera-only frames,
      portals rest 15 s after the last change/touch, marquee 3 passes, edge glow pulse 7 beats
- [x] Item 4 sound: conservative sleep (Sound+Voice off; quiet screens after 5 s); voice never loses a line
- [x] Item 5 network: previews 80 -> 160 ms; idle game sends only beats
- [x] Item 7 timers: watch.ts and mount.ts intervals run only while needed
- [x] Item 6 hidden page: game screen tick skips work when hidden; nothing else to fix
- [x] Item 1 wake lock: owner chose "leave as is"; verified, no change
- [x] Rebased onto main (cad3ef1) at 13:10
- [x] Final run (final.*), after.md, phone work, final checks (typecheck, lint, 3093 tests, build pass)

## Conductor messages
- Wake lock: owner chose "Leave it as it is". Only verify; no change.
- Phone: locked until about 13:55; then unlocked. Phone block done 14:05-14:35: stay_on_while_plugged_in 0 -> 3 -> restored 0; adb reverse/forward removed; my tab closed. Phone free.

## Wake lock verification (no change)
- src/app/wakeLock.ts: ScreenKeeper. setWanted(false) -> release() (lines 36-41, 64-68). The browser
  drops the lock on a hidden page; the 'release' listener clears the sentinel (line 56); onVisibility()
  takes it again when visible and still wanted (lines 44-46).
- src/app/controller.ts wantsScreenOn (about line 1310 before the rebase): game screen, not game over,
  not a paused solo game.
- src/app/main.ts: ctrl.subscribe -> keeper.setWanted(ctrl.wantsScreenOn); visibilitychange ->
  keeper.onVisibility().

## Decisions
- Portals: swirl 15 s after the last change on the table or touch/key/wheel/mouse move, then ease to a
  stop over 2 s; resume at once from where they stopped. fs.portals and reduced motion as before.
- Frame cap gap 12.5 ms from the animation-frame timestamp; the timer is used only after two short frame
  gaps in a row (a screen faster than about 80 Hz). 90 Hz -> 45, 120 Hz -> 60, 80 Hz -> 40.
- Shadow map: camera-only frames (pan, pinch, wheel, glide, follow) reuse it; near/far detail switch,
  rebuilds (turns), animations and every API change redraw it.
- Marquee: 3 round trips then rest at the start; again after a tap/key or a change of words (not digits).
- Edge hint glow: 7 pulses then fully lit.
- Audio quiet screens: start menu, paused solo game, game over (5 s after the last sound). Sound and
  Voice both off: asleep at once, a tap does not wake it.
- Previews 160 ms (receivers glide over 320 ms).
- powerPreference 'default' when (pointer: coarse).
