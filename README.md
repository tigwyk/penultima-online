# Penultima Online

A 2D isometric browser MMO inspired by Ultima Online. Terms are in `GLOSSARY.md`, decisions in `docs/adr/`, and work in [the issues](https://github.com/tigwyk/penultima-online/issues). Older work is in `.scratch/`.

## Running it

Needs Node.js 24 and Docker.

```
npm install
npm run db       # PostgreSQL in Docker; keeps running in the background
npm run server
npm run dev      # then open http://localhost:5173
```

To sign in, type any email address. On this machine nothing is sent: the link appears where `npm run server` runs.

- Your own admin page: `npm run admin -- <email>`, sign in with that address and open `/admin`. In the game, `/give gold 5000` in chat gives your character things; `/give` alone lists them.
- Give a character from before there were accounts to one, with the server stopped: `npm run claim -- "<character>" <email>`

### As players would get it

`npm run build` makes the page and `npm start` serves it together with the game, on http://localhost:7770. These settings matter elsewhere:

| Setting | Meaning |
|---|---|
| `HOST`, `PORT` | Where to listen. Default: only this machine, port 7770. |
| `PUBLIC_URL` | The address players use. Must be `https://` unless it is this machine. |
| `DATABASE_URL` | Default: the database of `npm run db`. |
| `MAIL_KEY`, `MAIL_FROM` | Key and sender for [Resend](https://resend.com). Without them links are only printed, which is refused for a public address. |
| `INVITE_ONLY` | `true` or `false`. Default: `true` for a public address. |
| `BEHIND_PROXY` | `true` if a host such as Railway says in `X-Real-IP` who is asking. Never set it otherwise. |
| `MAX_PLAYERS` | How many may play at once. Default: 100. |

`/health` says how the server is doing. A second one waits until the first has stopped.

On Railway (project `penultima-online`): `npm run pack` gathers what the host needs in `.deploy/`, and `npx @railway/cli up .deploy --path-as-root --no-gitignore --service "Penultima Game Server"` uploads it. Announce a restart on the admin page first. `/health` waits until the old server has saved and stopped.

`npm run backup` copies the live world into `backups/` and proves that the copy can be restored. The Windows task "Penultima Online backup" runs it every day at noon through `scripts/daily-backup.ps1`, or as soon as the computer is on again, and shows a message if it fails. Copies older than a month are deleted, as the privacy page promises; do the same with those you keep elsewhere. Keep copies somewhere besides this computer. They hold players' addresses and everything said: never share them.

The purchased art is not in Git; see `maps/README.md` for copying it in. Without it the game shows plain shapes.

- Tests: `npm test`. They need the database running, and use databases of their own beside the real one.
- Where gold came from and went: `npm run gold`. It also says whether that agrees with the gold in the world.
- Load test: `npm run loadtest`
- Restart check with 300 bots: `node src/loadtest/restart.ts`
- Repeated forced kills while bots trade, hunt, fight and die: `node src/loadtest/kills.ts`
- The same while people sign in, mute each other, are banned, and delete characters and accounts: `node src/loadtest/account-kills.ts`
- What hunters earn on the real map, and whether they survive hungry wolves: `node src/loadtest/hunters.ts`
- How strong the lich is, and what groups earn in the crypt against a miner: `node src/loadtest/dungeon.ts`, or with `treasure` what hunting treasure yields, or with `altar` who beats the waves and the champion there, or with `bandits` what an hour with them or with demons brings, next to one with knights
- Stop the database: `docker compose down`. Adding `-v` also **deletes the saved world**.

## Changing the database

Add a file such as `migrations/002-items.sql`. The server applies new files in order when it starts. Never edit a file that has already been applied anywhere that matters.
