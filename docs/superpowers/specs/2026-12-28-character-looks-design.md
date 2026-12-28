# Looks: choosing what a character looks like

Agreed on 2026-12-28.

**Why:** everyone is the same finished figure with one colour over it. Players should recognise each other, as in Ultima Online.

**What a player chooses [default]:** skin (6), hair (6 cuts, 8 colours), beard or none, top (4, 12 dyes), legs (2, 12 dyes). Everyone wears the same boots and carries the same sword and shield as before. The preview is drawn from the same pictures as the world, and can be turned.

**Rules:** looks are cosmetic and are chosen once. The server accepts only the names in `src/shared/looks.ts`. A corpse keeps the looks of whoever died.

**Characters from before:** they look like the old figure, their old colour on the top, until their player returns and is asked for looks only. Skills, items and place do not change.

**Not now:** worn gear on the figure, changing looks later, a female body (the pack has none).

**Approaches**
- Layers drawn on top of each other from one trimmed texture. Chosen: any number of looks costs the same memory.
- One finished sheet per character, made in the browser. About 10 MB each, too much for a full town.
- A fixed set of finished figures. Little work, little choice.

**Licence:** the pack's page allows its pieces as live layers in a game, but also says it is "not intended as a base for building your own in-game character creator". Ask the seller before this goes live.
