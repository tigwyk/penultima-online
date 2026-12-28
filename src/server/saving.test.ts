import { fork } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { WebSocket } from 'ws';
import { testMap } from '../shared/test-map.ts';
import { ShardDatabase, WRITE_TIMEOUT_MS } from './database.ts';
import { reportGold } from './gold.ts';
import { SNAPSHOT_MS, Saver } from './saver.ts';
import { GROUND_MS, type ItemRecord } from './items.ts';
import { Simulation, type Changes, type CharacterRecord } from './simulation.ts';
import { startShard } from './start-shard.ts';
import { character, people } from './test-people.ts';
import { createTestDatabase } from './test-database.ts';
import { createSessions, testCookie } from './test-sessions.ts';
import { ANN, BOB, FOE, fightWorld, item, lair, told } from './test-fights.ts';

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

/** Saves Ann, who has one of everything, before a server starts. */
async function seedAnn(): Promise<void> {
  const seeding = await ShardDatabase.open(database.url);
  await createSessions(database.url, ['Ann']);
  const { characters, ...world } = people(['Ann']);
  await seeding.save({ time: 0, ...world, characters: characters.map((ann) => ({ ...ann, account: 1 })), removedItems: [], gold: [] });
  await seeding.close();
}

const start = (snapshotMs?: number) => startShard({
  host: '127.0.0.1', port: 0, publicUrl: ORIGIN, folder: null,
  sendLink: async () => {}, inviteOnly: false, behindProxy: false,
  databaseUrl: database.url, map: testMap(), ...(snapshotMs && { snapshotMs }),
});

async function play(port: number, name: string) {
  await createSessions(database.url, [name]);
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: ORIGIN, headers: { cookie: testCookie(name) } });
  const messages: { type: string }[] = [];
  socket.on('message', (data) => messages.push(...JSON.parse(data.toString())));
  await once(socket, 'open');
  socket.send(JSON.stringify({ type: 'login', name, choice: { tint: 180, template: 'warrior' } }));
  const find = (type: string) => messages.find((message) => message.type === type);
  await expect.poll(() => find('welcome')).toBeTruthy();
  return { welcome: find('welcome')!, send: (message: object) => socket.send(JSON.stringify(message)) };
}

const saved = async () => (await other.query<CharacterRecord>(
  'SELECT id, name, account, tint, x, y, z, direction, template, skills, attributes, health FROM characters ORDER BY id',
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
  // Carl and Dora swap these, so a trade that was saved half done would give both to one of them.
  const swapped = async () => (await savedItems()).filter(({ id }) => id === 201 || id === 202).map(({ owner }) => owner).join();
  const seen = new Set<string>();
  const last = await killWalkers(async () => {
    for (let i = 0; i < 50; i++) {
      seen.add(await swapped());
      await sleep(20);
    }
  });
  expect([...seen].sort()).toEqual(['3,4', '4,3']); // so trades were made, and saved
  expect(seen).toContain(await swapped());
  const [ann, bob] = await saved();
  expect(ann!.x).toBe(bob!.x);
  expect(ann!.x).toBeLessThanOrEqual(last + 1); // the final report may not have arrived
  expect(ann!.x).toBeGreaterThan(last / 2);
  const items = await savedItems();
  const total = (kind: string) => items.filter((item) => item.kind === kind)
    .reduce((sum, { amount }) => sum + amount, 0);
  expect([total('bag'), total('sword')]).toEqual([4, 2]);
  const gold = await reportGold(other);
  expect(gold.existing).toBe(total('gold'));
  expect(gold.logged).toBe(gold.existing);
  expect(gold.reasons.map(({ reason }) => reason)).toEqual(['purchase', 'sale', 'start', 'vanished']);
  expect(gold.reasons[0]!.destroyed).toBeGreaterThan(50);
  expect(items.find(({ id }) => id === 7)).toMatchObject({ bag: 5, owner: null }); // still in the bag
  expect(items.length).toBeGreaterThan(20); // the trail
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
  expect((await next.load()).characters).toEqual(before);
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
  const ann = sim.join('Ann', { tint: 180, template: 'warrior' });
  const writes: { changes: Changes; done: () => void }[] = [];
  const saver = new Saver(sim, {
    save: (changes) => new Promise((done) => writes.push({ changes, done })),
  }, 10);
  await expect.poll(() => writes.length).toBe(1);
  sim.step(ann, 1, true, 0);
  sim.tick(100);
  await sleep(50);
  expect(writes).toHaveLength(1);
  writes[0]!.done();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes.map(({ changes }) => changes.characters.map(({ x }) => x))).toEqual([[128], [129]]);
  const finished = saver.finish();
  writes[1]!.done();
  await expect.poll(() => writes.length).toBe(3);
  writes[2]!.done();
  expect(await finished).toBe(true);
  expect(writes[2]!.changes).toMatchObject({ characters: [], items: [], removedItems: [] });
});

