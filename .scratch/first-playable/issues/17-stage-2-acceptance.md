# 17: Stage 2 acceptance

Status: ready-for-agent
Blocked by: 15, 16

Spec: `../spec.md`, Stage 2 (Done when).

## What to build

Mostly checking, plus any fixes it turns up. Extend the bots to pick up, drop, gather, craft, buy, sell and trade.

## Done when

- [ ] 10 minutes with 300 bots doing all of that and 20,000 items on the ground, both scenarios: 95th percentile tick under 50 ms, including during snapshots, and no steady memory growth. Compared with ticket 08.
- [ ] Repeated forced kills while bots trade and move items: after each, every item exists once, no trade is half done, and the gold log agrees with the gold that exists.
- [ ] The simultaneous grab test from ticket 09 still passes, also through real WebSockets.
- [ ] In the browser, using only the interface, a new Smith mines, smelts, crafts, sells and repairs.
- [ ] Every "Done when" item for stage 2 in the spec has been checked, with failures listed rather than hidden.
- [ ] **Human check:** the user plays as a new Smith, trades with a second character, and agrees to start stage 3.
