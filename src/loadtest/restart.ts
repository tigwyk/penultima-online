/**
 * Usage: node src/loadtest/restart.ts [normal | kill] [seconds from a snapshot to the kill, 25 by default]
 * Restarts the server under 300 walking bots and checks where everyone returns. Each bot has a
 * witness beside it, so the saved places are compared with what the server told other players.
 */
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { loadMap } from '../server/load-map.ts';
import { SNAPSHOT_MS } from '../server/saver.ts';
import { createTestDatabase } from '../server/test-database.ts';
import { createSessions, testCookie } from '../server/test-sessions.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { tilesIn } from '../shared/world-map.ts';
import type { Sighting } from './bot.ts';
import { Players, botName, spreadOut } from './run.ts';

const CROWD = 100;
const PAIRS = 100;
const PAIRS_BELOW = 10;
const MAX_LOSS_MS = 60_000;
/** Sightings are timed when they arrive, a little after the server's tick. */
const JITTER_MS = 100;

type Welcome = Extract<ServerMessage, { type: 'welcome' }>;

const same = (a: Sighting, b: Sighting) => a.x === b.x && a.y === b.y && a.direction === b.direction;

async function startServer(databaseUrl: string) {
  const child = fork(fileURLToPath(new URL('./restart-shard.ts', import.meta.url)), [databaseUrl]);
  const [port] = await once(child, 'message') as [number];
  return { child, port, startedAt: performance.now() };
}

function login(port: number, name: string): Promise<Welcome> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'http://loadtest', headers: { cookie: testCookie(name) } });
    socket.on('error', reject);
    socket.on('close', () => reject(new Error(`${name} was disconnected`)));
    socket.on('open', () => socket.send(JSON.stringify({ type: 'login', name })));
    socket.on('message', (data) => {
      const messages = JSON.parse(data.toString()) as ServerMessage[];
      const welcome = messages.find((m) => m.type === 'welcome');
      if (messages.some((m) => m.type === 'choose')) reject(new Error(`${name} was not saved`));
      if (welcome) resolve(welcome);
    });
  });
}

async function run(kind: 'normal' | 'kill'): Promise<boolean> {
  const map = await loadMap();
  const square = tilesIn(map.spawn).find((tile) => map.isOpen(tile))!;
  // Down the stairs, in the first room of the crypt, where no monster comes.
  const below = map.stairsAt(map.areas.find((area) => area.kind === 'stairs')!)!;
  const homes = [
    ...Array(CROWD).fill(square), ...[...spreadOut(map, square, PAIRS - PAIRS_BELOW), ...Array(PAIRS_BELOW).fill(below)].flatMap((home) => [home, home]),
  ];
  const witnessOf = (i: number) => (i < CROWD ? (i + 1) % CROWD : i ^ 1);
  const database = await createTestDatabase();
  const first = await startServer(database.url);
  await createSessions(database.url, homes.map((_, i) => botName(i)));
  const players = new Players();
  let second: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    await players.join(first.port, homes, map, { restless: false });
    const { bots } = players;
    // Where each bot was, and from when.
    const history = bots.map((bot, i) => {
      const witness = bots[witnessOf(i)]!;
      const seen = witness.neighbours.get(bot.id);
      if (!seen) throw new Error(`Nobody sees ${botName(i)}: ${bot.state}; its witness: ${witness.state}`);
      return [{ ...seen, at: performance.now() }];
    });
    for (const [i, bot] of bots.entries()) {
      bots[witnessOf(i)]!.watch(bot.id, (sighting) => {
        history[i]!.push({ ...sighting, at: performance.now() });
      });
    }
    // The history covers two snapshots, because a kill during the second must fall back to the first.
    const age = performance.now() - first.startedAt;
    await sleep(kind === 'kill' ? 2 * SNAPSHOT_MS - (age % SNAPSHOT_MS) + killAfterMs : 5_000);
    const stoppedAt = performance.now();
    if (kind === 'kill') first.child.kill('SIGKILL');
    else first.child.send('stop');
    const [code] = await once(first.child, 'exit');
    if (kind === 'normal' && code !== 0) throw new Error(`The server exited with ${code}`);
    await sleep(500); // the last messages may still be arriving
    players.close();

    const restartedAt = performance.now();
    second = await startServer(database.url);
    const { port } = second;
    const back = await Promise.all(bots.map((_, i) => login(port, botName(i))));
    console.log(`${kind}: 300 logged in again ${Math.round(performance.now() - restartedAt)} ms after starting`);

    const newCharacters = back.filter(({ id }, i) => id !== bots[i]!.id).length;
    if (newCharacters) throw new Error(`${newCharacters} came back as somebody else`);
    if (kind === 'normal') {
      const wrong = back.filter((place, i) => !same(place, history[i]!.at(-1)!)).length;
      console.log(`normal: ${300 - wrong} of 300 are exactly where they were last seen`);
      return wrong === 0;
    }
    // One moment must explain every place, or the snapshot mixed different times.
    let best = { matching: 0, ageMs: 0 };
    for (let ageMs = 0; ageMs <= MAX_LOSS_MS && stoppedAt - ageMs >= history[0]![0]!.at; ageMs += 10) {
      const at = stoppedAt - ageMs;
      const matching = back.filter((place, i) => history[i]!.some((seen, k, all) =>
        same(seen, place) && seen.at <= at + JITTER_MS && (all[k + 1]?.at ?? Infinity) >= at)).length;
      if (matching > best.matching) best = { matching, ageMs };
    }
    const at = stoppedAt - best.ageMs;
    for (const [i, place] of back.entries()) {
      if (history[i]!.some((seen, k, all) => same(seen, place) && seen.at <= at + JITTER_MS
        && (all[k + 1]?.at ?? Infinity) >= at)) continue;
      console.log(`${botName(i)} came back at`, place.x, place.y, place.direction, 'but was seen at',
        history[i]!.slice(-8).map((seen) => [seen.x, seen.y, seen.direction, Math.round(seen.at - stoppedAt)]));
    }
    const moved = back.filter((place, i) => !same(place, history[i]!.at(-1)!)).length;
    console.log(`kill: ${best.matching} of 300 are where they were at one moment, `
      + `${(best.ageMs / 1000).toFixed(1)} s before the kill; ${moved} had moved since`);
    return best.matching === 300;
  } finally {
    players.close();
    first.child.kill('SIGKILL');
    second?.child.kill('SIGKILL');
    await database.drop();
  }
}

const only = process.argv[2];
const killAfterMs = Number(process.argv[3] ?? 25) * 1000;
if (only && only !== 'normal' && only !== 'kill') throw new Error(`Unknown restart ${only}`);
const kinds = (['normal', 'kill'] as const).filter((kind) => !only || kind === only);
const results = await Promise.all(kinds.map((kind) => run(kind).catch((error: unknown) => {
  console.error(`${kind}:`, error);
  return false;
})));
console.log(results.every(Boolean) ? 'PASSED' : 'FAILED');
process.exit(results.every(Boolean) ? 0 : 1);
