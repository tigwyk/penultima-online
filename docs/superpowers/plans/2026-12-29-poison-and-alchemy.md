# Poison and Alchemy Implementation Plan

**Goal:** Poison that a bandage alone does not solve, and a fifth craft whose potions answer it.

**Architecture:** The rules are in `src/shared/potions.ts`. The simulation keeps who is poisoned in one map, for characters and monsters alike, which is never saved. Doses are a property of an item, like `turned`. Potions are ordinary recipes at a new kind of workplace, `alchemytable`.

**Spec:** [#69](https://github.com/tigwyk/penultima-online/issues/69)

## Global constraints

- 2 damage every 3 seconds, 10 times. Being poisoned again renews the 10, but never delays the next loss.
- Poison never comes from a player to a player.
- The keys 1 to 6 keep their spells.
- New land must stay as it is: live houses stand on it, and the server refuses to start when something new is in their way.

## Review focus, each with a test

- A monster that poisons faster than every 3 seconds: the losses still come.
- What poison kills when its poisoner is a ghost, has left, or was not the one who did the most harm.
- Someone poisoned at full health, with a bandage: refused below 60 Healing, allowed from there on.
- A blade that breaks with the blow that would poison.
- A spell of Cure whose target is cured by something else before it is done: refused, and free.

## Tasks

- [x] **1. Rules.** `potions.ts`, items, recipes, skill, shop, start, two spells. Tests in `src/shared`.
- [x] **2. World.** Poison, cures, drinking, blades, the skeleton alchemist, `migrations/027-doses.sql`. Tests in `src/server/poison.test.ts`, doses in `saving.test.ts`.
- [x] **3. Map.** The table in the workshop, two lairs beside the nightshade. Tests in `maps/maps.test.ts`.
- [x] **4. Screen.** Bars, tint, keys 7, 8 and G, aiming a potion at a blade, pictures, help.
- [x] **5. Bots and measures.** Load test, earnings.
- [x] **6. Check** in the running game, then all tests, the type check, the build and a review.

## Measures

What a potion costs when everything is bought, failures included, in gold at 50 / 75 / 100 Alchemy: cure 6 / 6 / 6, healing 10 / 8 / 8,
mana 19 / 10 / 8, poison 35 / 14 / 10.

What an hour brings, before the price of the potions, in two runs:

| | without | with | potions an hour |
|---|---|---|---|
| Fencer on boars | 1142, 1179 | 1177, 1220 | 33 poison |
| Grown fencer on bears | 1484, 1499 | 1726, 1685 | 33 poison |
| Mage on skeletons | 737, 614 | 669, 785 | 120 mana |

With bought herbs, poison and mana potions cost more than they bring. They pay with herbs that one picked. On bears poison also cuts
the deaths from 5 to 7 down to 1.

New archers in the lower wood died twice in two hours when the southern lair lay where hunted deer run to, so it lies further off.
On 13 tiles beside it (x 228 to 231, y 131 to 134) a small house could stand before. Look for one in the live world before a deploy: it would stay, next to monsters.
