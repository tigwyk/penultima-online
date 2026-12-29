# A richer map

Agreed on 2026-12-29, after the example scenes of the tileset's artist.

**Why:** players should want to explore the land, not only cross it. Trees are sprinkled evenly, materials meet in hard straight lines, and outside the town there is almost nothing to find.

**What changes**
- Land: dense woods with clearings; ragged edges between grass, dirt, gravel and water; worn tracks on the roads; undergrowth, flowers, logs and stumps in clusters.
- Town: a market with coloured stalls, banners, signs, hedges, fences, carts and barrels. The buildings stay where they are.
- Landmarks, scenery only: a farm with wheat near the town, a palisade camp in Emberwood, a woodcutters' camp in the Hushwood, a mining camp in the Crags, a ruin with columns and steps in Old Varrow, a laid-out graveyard in Kingsrest and a jetty on Hollow Mere.
- Atmosphere: flickering torches and campfires, shadows under trees, light drifting mist. None of the artist's darkening or colour fringes, which would hide monsters and items.

**Limits**
- Coast, roads, regions, buildings and monster areas stay as they are. No new loot or monsters.
- At least as many places where a house may stand as before.
- No open tile is cut off by trees or fences, or a house could be built where nobody can reach it.
- No tile or grid outlines. The mist stands still for those who ask for less motion.
- Purchased art stays out of Git. Without it the game still runs, with plain shapes.
- The server refuses a map that puts something on or around a player's house. Before a deploy, check the map against the saved houses.

**Approaches**
- Extending `maps/generate.ts` and rebuilding. Chosen: the map has no hand edits to lose, and the result can be repeated and reviewed.
- Painting in Tiled: finer, but slow, and not to be reviewed as a change.
- Effects alone: cheap, but the land stays bare.

**Next, on its own:** things that break. Emptied trees fall and rocks crumble, barrels and crates can be smashed, neglected houses collapse, with the pack's destruction animations.
