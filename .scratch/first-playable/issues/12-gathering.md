# 12: Mining and woodcutting

Status: ready-for-agent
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

- [ ] An area never gives more than it holds, also with two players working it in the same tick.
- [ ] Regrowth works with a fixed clock and carries on after a restart. Restarting does not refill areas.
- [ ] Wrong tool, wrong target, out of range and repeating too fast are refused.
- [ ] Ore and logs match the skill gains and weight rules from tickets 10 and 11.
- [ ] In the browser: a new Smith mines and chops until an area runs out, and a second player sees it.
