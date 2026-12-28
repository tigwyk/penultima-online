# 17: Stage 2 acceptance

Status: resolved
Blocked by: 15, 16

Spec: `../spec.md`, Stage 2 (Done when).

## What to build

Mostly checking, plus any fixes it turns up. Extend the bots to pick up, drop, gather, craft, buy, sell and trade.

## Done when

- [x] 10 minutes with 300 bots doing all of that and 20,000 items on the ground, both scenarios: 95th percentile tick under 50 ms, including during snapshots, and no steady memory growth. Compared with ticket 08.
- [x] Repeated forced kills while bots trade and move items: after each, every item exists once, no trade is half done, and the gold log agrees with the gold that exists.
- [x] The simultaneous grab test from ticket 09 still passes, also through real WebSockets.
- [x] In the browser, using only the interface, a new Smith mines, smelts, crafts, sells and repairs.
- [x] Every "Done when" item for stage 2 in the spec has been checked, with failures listed rather than hidden.
- [x] **Human check:** the user plays as a new Smith, trades with a second character, and agrees to start stage 3.

## Comments

### Checked on 2026-12-27

Everything passed. The user agreed to start stage 3 on 2026-12-27.

**Load test** (`npm run loadtest`): 300 bots for 10 minutes, both scenarios at once, 20,000 items on the ground. The bots now also pick up, drop, put into bags, mine, chop, smelt, craft, repair, buy, sell and trade, with a trip to town every few minutes. Same machine as ticket 08.

| | Spread out: 08 | now | 100 in one screen: 08 | now |
|---|---|---|---|---|
| 95th percentile tick (limit 50 ms) | 5.9 ms | 9.3 ms | 6.4 ms | 10.2 ms |
| The same, only ticks during snapshots | 6.2 ms | 9.4 ms | 6.1 ms | 9.6 ms |
| Worst tick | 8.7 ms | 17.1 ms | 10.4 ms | 16.5 ms |
| Processor use, of one core | 7% | 10% | 8% | 11% |
| Sent per player | 1.7 KB/s | 8.2 KB/s | 9.7 KB/s | 17.5 KB/s |
| Unexpected disconnects | 0 | 0 | 0 | 0 |
| Returns / returned to a wrong place | 1,473 / 0 | 1,461 / 0 | 1,467 / 0 | 1,477 / 0 |
| Corrections | 193 | 0 | 185 | 0 |

- **Really done, in both runs together:** 56,099 pickups, 41,321 drops, 8,331 pieces gathered, 195 ingots, 71 things made, 63 repairs, 1,404 purchases, 1,030 sales and 4,852 trades. Smelting, crafting and repairing are few, so they were tested for working under load, not for being a load.
- **Memory:** 27.2 to 29.0 MB and 27.8 to 29.8 MB: flat for six minutes, then two small steps. To tell growth in items from a leak, the rules alone were run through 12 hours of game time with 300 characters: memory followed the number of items up and down, from 29 MB to 10 MB. Network and saving were not part of that.

**Repeated forced kills** (`node src/loadtest/kills.ts`): 20 kills at random moments with 140 bots; at least 11 fell while a snapshot was half written.

- After each, 5,000 bows, 50,000 bandages and 20 suits of armour existed exactly once in all; every item was in exactly one place; the gold log equalled the gold that exists; and of ten pairs who only swap armour, none had a trade half done.
- Snapshots are made more often and written more slowly here than in the game, because otherwise a kill hardly ever hits one. The check was tested on a copy without the save's transaction: it failed at the first kill.
- In one early run the bots' own process (not the server) crashed inside Node.js. It did not happen again in the many runs since and is not explained.

**Simultaneous grab:** still passes in the rules, and now also through real WebSockets (30 items, one holder each). Within one tick, whoever joined the world first is served first.

**In the browser**, by mouse and keyboard, a new Smith mined 27 ore, chopped 2 logs, smelted, failed at a sword, made a pickaxe, repaired the worn one (112 of 150 became 120 of 120) and sold the new one for 15 gold. A script held down the walking keys. The gold log agreed afterwards.

**Restarts** with 300 bots, normal and killed: 300 of 300.

**Spec, stage 2, "Done when":** all four hold, by the checks above.

**Not covered:** a real network, Railway's slower processors, touch and small screens, screen readers. "Nearly worn out" and a tool breaking were seen only in tests.
