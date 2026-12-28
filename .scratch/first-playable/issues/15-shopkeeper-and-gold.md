# 15: Shopkeeper and gold

Status: resolved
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

- [x] After thousands of random purchases, sales, drops and vanishings, the log's total equals the gold in the world. The same holds in the database after a forced kill.
- [x] A test buys and sells every item and craftable product, and finds no way to earn gold from the shop alone.
- [x] Buying without enough gold, or with no room, changes nothing and says why.
- [x] In the browser: sell ingots, buy a pickaxe.

## Comments

### Built on 2026-12-27

- The shopkeeper stands at (139, 132), inside the shop whose corner is (137, 132); furniture stands on that corner. The place is an area of class `shopkeeper` in the map. The figure is `NPC1`; run `scripts/copy-art.ts` again on other machines.
- Prices are in `src/shared/shop.ts`. **Sells:** pickaxe 50, axe 70, bow 60, arrow 2, bandage 2, bag 20. **Buys:** ore 1, log 1, ingot 3, pickaxe 15, axe 22, sword 33, shield 40, armour 85. A worn thing brings less and an exceptional one up to half as much again.
- **Bags were not in this ticket.** They are sold because nothing else in the game gives a player one.
- Bows, arrows, bandages and bags are not bought back.
- Only gold and goods directly in the backpack count, as with crafting. Too little room means too few places; a purchase may make someone too heavy to walk, as picking things up can.
- Every change to gold passes `logGold` in `src/server/items.ts`, which throws without a cause. Reasons so far: `start`, `purchase`, `sale`, `vanished`. Gold that existed before the log is entered as `before the log`.
- `npm run gold` prints the totals. In the development database, after trading in the browser, the log and the world both said 1148.
- The log gets one row for each deal and is never shortened.
- Checked in the browser with two players: sold ingots, bought a pickaxe, a bag and arrows, refused for lack of gold, handed gold over on the ground, by mouse and keyboard, and the window closes on walking away.
- Load test: 300 bots, p95 tick 7.93 ms spread out and 8.73 ms in a crowd, no corrections. The bots do not trade. Restarts, normal and killed: 300 of 300.
