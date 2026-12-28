# 10: Bags, wearing and weight

Status: resolved
Blocked by: 09

Spec: `../spec.md`, Stage 2 (Items, Bags, Weight, Attributes).

## What to build

- Bags: containers that can hold other bags. At most 5 levels of nesting and 125 items in each container. A bag can never end up inside itself, directly or through others.
- Each open bag has its own window that can be moved and closed. Bags on the ground can be opened within reach.
- Wearing: a third kind of place, using ticket 09's move function. Slots **[default]**: right hand, left hand, body. A bow uses both hands. A character window shows the slots, weight and limit.
- What a character wears is not visible to others yet; the placeholder art has its gear drawn in.
- Weight: an item weighs its own weight plus its contents. Carrying capacity is 40 + 3.5 x Strength **[default]**. Strength is 50 for everyone until ticket 11.
- Over the limit, a character cannot walk. The client's prediction knows this too, says why, and does not cause corrections.
- Picking up something too heavy is allowed; it stops you walking until you drop something **[default]**.

## Done when

- [x] Tests cover all limits, including dropping a bag into its own inner bag and dropping a full bag where nesting would become too deep.
- [x] Ticket 09's random test also covers bags and wearing, and still loses and duplicates nothing.
- [x] Moving a bag out of reach of someone who has it open closes their window, and they can no longer take from it.
- [x] Nested bags and worn items survive a restart exactly.
- [x] In the browser: overloading stops walking with a clear message, and dropping something allows it again at once.

## Comments

### Built on 2026-12-27

- A slot that is taken refuses the next item; nothing is swapped. A bow goes in the right hand and blocks the left.
- A bag lying directly in a backpack or on the ground counts as level 1 of 5. Worn items do not count towards the 125 in a backpack.
- An open bag's contents go only to those who opened it and still have it within reach. A closed bag's contents are not known to anyone's browser, so taking from one is refused.
- The browser cannot know the weight of a closed bag. After asking for a bag, or for anything that may be too heavy, it waits for the server's answer before it walks on. That is why overloading causes no corrections.
- Bags and worn items are saved in `migrations/003-bags-and-worn-items.sql`. The database itself also refuses two items in one slot.
- New characters now start with 203 of 215 stones: 100 gold, 50 ore, 20 logs, a pickaxe, two bags, a sword, a shield, a bow and armour, so that overloading is easy to try. Ticket 11 replaces this. Characters made before this ticket keep what they had.
- Keys: C shows what you wear, F opens a bag or puts on or takes off, and so does a double-click.
- The random test makes 16,000 moves by four players, with bags up to 5 deep, and compares each player's view with the truth.
- One minute with 300 bots and 20,000 ground items: 95% of ticks under 7.1 ms spread out and 8.1 ms crowded, no corrections. The bots do not open bags. Restart checks, normal and forced: 300 of 300. The forced kill now has a full bag changing hands.
- Checked in two browser tabs, including a bag that closed for one player when the other took it. Not tried: a screen reader, touch, and small screens.
