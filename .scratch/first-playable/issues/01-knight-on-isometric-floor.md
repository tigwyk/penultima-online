# 01: Knight on an isometric floor

Status: resolved
Blocked by: none

Spec: `../spec.md`, Foundations and Stage 1 (Scale, Placeholder art, Art test).

## What to build

The project skeleton and a client-only page where one knight walks around a flat floor. No server yet. It answers one question early: does the knight look right on our tiles?

- One TypeScript package with `src/client`, `src/server` and `src/shared`. Look up current versions and setup of Phaser and the build and test tools before choosing them.
- A flat floor of 64 x 32 tiles with simple placeholder tile art and a camera that follows the knight.
- Tile-by-tile movement in 8 directions, smoothed between tiles, using a held mouse button or WASD. Walk 400 ms per tile, run 200 ms.
- Idle, walk and run animations. Each sheet is 1920 x 1024: 8 rows of directions, 15 frames of 128 x 128. Work out which row faces which way by looking.
- A few tall objects, to check that the knight is drawn correctly in front of and behind them.
- Knight sheets are copied from `E:\GameDev\2D HD Character Knight` into a git-ignored folder. With the files missing, a plain coloured shape is shown instead.

## Done when

- [x] One command starts the page, and one runs the tests.
- [x] The knight faces the right way in all 8 directions, and its feet stay on the tile centre when it stops.
- [x] The knight is hidden by objects in front of it and covers objects behind it.
- [x] Conversion between screen and tile coordinates is tested in both directions.
- [x] Git ignores the knight files.
- [x] **Human check:** the user looks at it and accepts the camera angle, or chooses a different tile shape or placeholder.

## Comments

**Superseded in part:** the tileset's `Player` character has since replaced the knight. See the comments in ticket 04.

Built and checked in the browser on 2026-12-27. Run with `npm run dev`, test with `npm test`. The user accepted the art by going on to ticket 02.

- Sheet rows face, top to bottom: E, SE, S, SW, W, NW, N, NE on screen. Feet sit at about (64, 91) in each 128 x 128 frame.
- Pillars and the floor edge block walking so the knight cannot stand inside them. The diagonal rule is still ticket 02's.
- There is no build command yet. Files in `public/` are copied into builds, so whoever adds one must keep `public/placeholder/` out of it.
- For ticket 02: in the first seconds after loading, steps took longer than 400 ms in real time, probably because Phaser smooths its frame times. Client prediction should not rely on Phaser's `delta` for timing.
