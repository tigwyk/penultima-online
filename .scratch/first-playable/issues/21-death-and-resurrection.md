# 21: Death and resurrection

Status: resolved
Blocked by: 20

Spec: `../spec.md`, Stage 3 (Player death, Resurrection).
Decision: `docs/adr/0005-in-memory-world-with-consistent-snapshots.md`. Read "Ghost", "Corpse", "Resurrection" and "Healer" in `GLOSSARY.md`.

## What to build

- At 0 health a character becomes a ghost where it stands. In the same tick everything carried and worn moves to a corpse on that tile. A trade ends first, so nothing stays locked. No skill is lost.
- Only its owner can open a player's corpse, until it decays after 15 minutes with its contents. An empty one is left too **[default]**.
- A ghost walks and sees. Everything else is refused in one place, so later commands are refused as well. Monsters ignore it, and health does not return.
- What a ghost says reaches the living as "OooOoo" and other ghosts as it was written **[default]**. The server does this; a changed client must not be able to read it.
- Others see a ghost pale and see-through **[default]**. Its own player sees the world in grey, as in Ultima Online, is told what happened and where the healer is, and is told where the corpse lies and how long it lasts.
- The healer stands in the healer's house, which exists (`NPC2` of the tileset). Click them as a ghost within 3 steps to return to life, for free, with half health **[default]**. The living are told that they are well.
- A ghost whose player leaves vanishes at once, and is still a ghost on return **[default]**.
- "Take all" on one's own corpse puts everything back into the backpack. Too much weight stops walking, as always.

## Done when

- [x] Death, with a full backpack, 5 nested bags, worn things and an open trade, loses and duplicates nothing. Killing the server around the moment of death leaves either the living character with everything or the ghost and the corpse with everything.
- [x] A ghost cannot move items, trade, buy, craft, gather, fight or heal, also by sending messages directly.
- [x] Nobody else can look into or take from a player's corpse.
- [x] A ghost, its corpse and the remaining time survive a restart.
- [x] Closing the browser mid-fight does not save the character: it can die, and its player returns as a ghost.
- [x] In the browser, using only the interface: die, walk to the healer, return to life, find the corpse and take everything back.

## Comments

### Checked on 2026-12-27

A ghost is a character with 0 health. Death moves everything in the same tick, and the snapshot saves characters and items in one transaction.

- **Tests** (`death.test.ts`, `saving.test.ts`): a full backpack, nested bags, worn things and an open trade; every refusal for ghosts; "OooOoo" is put in by the server; nobody else can open a player's corpse; closing the browser in a fight; ghosts and corpses after a restart.
- **Forced kills around deaths:** ticket 24.
- **In the browser**, with mouse and keyboard, a script doing only the walking: died, saw the world in grey, was told the way, clicked the healer, came back with half health, went back and took everything with "Take all". Another player's corpse refused: "Only the one who died can open that."

**Not covered:** the grey world and pale ghosts for colour-blind players. The panel says it in words too.
