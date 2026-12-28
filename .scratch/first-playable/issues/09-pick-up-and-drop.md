# 09: Pick up and drop

Status: ready-for-agent
Blocked by: 08

Spec: `../spec.md`, Stage 2 (Items, Ground items) and Saving. Decision: `docs/adr/0005-in-memory-world-with-consistent-snapshots.md`. Read it first.
Items marked **[default]** were chosen while splitting the stage. Change them freely.

## What to build

The item system from end to end, with one kind of container: every character has a backpack.

- One shared list of item kinds: name, weight, whether it stacks, picture. Start with a few that later tickets need, such as gold, ore, logs and a pickaxe.
- Every item has an id and exactly one place: a tile, or a spot inside a container. One function moves items and is the only code that changes a place, so no item can be in two places or none.
- Dragging happens only in the client. The item stays where it is until the drop arrives, and then moves in one step **[default]**. There is no "held by the cursor" state on the server that could be lost or duplicated.
- Pick up and drop within 2 tiles, on tiles a character could step to, not through walls **[default]**.
- Stacks merge when dropped on the same kind, and can be split with an amount.
- Ground items vanish after one hour. World time is saved with each snapshot and stands still while the server is down **[default]**.
- Players are told about ground items within view range only. A backpack's contents go only to its owner.
- Snapshots save new, changed and removed items in the same transaction as characters.
- Client: a backpack window over the canvas (HTML), items placed freely in it, drag to and from the ground, and a tooltip with name and amount. The left button drags an item when it is pressed on one, and walks otherwise **[default]**. Offer a keyboard way to take the nearest item and to drop a selected one.
- Item pictures: no pack contains item icons. Draw small ones in code, as the title screen does **[default]**.
- Until ticket 11, new characters start with a few test items.

## Done when

- [ ] Two players grabbing the same ground item in the same tick: exactly one gets it, and the other is told why not.
- [ ] A test makes thousands of random moves, splits and merges with a fixed random source. No item is ever lost, duplicated or in two places, and stack totals stay the same.
- [ ] Moves out of range, through walls, of someone else's items, or with impossible amounts are refused and change nothing.
- [ ] After a normal restart and after a forced kill, items are where the snapshot had them, and an item's remaining time carries on.
- [ ] The database never keeps an item that was removed from the world.
- [ ] A one-minute bot run with 20,000 ground items keeps the 95th percentile tick under 50 ms. This is an early warning; ticket 17 does the full test.
- [ ] Two browsers: one drops an item, the other picks it up.
