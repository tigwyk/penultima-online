import { afterEach, beforeEach, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import type { ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import { startServer } from './server.ts';
import { Simulation } from './simulation.ts';

const ORIGIN = 'http://game.test';
const CHOICE = { tint: 180, template: 'warrior' } as const;
const options = {
  host: '127.0.0.1', port: 0, origins: [ORIGIN], devLogin: true,
  heartbeatMs: 50,
  get simulation() { return new Simulation({ random: Math.random, map: testMap() }); },
};
let server: Awaited<ReturnType<typeof startServer>>;

beforeEach(async () => {
  server = await startServer(options);
});
afterEach(() => server.close());

async function connect(origin = ORIGIN, autoPong = true) {
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, { origin, autoPong });
  const messages: ServerMessage[] = [];
  socket.on('message', (data) => messages.push(...JSON.parse(data.toString())));
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    socket.on('close', (code, reason) => resolve({ code, reason: reason.toString() }));
  });
  await new Promise((resolve, reject) => {
    socket.on('open', resolve);
    socket.on('error', reject);
  });
  return {
    closed,
    send: (message: unknown) =>
      socket.send(typeof message === 'string' ? message : JSON.stringify(message)),
    close: () => socket.close(),
    receive: <T extends ServerMessage['type']>(type: T) => expect.poll(
      () => messages.find((message) => message.type === type),
    ),
    count: (type: ServerMessage['type']) => messages.filter((message) => message.type === type).length,
    find: <T extends ServerMessage['type']>(type: T) =>
      messages.find((message) => message.type === type) as Extract<ServerMessage, { type: T }>,
  };
}

async function login(name: string) {
  const client = await connect();
  client.send({ type: 'login', name, choice: CHOICE });
  await client.receive('welcome').toBeDefined();
  return client;
}

test('two players see each other arrive and walk, and one who disconnects lingers', async () => {
  const ann = await login('Ann');
  const bob = await login('Bob');
  await ann.receive('enter').toMatchObject({ name: 'Bob' });
  await bob.receive('enter').toMatchObject({ name: 'Ann' });

  const start = ann.find('welcome');
  ann.send({ type: 'step', direction: 0, run: false, epoch: 0 });
  await bob.receive('step').toMatchObject({ id: start.id, z: 0 });

  ann.close();
  await ann.closed;
  const back = await login('Ann');
  expect(back.find('welcome')).toMatchObject({ id: start.id, x: start.x + 1, y: start.y - 1 });
  await back.receive('enter').toMatchObject({ name: 'Bob' });
  await login('Cid');
  await bob.receive('enter').toMatchObject({ name: 'Ann' });
  expect([bob.count('leave'), bob.count('enter')]).toEqual([0, 2]); // Ann once, and Cid
});

test('when two grab the same item at the same moment, exactly one gets it', async () => {
  await server.close();
  const ids = Array.from({ length: 30 }, (_, i) => i + 1);
  const simulation = new Simulation({
    random: Math.random, map: testMap(),
    items: ids.map((id) => ({
      id, kind: 'bow', amount: 1, owner: null, bag: null, slot: null, x: 128, y: 128, z: 0,
      expires: 1e9, maker: null, durability: 150, maximum: 150,
    })),
  });
  server = await startServer({ ...options, simulation });
  const players = [await login('Ann'), await login('Bob')];
  for (const id of ids) {
    // Whoever sends first changes, so that neither always wins by that.
    for (const player of id % 2 ? players : players.toReversed()) {
      player.send({ type: 'move', id, amount: 1, to: { in: 'pack', at: null } });
    }
    await expect.poll(() => players[0]!.count('refused') + players[1]!.count('refused')).toBe(id);
  }
  const owners = simulation.takeChanges().items.filter(({ id }) => id <= 30).map(({ owner }) => owner);
  expect(owners).toHaveLength(30);
  // Each was refused exactly what the other has. In one tick, whoever joined first is served first.
  for (const player of players) {
    expect(owners.filter((owner) => owner === player.find('welcome').id)).toHaveLength(30 - player.count('refused'));
  }
  expect((players[0]!.find('refused') ?? players[1]!.find('refused')).reason).toBe('gone');
});

