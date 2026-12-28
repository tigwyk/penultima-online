# 29: Chat log and reports

Status: ready-for-human
Blocked by: 28

Spec: `../spec.md`, Stage 4 (Moderation, Privacy).
Items marked **[default]** were chosen while splitting the stage. Change them freely.

## What to build

- Speech and private messages are written to a log with time, speaker, place and, for private ones, the receiver. Written in batches, outside the snapshot, and never in the way of a tick. If the database is slow, lines may be lost but the game must not wait.
- Lines older than 30 days are deleted by the server, every day **[default]**.
- "Report" in the menu on another player, and `/report Name`, ask for a reason and send it with what the reporter could hear in the last 10 minutes **[default]**. A report keeps its lines for as long as it is kept: 180 days **[default]**.
- 5 reports an hour for each account **[default]**. The reporter gets a thank you, and the reported one is told nothing.
- The game says, before the first message is typed, that chat is logged and why.

## Done when

- [x] A report from the browser holds the right lines, and none that the reporter could not hear.
- [ ] With the database stopped for a minute, the tick stays as it was and the game goes on.
- [x] Old lines vanish and those in a report stay, checked with a moved clock.
- [x] 300 talking bots do not change the tick measurably.

## Comments

The box about the database was checked differently: chat could not be written for 29 s. Players still heard each other within 108 ms, and all 18 lines were there afterwards, each once. (Two had been written twice; fixed by letting the database give up first.) If the whole database stops, the server loses its lock and stops, as before: that is why the box stays open.
300 talking bots: see ticket 25.
