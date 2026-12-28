import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { WebSocket } from 'ws';
import { testMap } from '../shared/test-map.ts';
import { ShardDatabase, WRITE_TIMEOUT_MS } from './database.ts';
import { SNAPSHOT_MS, Saver } from './saver.ts';
import { Simulation, type CharacterRecord } from './simulation.ts';
import { startShard } from './start-shard.ts';
import { createTestDatabase } from './test-database.ts';

const ORIGIN = 'http://game.test';
let database: Awaited<ReturnType<typeof createTestDatabase>>;
/** A second connection, for looking and for causing trouble. */
let other: pg.Client;

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  database = await createTestDatabase();
  other = new pg.Client(database.url);
  other.on('error', () => {});
  await other.connect();
});
afterEach(async () => {
  await other.end();
  await database.drop();
});

const start = (snapshotMs?: number) => startShard({
  host: '127.0.0.1', port: 0, origins: [ORIGIN], devLogin: true,
  databaseUrl: database.url, map: testMap(), ...(snapshotMs && { snapshotMs }),
});

async function play(port: number, name: string) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: ORIGIN });
  const messages: { type: string }[] = [];
  socket.on('message', (data) => messages.push(...JSON.parse(data.toString())));
  await once(socket, 'open');
  socket.send(JSON.stringify({ type: 'login', name }));
  const find = (type: string) => messages.find((message) => message.type === type);
  await expect.poll(() => find('welcome')).toBeTruthy();
  return { welcome: find('welcome')!, send: (message: object) => socket.send(JSON.stringify(message)) };
}

const saved = async () => (await other.query<CharacterRecord>(
  'SELECT id, name, tint, x, y, z, direction FROM characters ORDER BY id',
)).rows;

test('a crash can cost at most a minute', () => {
  expect(SNAPSHOT_MS + WRITE_TIMEOUT_MS).toBeLessThanOrEqual(60_000);
});

test('after a normal restart, characters are exactly as they were', async () => {
  const first = await start();
  const ann = await play(first.port, 'Ann');
  await play(first.port, "Bob O'Neil");
  for (const direction of [1, 1, 3]) ann.send({ type: 'step', direction, run: true, epoch: 0 });
  await sleep(900);
  expect(await first.stop()).toBe(true);

  const second = await start();
  const again = await play(second.port, 'ann');
  expect(again.welcome).toEqual({ ...ann.welcome, x: 130, y: 129, direction: 3 });
  await second.stop();
  expect((await saved()).map(({ name }) => name)).toEqual(['Ann', "Bob O'Neil"]);
});

/** Lets the walkers run, and returns the last tile they reported before being killed. */
async function killWalkers(beforeKill: (x: () => number) => Promise<void>): Promise<number> {
  const child = fork(fileURLToPath(new URL('./test-walkers.ts', import.meta.url)), [database.url, '100']);
  let x = 0;
  child.on('message', (tile) => { x = tile as number; });
  await expect.poll(() => x, { timeout: 5_000 }).toBeGreaterThan(0);
  await beforeKill(() => x);
  child.kill('SIGKILL');
  await once(child, 'exit');
  return x;
}

test('after a forced kill, everyone is back at one shared, recent moment', async () => {
  const last = await killWalkers(() => sleep(1_000));
  const [ann, bob] = await saved();
  expect(ann!.x).toBe(bob!.x);
  expect(ann!.x).toBeLessThanOrEqual(last + 1); // the final report may not have arrived
  expect(ann!.x).toBeGreaterThan(last / 2);
}, 15_000);

test('a kill during a write leaves the previous snapshot, and the lock is freed', async () => {
  let before: CharacterRecord[] = [];
  await killWalkers(async (x) => {
    await sleep(500);
    // Bob's row stays locked, so the next write gets stuck between Ann and Bob.
    await other.query('BEGIN');
    await other.query("SELECT * FROM characters WHERE name = 'Bob' FOR UPDATE");
    before = await saved();
    const from = x();
    await expect.poll(x, { timeout: 5_000 }).toBeGreaterThan(from + 30);
    const { rows } = await other.query(
      "SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%INSERT INTO characters%'",
    );
    expect(rows).toHaveLength(1);
  });
  await other.query('COMMIT');
  const next = await ShardDatabase.open(database.url);
  expect(before[0]!.x).toBe(before[1]!.x);
  expect(await next.load()).toEqual(before);
  await next.close();
}, 20_000);

test('a second server waits, then continues from the final snapshot of the first', async () => {
  const first = await start();
  const ann = await play(first.port, 'Ann');
  let started = false;
  const waiting = start().then((shard) => { started = true; return shard; });
  await sleep(1_200);
  expect(started).toBe(false);
  ann.send({ type: 'step', direction: 1, run: true, epoch: 0 });
  await sleep(300);
  await first.stop();
  const second = await waiting;
  expect((await play(second.port, 'Ann')).welcome).toMatchObject({ x: 129, y: 128 });
  await second.stop();
}, 15_000);

test('failed writes lose nothing once writing works again', async () => {
  const shard = await start(100);
  await play(shard.port, 'Ann');
  await expect.poll(saved).toHaveLength(1);
  await other.query('ALTER TABLE characters RENAME TO away');
  const bob = await play(shard.port, 'Bob');
  await expect.poll(() => vi.mocked(console.error).mock.calls.length).toBeGreaterThan(1);
  bob.send({ type: 'step', direction: 1, run: true, epoch: 0 });
  await other.query('ALTER TABLE away RENAME TO characters');
  await expect.poll(saved).toMatchObject([{ name: 'Ann', x: 128 }, { name: 'Bob', x: 129 }]);
  await shard.stop();
}, 15_000);

test('losing the lock stops the shard without another write', async () => {
  const shard = await start();
  await play(shard.port, 'Ann');
  await other.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
    WHERE datname = current_database() AND pid <> pg_backend_pid()`);
  expect(await shard.failed).toBeInstanceOf(Error);
  expect(await saved()).toEqual([]);
  await expect(play(shard.port, 'Bob')).rejects.toThrow();
  const next = await start(); // nothing holds the lock any more
  await next.stop();
});

test('only one snapshot is written at a time, and later changes go into the next', async () => {
  const sim = new Simulation({ random: () => 0.5, map: testMap() });
  const ann = sim.join('Ann');
  const writes: { records: CharacterRecord[]; done: () => void }[] = [];
  const saver = new Saver(sim, {
    save: (records) => new Promise((done) => writes.push({ records, done })),
  }, 10);
  await expect.poll(() => writes.length).toBe(1);
  sim.step(ann, 1, true, 0);
  sim.tick(100);
  await sleep(50);
  expect(writes).toHaveLength(1);
  writes[0]!.done();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes.map(({ records }) => records.map(({ x }) => x))).toEqual([[128], [129]]);
  const finished = saver.finish();
  writes[1]!.done();
  expect(await finished).toBe(true);
  expect(writes).toHaveLength(2); // nothing changed since
});

test('a character whose tile was built over is moved to the starting area', async () => {
  const record: CharacterRecord = { id: 1, name: 'Ann', tint: 5, x: 40, y: 40, z: 0, direction: 1 };
  const sim = new Simulation({
    random: () => 0.5, map: testMap({ blocked: [[40, 40]] }), characters: [record],
  });
  sim.join('Ann');
  expect(sim.takeChanges()).toEqual([{ ...record, x: 128, y: 128 }]);
  expect(sim.takeChanges()).toEqual([]);
});
