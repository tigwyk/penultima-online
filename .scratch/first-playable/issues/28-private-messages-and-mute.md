# 28: Private messages and mute

Status: resolved
Blocked by: 27

Spec: `../spec.md`, Stage 4 (Talking).
Items marked **[default]** were chosen while splitting the stage. Change them freely.

## What to build

- `/w Name text` writes to one player anywhere in the world, and `/r text` answers the last one who wrote **[default]**. The menu on another player gets "Message" and "Mute".
- Names contain spaces, so the longest name that fits is meant, and the sender sees whom it reached.
- Someone who is not in the world cannot be written to, and the sender is told. Nothing is kept for later **[default]**.
- Private messages look different from speech and never appear over a head. They count towards the same limit as speech, and the dead can write them **[default]**.
- Mute is for the whole account, so another character does not get around it. It hides speech, private messages and trade requests, is saved at once, and the muted are not told. A list shows who is muted and lets them back.
- Muting happens on the server: a changed client must not hear more, and muting must not depend on this browser.

## Done when

- [x] In two browsers: write, answer, mute, hear nothing more from either character of that account, and undo it.
- [x] Mute survives a restart.
- [x] Private messages reach nobody else, checked in what the server sends to a third player next to both.
- [x] Markup, control characters and text that is too long are treated as in speech.

## Comments

Writing, `/r`, muting and undoing checked between two tabs, the other character of a muted account and a third player next to both in `accounts.test.ts`.
Found on the way: the list of muted players was dropped when it came before the welcome, so it showed 0 after a return. Fixed.
