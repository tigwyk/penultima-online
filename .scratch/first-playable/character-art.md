# Character Creator 2D - Fantasy: what is in it

Looked at on 2026-12-27. By SmallScaleInt, who also made the tileset: https://smallscaleint.itch.io/character-creator-2d-fantasy
Kept outside the repository, in `G:\GameDev\character-creator-2d-fantasy 2`. A `.unitypackage` is a compressed tar file, so Unity is not needed to read it.

- `spritesheets/<Piece>/<Animation>.png`: about 130 pieces, 30 animations each. Every sheet is 1920 x 1024, 8 rows of 15 frames of 128 pixels: the layout the game already plays. Feet, size and poses match the current player.
- Heads and hair, chests, legs, shoes, hands, belts, bags, shields, melee, ranged and magic weapons, mounts, slashes and effects, a shadow, and bodies.
- Pieces are grey and are multiplied by a colour, so one sheet serves every skin tone, dye or metal.
- Drawing order: shadow (partly transparent), body, shoes, legs, mount, chest, belt, hands, then bag, shield and weapon in an order that depends on direction, then head. `SpritesheetGenerator.cs` has the order for each direction.
- One uncompressed sheet takes about 8 MB of graphics memory. Dressing characters from layers needs the empty space trimmed and only the pieces on screen loaded.
- License on its page: characters made with it may be used in your own games; redistributing or reselling them is not allowed. It also says the tool is "not intended as a base for building your own in-game character creator". Ask the seller whether layered pieces that players equip in a browser game are allowed before shipping them.
