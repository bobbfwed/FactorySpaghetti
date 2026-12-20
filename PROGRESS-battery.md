# Work package F (battery) — progress

Brief: `c:\Apps\Factory Spaghetti\.claude\reports\2026-12-20-voice\brief-F-battery.md`.
Evidence folder: `c:\Apps\Factory Spaghetti\.claude\reports\2026-12-20-voice\battery\`.

## Status
- [ ] Stage 1: measuring tool `tools/perf/` and before numbers
- [ ] Item 2 graphics settings (powerPreference; antialias screenshots)
- [ ] Item 3 drawing on demand
- [ ] Item 4 sound
- [ ] Item 5 network while waiting
- [ ] Item 7 timers
- [ ] Item 6 hidden page
- [ ] Item 1 wake lock (last; check for a conductor message first)
- [ ] Stage 3 after numbers
- [ ] Rebase onto main, checks

## Conductor messages
- (received early) Wake lock: owner chose "Leave it as it is". Do NOT build the switch/idle release.
  Only verify (file+line) the lock is released when hidden, when the game screen is left, at game over,
  and re-taken on return; fix only if broken.
- Phone connected and mine to use until I report "phone free". Per-screen counters on phone before/after
  (menu+backdrop, solo own turn idle, solo while bot plays, Teleporter board, introduction); frame time
  heaviest board high-performance vs default; three AA/ratio screenshots via screencap; sound: does
  resume() succeed without a tap after page-suspended; does a voice line start with page in background
  (KEYCODE_HOME, trigger via window.__voice with ?debug). Never unlock; check mCallState=0 and tab in
  front before screenshots; stay_on_while_plugged_in may be set, restore after; close tabs; remove
  adb reverse/forward rules.

## Notes
- 12:55 phone check: SM-S928U connected, screen off, keyguard showing (locked) -> phone work not possible
  unless it is unlocked by the owner; re-check later, never unlock. Display supports 120/80/60 Hz.
- Before run (all scenes x3) running in background -> battery\before.json / before-table.md / before.log.
- Done and committed: tool (e126fc6), table cap/shadow/portals (4763225), marquee (6d7b5ca),
  timers+audio (a89752a), previews 160 ms (f4077c0). Uncommitted: tableGameView tick skip when hidden,
  tools/perf/frametime.mjs.
