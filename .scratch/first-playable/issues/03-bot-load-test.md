# 03: 300-bot load test

Status: resolved
Blocked by: 02

Spec: `../spec.md`, Stage 1 (Bot test). Decision at risk: `docs/adr/0001-one-process-per-shard.md`.

## What to build

A bot client using real WebSockets, a command that runs the load test, and a report. Run it now, before more is built on the one-process assumption.

- Two scenarios of 10 minutes with 300 walking bots: spread out, and with 100 of them in one screen.
- Bots run in a separate process from the server, so they do not distort its timing.
- Report the 95th percentile and worst tick time, outgoing bytes per second per player, and memory over time. State the machine it ran on.

## Done when

- [x] One command runs both scenarios and exits with failure if the 95th percentile tick is 50 ms or more, or any bot is disconnected.
- [x] A test that a deliberately slowed server fails the check.
- [x] Results are added under `## Comments` below, including whether memory grew steadily.
- [x] If it fails and an ordinary fix does not solve it, stop and raise it with the user before starting ticket 08.

## Comments

**Passed on 2026-12-27.** 300 bots, 10 minutes per scenario. i9-13900K, 64 GB, Windows, Node 24.22.1. Bots and server shared the machine in separate processes, and the two scenarios ran at the same time.

| | Spread out | 100 in one screen |
|---|---|---|
| 95th percentile tick (limit 50 ms) | 6.6 ms | 7.4 ms |
| Worst tick | 14.7 ms | 12.2 ms |
| Worst delay before a tick began | 46 ms | 20 ms |
| Processor use, of one core | 6% | 6% |
| Sent per player | 1.7 KB/s | 10.5 KB/s (average of all 300) |
| Disconnected / corrections | 0 / 0 | 0 / 0 |
| Steps per second, all bots | 1,004 | 1,034 |

- **Memory:** no meaningful growth. The 10-minute runs crept up 0.5 MB, nearly all of it the test's own tick records. With those stored in reserved space, 4-minute runs grew 0.03-0.04 MB, from about 12 MB in use. Ticket 08 should look again over 10 minutes.
- **Not covered:** items, monsters, combat, chat and snapshots do not exist yet; the network was local; Railway's processors are probably slower than this one.
- Usage: `npm run loadtest -- [minutes] [spread | crowd]`. Without arguments it runs both scenarios for 10 minutes each, one after the other.
- `botDelayP95Ms` shows whether the machine kept up with playing the bots. About 12 ms is normal on Windows; if it is far higher, the result cannot be trusted.