test('a character whose tile was built over is moved to the starting area', async () => {
  const record: CharacterRecord = { ...character(1, 'Ann'), x: 40, y: 40, direction: 1 };
  const sim = new Simulation({
    random: () => 0.5, map: testMap({ blocked: [[40, 40]] }), characters: [record],
  });
  sim.join('Ann');
  expect(sim.takeChanges().characters).toEqual([{ ...record, x: 128, y: 128 }]);
  expect(sim.takeChanges().characters).toEqual([]);
});

const savedItems = async () => (await other.query<ItemRecord>(
  'SELECT id, kind, amount, owner, bag, slot, x, y, z, expires, maker, durability, maximum, corpse FROM items ORDER BY id',
)).rows;

test('items stay where they were after a restart, and their time on the ground carries on', async () => {
  await seedAnn();
  const first = await start();
  const ann = await play(first.port, 'Ann');
  await sleep(200);
  ann.send({ type: 'move', id: 1, amount: 30, to: { in: 'ground', x: 129, y: 128 } });
  ann.send({ type: 'move', id: 2, amount: 50, to: { in: 'pack', at: { x: 7, y: 9 } } });
  ann.send({ type: 'move', id: 4, amount: 1, to: { in: 'bag', id: 6, at: null } });
  ann.send({ type: 'move', id: 6, amount: 1, to: { in: 'bag', id: 5, at: { x: 3, y: 4 } } });
  ann.send({ type: 'move', id: 7, amount: 1, to: { in: 'worn' } });
  await sleep(300);
  await first.stop();
  const before = await savedItems();
  expect(before.map(({ kind, amount, owner, bag, slot }) => [kind, amount, owner, bag, slot])).toEqual([
    ['gold', 70, 1, null, null], ['ore', 50, 1, null, null], ['log', 20, 1, null, null],
    ['pickaxe', 1, null, 6, null], ['bag', 1, 1, null, null], ['bag', 1, null, 5, null],
    ['sword', 1, 1, null, 'right'], ['shield', 1, 1, null, null], ['bow', 1, 1, null, null],
    ['armour', 1, 1, null, null], ['gold', 30, null, null, null],
  ]);
  expect(before[5]).toMatchObject({ x: 3, y: 4 });
  expect(before[1]).toMatchObject({ x: 7, y: 9 });

  const database2 = await ShardDatabase.open(database.url);
  const world = await database2.load();
  await database2.close();
  expect(world.items.toSorted((a, b) => a.id - b.id)).toEqual(before);
  // The clock of the new process starts anywhere; only time in the world counts.
  const sim = new Simulation({ random: () => 0.5, map: testMap(), ...world });
  sim.tick(5_000_000);
  const left = before[10]!.expires! - world.time;
  expect(left).toBeGreaterThan(GROUND_MS - 5_000);
  sim.tick(5_000_000 + left - 1);
  expect(sim.takeChanges().removedItems).toEqual([]);
  // Not at the exact moment: these are fractions, and rounding can make it a hair too early.
  sim.tick(5_000_000 + left + 1);
  expect(sim.takeChanges().removedItems).toEqual([11]);
  sim.join('Ann');
  expect(sim.tick(5_000_000 + left + 1).find(({ message }) => message.type === 'load')?.message)
    .toMatchObject({ weight: 20_300 - 60 }); // without the gold on the ground
});

