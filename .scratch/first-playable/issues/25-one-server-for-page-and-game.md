# 25: One server for the page and the game

Status: resolved
Blocked by: none

Spec: `../spec.md`, Stage 4 (Hosting).
Items marked **[default]** were chosen while splitting the stage. Change them freely.

## What to build

So far Vite shows the page and the shard only speaks WebSocket. Outside this machine one address must do both.

- `npm run build` makes the page with everything it needs, the installed art included. `npm start` runs the shard, which also serves that build. `npm run dev` stays as it is.
- The shard serves files only from the build folder, with the right types. A path cannot lead outside it. No framework: `node:http` and a small handler **[default]**.
- Files with a hash in their name may be cached for a year, the page itself never, or players would keep an old client. The art has no hash: a short time **[default]**.
- The page forbids scripts from elsewhere and being shown inside another page (`Content-Security-Policy`).
- `GET /health` answers once the world is loaded, for the host's check. While waiting for the shard lock it says so, and does not fail the start: a new deployment waits for the old one.
- One setting, `PUBLIC_URL`, gives the address players use. The accepted origin follows from it.
- The bundle leaves out what only checks need, such as `window.game`.

## Done when

- [x] `npm run build` and `npm start` give the complete game on one port: walk, fight and hear the other player in two browsers.
- [x] Requests such as `/../package.json`, in every encoding that was tried, get nothing outside the build.
- [x] A page from another origin still cannot connect.
- [x] A second server for the same shard waits, and `/health` says so.
- [x] The load test's numbers do not change while someone loads the page.

## Comments

The built game ran on one port in two browser tabs. Walking and fighting there was left to the bots; the tabs saw each other and talked. Paths are tried in 11 spellings in `accounts.test.ts`.
Found on the way: files with a space in their name were missing from the built page, so the ground had no pictures. Fixed and tested.
Load, 300 bots: 1 minute each, 95% of ticks within 8.0 ms spread out and 9.3 ms with 100 in one screen. 4 minutes while the whole page was downloaded 29 times: 8.8 ms (limit 50).
Do not run `npm run build` while `npm start` runs: new visitors get no script until it is started again.