test.each([
  ['not JSON', 'hello'],
  ['an unknown message', '{"type":"fly"}'],
  ['a step before login', '{"type":"step","direction":1,"run":false,"epoch":0}'],
])('%s closes only the connection that sent it', async (_what, text) => {
  const ann = await login('Ann');
  const bad = await connect();
  bad.send(text);
  expect((await bad.closed).code).toBe(1008);
  await login('Bob');
  await ann.receive('enter').toMatchObject({ name: 'Bob' });
});

test('an oversized message closes the connection', async () => {
  const ann = await login('Ann');
  ann.send('x'.repeat(5000));
  expect((await ann.closed).code).toBe(1009);
  await login('Bob');
});

test('a flood of messages closes the connection', async () => {
  const ann = await login('Ann');
  for (let i = 0; i < 100; i++) ann.send({ type: 'step', direction: 1, run: true, epoch: 0 });
  expect(await ann.closed).toEqual({ code: 1008, reason: 'Too many messages' });
});

test('a second login replaces the first', async () => {
  const first = await login('Ann');
  const second = await login('ann');
  expect((await first.closed).code).toBe(4001);
  expect(second.find('welcome').id).toBe(first.find('welcome').id);
  await login('Bob');
  await second.receive('enter').toMatchObject({ name: 'Bob' }); // still in the world
});

test('when logins arrive together there is still one character, played by one of them', async () => {
  const bob = await login('Bob');
  const clients = await Promise.all(Array.from({ length: 5 }, () => connect()));
  let replaced = 0;
  for (const client of clients) {
    void client.closed.then(({ code }) => { if (code === 4001) replaced++; });
    client.send({ type: 'login', name: 'Ann', choice: CHOICE });
  }
  await expect.poll(() => replaced).toBe(4);
  await login('Cid');
  await expect.poll(() => bob.count('enter')).toBe(2); // Ann once, and Cid
  expect(bob.count('leave')).toBe(0);
});

test('a connection that no longer answers is closed, and others are not', async () => {
  const ann = await login('Ann');
  let annClosed = false;
  void ann.closed.then(() => { annClosed = true; });
  const dead = await connect(ORIGIN, false);
  dead.send({ type: 'login', name: 'Dee', choice: CHOICE });
  expect((await dead.closed).code).toBe(1006);
  expect(annClosed).toBe(false);
});

test('pages from elsewhere cannot connect', async () => {
  await expect(connect('http://evil.test')).rejects.toThrow('401');
});

test('the development login needs a local address', async () => {
  await expect(startServer({ ...options, host: '0.0.0.0' })).rejects.toThrow('development login');
});

test('an unknown name is asked for a choice first, and only once', async () => {
  const ann = await connect();
  ann.send({ type: 'login', name: 'Ann' });
  await ann.receive('choose').toEqual({ type: 'choose', tint: null });
  expect(ann.count('welcome')).toBe(0);
  ann.send({ type: 'login', name: 'Ann', choice: { tint: 12, template: 'smith' } });
  await ann.receive('welcome').toMatchObject({ name: 'Ann', tint: 12 });
  const again = await connect();
  again.send({ type: 'login', name: 'Ann' });
  await again.receive('welcome').toMatchObject({ tint: 12 });
  expect(again.count('choose')).toBe(0);
});

test('nothing can be done before the choice is made', async () => {
  const ann = await connect();
  ann.send({ type: 'login', name: 'Ann' });
  await ann.receive('choose').toBeDefined();
  ann.send({ type: 'say', text: 'Hello' });
  expect(await ann.closed).toEqual({ code: 1008, reason: 'Log in first' });
});
