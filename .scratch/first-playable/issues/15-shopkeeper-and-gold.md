# 15: Shopkeeper and gold

Status: ready-for-agent
Blocked by: 14

Spec: `../spec.md`, Stage 2 (Shopkeeper, Gold log).

## What to build

- A shopkeeper stands in the shop at (137, 132). It does not walk. Use one of the other people in the tileset's `Characters` folder.
- Click the shopkeeper within 3 tiles to open a window with two lists: things to buy, and things in your backpack that can be sold.
- Sells tools, bows, arrows and bandages. Buys ore, ingots, logs and crafted goods cheaply. A shop must never pay more for something than it, or its materials, cost there.
- The supply is unlimited and prices are fixed **[default]**.
- Gold is an ordinary stacking item, so it can be dropped, traded and carried, and has a little weight.
- Buying and selling each happen in one step: gold and goods change hands together or not at all.
- Every creation and destruction of gold goes through one function that needs a reason. The log (when, who, reason, amount) is written in the same transaction as the snapshot, so the two always agree. This includes starting gold and gold that vanishes on the ground.
- A small script prints gold created and destroyed by reason, and compares the total with the gold that exists.

## Done when

- [ ] After thousands of random purchases, sales, drops and vanishings, the log's total equals the gold in the world. The same holds in the database after a forced kill.
- [ ] A test buys and sells every item and craftable product, and finds no way to earn gold from the shop alone.
- [ ] Buying without enough gold, or with no room, changes nothing and says why.
- [ ] In the browser: sell ingots, buy a pickaxe.
