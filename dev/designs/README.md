# Board-piece designs: guide for design workers

The viewer (`/dev/designs.html`) shows alternative looks for the board pieces ("flat": printed chit board; "solid": 3D, digital only). Each design is one folder, `dev/designs/designs/<id>/index.ts`, with a default export of type `FlatDesign` or `SolidDesign`. **`lib/types.ts` is the interface and says what every field means; read it first**, then the two examples `designs/_example-flat` and `designs/_example-solid`, and copy the one you need. Only touch your own folder (other files in it are fine). The library and `src/` are shared: import, do not edit. Folders starting with `_` are not listed.

## Coordinates
- Millimetres, the piece's model frame: x right, z down as seen from above, y up; origin at the piece's centre (mine: midway between its hexes, rayed hex at x = -34.4). The table is y = 0; belts lie on y = 3. A hexagon is 68.85 across the flats, flat sides left and right, corners top and bottom (z = ±39.75).
- `PieceInfo` has everything measured for you: `outline`, `edges`, `ports` (every connection position with its role), `stubs` (inputs and output: line, material place, Teleporter place), `moduleSquare`, `meeple`, `mineSlots`, `tracks` (ore exits; on mine 1 three wind round the slots), `power`, `recipe`.
- No text on pieces: they are turned any way up. Pieces are drawn at rotation 0 and turned by the viewer.

## The seam rule
Any edge can touch any edge of any piece. So along the edge the art must be **the same on every edge of every piece and mirror-symmetric about the edge's middle**; details that stop short of the edge (4 mm or more) are free.
- Ground: `edgeSymmetricNoise(p, { size, seed })` (0 to 1) does it by itself; use the same `size`, `band` and `edgeSeed` on all kinds, any `seed`. `seamless(p, free, edge)` does it for your own fields; `edgeFade(p, band)` fades something out before the seam; `edgeFrame(p, x, z)` gives the distance to the edge and the place along it.
- Belts, inputs, outputs and ore exits cross the edge at 0.27 and 0.73 of it, square to it: a bar 6.6 mm wide there meets the neighbour's.
- Check: `--views seams` (look), and the seam table the script prints for flat designs (0 to 255; "ground mean" under about 3 is invisible, over 8 shows). It is a guide, not a gate.

## Flat designs (`lib/flat.ts`)
`draw(ctx, p, variant, rng)` paints one face: 1 unit = 1 mm, ctx y = z, clipped to 3 mm of bleed (paint past the edge). It is called at several scales, so never use pixel sizes, `Math.random` or the date. Helpers: `fillFace`, `paintField` (a colour per point: ground), `ramp`, `mix`, `hexPath`, `polyline`, `strokeStub`, `icon` (material symbols), `bolt`, `stackedSquares`, `plus`, `poissonPoints`, `portDistance`, noise (`fbm`, `ridged`, `worley`). Colours come out on the table exactly as painted. Keep the module square calm, and keep inputs, output, recipe, power cost and mine slots readable at a glance. Parts are today's.

