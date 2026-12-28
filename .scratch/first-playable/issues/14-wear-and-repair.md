# 14: Wear and repair

Status: resolved
Blocked by: 13

Spec: `../spec.md`, Stage 2 (Wear). Read "Wear" in `GLOSSARY.md`.

## What to build

- Tools, weapons, shields and armour have durability and a maximum. In this stage only pickaxes and axes lose any, by being used. Weapons and armour follow in stage 3 through the same function.
- Repair at an anvil with Blacksmithing **[default]**: restores durability to the maximum, uses a few ingots, and permanently lowers the maximum. A failed repair lowers the maximum further **[default]**.
- At zero, the item is destroyed and its owner is told. Warn once when it is nearly worn out.
- Tooltips show durability.

## Done when

- [x] Any mix of use and repair ends with the item destroyed.
- [x] The tool that breaks during gathering stops the work, and the last result is still handed over once.
- [x] Durability and maximum survive a restart.
- [x] A test reports roughly how much ore one ordinary pickaxe brings in, with and without repairs. It must be clearly more than the pickaxe costs. Record it under Comments.

## Comments

### Built on 2026-12-27

- An ordinary pickaxe, axe, sword, shield or bow has 150 durability and a suit of armour 200; exceptional ones have half as much again. The numbers are in `src/shared/items.ts`. Each attempt with a tool takes 1, also a failed one.
- **What a pickaxe brings in**, at a Mining skill of 50: it costs about 11 ore (and 2 logs) and brings in about 91. With 4 repairs it costs about 21 and brings in about 239. `src/server/wear.test.ts` prints this.
- A repair costs a quarter of the ingots of the recipe, rounded up (1 for a pickaxe), and takes 2 seconds. It has the same chance as making the item. It lowers the maximum by a fifth of what an ordinary new one has; a failed one by two fifths, and restores nothing.
- A repair is refused when it would leave no maximum, or when the item has at least as much left as the repair would restore. So a repair that works never makes an item worse or destroys it. A failed one can destroy it, and the menu says so.
- Bows wear out by the same rules but cannot be repaired, because there is no recipe for them at the anvil.
- The owner is warned when less than a tenth of an ordinary new item's durability is left; again only if a repair lifts it above that.
- For stage 3: `wearDown(owner, item, amount)` in the simulation is the one function that wears things out.
- Items saved before this ticket count as new.
- Checked in the browser: tooltips, three repairs, a pickaxe worked until it broke, and a second player who sees the wear on a dropped axe. To save time the wear was first set in the test database. The warning before it breaks was not seen there, because the development server restarted at that moment; the tests cover it.
- Load test: 300 bots, p95 tick 7.47 ms spread out and 8.36 ms in a crowd, no corrections. The bots do not use tools. Restarts, normal and killed: 300 of 300.
