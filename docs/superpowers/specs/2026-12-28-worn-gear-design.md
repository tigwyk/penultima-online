# Worn gear on the figure

Agreed on 2026-12-28.

**Why:** everyone carried the same painted sword and shield, whatever they wore. What someone wears should be seen, as in Ultima Online.

**What is seen [default]**
- Every weapon, shield and piece of armour has its own piece of the pack, except gorgets, for which the pack has none. Sleeves are bracers.
- Armour takes the place of the chosen top and legs, and a helmet that of the hair. Beards stay.
- Each material has its colour, close to that of its item pictures.
- Empty hands are empty. Who works swings what it holds, not the tool.
- A ghost wears its chosen clothes. Its corpse keeps showing what it wore at death until it decays, also when that has been taken.

**Rules:** everyone in view is told the kinds and materials that someone wears, on arrival and at most once a tick after a change, but not who made them or how worn they are. The pieces and colours are in `src/client/gear.ts` alone; `scripts/copy-figures.ts` gathers whatever is named there.

**Approaches**
- The server sends kinds and materials, and the page chooses the pieces. Chosen: the art can change without the server.
- The server sends the names of the pieces. That would tie it to this pack.

**Cost:** the picture of all pieces is 4096 wide and 2910 high, about 47 MB of graphics memory instead of 17.5, and a download of 4.6 MB instead of 1.6.

**Not now:** tools in hand while working, and corpses that lose what is taken from them.
