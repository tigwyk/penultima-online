# 19: Monsters hunt

Status: resolved
Blocked by: 18

Spec: `../spec.md`, Stage 3 (Monsters, Lingering characters).
Read "Spawn Area" and "Lingering" in `GLOSSARY.md`.

## What to build

- Spawn areas are rectangles in the `areas` layer, made by `maps/generate.ts`, each with a kind of monster and a limit. Killed monsters return after 3 minutes **[default]**, on a free tile and never within sight of a player when another tile is possible **[default]**.
- Two kinds: the skeleton, weak, and the skeleton knight, dangerous (`Enemy 3`, with armour and a large shield) **[default]**. A new Warrior should usually beat one skeleton and lose to a knight alone.
- About 80 skeletons in 8 areas and 15 knights in 3 **[default]**. No area within 25 tiles of the town. Keep the rock straight up from the square free, because new Smiths are sent there. Knights live furthest away.
- Monsters wander inside their area, chase a character they notice within 5 tiles with a clear view, and strike it by the same rules as players **[default]**. They change target only when theirs is gone or another has done more damage.
- They give up 20 tiles from their area **[default]**, walk home and are at full health again there. Until they are home they cannot be hurt, so nobody can wear one down from the edge.
- They walk by the shared walking rule and never enter buildings **[default]**. They step towards their target and around simple obstacles; there is no full route planning. One that is stuck goes home. Running players can outrun both kinds.
- Monsters with no player near do not think, so their number hardly costs time.
- Worn armour and a shield reduce damage, and wear from being hit **[default]**.
- Lingering characters can be attacked. They do not strike back **[default]**.
- Someone who struck or was struck in the last 30 seconds lingers in the inn too **[default]**.
- Monsters are not saved: after a restart the areas are full **[default]**.
- Until ticket 21 there is no death. Health stops at 1.

## Done when

- [x] No area ever holds more than its limit, and refilling follows the clock.
- [x] With thousands of random ticks, no monster stands on a blocked tile, in a building or beyond its limit from home.
- [x] A monster that loses its target, or cannot reach it, goes home and heals.
- [x] A character whose browser closed mid-fight keeps losing health, also when it stands in the inn.
- [x] Armour and shield measurably reduce damage and wear out.
- [x] A test reports how often a new Warrior beats each kind alone. Record it under Comments.
- [x] A one-minute bot run with all areas full keeps the 95th percentile tick under 50 ms.
- [x] In the browser: a chase, an escape by running, and a monster that gives up.

## Comments

### Checked on 2026-12-27

- **Tests** (`monsters.test.ts`): limits and refilling by the clock; thousands of random ticks without a monster on a blocked tile, in a building or too far from home; chase, giving up and healing at home; lingering characters keep losing health, in the inn too; armour and shield.
- **A new character alone against one monster**, 200 fights each:

| | Won | Health left | Seconds |
|---|---|---|---|
| Warrior, skeleton | 100% | 54 of 72 | 19 |
| Warrior, knight | 0% | | 20 |
| Archer, skeleton | 100% | 46 of 65 | 21 |
| Archer, knight | 0% | | 22 |

- **Changed from the plan:** monsters notice at 5 tiles instead of 8. At 8 a hunter woke several at once: a simple bot playing a Warrior died 21 to 24 times an hour, against 10 to 11 times at 5, for no less gold.
- **Load:** see ticket 24, which covers the one-minute run with far more.
- **In the browser:** a skeleton chased a running Smith, fell behind, turned round 20 tiles from its area and walked home.

**Watch for:** three skeletons at once still kill a newcomer in seconds. A character left standing close to a spawn area was found dead a few minutes later, several times.
