# 27: Two characters per account

Status: resolved
Blocked by: 26

Spec: `../spec.md`, Stage 4 (Accounts).
Items marked **[default]** were chosen while splitting the stage. Change them freely.

## What to build

- After signing in, choose one of up to two characters or make a new one. Making one works as now, with the name asked there.
- The server decides which characters belong to the account; the client only names one of them.
- Only one is in the world at a time. While one still lingers, only that one can be entered, and the page says how many seconds are left **[default]**. Entering the same character elsewhere replaces the first connection, as now.
- Names stay unique regardless of upper and lower case. Names that pretend to be the game itself, such as Admin, Healer or Shopkeeper, are refused **[default]**.
- A lost connection returns to the same character by itself, as now. If the server lost a character made just before a crash, it is asked for again and made once.
- The game has a way back to the choice of characters.

## Done when

- [x] In the browser: make two, play each in turn, and be refused a third.
- [x] Two characters of one account are never in the world together, also with two browsers asking in the same tick.
- [x] A character of another account cannot be entered, by name or by id.
- [x] Killing the server right after making a character leaves either none or exactly one, and never one that belongs to nobody.

## Comments

Two made and a third not offered in the browser. 12 kills right after creating (1 left nothing, 11 a whole character) and 12 around deleting: no stray items, gold log agrees.
