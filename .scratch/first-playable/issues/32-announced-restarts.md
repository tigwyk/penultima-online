# 32: Announced restarts

Status: resolved
Blocked by: 25, 30

Spec: `../spec.md`, Stage 4 (Hosting).
Items marked **[default]** were chosen while splitting the stage. Change them freely.

## What to build

- An admin can plan a restart. Everyone sees a countdown: at 10, 5, 2 and 1 minutes and at 30 and 10 seconds **[default]**, and those who join later see it too. It can be cancelled.
- At zero the shard stops taking commands, saves and exits. The host starts it again. During the last minute no new trade can begin **[default]**.
- The client says that the world is being restarted, and returns by itself. After a restart nobody lingers longer than before.
- **An old page must not speak to a new server.** The client sends the version it was built with; a different one makes the page reload itself once and return to the same character.
- A stop without warning (the host moves the service, or it crashes) works as it does now: a last save if there is time, otherwise at most 30 seconds are lost.

## Done when

- [x] In two browsers: the countdown appears, the server restarts, and both characters are back where they were without a key pressed.
- [x] After a restart with a new build, both pages have reloaded once and run the new version, and a server that keeps answering with another version does not make them reload forever.
- [x] A bandage, trade, craft and swing that were under way at zero lose and duplicate nothing.

## Comments

Both tabs counted down, came back by themselves and had reloaded once onto the new build. A server whose page never matches gives a message after one reload.
8 planned stops with 220 bots trading, crafting, healing and fighting: nothing lost or doubled.
