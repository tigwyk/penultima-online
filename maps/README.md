# The map

- `world.tmj` is the world: 340 x 340 tiles. The land is the first 256 x 256. The Kingsrest Crypt lies in the far corner, so far beyond the sea that nobody sees one from the other. The game loads this file and never regenerates it.
- `tiles.tsj` lists the pictures and says what each does: `blocks` stops walking, and `walls` (for example `N` or `SE`) names the edges with a wall.
- `generate.ts` made it from a fixed seed. The coast, the strait, the mountains, the roads, the regions and where creatures live are lists near its top.

## Editing it

Use [Tiled](https://www.mapeditor.org), a free map editor.

1. The pictures are purchased and not in Git. On a new machine, copy them in once:
   `node scripts/copy-art.ts "<folder of the 2D Fantasy tileset>" "<folder of the projectiles pack>" "<folder of the cursors>" "<folder of the animals pack>" "<.unitypackage of Character Creator 2D - Fantasy>" "<folder of 2D Fantasy Dungeon>" "<folder of 2D HD Enemy pack 1>" "<folder of Top-down Demons>"`
   The last seven are optional: without them, arrows, spells, animals, people, the dungeon, bandits and demons are plain shapes and the mouse has the browser's own pointers. Write `""` for one that you do not have.
   The dungeon's pictures go into a folder of their own, because many have the same file names as those of the tileset.
   The music is purchased too. With `ffmpeg` installed, `node scripts/copy-music.ts "<folder of the Fantasy Ambience Complete Collection>" "<folder of the Ultimate RPG Music Collection>"` makes the pieces that play; without them there is no music.
   `node scripts/copy-sounds.ts "<folder of the Action & VFX Sound Effects Bundle>" "<folder Audio of Kenney's game assets>"` does the same for the sounds of blows, spells and work.
2. Open `maps/world.tmj` in Tiled, change it and save it in the same format.
3. Run `npm test`. It explains common mistakes, such as a building nobody can reach.
4. Restart the server and reload the page. Both must have the same map, or players get pulled back.

### Layers

| Layer | Holds |
|---|---|
| `ground` | One tile everywhere. An empty place cannot be walked on. |
| `detail` | Flat things on the ground: plants, rugs, and the ragged edges where two kinds of ground meet. |
| `walls-back` | Walls on the north and west edges of a tile, and their corner. |
| `things` | Trees, rocks, furniture, and tall wheat, which does not block. |
| `walls-front` | Walls on the south and east edges, and their corner. |
| `roof-1`, `roof-2`, `roof-3` | Rings of roof, from the eaves up. |
| `areas` | Rectangles. Their class is `building`, `spawn`, `shopkeeper`, `healer`, `banker`, `forester`, `hermit`, `guard`, `monsters`, `herbs`, `hunting-ground`, `region`, `stairs`, `lock`, `border`, `altar` or `town`. |

- A picture's ending, `_N`, `_E`, `_S` or `_W`, is the edge a wall stands on. North is the upper right of the screen, east the lower right. For the corner `Wall D10`, `_N` covers north and east, `_E` south and east, `_S` south and west, `_W` north and west.
- The straight walls of the dungeon pack are named differently: what stands on the north edge ends in `_W`, on the east in `_S`, on the south in `_E` and on the west in `_N`. Go by the property `walls`.
- Every building needs an area of class `building` over all its tiles. The game uses it to hide the roof and, for `inn`, to know who is resting there.
- New characters appear on the open tiles of the `spawn` area.
- The shopkeeper stands on the first tile of the `shopkeeper` area, the healer on that of the `healer` area, the banker on that of the `banker` area, the forester on that of the `forester` area, the hermit on that of the `hermit` area, and a guard on that of each `guard` area.
- The area of class `border` lies across the only way to the Lawless Lands. Whatever cannot be reached without crossing it is lawless. The area of class `town` is also where the guards kill murderers.
- The area of class `altar` is the clearing where the champion can be woken. The altar stands in its middle and the braziers two tiles from there (`src/shared/altar.ts`). Nothing else in it may be in the way, except water.
- An area of class `monsters` is named after what lives there, such as `skeleton`, `wolf` or `sheep` (the names in `src/shared/monsters.ts`), and has a number property `limit`: how many.
- An area of class `herbs` is named after what grows there: `garlic`, `ginseng`, `nightshade` or `mandrake`. Its number property `limit` says how many plants.
- An area of class `hunting-ground` is where wolves roam while they are hungry. Its object properties `wolf` and `deer` name the `monsters` area those wolves live in, and that of the deer they live off. It covers all of the wolves' own area.
- An area of class `region` has the name that players read when they enter it. Where several overlap, the last one counts.
- Two areas of class `stairs` with the same name lead to each other. Each covers one tile, and whoever steps on it stands beside the other. Only players take stairs, not monsters.
- An area of class `lock` covers one chest and is named after its lock, `strong` or `masterly` (`src/shared/locks.ts`). Only a lockpick opens that chest.
- A tile with a property `breaks` (`barrel`, `crate`, `pot`, `hay` or `chest`) can be smashed, except in an area of class `town`. A `chest` is opened instead, and is full again after 30 minutes. Rocks and trees break by themselves when they are empty.
- Fences, hedges and palisades are walls too: they stop steps, sight and arrows. Keep them out of the areas of animals, whose flight they would end.
- `Torch2` (class `torch`) and `FirePlace` (class `campfire`) get a flame and light in the game. Trees get their shadows there, so do not draw any.
- Do not flip or rotate tiles; choose another picture. Do not rename layers.
- The houses of players are not in this file. The game draws them over the map, with pictures from the same tileset (`src/shared/houses.ts`), so do not remove pictures that the map itself does not use. `Tree A4_S` is the stump of every felled tree.
- To add a picture, add it to the end of the tileset in Tiled, then run the copy script again.

## Starting again

`node maps/generate.ts --overwrite` replaces both files and **throws away every change made by hand**. A test checks that the map is what the script makes; delete that test once you edit by hand.
