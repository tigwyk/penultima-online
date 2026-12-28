# 12: Mining and woodcutting

Status: resolved
Blocked by: 11

Spec: `../spec.md`, Stage 2 (Gathering).

## What to build

- Use a pickaxe on rock or an axe on a tree within 2 tiles. The map already has 2,165 rock and 4,028 tree tiles; `WorldMap` tells the server which is which.
- Using an item: double-click it, then click the target. Provide a keyboard alternative.
- Resource areas are squares of 8 x 8 tiles **[default]**, each with its own ore and wood. Each holds 10 to 20 of each kind it can have **[default]** and regrows gradually to full in 20 minutes.
- Each attempt takes 2 seconds **[default]** and repeats until the player walks, stops it, the area runs out or the character is overloaded **[default]**. Success depends on Mining or Lumberjacking.
- Results go into the backpack, or onto the ground at the character's feet if it is full.
- Everyone nearby sees the work. No mining or woodcutting animation exists, so repeat the first 7 frames of the `Attack1` sheet; later frames have a large white slash drawn in. `scripts/copy-art.ts` must copy that sheet.
- Save areas that are not full, and their regrowth, with the snapshot.

## Done when

- [x] An area never gives more than it holds, also with two players working it in the same tick.
- [x] Regrowth works with a fixed clock and carries on after a restart. Restarting does not refill areas.
- [x] Wrong tool, wrong target, out of range and repeating too fast are refused.
- [x] Ore and logs match the skill gains and weight rules from tickets 10 and 11.
- [x] In the browser: a new Smith mines and chops until an area runs out, and a second player sees it.

## Comments

**Built on 2026-12-27.**

- An area's size (10 to 20) follows from its place on the map, so only used areas are saved, each with the world time at which it will be full again (`src/server/resources.ts`, migration 005). Failed attempts take nothing from it.
- An area whose rock or trees are full again keeps its row in the database. That is harmless and bounded by the map.
- Asking for the same work again is ignored, and changing target starts a new two seconds, so neither gives anything faster.
- "Within 2 tiles" uses the same reach as picking things up: not through walls.
- Success chance is the plain skill task from 0 to 100, for both rock and trees.
- Use: double-click the tool, then click the rock or tree. By keyboard: select the tool and press F for the nearest one. Walking or Escape stops the work.
- Checked in two browser tabs: a new Smith mined with a second player watching; then both worked the area until it ran out, after 12 ore. The Smith then chopped 2 logs. Trees were not chopped until empty in the browser; the tests cover the limit with rock and with trees.
- Load test: 300 bots, p95 tick 7.33 ms spread out and 8.12 ms in a crowd, no corrections. The bots walk and carry items but do not gather. Restarts, normal and killed: 300 of 300.
