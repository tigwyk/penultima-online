# First Dungeon Implementation Plan

**Goal:** The Kingsrest Crypt: a place that is worth going to as a group.

**Architecture:** The crypt is a corner of the same map, 32 tiles beyond the land in both directions. The map file names two areas of class `stairs`; `stairsAt` gives where each leads, for the simulation, the page and every search for a way. The lich is a row in `MONSTERS` with a range and a time to return. A chest is one more thing that `smash` works on and that `broken` remembers. Front walls are low pieces, so nothing has to fade.

**Spec:** [#74](https://github.com/tigwyk/penultima-online/issues/74)

## Global constraints

- The land stays as it is, tile for tile, apart from the entrance: live houses stand on it.
- No migration. Which chests are empty is not saved.
- Purchased pictures stay out of Git, those of the dungeon in a folder of their own.
- Hunters fare as before.

## Review focus, each with a test

- Someone who keeps walking after the stairs: not sent back at once, and no step from before counts.
- Someone who takes the stairs in a trade, while casting, or with a monster behind them.
- A chest whose opener is hunted, dead, two tiles away or has a full backpack; two people in the same tick.
- An archer who shoots the lich from further than it reaches: it comes closer.
- The lich with a wall between: it neither strikes nor stands still.

## Tasks

- [x] **1. World.** `stairsAt`, `distancesTo` across stairs, taking stairs, the lich, chests. Tests in `src/server/dungeon.test.ts`.
- [x] **2. Map.** The crypt in `maps/generate.ts`, a larger map around the same land. Tests in `maps/maps.test.ts`.
- [x] **3. Screen.** Pictures, `copy-art.ts`, the lich, its fire, chests, help, glossary, `maps/README.md`.
- [x] **4. Bots and measures.** Load test, lich fights, earnings.
- [x] **5. Check** in the running game, then all tests, the type check, the build and a review.

## Measures

`node src/loadtest/dungeon.ts` plays simple bots on the real map, without a network.

**Against the lich and its two knights**, 600 fights each, skills at 90, plate armour, bandages, and a katana unless something else is named:

| | lich killed | without a death |
|---|---|---|
| One warrior | 11% | 11% |
| One with an exceptional silver sword | 25% | 25% |
| One with that sword and exceptional steelstone plate | 35% | 35% |
| Two warriors | 56% | 48% |
| Two with exceptional silver swords | 77% | 70% |
| Three warriors | 85% | 69% |
| Warrior, archer and mage | 53% | 6% |
| One archer, standing or keeping away | 3% and 5% | 3% and 5% |
| One mage in leather, standing or keeping away | 0% and 0% | 0% and 0% |

The spec's 10 to 18 damage at skill 80 was far too weak: one warrior won 26 times of 40. At skill 100 with 24 to 36, that warrior won 23%, but one with a silver sword 39%, and 52% with the best plate too. The lich now does 34 to 42. More damage or more health than that makes two plain warriors lose more often than they win. There is no safe spot: whoever shoots at it from afar does no better than whoever stands.

**In an hour**, for the whole group, over six hours each, in two runs. A group that is dead stops counting.

| | gold | with sales | steelstone ingots | silver ingots | yew logs | liches | groups that all died |
|---|---|---|---|---|---|---|---|
| Three warriors | 4,691 and 5,667 | 6,114 and 7,377 | 17 and 20 | 16 and 10 | 8 and 13 | 1.5 | 4 and 3 of 6 |
| Warrior, archer and mage | 1,635 and 962 | 2,129 and 1,262 | 11 and 8 | 3 and 0 | 6 and 3 | 1 and 0.5 | 5 and 6 of 6 |

**A miner with 80 Mining**, whom nothing bothers, over twelve hours each, smelting included:

| | ore | steelstone ingots |
|---|---|---|
| Digs everything | 1,416 | 9 |
| Leaves an area after five lumps without steelstone | 1,283 | 70 |

The one who digs everything had 9 to 18 steelstone, and the one who seeks 70 to 84, from run to run. So a member of the group gets about 6 steelstone, no more than a miner. Of gold, each gets about 1,700, or 2,250 with sales. A warrior alone among knights already made about 3,000 before the crypt.
