# 16: Trade between players

Status: ready-for-agent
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

- [ ] A test changes an offer in the same tick as an acceptance, in both orders: the changed offer is never accepted.
- [ ] Locked items cannot be moved, used, dropped, sold or offered twice, also through the bag that holds them.
- [ ] Every way of cancelling leaves both sides with exactly what they had.
- [ ] A forced kill at any moment leaves the trade completely done or not begun.
- [ ] Two browsers: a trade, a declined trade, and one cancelled by walking away.
