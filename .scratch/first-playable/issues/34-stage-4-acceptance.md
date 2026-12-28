# 34: Stage 4 acceptance

Status: ready-for-agent
Blocked by: 33

Spec: `../spec.md`, Stage 4 (Done when).
Items marked **[default]** were chosen while splitting the stage. Change them freely.

## What to build

Mostly checking, plus any fixes it turns up.

- The bots sign in with real sessions, write private messages, mute, report and get kicked.
- Measure on the real host over the real network, with the bots on this machine. It becomes the first measurement of slower processors and real delays.
- Bots play on a copy with its own database, never in the world people play in. Creating that copy needs the user's yes, and it is removed afterwards.

## Done when

- [ ] 10 minutes on this machine with 300 bots as in ticket 24, now signed in: no slower than there, and no steady memory growth.
- [ ] The same on the real host. If 300 do not fit under 50 ms, the largest number that does is known, and is the limit of players in the world.
- [ ] Walking, fighting and trading feel right at the real delay, checked in the browser and at 150 ms and 300 ms.
- [ ] Repeated forced kills while accounts, characters, bans and mutes change: no item twice, nobody banned gets in, no character without an account.
- [ ] An attempt to break in, listed with results: other people's characters, admin addresses, floods of messages, links and connections, markup in every text a player can write.
- [ ] Every "Done when" item for stage 4 in the spec has been checked, with failures listed rather than hidden.
- [ ] **Human check:** a handful of friends play for an evening. Do they want to come back?