test('an item that no longer exists is removed from the database', async () => {
  await seedAnn();
  const shard = await start(100);
  const ann = await play(shard.port, 'Ann');
  ann.send({ type: 'move', id: 1, amount: 30, to: { in: 'ground', x: 129, y: 128 } });
  await expect.poll(savedItems).toHaveLength(11);
  ann.send({ type: 'move', id: 11, amount: 30, to: { in: 'stack', id: 1 } });
  await expect.poll(savedItems).toHaveLength(10);
  expect((await savedItems())[0]).toMatchObject({ id: 1, amount: 100, owner: 1 });
  await shard.stop();
});

test('failed writes lose no moved or removed item', async () => {
  const saves: Changes[] = [];
  let works = false;
  const sim = new Simulation({ random: () => 0.5, map: testMap(), ...people(['Ann']) });
  const ann = sim.join('Ann');
  sim.move(ann, 1, 30, { in: 'ground', x: 129, y: 128 });
  sim.tick(100);
  const saver = new Saver(sim, {
    save: async (changes) => {
      if (!works) throw new Error('No');
      saves.push(changes);
    },
  }, 10);
  await expect.poll(() => vi.mocked(console.error).mock.calls.length).toBeGreaterThan(1);
  sim.move(ann, 11, 30, { in: 'stack', id: 1 });
  sim.tick(200);
  works = true;
  expect(await saver.finish()).toBe(true);
  expect(saves[0]!.removedItems).toEqual([11]);
  expect(saves[0]!.items.map(({ id, amount }) => [id, amount]).slice(0, 3)).toEqual([[1, 100]]);
});

test('worn items that change places between two snapshots are saved', async () => {
  await seedAnn();
  const shard = await start(150);
  const ann = await play(shard.port, 'Ann');
  const wear = (id: number) => ann.send({ type: 'move', id, amount: 1, to: { in: 'worn' } });
  const takeOff = (id: number) => ann.send({ type: 'move', id, amount: 1, to: { in: 'pack', at: null } });
  const worn = async () => (await savedItems()).filter(({ slot }) => slot).map(({ kind }) => kind);
  wear(9);
  await expect.poll(worn).toEqual(['bow']);
  takeOff(9);
  wear(7);
  await expect.poll(worn).toEqual(['sword']);
  takeOff(7);
  wear(9);
  await expect.poll(worn).toEqual(['bow']);
  expect(console.error).not.toHaveBeenCalled();
  await shard.stop();
});

test('skills, attributes and gear survive a restart, and the choice is not offered again', async () => {
  const first = await ShardDatabase.open(database.url);
  const sim = new Simulation({ random: () => 0, map: testMap(), ...await first.load() });
  const ann = sim.join('Ann', { tint: 77, template: 'smith' });
  for (let i = 0; i < 25; i++) sim.useSkill(ann, 'mining', { from: 0, sure: 100 });
  const before = sim.takeChanges();
  await first.save(before);
  // As if a skill had been added to the game after this save.
  await other.query("UPDATE characters SET skills = skills - 'archery'");
  await first.close();

  const second = await ShardDatabase.open(database.url);
  const world = await second.load();
  await second.close();
  expect(world.characters).toEqual(before.characters);
  expect(world.characters[0]).toMatchObject({
    template: 'smith', skills: { mining: 525, archery: 0 }, attributes: { strength: 75 },
  });
  expect(world.items.toSorted((a, b) => a.id - b.id)).toEqual(before.items);
  const again = new Simulation({ random: () => 0, map: testMap(), ...world });
  expect(again.undecided('Ann')).toBeNull();
  again.join('Ann', { tint: 1, template: 'archer' });
  expect(again.takeChanges()).toMatchObject({ characters: [], items: [] });
});

