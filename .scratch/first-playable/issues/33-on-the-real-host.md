# 33: On the real host

Status: needs-info
Blocked by: 31, 32

Spec: `../spec.md`, Stage 4 (Hosting).
Items marked **[default]** were chosen while splitting the stage. Change them freely.

## What to build

**Ask the user before creating or paying for anything.** What they must bring first:

1. A yes to creating the project on Railway, with an idea of the cost from its current price page.
2. A domain name. Mail services only send to others from a domain one owns and has confirmed; Resend's test address only reaches the owner.
3. An account at a mail service, with its key entered by the user as a variable at the host. Resend's free plan sends 100 a day, enough while the test is by invitation.
4. An answer about the art (below).

- One service with exactly one copy, and PostgreSQL beside it over the private network. The region closest to the players.
- The old deployment gets enough time to save after the stop signal (`RAILWAY_DEPLOYMENT_DRAINING_SECONDS`), and the new one waits for the lock. The host's health check must allow for that wait.
- It starts again after a crash.
- **Art:** it is not in Git, so a deployment from Git would have none. Deploy from this machine what was built here (`railway up --no-gitignore` exists; check what it would upload first, and never the environment files). No public place may hold the raw packs.
- **Backups:** daily, kept as the plan allows. Only Pro workspaces get them switched on by themselves. Restore one into a separate database and start a shard on it.
- An alarm when the service is down or saving fails, and a spending limit.
- Connection limits for each network address **[default: 10]**, and a limit of players in the world with a clear message when it is full.

## Done when

- [x] Nothing was created or bought without a yes from the user.
- [ ] Over HTTPS at the real address: a link arrives by mail, sign in, play, sign out.
- [ ] A deployment with someone in the world: announced, saved, back by itself, and no moment with two worlds running.
- [ ] Killing the process at the host loses at most 30 seconds, and it comes back by itself.
- [x] A restored backup starts and holds the world of that day.
- [ ] The database cannot be reached from outside, and no secret is in Git, in the page or in a log.
- [ ] **Human check:** the sellers of the tileset, the animals and the projectiles have answered in writing that their pictures may be served by a public browser game, where anyone can save them. Until then only invited friends play, and the user decides whether that is acceptable.

## Comments

From building 25 to 32: a planned restart ends with exit code 0, so the host must start the server again whatever the code. Settings are listed in the README.

2026-12-27: live at https://game-production-947f2f3e.up.railway.app, project `penultima-online`, us-west2, Hobby plan. The user signed in by mail and made a character. The database has no public address. The user chose to serve the art before the sellers have answered.

Own domain: penultima.tigwyk.sh, verified at Resend; mail comes from noreply@ there. `PUBLIC_URL` must name it, or signing in is refused. Limits: 10 connections for each network, 100 players (`MAX_PLAYERS`).

Still open: a second place for the backups and a rehearsal of restoring on the host itself, alarm and spending limit, and the checks of a restart and a kill with someone in the world.
