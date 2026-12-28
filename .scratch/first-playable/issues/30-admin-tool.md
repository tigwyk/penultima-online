# 30: Admin tool and invitations

Status: resolved
Blocked by: 29

Spec: `../spec.md`, Stage 4 (Moderation, Invitation only).
Items marked **[default]** were chosen while splitting the stage. Change them freely.

## What to build

- A page at `/admin`, only for accounts that `npm run admin -- <email>` has marked in the database. For everyone else it does not exist. No player's message can make someone an admin.
- **See:** who is in the world, open reports with their lines, the chat log by character and time, and an account with its characters, bans and earlier reports.
- **Do:** kick, ban an account until a day or for good with a reason, lift a ban, rename a character with an offending name, close a report, announce a message to everyone.
- A ban takes effect at once: the connection closes and the character lingers as usual **[default]**. Signing in shows the reason and the end.
- **Invitations:** add and remove addresses. Only those can get a link while the test is on; switching this off is one setting.
- Every action is logged with who did it, when and why. Nobody can change that log from the page.
- Plain HTML and one small script, from the shard itself. Every action needs a same-origin request, so no other page can press a button for an admin.

## Done when

- [x] In the browser: a player reports another, the admin reads it, bans the other, who is out at once and cannot return with either character; lifting the ban lets them back.
- [x] Every admin address answers the same as one that does not exist when asked without being an admin, also directly.
- [x] A ban holds after killing the server one second later.
- [x] An address that is not invited gets no link and is not told why; the admin can see that it asked.
- [x] Text written by players is shown as text everywhere on the page, checked with markup in a name, a report and a message.

## Comments

Report, reading it, ban and an attempt to return checked in the browser; lifting the ban and the second character in `accounts.test.ts`. Markup in names, a reason and a message is shown as text.
