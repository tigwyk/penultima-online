# 13: Smelting and blacksmithing

Status: resolved
Blocked by: 12

Spec: `../spec.md`, Stage 2 (Blacksmithing).

## What to build

- The smithy at (111, 130) already has a coal bowl (`Misc C8`), which becomes the forge, and an anvil (`Misc C2`). Mark both in the tileset so the server knows them.
- Smelt: use ore on a forge within 2 tiles. Two ore make one ingot **[default]**. Mining sets the chance; failure loses half the ore **[default]**.
- Craft at an anvil, from a menu that shows the materials, your chance of success and your chance of exceptional quality. No hammer is needed **[default]**.
- Recipes **[default]**, all adjustable in one table:

| Item | Ingots | Logs | Skill where it becomes possible |
|---|---|---|---|
| Pickaxe | 4 | 2 | 0 |
| Axe | 6 | 2 | 10 |
| Sword | 10 | 0 | 20 |
| Shield | 12 | 0 | 30 |
| Armour (one set, worn on the body) | 25 | 0 | 50 |

- Crafting takes 2 seconds. Failure consumes half the materials.
- Exceptional items carry the maker's name, have more durability, and will be stronger in stage 3.
- Materials are taken and the item is made in one step, at the moment the work finishes. Moving away before that cancels it without cost.

## Done when

- [x] Materials are never taken without a result or a counted failure, also when they are moved or dropped during the work.
- [x] Tests with a fixed random source match the success and exceptional chances shown in the menu.
- [x] An exceptional item shows its maker's name to others and after a restart.
- [x] In the browser, using only the interface: a new Smith goes from bare rock to a finished pickaxe. Record how many minutes it took.

## Comments

### Built on 2026-12-27

- Recipes and chances are one table in `src/shared/crafting.ts`; the menu and the server use the same function. Smelting is one line in `src/shared/gathering.ts`.
- Success starts at 20% where a recipe becomes possible and is certain 50 points higher. Of the successes, the exceptional share rises evenly from none at that point to 30% at a skill of 100. The menu shows the exceptional chance of the whole attempt, not of the successes.
- Smelting takes two seconds for each two ore and repeats. A failure loses one of the two. Someone who carries too much to walk can still smelt and craft.
- Only materials directly in the backpack count, not those in bags, because the player always sees the backpack. Ore may be smelted from a bag.
- Half of an odd amount is rounded up: a failed suit of armour costs 13 ingots.
- One click makes one item. The menu opens by double-clicking the anvil or with F next to it, and closes when the character walks away.
- **Left for ticket 14:** exceptional items have the maker's name but no extra durability yet, because nothing has durability before that ticket.
- Rock to pickaxe: 98 seconds for a new Smith who first dropped the 8 starting ingots (50 s to mine 14 ore, 5 s for 2 logs, 6 s to the smithy, the rest at the forge and anvil). A script chose the shortest path and pressed keys for mining and chopping; smelting and crafting were clicked. A person will take longer.
- An exceptional result was not rolled in the browser. A pickaxe was marked in the test database instead, and its maker's name was then seen by its owner and by a second player who picked it up. The tests cover the roll and the restart.
- Load test: 300 bots, p95 tick 7.18 ms spread out and 7.82 ms in a crowd, no corrections. The bots do not craft.
- Restart check, forced kill: 300 of 300. The normal one failed once with "Nobody sees Bot ags", before it had restarted anything. It then passed 12 of 12 times. Cause unknown. The check treats a bot that lost its connection as arrived, which would give this message; it now also reports each bot's place and why its connection closed.
