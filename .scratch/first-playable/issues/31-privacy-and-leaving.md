# 31: Privacy, rules and deleting an account

Status: ready-for-human
Blocked by: 30

Spec: `../spec.md`, Stage 4 (Privacy).
Items marked **[default]** were chosen while splitting the stage. Change them freely.

## What to build

- A page that says in plain words what is stored, why and for how long: the address, sessions, characters, chat for 30 days, reports and bans. It names who runs the game and how to reach them. Another with the rules of behaviour. Both are linked from the title screen and written as drafts for the user.
- Before the first character is made, the player agrees to the rules and says that they are old enough **[default: 16]**.
- **Delete a character** and **delete the account** in the choice of characters, after typing the name. A character in the world cannot be deleted.
- Deleting goes through the simulation: what the character owns is destroyed and its gold is logged as destroyed. What lies on the ground or in others' hands stays. Its corpses vanish with their contents.
- Deleting an account removes the address, sessions and mutes at once, and its characters with the next snapshot. A crash in between must not bring back characters that belong to nobody. Bans remain, as a hash of the address **[default]**, or deleting would lift them.
- The mail service and the host see addresses too; the page says so.

## Done when

- [x] Deleting in the browser works, and signing in again with the same address starts from nothing.
- [x] After deleting an account, its address is nowhere in the database, checked by searching every table.
- [x] The gold log agrees with the gold that exists after characters with full bags were deleted.
- [x] Killing the server around the moment of deleting leaves no character without an account, and no account that is half gone.
- [ ] **Human check:** the user has read and changed both pages, and decided the age. This is not legal advice; asking someone who knows the rules where they live is their choice.

## Comments

A character and a whole account deleted in the browser; the same address started from nothing. 6 kills around deleting an account left nothing half gone.
Open: the human check. Names, addresses and the time backups are kept are marked in `public/privacy.html`.
