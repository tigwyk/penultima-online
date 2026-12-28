# Penultima Online

A 2D isometric browser MMO inspired by Ultima Online. Terms are in `GLOSSARY.md`, decisions in `docs/adr/`, and work in `.scratch/`.

## Running it

Needs Node.js 24 and Docker.

```
npm install
npm run db       # PostgreSQL in Docker; keeps running in the background
npm run server
npm run dev      # then open http://localhost:5173
```

The purchased art is not in Git; see `maps/README.md` for copying it in. Without it the game shows plain shapes.

- Tests: `npm test`. They need the database running, and use databases of their own beside the real one.
- Where gold came from and went: `npm run gold`. It also says whether that agrees with the gold in the world.
- Load test: `npm run loadtest`
- Restart check with 300 bots: `node src/loadtest/restart.ts`
- Repeated forced kills while bots trade, fight and die: `node src/loadtest/kills.ts`
- Stop the database: `docker compose down`. Adding `-v` also **deletes the saved world**.

## Changing the database

Add a file such as `migrations/002-items.sql`. The server applies new files in order when it starts. Never edit a file that has already been applied anywhere that matters.
