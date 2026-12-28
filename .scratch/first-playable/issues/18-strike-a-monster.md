# 18: Strike a monster

Status: resolved
Blocked by: 17

Spec: `../spec.md`, Stage 3 (Combat).
Items marked **[default]** were chosen while splitting the stage. Change them freely.

## What to build

The first half of a fight: a monster that can be targeted, struck and killed. It does not strike back until ticket 19.

- Characters and monsters have health. A character's maximum comes from Strength (`maxHealth` exists). It returns by 1 point every 5 seconds **[default]** and is saved with the snapshot.
- Monsters are not characters: no player, name, backpack or skills that rise. Share the part that stands on a tile, is seen by others and moves, so there is one set of rules for who is told what. Their ids must never equal a character's.
- One kind for now, the skeleton: `Enemy 1` of the tileset. It has the same layout and licence as the player's sheets. `scripts/copy-art.ts` must copy it. A few stand at fixed spots; ticket 19 replaces that.
- Double-click a monster to attack it, or press R for the nearest **[default]**. The target stays until it dies, is out of sight, another is chosen or Escape is pressed. Walking does not end it.
- With a sword in hand, the character swings by itself whenever the swing timer allows and the target is one step away, not through a wall. A swing takes 3 seconds at 0 Dexterity and 1.5 at 100 **[default]**.
- Chance to hit: (own weapon skill + 50) / (2 x (the other's + 50)), kept between 5% and 95% **[default]**. Damage: a range for each weapon, raised by up to half by Strength and up to half by Tactics **[default]**.
- Swings raise Swordsmanship and Tactics, and with them Strength and Dexterity. Something more than 30 points weaker teaches nothing **[default]**.
- Without a weapon, fists do 1 to 3 damage at a skill of 0 and teach nothing **[default]**. A Smith must not be helpless.
- Each hit wears the sword, through the function from ticket 14.
- A fight interrupts gathering and crafting, and starting those ends the fight.
- Other players cannot be attacked: the whole map is Heartland.
- Client: the target's figure is tinted and its health is shown in a small bar window, as in Ultima Online. No outline or marker on the ground. Damage appears as a number over the figure **[default]**. Own health is visible at all times. Use only the first 7 frames of `Attack1`, as gathering does: later ones have a white slash drawn in. A dead monster plays `Die` and disappears.

## Done when

- [x] With a fixed random source, hits, damage and swing times are what the formulas say, and follow skill, attributes and weapon.
- [x] Asking again, changing target or changing weapon never gives a swing earlier.
- [x] Attacks on players, on oneself, on what does not exist, through walls and from out of range are refused or wait, and do no damage.
- [x] A sword wears out by use. The last blow still counts, and the fight goes on with fists.
- [x] Health survives a restart.
- [x] In two browsers: one kills a skeleton with a sword, and the other sees the swings, the damage and the death.

## Comments

### Checked on 2026-12-27

Formulas in `src/shared/combat.ts`, the fight itself in `simulation.ts`, monsters in `src/server/monsters.ts`. Monsters have negative ids, so none can equal a character's.

- **Tests** (`combat.test.ts`, `fighting.test.ts`): hits, damage and swing times against the formulas; asking again, changing target or weapon never brings a swing forward; refusals; a sword breaks on a blow that counts, then fists; health is saved and returns.
- **In two browsers:** one fought by double-click and by R while the other saw the swings, the numbers and the fall. Escape stops the fight.
- R takes the nearest monster in plain view before a nearer one behind a rock. If only hidden ones are left, the player is told to go closer. Both came from trying it.

**Not covered:** touch and screen readers.
