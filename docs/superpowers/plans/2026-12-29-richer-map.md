# Richer Map Implementation Plan

**Goal:** Make the world look lush and lived in with art we already own.

**Architecture:** `maps/generate.ts` places everything and is rerun with the same seed. New pictures go at the end of `TILES`, because a tile's number is its place. The client adds what moves: fire, mist and shadows.

**Spec:** `docs/superpowers/specs/2026-12-29-richer-map-design.md`

## Global constraints

- Seed 1997, 256 x 256 tiles, the same layers and areas.
- `brush` (tall grass, wheat) stands in `things` without blocking, so that people wade through it.
- Fences and palisades are walls on tile edges, in `walls-back` (N, W) and `walls-front` (S, E).

## Review focus, each with a test in `maps/maps.test.ts`

- An open tile that nobody can reach: there is none.
- Less land for houses: count the sites that `whyNotBuild` allows, and compare with the count before.
- A landmark on a road: helpers skip road tiles, and no open tile is shut off.
- A picture that blocks in the `detail` layer, or a wall in the wrong layer: none.
- The committed map differs from its generator: they are equal, until someone edits by hand and removes that test.

## Tasks

- [x] **1. Land.** `blend()` puts edge pieces where materials meet. Woods become masses; pockets are filled. Tests: no pockets, house sites.
- [x] **2. Town.** Props, hedges and fences. Tests: the existing ones on reaching every building.
- [x] **3. Landmarks.** Placed with shared helpers. Tests: no open tile is shut off, roads included.
- [x] **4. Atmosphere.** `src/client/atmosphere.ts`, fed by `MapView` with the fires in view; `scripts/copy-art.ts` copies the frames.
- [x] **5. Check** in the running game, then all tests, the type check, the build and a review.
