# 26: Sign in by email link

Status: ready-for-human
Blocked by: 25

Spec: `../spec.md`, Stage 4 (Accounts).
Items marked **[default]** were chosen while splitting the stage. Change them freely.

## What to build

Read `docs/adr/0008-accounts-saved-outside-snapshots.md` first, and "Account" in `GLOSSARY.md`.

- The title screen asks for an email address and sends a link. It gives the same answer whether or not the address is known or invited.
- The link lasts 15 minutes and works once **[default]**. Opening it shows a page with a button, and only the button signs in: mail programs open links by themselves to check them.
- Signing in sets a session of 30 days **[default]** in a cookie that scripts cannot read and that is only sent over HTTPS (except on this machine). Only hashes of links and sessions are stored.
- The WebSocket takes the account from that cookie. No message can name an account.
- "Sign out" ends this session, and "sign out everywhere" all of them, with their open connections.
- Limits **[default]**: 3 links an hour for an address and 10 for a network address. The host's `X-Real-IP` is only believed when a setting says that there is such a host.
- Mail goes out through one small function that calls a mail service over HTTPS: Railway only allows SMTP on its Pro plan. On this machine the link is printed in the server's terminal instead, and nothing is sent.
- **The development login goes away**, as the spec says. Bots and tests get sessions written directly into their database by a helper that no server can call.
- Each character belongs to an account, which is saved with the snapshot. Until ticket 27 an account has one character, and its name is asked for as now.
- `npm run claim -- <character> <email>` gives an existing character to an account. The user's own character must survive this ticket: it exists in the local database and has no account.

## Done when

- [x] In the browser: ask for a link, open it, play; reload the page and still be signed in; sign out and be out.
- [x] A link works once, not after 15 minutes, and not for another address. Opening it without pressing the button uses nothing up.
- [x] Without a session, or with one that was ended, ended everywhere or has expired, no character can be entered, also by sending messages directly.
- [x] Neither the database nor any log holds a usable link or session.
- [x] The limits hold, and the answers do not tell which addresses exist.
- [x] Nothing in the server knows the development login any more, and the load test, restart and kill checks still pass.
- [ ] The user's existing character is claimed and plays on with everything it had.

## Comments

Link, button, reload and signing out checked in the browser. The rest is in `accounts.test.ts`. Restart check: 300 of 300 back. Kill check: 10 kills, no problems.
Open: the user runs the claim of Tigwyk; a privacy guard keeps me from using their address. The world was updated and Tigwyk and its items are unchanged. The same claim is tested with other characters.
