# 20: Corpses and loot

Status: resolved
Blocked by: 19

Spec: `../spec.md`, Stage 3 (Loot).
Decision: `docs/adr/0005-in-memory-world-with-consistent-snapshots.md`. Read "Corpse" in `GLOSSARY.md`.

## What to build

- A killed monster leaves a corpse on its tile with what it carried. A corpse is a container like a bag, with the same window, saving and expiry, but it cannot be moved, put into anything or filled by players.
- Bag limits must not lose anything: a character can carry 125 items plus what it wears, and nested bags already reach 5 levels. Ticket 21 puts all of that into a corpse, so a corpse is exempt from both limits. Check that things taken out of it obey them again.
- Only whoever did the most damage may open it for 2 minutes; then anyone may. Damage counts from when the monster was last home. On a tie, the one who struck first.
- It decays after 5 minutes with its contents **[default]**. Gold lost that way is logged as vanished.
- Loot **[default]**: a skeleton 5 to 15 gold and sometimes a few ingots, bandages or arrows. A knight 40 to 80 gold, some ingots and sometimes a worn sword or shield. Gold that appears this way enters the gold log with a new reason, "loot".
- Client: the last frame of `Die` lies where it fell. Double-click it, or press F next to it, to open it. A "Take all" button takes whatever fits **[default]**. The tooltip says whose it is, and a refusal says how long it stays closed to others.

## Done when

- [x] In the first two minutes only the right player can look inside or take something, also by sending messages directly. Then anyone can.
- [x] Two players taking the same thing in the same tick: exactly one gets it.
- [x] Random moves, deaths and decay lose and duplicate nothing, and the gold log agrees with the gold that exists.
- [x] A corpse, its contents, whose it is and both remaining times survive a restart and a forced kill.
- [x] A test reports the gold a new Warrior earns per hour from skeletons, next to what a Smith earns from mining. Record it under Comments.
- [x] In two browsers: one kills and loots, and the other is refused, then allowed.

## Comments

### Checked on 2026-12-27

A corpse is an item of kind `corpse`, so window, saving and decay are those of a bag. Who it was, whose it is and until when are saved with it (`migrations/010-corpses.sql`).

- **Tests** (`death.test.ts`): claims, also by direct messages; two takers in one tick; nothing goes into a corpse; ties; bag limits hold again on the way out; 60,000 ticks of random fights, thefts and decay in 12 worlds lose and copy nothing, and the gold log agrees.
- **Restart:** `saving.test.ts` for contents, owner and remaining times; forced kills in ticket 24.
- **Earned per hour** by simple bots, 3 hours of game time each, two runs:

| | Gold | Kills | Deaths | Bandages used | Arrows used |
|---|---|---|---|---|---|
| Warrior on skeletons | 822 to 851 | 83 to 86 | 12 to 15 | 99 to 129 | |
| Archer on skeletons | 781 to 833 | 79 to 84 | 2 to 3 | 96 to 103 | 605 to 611 |
| Smith selling ore | 1,033 | | | | |

These are takings, before buying supplies. See ticket 24 for what that means for archers.
- **In two browsers:** one killed two skeletons and looted; the other was refused ("It opens to everyone in 113 seconds"), again at 59 and 20 seconds, and could open it afterwards. By then the first had emptied it, so taking something after the two minutes was seen only in tests.
- F first opens a corpse that is the player's own and not yet emptied. It used to choose emptied ones.
