# 16: Trade between players

Status: resolved
Blocked by: 10

Spec: `../spec.md`, Stage 2 (Trade).

## What to build

- Drag an item onto another player within 2 tiles, or choose "Trade" on them, to ask for a trade. The other player can accept or decline. One trade at a time for each player.
- A window with both offers, and an Accept button for each side. Any change to either offer clears both acceptances, and the changed item is marked.
- Offered items stay in their owner's backpack and are locked there until the trade ends **[default]**. There is never a half-finished state to save.
- When both have accepted, everything changes hands in one step, or nothing does. Check room and nesting limits for both sides first.
- Walking more than 2 tiles apart, disconnecting, being replaced by a second login, or closing the window cancels the trade and unlocks everything.
- An acceptance names the version of the offers it was given for, so accepting while the other side changes something never accepts the change.

## Done when

- [x] A test changes an offer in the same tick as an acceptance, in both orders: the changed offer is never accepted.
- [x] Locked items cannot be moved, used, dropped, sold or offered twice, also through the bag that holds them.
- [x] Every way of cancelling leaves both sides with exactly what they had.
- [x] A forced kill at any moment leaves the trade completely done or not begun.
- [x] Two browsers: a trade, a declined trade, and one cancelled by walking away.

## Comments

### Built on 2026-12-27

- The rules are in `src/server/simulation.ts` (from `askTrade` to `isLocked`), the window in `src/client/trade-window.ts`, the tests in `src/server/trades.test.ts`.
- To ask: right-click a player, drop an item on them (which is offered once they agree), or press T for the nearest one. T also says yes, and offers the chosen item. Shift asks how many.
- Every change to an offer gives the trade a new version number that is never used again. An acceptance for another version is ignored. If both have accepted the same version before a change arrives, that trade is done and the change is refused.
- Offering part of a stack locks the whole stack. An offered bag locks what is in it; an offered thing in a bag locks the bag. Locked things do not count for crafting or paying. An offered bag shows what it holds.
- Up to 20 things on each side. Asking is limited to once in 3 seconds. Worn things must be taken off first.
- Weight does not stop a trade: it can make someone too heavy to walk, as picking things up can.
- A trade is saved with the next snapshot, so a forced kill can undo one that was finished up to 30 seconds before, for both sides together. This was seen in development: `node --watch` restarted the server by itself, and on Windows that is a forced kill.
- The kill test at first passed without any saved trade. It now has to see the swapped goods saved both ways round.
- Checked in two browser tabs: a trade with an offer changed after the other had accepted, a declined trade, one cancelled by walking away, and a trade that reached the database.
- Load test: 300 bots, p95 tick 7.22 ms and 8.1 ms (one spread out, one in a crowd), no corrections. The bots do not trade. Restarts, normal and killed: 300 of 300.
