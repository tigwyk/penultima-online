# 24: Stage 3 acceptance

Status: ready-for-human
Blocked by: 20, 21, 22, 23

Spec: `../spec.md`, Stage 3 (Done when).
Mostly checking, plus any fixes it turns up. Extend the bots to fight, shoot, heal, loot, die, return to life and recover their belongings.

## Done when

- [x] 10 minutes with 300 bots doing all of that and everything from ticket 17, all spawn areas full and 20,000 items on the ground, both scenarios: 95th percentile tick under 50 ms, including during snapshots, and no steady memory growth. Compared with ticket 17.
- [x] Repeated forced kills while bots fight, die and loot: after each, every item exists once, nobody is both alive and robbed or both dead and equipped, and the gold log agrees with the gold that exists.
- [x] After a restart, corpses, their contents, their remaining time and ghosts are as they were.
- [x] In the browser, using only the interface: craft a sword, kill a monster with it, loot the corpse, die, be resurrected and recover the belongings.
- [x] The starting templates' suggested tasks name fighting, bandages and the healer, and each works as described.
- [x] Balance numbers from 19, 20 and 22 measured again with everything in place, with anything that looks wrong listed.
- [x] Every "Done when" item for stage 3 in the spec has been checked, with failures listed rather than hidden.
- [ ] **Human check:** the user plays a Warrior and an Archer, dies at least once, and says whether fighting is fun. Decide how friends can play: the development login only works on this machine, so an evening with others needs stage 4's accounts, or people taking turns here.

## Comments

### Checked on 2026-12-27

Everything that can be checked without the user passed. **The human check is open.**

**Load test** (`npm run loadtest`): 300 bots for 10 minutes, both scenarios at once, 20,000 items on the ground. A third of those who are not in the crowd now live in the skeleton areas as warriors and archers: they fight, shoot, bandage, loot, die, walk to the healer and fetch their belongings. Same machine as ticket 17.

| | Spread out: 17 | now | 100 in one screen: 17 | now |
|---|---|---|---|---|
| 95th percentile tick (limit 50 ms) | 9.3 ms | 9.1 ms | 10.2 ms | 10.0 ms |
| The same, only ticks during snapshots | 9.4 ms | 9.6 ms | 9.6 ms | 9.9 ms |
| Worst tick | 17.1 ms | 16.4 ms | 16.5 ms | 16.5 ms |
| Processor use, of one core | 10% | 10% | 11% | 11% |
| Sent per player | 8.2 KB/s | 8.1 KB/s | 17.5 KB/s | 17.3 KB/s |
| Unexpected disconnects | 0 | 0 | 0 | 0 |
| Returns / returned to a wrong place | 1,461 / 0 | 1,473 / 0 | 1,477 / 0 | 1,469 / 0 |

- **Really done, in both runs together:** 2,833 blows, 2,314 shots, 1,381 kills, 513 corpses looted, 172 bandages that worked, 129 deaths, 144 returns to life and 84 recoveries, besides everything from ticket 17. (Some had died before the measuring began, so more returned than died.)
- **Memory:** 28.7 to 29.0 MB throughout, and 29.2 MB falling to 24.7 and ending at 26.2. No steady growth.
- All areas are full at the start and refill by the clock. Where bots hunt they are not full all the time.

**Repeated forced kills** (`node src/loadtest/kills.ts`): 20 kills, 16 of them while a snapshot was half written, with 80 fighters besides the 140 bots of ticket 17. 34 fighters had died at some point.

- After each kill: no ghost had anything; every fighter's own marked bow was with it or in its corpse, and in the corpse of someone alive only if that character had been brought back; bows and armour existed exactly once; the gold log agreed.
- On a copy that saves without a transaction the check failed at the second kill, with ghosts that still had their belongings.

**Restarts** with 300 bots, normal and killed: 300 of 300. Corpses, contents, remaining times and ghosts: `saving.test.ts`.

**In the browser**, by mouse and keyboard with a script doing only the walking, a new Smith mined, smelted, made a sword, took it in hand, killed a skeleton with it, looted it, died twice, was brought back twice and recovered everything. A new Warrior struck the skeleton first and drew it away, because a Smith without fighting skills loses to one alone.

**Starting tasks:** Warriors and Archers are sent to the skeletons down and left of the square, and everyone is told about bandages, the healer and the corpse. The way, the double-click, H, F and the healer were all used as described.

**Balance**, numbers in tickets 19 and 20. What looks wrong:

1. **Archers lose money.** About 600 arrows an hour cost 1,200 gold at 2 each, for about 800 gold in takings. The bot does not pick up arrows that missed, which would save perhaps a quarter. Cheaper arrows (sold in tens) or arrows left in the corpse would fix it. **Changed afterwards, at the user's wish:** five arrows for 1 gold, so 600 cost about 120. After bandages that leaves an Archer about 480 gold an hour. Part of a lot costs as much as a whole one.
2. **Mining pays best and is safe:** 1,033 gold an hour, against about 600 for a Warrior after bandages.
3. A newcomer cannot beat a knight, as planned. Whether a group or a trained character can has not been measured.

**Spec, stage 3, "Done when":** the first four hold, by the checks above. The fifth, friends playing for an evening, has not happened.

**Not covered:** a real network, Railway's slower processors, touch, screen readers, bots that bring each other back with bandages (only in tests and in the browser).

**For the human check:** `npm run server` restarts whenever a file it uses seems to change, and on this machine it sometimes does so without a change. Such a restart can cost up to half a minute of play. To play undisturbed: `node src/server/main.ts --dev-login`.

### Mouse pointers, added on 2026-12-27

The user bought a cursor pack (Polar Harbor, "Fantasy Pixel Cursors"; its licence allows use in a finished game, not passing on the files). `src/client/cursors.ts` shows what a click would do: a gauntlet that points the way the character would walk, a bony hand for ghosts, a sword or crossbow on monsters, a magnifier on corpses, a hand on what can be taken, a hammer, purse or open palm on the anvil, shopkeeper and healer, scales on other players. A tool in use is a red cross until it is over something it works on. Too heavy to walk is a no-entry sign. Without the pack the browser's own pointers are shown.
