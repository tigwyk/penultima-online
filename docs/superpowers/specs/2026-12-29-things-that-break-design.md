# Things that break

Agreed on 2026-12-29, as the second half of the [richer map](2026-12-29-richer-map-design.md).

**Why:** a tree without wood looks like any other, and nothing in the world gives way. The tileset has destruction animations for this.

**What changes**
- A tree falls when its last piece is taken and leaves a stump. A rock crumbles to rubble. Both return once a piece has grown back, after 10 to 20 minutes.
- Barrels, crates, pots and hay outside the town break at one blow: double-click, or F. Their debris lies there for 10 minutes, then they are back.
- A house that collapses, because nobody paid for it, comes down with the wall and roof animations. One that its owner takes down still just vanishes.

**Limits**
- Everyone sees the same, also those who arrive later.
- What is broken still blocks steps, and stumps still block sight. Except rocks, since 2026-12-31: everyone, monsters too, can walk, see and shoot over rubble. A rock returns only once nobody and nothing is on its tile, and until then gives no ore. No house can be built on rubble, and no monster or herb has its place there.
- Nothing drops from what is smashed. Loot would be a new source of goods and needs its own decision.
- What stands in the town, places to craft at, and houses and furniture of players cannot be smashed.
- With reduced motion, things change without the animation. Without the purchased art, what is broken is drawn faintly.

**Approach**
- The server keeps a list of broken tiles and tells everyone: all on arrival, then each as it breaks and returns. Emptied rocks and trees follow from what is saved of them already. Smashed things are not saved, so a restart mends them.
- Not chosen: telling only those in view, which saves little and needs bookkeeping at every step; and working it out on the client, which cannot know what others took.
- Which pictures break is a property `breaks` of the tile, and an area of class `town` protects what is in it.
