# 22: Archery

Status: resolved
Blocked by: 19

Spec: `../spec.md`, Stage 3 (Combat).
Can be done before or after 20 and 21.

## What to build

- With a bow in hand the same attack shoots, up to 10 tiles away **[default]**, with Archery instead of Swordsmanship. Each shot uses an arrow, from the backpack only.
- The shooter must have stood still for half a second **[default]**. Walking delays the shot and does not cancel the fight.
- Line of sight: walls, rock and trees block it; water, items and characters do not **[default]**. One function for players and monsters. It must give the same answer in both directions.
- Half of the arrows that miss land on the ground under the target **[default]**, onto one pile where possible.
- No arrows: the fight goes on without shots, and the player is told once.
- The bow wears with each shot.
- Client: frames 1 to 8 of `Attack3`, which is a real bow shot; later frames have a white ring drawn in. A small arrow drawn in code flies to the target **[default]**.

## Done when

- [x] Shots through walls, rock and trees, beyond the range, on the move or without arrows do not happen.
- [x] Line of sight between any two of thousands of random tiles is the same both ways, and agrees with a few cases checked by hand at walls and corners.
- [x] Every arrow is used once: it is destroyed or on the ground, also when the bow breaks on that shot.
- [x] A test reports how often a new Archer beats each kind of monster alone. Record it under Comments.
- [x] In two browsers: one shoots a skeleton, and the other sees the arrow and the hit.

## Comments

### Checked on 2026-12-27

- **Tests** (`fighting.test.ts`, `combat.test.ts`): range, walls, standing still, no arrows, every arrow accounted for, also when the bow breaks on that shot; line of sight the same both ways for 20,000 random pairs and right in cases checked by hand.
- **Win rates:** ticket 19. **Use of arrows:** ticket 20.
- **In two browsers:** the arrow, the misses and the hits were seen on the shooter's screen and on another player's, with animations slowed down to catch it in a picture.
- **Changed from the plan:** the flying arrow comes from the projectile pack of the same artist that the user bought for this. `scripts/copy-art.ts` takes that folder as a second argument. Without it the arrow drawn in code is shown. The licence of that pack has not been read: there is none in the folder.