## Solid designs (`lib/solid.ts`)
`build(p, variant, rng, belts, filled)` returns a three.js object.
- **Draw calls:** make materials once, at module level; collect shapes with `Builder` (one mesh per material). Equal pieces and parts are instanced for you. Aim for under 6 meshes and 8,000 triangles a piece; the late board has 102 pieces and 123 belts.
- **Ground:** `hexGround(p, { height, color, rim })` keeps the rim flat at `rim` (3); use one `rim` for all kinds. Leave ground under belts flat (`beltDistance(belts, x, z)`), or lift the belts.
- **Belts through buildings:** `tunnelMaterial(wall, belts, { width, height, openTop, round })` cuts a clean opening along every belt; `beltCrossings(footprint, belt)` says where belts enter and leave, `portalFrame(crossing, { width, height, wall: footprint })` puts a frame there, flat against the wall; `sweepBelt(belt, profile)` sweeps a cross-section along a belt (beds, rails, decks, linings). Shapes must fit any set of belts: up to 4 on a building, 6 on a blank, crossing in the middle.
- **Belts under buildings** (Regolith Colony, Frost Moon): set `underground: true`. On a piece with a building every belt then dips from full height at the edge into a slot in the ground and comes up at its other end; `b.at(s)` gives that height, `b.buried` the stretch out of sight. Cut the slots of the points in use (`openSlots`, `slotCorners` in lib/underground.ts) out of the ground in `build`; in `parts.belt` draw the two ends (to `SLOT_END`) and the path on the ground (`buriedPath`); `parts.buried` is material seen through the ground.
- **Belts over buildings:** `beltLift(p, belt, s)`, 0 near both ends. `belt.at(s)` then includes it. A later belt goes under an earlier one only where the earlier is lifted by at least 2 belt heights + 4.3 mm more; otherwise it arches over it.
- **Control Modules:** `moduleSeats(p, filled)` gives 3 places. `faces: 'viewer'` turns with the camera; `'fixed'` stays in its slot, and a child named `FACE_VIEWER` (the numeral) still turns. Numbers must be readable from every side at 45 degrees and never under a belt or a roof.
- **Ends that connect to nothing** (Regolith Colony, Frost Moon): `parts.barrier` closes off every belt end, input and output that connects to nothing by the game's rules (lib/connect.ts); the table puts it there, so `parts.belt` draws nothing for a loose end. With `parts.way` the conveyor of an input or output is a thing of its own: `build` draws only its door. One with a Teleporter runs from the portal to the building and leaves the ground to the edge bare; `teleporterSpot` says where the Teleporter stands.
- **Parts:** `parts.belt`, `barrier`, `way`, `controlModule`, `meeple`, `teleporter`, `material`, `powerToken`, `startingPlayer`, `moduleTray`, `die`, `cardBack`. Missing ones are today's. The player's colour must be plain on belts, modules, meeples and Teleporters; the four materials keep their order from light to dark and their shapes' idea.
- **Your own belt:** set `beltSize` (and `beltSurface`, where material rides). Draw from `b.s0` to `b.s1`: that reaches both edges, so chains join without a gap; use `b.chainStart` (or `sweepBelt`'s uv) to run a pattern on from belt to belt, `b.prev` / `b.next` to finish loose ends. **Two points on one edge are 18.3 mm apart (middle to middle), so parallel belts 11 mm wide leave a 7 mm gap: stay at 11 mm or less.** Belts on one piece can cross; the viewer lifts the later one by `beltSize.height` + 0.15, so a high belt makes steep humps: 1.5 to 2.5 mm works, over 4 does not.
- **Moving:** `beltSpeed` moves the material; `update(root, t, what)` moves the rest (find children by name). It may not move meshes that have a `tunnelMaterial`.
- **Two details:** `build` and every part get a last argument `detail`: `'far'` for the zoomed-out board (see `Detail` in types.ts for how light it must be). `detail=far` shows it here: `--extra "view=late&detail=far&name=late-far"`.
- **In the game** (src/table/themed): everything drawn with materials of equal settings is one draw call, so few materials made once at module level count most; `tick(t)` moves shared materials without cost per piece. The real table's pictures and numbers: `node tools/perf/themes.mjs --themes colony --out <dir>`, `--numbers`.
- **Light and table:** `look`. `Look.scenery` can add stars and the like.
- **Pitfalls.** Two faces in the same plane flicker: sink walls 0.5 mm into the ground, lift decals 0.05. `userData` is not for objects or functions. `Color.setHSL` needs `THREE.SRGBColorSpace` as its last argument to give the colour you expect. No lights inside pieces (use `emissive`). Transparent and `ShaderMaterial` meshes are drawn copy by copy: few of them. A mesh with `userData.shadow = false` throws no shadow. `InstancedMesh`, points, lines and sprites are allowed; `SkinnedMesh` is not.

## Pictures
```
node tools/designs/shoot.mjs <id>                         # lineup, board, belts, parts (+ 3 close-ups), seams into docs/designs/<id>/
node tools/designs/shoot.mjs <id> --views board,late --out <dir>
node tools/designs/shoot.mjs <id> --only --extra "view=belts&focus=tesseractFact:4&el=30&az=60&name=tunnel"
node tools/designs/shoot.mjs <flat id> --only --print all  # 300 dpi faces with 3 mm bleed
```
About 5 s for a 3D design, 15 s for a flat one. Each run has its own server and browser, so several may run at once. Page errors are printed and the exit code is 1. `current` is today's printed set, for comparison. **Look at your pictures** (Read tool) and use `--extra` close-ups: `focus=` takes a kind (`sphereFact`, `sphereFact:4` for the fourth) or a section of `parts` (`belts`, `buildings`, `small`); `az`, `el` in degrees; `zoom` (1 = all); `t` seconds. In `belts`, building number 1 of each kind has one straight belt, 2 a curved one, 3 two that cross, 4 as many as fit.

How ways meet at the edges (belts, inputs, outputs, Mine exits in every pairing): `--views joins` gives the sheet and a closer picture of each of its sections (`mine-belts`, `mine-buildings`, `buildings`, `belts`, `ends`).

To see it live: `npx vite`, then `/dev/designs.html?design=<id>&view=board` (left and right arrow keys flip between designs, the camera stays).

Types: `npx tsc --noEmit -p dev/designs`. The boards are stored in `boards/*.json`, written by `boards/make.ts`.
