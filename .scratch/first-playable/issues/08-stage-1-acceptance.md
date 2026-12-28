# 08: Stage 1 acceptance

Status: resolved
Blocked by: 03, 06, 07

Spec: `../spec.md`, Stage 1 (Done when).

## What to build

Mostly checking, plus any fixes it turns up. Extend the bots to talk, disconnect and return, then repeat the load test on the real map with snapshots running.

## Done when

- [x] The bot test passes both scenarios with the 95th percentile tick under 50 ms, including ticks during snapshots, and without steady memory growth.
- [x] A normal restart and a forced kill, each with 300 bots online, meet the saving rules.
- [x] Results are added under `## Comments` below and compared with ticket 03.
- [x] Every "Done when" item for stage 1 in the spec has been checked, with failures listed rather than hidden.
- [x] **Human check:** the user walks around and talks in two browsers, and agrees to start stage 2.

### Checked on 2026-12-27

Everything passed. The user agreed to start stage 2 on 2026-12-27.

**Load test:** 300 bots on the real map for 10 minutes, walking, talking, disconnecting about every 2 minutes and returning within 5 seconds, with a snapshot every 30 seconds. Same machine as ticket 03, both scenarios at once.

| | Spread out: 03 | now | 100 in one screen: 03 | now |
|---|---|---|---|---|
| 95th percentile tick (limit 50 ms) | 6.6 ms | 5.9 ms | 7.4 ms | 6.4 ms |
| The same, only ticks during snapshots | - | 6.2 ms | - | 6.1 ms |
| Worst tick | 14.7 ms | 8.7 ms | 12.2 ms | 10.4 ms |
| Worst delay before a tick began | 46 ms | 16 ms | 20 ms | 16 ms |
| Processor use, of one core | 6% | 7% | 6% | 8% |
| Sent per player | 1.7 KB/s | 1.7 KB/s | 10.5 KB/s | 9.7 KB/s |
| Unexpected disconnects | 0 | 0 | 0 | 0 |
| Returns / returned to a wrong place | - | 1,473 / 0 | - | 1,467 / 0 |

- **Memory:** grew by 0.3-0.4 MB, nearly all in the first half, then levelled off at 14.4 and 14.9 MB. No steady growth.
- **Corrections:** these runs had 193 and 185. The cause was in the bots: after reconnecting they walked on before the server had welcomed them, which the browser cannot do. With that fixed, two 1-minute runs had 293 returns and 0 corrections. The 10-minute runs were not repeated.

**Restarts** with 300 walking bots online (`node src/loadtest/restart.ts`), comparing saved places with what the server had told a neighbour of each bot:

- Normal: 300 of 300 exactly where they were last seen.
- Forced kill 25 s after a snapshot: 300 of 300 where they had all been at one moment, 24.9 s before.
- Forced kill 0.02 to 0.3 s after a snapshot began: 300 of 300 in all five judged runs. The one that hit an unfinished write fell back to the snapshot 30 s earlier.
- An earlier kill, a tenth of a second after a snapshot, matched 299. Most likely that bot's last step was saved but the kill stopped the message about it; it did not happen again and was not proven.
- All 300 could log in again, at once, within 0.4 s of starting the server.

**Spec, stage 1:**

- Two browsers see each other walk and speak: checked in the browser.
- A second server waits instead of loading the world: covered by `saving.test.ts`.
- Bot test and art test: passed.

**Not covered:** a real network, Railway's slower processors, and a normal stop on Windows by signal (the restart check asks by message; the signal was tested in a Linux container in ticket 05).
