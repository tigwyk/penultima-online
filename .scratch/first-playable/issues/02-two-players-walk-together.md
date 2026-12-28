# 02: Two players walk together

Status: resolved
Blocked by: 01

Spec: `../spec.md`, Foundations and Stage 1 (Login, Movement).

## What to build

The server, and movement controlled by it, on a flat 256 x 256 test floor held in memory.

- A simulation that takes commands, a clock and a random source as inputs and ticks 10 times per second. It must run without a network or database.
- Plain WebSockets. Message types live in `src/shared`, and the server validates every message's shape, size and rate.
- The development login: type a name, get that character. The server refuses to start with it enabled unless bound to the local machine.
- Browser connections are accepted only from the game's own page (check the Origin header).
- The client sends walking intentions; the server enforces speed, map edges and the diagonal rule. The client moves at once and corrects itself if the server disagrees.
- A spatial grid: each player is told only about characters within 20 tiles, including when they come into and go out of range.
- Positions include height, always 0.
- The knight is tinted per character.

## Done when

- [x] Two browsers see each other walk smoothly.
- [x] A client sending steps too quickly moves no faster than running speed.
- [x] Malformed, oversized or excessive messages do not disturb other players.
- [x] Simulation tests cover speed limits, map edges, diagonals and range changes using a fake clock.
- [x] An end-to-end test connects two real WebSocket clients.

## Comments

Built on 2026-12-27 and checked with two browser tabs and a scripted client. Run `npm run server` and `npm run dev`, then open http://localhost:5173 in two tabs.

- The game server uses port 7770, because 3000 was taken on the development machine.
- After rejecting a step, the server raises the character's `epoch` and ignores steps planned before the correction. Up to 5 steps can wait in the queue; one more triggers a correction.
- Steps may arrive up to 200 ms late without slowing the walker, which lets a cheating client gain about one tile once, not a lasting speed advantage.
- Each player gets at most one message per tick, holding everything that happened. Limit: 20 incoming messages per second, with bursts of 40.
- Turning on the spot against an obstacle is not sent to other players.
- For ticket 07: a second login already replaces the first with close code 4001. Positions are remembered until the server stops, and there is no automatic reconnection.
