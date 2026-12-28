# 13: Smelting and blacksmithing

Status: ready-for-agent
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

- [ ] Materials are never taken without a result or a counted failure, also when they are moved or dropped during the work.
- [ ] Tests with a fixed random source match the success and exceptional chances shown in the menu.
- [ ] An exceptional item shows its maker's name to others and after a restart.
- [ ] In the browser, using only the interface: a new Smith goes from bare rock to a finished pickaxe. Record how many minutes it took.
