# 10: Bags, wearing and weight

Status: ready-for-agent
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

- [ ] Tests cover all limits, including dropping a bag into its own inner bag and dropping a full bag where nesting would become too deep.
- [ ] Ticket 09's random test also covers bags and wearing, and still loses and duplicates nothing.
- [ ] Moving a bag out of reach of someone who has it open closes their window, and they can no longer take from it.
- [ ] Nested bags and worn items survive a restart exactly.
- [ ] In the browser: overloading stops walking with a clear message, and dropping something allows it again at once.