test('areas stay used and carry on regrowing after a restart, also when a write failed', async () => {
  const map = testMap({ sources: [[129, 128, 'rock']] });
  const first = await ShardDatabase.open(database.url);
  const sim = new Simulation({ random: () => 0, map, ...await first.load() });
  const ann = sim.join('Ann', { tint: 77, template: 'smith' });
  const PICKAXE = 2; // after the gold
  sim.use(ann, PICKAXE, { x: 129, y: 128 });
  let now = 0;
  while (now < 60_000) sim.tick(now += 100); // until it is empty
  let works = false;
  const saver = new Saver(sim, {
    save: async (changes) => {
      if (!works) throw new Error('No');
      await first.save(changes);
    },
  }, 10);
  await expect.poll(() => vi.mocked(console.error).mock.calls.length).toBeGreaterThan(1);
  works = true;
  expect(await saver.finish()).toBe(true);
  await first.close();

  const second = await ShardDatabase.open(database.url);
  const world = await second.load();
  await second.close();
  expect(world.resources).toMatchObject([{ x: 16, y: 16, source: 'rock' }]);
  const { full } = world.resources[0]!;
  expect(full).toBeGreaterThan(world.time + 18 * 60_000);
  const again = new Simulation({ random: () => 0, map, ...world });
  expect(again.join('Ann')).toBe(ann);
  again.tick(9_000_000);
  const why = (time: number) => {
    again.use(ann, PICKAXE, { x: 129, y: 128 });
    return again.tick(time).find(({ message }) => message.type === 'rest' || message.type === 'work')?.message;
  };
  expect(why(9_000_100)).toMatchObject({ type: 'rest', reason: 'empty' });
  expect(why(9_000_000 + 5 * 60_000)).toMatchObject({ type: 'work' });
});

test('an exceptional item still names its maker after a restart', async () => {
  const map = testMap({ sources: [[129, 128, 'anvil']] });
  const first = await ShardDatabase.open(database.url);
  const sim = new Simulation({ random: () => 0, map, ...await first.load() });
  const ann = sim.join('Ann', { tint: 77, template: 'smith' });
  sim.tick(0);
  const changes = sim.takeChanges();
  const log = { ...changes.items[0]!, id: 50, kind: 'log' as const, amount: 2 };
  await first.save({ ...changes, items: [...changes.items, log] });
  const again = new Simulation({ random: () => 0, map, ...await first.load() });
  again.join('Ann');
  again.craft(ann, 'pickaxe', { x: 129, y: 128 });
  for (let now = 0; now < 3_000; now += 100) again.tick(now);
  const saver = new Saver(again, first);
  expect(await saver.finish()).toBe(true);
  await first.close();

  const second = await ShardDatabase.open(database.url);
  const { items } = await second.load();
  await second.close();
  expect(items.filter(({ kind }) => kind === 'pickaxe').map(({ maker }) => maker).sort()).toEqual(['Ann', null]);
  expect(items.find(({ kind }) => kind === 'ingot')).toMatchObject({ amount: 4, maker: null });
  expect(items.some(({ kind }) => kind === 'log')).toBe(false);
});

test('wear and the maximum survive a restart, and older items count as new', async () => {
  const map = testMap({ sources: [[129, 128, 'rock']] });
  const first = await ShardDatabase.open(database.url);
  const sim = new Simulation({ random: () => 0, map, ...await first.load() });
  const ann = sim.join('Ann', { tint: 77, template: 'smith' });
  const PICKAXE = 2, AXE = 3; // after the gold
  sim.use(ann, PICKAXE, { x: 129, y: 128 });
  for (let now = 0; now < 7_000; now += 100) sim.tick(now);
  const changes = sim.takeChanges();
  const pickaxe = changes.items.find(({ id }) => id === PICKAXE)!;
  expect(pickaxe).toMatchObject({ durability: 147, maximum: 150 });
  await first.save({
    ...changes,
    items: changes.items.map((item) => (item.id === PICKAXE ? { ...item, maximum: 148 }
      : item.id === AXE ? { ...item, durability: null, maximum: null } : item)),
  });
  await first.close();

  const second = await ShardDatabase.open(database.url);
  const world = await second.load();
  await second.close();
  expect(world.items.find(({ id }) => id === PICKAXE)).toMatchObject({ durability: 147, maximum: 148 });
  const again = new Simulation({ random: () => 0, map, ...world });
  again.join('Ann');
  const items = again.tick(0).flatMap(({ message }) => (message.type === 'items' ? message.items : []));
  expect(items.find(({ id }) => id === PICKAXE)).toMatchObject({ durability: 147, maximum: 148 });
  expect(items.find(({ id }) => id === AXE)).toMatchObject({ durability: 150, maximum: 150 });
});

