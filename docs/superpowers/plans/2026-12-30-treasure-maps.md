# Cartography and Treasure Maps Implementation Plan

**Goal:** Maps that people draw, and maps that lead a group to treasure.

**Architecture:** What a map shows is a `Chart` on the item: a corner, a size, a region and, for treasure, a cross. The server sends it only to someone who carries the map and looks at it; everyone else sees its size at most. `TreasureLand` works out once, at the start, where treasure can lie. Drawing, reading and digging are three more kinds of work beside gathering, crafting and picking locks. A chest that was dug up and its guardians are never saved: the map is used up only when the chest opens, in the same moment as the digger gets what is in it, so after a restart the map simply leads there again.

**Spec:** [#84](https://github.com/tigwyk/penultima-online/issues/84)

## Global constraints

- One migration, `028-charts.sql`, which adds an empty column. A world saved before it loads as it is.
- The land stays as it is.
- Purchased pictures stay out of Git.
- Nobody learns from the server where treasure lies, or even in which region, without looking at the map.

## Review focus, each with a test

- A house built on the cross after the map was read: the cross moves to the nearest place where one can dig.
- A digger who dies, walks away, trades the map or leaves before the chest is opened.
- Two maps with crosses close to each other, and two people who try the same lock in the same tick.
- Drawing over a map, on the last sheet, with a pen that breaks, and under the ground.
- Guardians: they carry nothing, nothing takes their place, and they go when the treasure does.

## Tasks

- [x] **1. Drawing.** The skill, pen, paper, `src/shared/charts.ts`, the first step of a new cartographer.
- [x] **2. Treasure maps.** Who carries them, reading them, `src/server/treasure-land.ts`.
- [x] **3. Digging.** Guardians, the chest, its lock and what is in it. Tests of 1 to 3 in `src/server/maps.test.ts`.
- [x] **4. Screen.** `src/client/chart-window.ts`, pictures, help, glossary.
- [x] **5. Bots and measures.** Camps of two in the load test and in the test with kills, hunts in `src/loadtest/dungeon.ts`.
- [x] **6. Check** in the running game, then all tests, the type check, the build, 20 forced kills and the load test.

## Measures

`node src/loadtest/dungeon.ts treasure` plays simple bots on the real map, without a network.

**In an hour**, for the whole group, with skills at 90, plate armour, 80 Lockpicking and as many maps as it can use, all read already. Each map leads anywhere in the land, and the walk there is counted:

| | chests | minutes for each | gold from each | gold in all | with sales | steelstone ingots | silver ingots | yew logs | deaths |
|---|---|---|---|---|---|---|---|---|---|
| Three warriors, faded maps | 14 | 4.3 | 254 | 5,585 | 7,653 | 24 | 40 | 37 | 0 |
| Three warriors, ancient maps | 7 | 8.6 | 714 | 5,855 | 7,031 | 48 | 53 | 50 | 1 |
| Warrior, archer and mage, ancient maps | 4 | 13.8 | 757 | 3,999 | 5,069 | 16 | 38 | 44 | 0.7 |
| One warrior, faded maps | 4 | 13.8 | 256 | 1,633 | 2,558 | 6 | 24 | 2 | 2.8 |

These are six hours each, in one run, so the numbers of ingots and logs say little. Nobody has that many maps: three warriors among knights found one ancient map in two hours. So maps are a trip now and then, about as good for its time as the crypt (4,691 and 5,667 gold), and not a way to live.

**What maps add** to what a monster carries, on average, if every map is used:

| | gold it carries | gold its maps lead to | more |
|---|---|---|---|
| Skeleton | 10 | 2.5 | 25% |
| Alchemist | 22.5 | 10 | 45% |
| Knight | 60 | 15 | 25% |
| Lich | 150 | 750 | 500% |

A hunt takes time in which nobody fights knights. A group that makes 3,000 gold an hour from 50 knights finds one map in that hour and is away for 8.6 minutes with it, which leaves it 9% more gold. The spec expected 14%, without that time.

For the lich the difference is large because its map is certain. A group of three beats it about 1.5 times an hour, so it takes home about 1,100 gold more for some 13 minutes of digging: about what the crypt pays for that time anyway.

**Load:** 300 players spread out for 7 minutes: 95% of ticks within 12.3 ms, the worst 16.4 ms (limit 50 ms), nobody disconnected or moved back. **Kills:** 20 of 20 without a loss.
