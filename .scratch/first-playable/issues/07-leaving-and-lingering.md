# 07: Leaving and lingering

Status: resolved
Blocked by: 04, 05

Spec: `../spec.md`, Stage 1 (Leaving).

## What to build

- A character whose player disconnects inside the inn vanishes at once. Elsewhere it lingers for two minutes, then vanishes.
- Reconnecting during that time takes control of the lingering character. Reconnecting later returns it to where it stood.
- A second login to the same character replaces the first, which is told why and does not reconnect automatically.
- After a lost connection, the client retries with growing delays and says what is happening.
- After a restart, characters whose players have not returned are not in the world and do not linger. This was not covered in the design interview; it avoids punishing players for our restarts.

## Done when

- [x] Simulation tests cover the inn, two-minute, reconnect and replacement cases with a fake clock.
- [x] There is never more than one copy of a character in the world, including when two logins arrive together.
- [x] Restarting the server returns connected browsers to the game without a page refresh.

## Comments

### Built on 2026-12-27

- Taking over a character that is still in the world is not a leave and an enter: other players notice nothing. The new connection gets a fresh view, and old unread messages and planned steps are dropped.
- **[default]** The server pings every 5 seconds and drops a connection that misses 3 answers, so a lost Wi-Fi starts the two minutes after 15 to 20 seconds. The browser gives up on a silent server after 20 seconds.
- **[default]** The browser retries after about 1, 2, 4, 8 and then every 15 seconds, varied by up to a quarter so that not everyone returns at once. It never gives up by itself; there is a "Stop trying" button.
- A first login that cannot reach the server is not retried; it says so and shows the form again.
- "The inn" is the building named `inn` on the map.
- A character that was lingering when the server stopped is simply not in the world afterwards.
