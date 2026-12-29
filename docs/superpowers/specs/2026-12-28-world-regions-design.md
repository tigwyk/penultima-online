# A world of regions

Agreed on 2026-12-28, after an overhead map of Ultima Online.

**Why:** the wilderness was one green field with scattered lakes and rock. One should see from the ground alone where one is, and the shape of the land should make a journey matter.

**What changes**
- The world stays 256 x 256 tiles. The town, and the land around it that newcomers are sent to, stay as they are.
- The rest becomes regions with their own ground, trees and creatures. Names are **[default]**: Greymantle Crags (north-west), the Hushwood (pines, north), Kingsrest (graveyard, north-east), Emberwood (autumn, east), Fallowmead (meadows around the town), and beyond a strait the Withered Wood, Old Varrow (ruins) and Hollow Mere (a great lake).
- Sea with an uneven coast surrounds the land. One plank bridge leads across the strait.
- Roads lead to places instead of off the edge.
- Entering a region shows its name as one line in the chat.

**Limits**
- As many creatures of each kind as before. Wolves and bears stay out of sight of newcomers.
- At least as much room for houses as before, by the rules of #38.
- The south may become the Lawless Lands (stage 7). Until then the law is the same there.

**Approaches**
- Shapes and regions set by hand in `maps/generate.ts`, with noise for the edges. Chosen: it can be repeated and adjusted.
- Painting in Tiled: finer, but slow, and not to be reviewed as a change.
- A larger world: 20-50 players would be spread over four times the land.

**Not now:** snow and desert (the tileset has no full tiles for them), dungeons, a second town, a map screen.
