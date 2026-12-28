# 04: Town and wilderness map

Status: resolved
Blocked by: 01, 02

Spec: `../spec.md`, Stage 1 (Map, Movement).

## What to build

The real 256 x 256 map in place of the test floor.

- A script generates forest, rock, water and grass from a fixed seed. Its output is committed, then hand-edited. The game loads the committed map and never regenerates it.
- A town with an inn, a smithy, a healer and a shopkeeper's shop. These are buildings and marked areas only; nobody serves in them yet. New characters appear in town.
- The map marks which tiles belong to the inn, for ticket 07.
- The client draws the map in chunks near the camera. Do not use one full-map Phaser isometric layer: its culling loops over every tile.
- Water, rock, trees and walls block walking on the server and in the client's prediction, using the same shared rule. Characters do not block each other.
- Roofs hide while you are inside a building.
- Choose an editing method for the hand edits and describe it in a short README. Prefer an existing editor over building one.

## Done when

- [x] The same seed always generates the same map.
- [x] A test confirms every town building can be reached from the starting point.
- [x] Characters cannot walk through blocked tiles or diagonally between two of them.
- [x] Walking across the whole map stays smooth, with drawn chunks limited to those near the screen.

## Comments

### Art packs, looked at on 2026-12-27

Two packs by SmallScaleInt (itch.io), kept outside the repository:

- `G:\GameDev\2d-fantasy-tileset`: ground, walls, doors, roofs, trees, rocks, furniture, market stalls, an anvil (`Misc C2`), a well, and 7 characters with 24 animations each. License: commercial use and modification allowed, no credit needed, **raw files may not be redistributed**, so never commit them to a public repository.
- `G:\GameDev\8direction-animated-animals-mega-pack-over-50-top-down-pixel-2d-animals`: 55 animals. No license text on its page; the seller answered in a comment there that commercial use is allowed. Get that in writing before going public.

Facts for whoever builds this:

- Tile images are 256 x 256 with a 128 x 64 ground diamond centred at (128, 209). The seller gives the pivot as (0.5, 0.18) from the bottom, and (0.5, 0.43) for some tiles such as cliffs. `_N`, `_E`, `_S` and `_W` are rotations.
- **At half size a tile image fits our 64 x 32 tile exactly**, and doors suit the pack's people, who stand about 43 pixels tall at their natural size. At full size doors are 2.5 times a person's height.
- Character and animal sheets use the knight's layout: 8 rows of directions, 15 frames. Animal frames differ in size, from 64 to 128 pixels.
- The knight is about 1.5 times too tall beside these people, animals and doors.

Decided: the tileset's `Player` character replaced the knight on 2026-12-27. Its sheets are in the git-ignored `public/placeholder/player/`, its feet are at (64, 83) in each frame, and the camera zooms in 2x. Put the tiles this ticket needs beside them, halved in size.

### Built on 2026-12-27

- Map format: Tiled JSON in `maps/`, with an editing guide in `maps/README.md`. The committed map comes from `maps/generate.ts`, which refuses to overwrite it without `--overwrite`.
- Walls stand on the edges of tiles, so a room keeps its floor space. The walking rule in `src/shared/world.ts` knows blocked tiles and walled edges; server, client and bots share it.
- Ticket 07 can ask `map.buildingAt(tile)?.name === 'inn'`.
- The client draws chunks of 8 x 8 tiles. Running from the west edge to the east at 1600 x 900: at most 30 of 1,024 chunks drawn, 99% of frames under 7.2 ms, worst 14.8 ms, no corrections.
- Inside a building the roof hides and the front walls fade, because those walls would otherwise cover the player.
- Correction to the note above: pictures are kept at full size and drawn at half scale, which with the 2x camera shows them pixel for pixel. `scripts/copy-art.ts` copies them.
- Load test, 300 bots, one minute each, both at once: 95% of ticks under 5.0 ms spread out and 5.5 ms crowded; passed.
- Not checked: opening and saving the map in Tiled itself, which is not installed on this machine.