test('a snapshot that has to be tried again logs its gold once', async () => {
  const shard = await ShardDatabase.open(database.url);
  const sim = new Simulation({ random: () => 0, map: testMap(), ...await shard.load() });
  sim.join('Ann', { tint: 1, template: 'smith' });
  let attempts = 0;
  const saver = new Saver(sim, {
    save: async (changes) => {
      if (++attempts === 1) throw new Error('The database is away');
      if (attempts === 2) sim.join('Bob', { tint: 1, template: 'smith' }); // while the first is being written
      await shard.save(changes);
    },
  }, 20);
  await expect.poll(() => attempts).toBeGreaterThan(3);
  expect(await saver.finish()).toBe(true);
  await shard.close();
  expect(await reportGold(other)).toEqual({
    reasons: [{ reason: 'start', created: 200, destroyed: 0 }], logged: 200, existing: 200,
  });
});

test('gold from before the log is entered in it once', async () => {
  await seedAnn();
  const migration = await readFile(new URL('../../migrations/008-gold-log.sql', import.meta.url), 'utf8');
  await other.query('DROP TABLE gold_log');
  await other.query(migration);
  expect(await reportGold(other)).toEqual({
    reasons: [{ reason: 'before the log', created: 100, destroyed: 0 }], logged: 100, existing: 100,
  });
});

test('ghosts, corpses, what is in them, whose they are and how long they last survive a restart', async () => {
  const w = fightWorld({
    items: [item(1, 'bow', { slot: 'right' }), item(4, 'arrow', { amount: 500 }), item(5, 'armour', { slot: 'body' }), item(2, 'bag', { owner: BOB }), item(3, 'gold', { owner: null, bag: 2, amount: 40 })],
    change: ([ann, bob]) => {
      ann!.x = 139;
      Object.assign(ann!.skills, { archery: 1_000, tactics: 1_000 });
      bob!.health = 1;
    },
    map: { spawnAreas: [lair()] },
  });
  // The monster notices only Bob, who cannot take a blow. Ann shoots it from afar.
  for (let i = 0; i < 2_000 && w.corpses().length < 2; i++) {
    if (w.corpses().length === 1) w.do(ANN, { type: 'attack', id: FOE });
    w.run();
  }
  expect(w.saved.get(BOB)!.health).toBe(0);
  const known = { items: [...w.known.values()], characters: [...w.saved.values()] };
  expect(known.items.filter(({ kind }) => kind === 'corpse').map(({ corpse }) => corpse!.of).sort()).toEqual(['person', 'skeleton']);
  const first = await ShardDatabase.open(database.url);
  await first.save({ time: w.now, ...known, resources: [], removedItems: [], gold: [] });
  await first.close();

  const second = await ShardDatabase.open(database.url);
  const world = await second.load();
  await second.close();
  const byId = <T extends { id: number }>(records: T[]) => records.toSorted((a, b) => a.id - b.id);
  expect(byId(world.items)).toEqual(byId(known.items));
  expect(byId(world.characters)).toEqual(byId(known.characters));

  const sim = new Simulation({ random: () => 0.5, map: testMap(), ...world });
  const bob = sim.join('Bob');
  const messages = sim.tick(0);
  const mine = world.items.find(({ corpse }) => corpse?.owner === bob && corpse.of === 'person')!;
  expect(told(messages, bob, 'health')[0]!.health).toBe(0);
  expect(told(messages, bob, 'remains')).toEqual([{ type: 'remains', at: { x: mine.x, y: mine.y }, left: mine.expires! - world.time }]);
  // Still only for Ann, for as long as before.
  const slain = world.items.find(({ corpse }) => corpse?.of === 'skeleton')!;
  expect(slain.corpse).toMatchObject({ owner: ANN, heir: 'Ann' });
  expect(slain.corpse!.until! - world.time).toBeGreaterThan(110_000);
});
