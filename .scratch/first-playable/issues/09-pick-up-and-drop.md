# 09: Pick up and drop

Status: resolved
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

- [x] Two players grabbing the same ground item in the same tick: exactly one gets it, and the other is told why not.
- [x] A test makes thousands of random moves, splits and merges with a fixed random source. No item is ever lost, duplicated or in two places, and stack totals stay the same.
- [x] Moves out of range, through walls, of someone else's items, or with impossible amounts are refused and change nothing.
- [x] After a normal restart and after a forced kill, items are where the snapshot had them, and an item's remaining time carries on.
- [x] The database never keeps an item that was removed from the world.
- [x] A one-minute bot run with 20,000 ground items keeps the 95th percentile tick under 50 ms. This is an early warning; ticket 17 does the full test.
- [x] Two browsers: one drops an item, the other picks it up.

## Comments

### Built on 2026-12-27

- `src/server/items.ts` holds every item. Its private `put` and `remove` are the only code that changes a place. The rules for players are in `Simulation.moveItem`.
- A move waits its turn behind the steps sent before it, so a player can walk to something and take it. Otherwise the server, a little behind the browser, would call it too far away.
- Reach is wherever the character could walk in two steps (`canReach` in `src/shared/world.ts`).
- Items need no record of who has seen them: a step only looks at the edges of the view that changed.
- Added now, because without it one player could fill the server's memory: at most 125 items in a backpack and 60,000 on a stack. Dropping on a tile with the same kind adds to that pile, and restarts its hour.
- Every snapshot now writes, even when only time has passed. Snapshot writes stay in one transaction.
- Test characters from stage 1 have empty backpacks; new names get 100 gold, 10 ore, 5 logs and a pickaxe until ticket 11.
- One minute with 300 bots and 20,000 ground items, both at once: 95% of ticks under 6.6 ms spread out and 7.5 ms crowded. Sent per player: 6.9 and 15.7 KB/s, up from 1.7 and 9.7, because so many items come into view.
- `npm run loadtest` now always puts 20,000 items on the ground.
- Restart checks with 300 bots, normal and forced: 300 of 300. The forced-kill test also counts gold and a pickaxe that keeps changing hands.
- Checked in two browser tabs: one dropped a pickaxe, the other took it. Not tried: a screen reader, and dragging with touch.
