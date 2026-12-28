# 05: Save and restore the world

Status: resolved
Blocked by: 02

Spec: `../spec.md`, Saving. Decision: `docs/adr/0005-in-memory-world-with-consistent-snapshots.md`. Read it first.

## What to build

- PostgreSQL storage for characters: name, tint, position and facing. Include a simple way to run a local database and apply schema changes.
- Snapshots: capture every change between ticks, then write them in one transaction without pausing the simulation. A crash loses at most 60 seconds, including the time a write takes.
- One snapshot at a time. A failed write keeps its changes for the next attempt and logs an error.
- A normal shutdown stops commands, writes a final snapshot, releases the lock and exits.
- Startup takes an exclusive database lock before loading. If another process holds it, wait. If the lock's connection is lost while running, stop the shard rather than risk two copies of it.
- No separate save for one player, including at logout.

## Done when

- [x] After a normal restart, characters are exactly where they were.
- [x] After a forced kill, all characters return to one shared moment no more than 60 seconds earlier.
- [x] A kill during a write leaves the previous snapshot intact.
- [x] A second server for the same shard waits, then loads the first one's final snapshot.
- [x] A failed write loses nothing once the database returns.
- [x] These tests run against a real PostgreSQL database.

## Comments

### Built on 2026-12-27

- Snapshots start every 30 seconds and are given up after 25, so a crash loses at most 55 seconds while the database works. During a run of failed writes the possible loss grows until one succeeds.
- One connection holds the shard lock and does all the writing. A server that loses the lock therefore cannot write, and stops without saving: its players go back to the last snapshot.
- So a "failed write" that is retried is one where the connection survives. If the database itself goes away, the connection and the lock go with it, and the server stops as this ticket asks.
- Tint is now chosen at random when a character is created, saved as a hue, and sent by the server.
- Changed since the ticket: a character whose tile was built over reappears in the starting area.
- `src/server/saving.test.ts` uses real PostgreSQL databases and kills real processes. A stop signal was checked in a Linux container, because Windows cannot send one: it saved and exited with 0.
- Load test with snapshots, 300 bots, one minute each, both at once: 95% of ticks under 4.5 ms spread out and 5.1 ms crowded; passed.
- For ticket 07: only positions are saved, not who was online.
- Before hosting: something must restart the server when it exits with 1, and the host must allow it time to save when it stops it.
