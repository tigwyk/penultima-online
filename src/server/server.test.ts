import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import type { ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import type { Account } from './accounts.ts';
import { startServer, type GameServer, type ServerOptions } from './server.ts';
import { Simulation } from './simulation.ts';
import { testCookie, testSession } from './test-sessions.ts';
import { openWeb, type Web } from './web.ts';
import { looksFrom, type Looks } from '../shared/looks.ts';

const ORIGIN = 'http://game.test';
const CHOICE = { looks: looksFrom(180), template: 'warrior' } as const;
/** Everyone here has an account, by the first word of the name. */
const people = ['ann', 'bob', 'cid', 'dee'];
let changes: Partial<Account>;
const accounts = {
  of: async (session: string) => {
    const id = people.findIndex((name) => testSession(name) === session) + 1;
    return id ? { id, email: '', admin: false, agreed: true, ban: null, muted: [], ...changes } : null;
  },
  mute: async () => {}, unmute: async () => {}, report: async () => {}, moderate: async () => {},
};
let web: Web;
let server: GameServer;
let simulation: Simulation;

async function start(world: Simulation, limits: Pick<ServerOptions, 'maxPlayers' | 'maxPerAddress'> = {}) {
  simulation = world;
  web = await openWeb({ host: '127.0.0.1', port: 0, publicUrl: ORIGIN, folder: null });
  server = startServer({ web, accounts, simulation, heartbeatMs: 50, ...limits });
  web.state = 'running';
}
async function stop() {
  await server.close();
  await web.close();
}
beforeEach(async () => {
  changes = {};
  await start(new Simulation({ random: Math.random, map: testMap() }));
});
afterEach(stop);

async function connect(who = 'ann', origin = ORIGIN, autoPong = true) {
  const socket = new WebSocket(`ws://127.0.0.1:${web.port}/ws`, { origin, autoPong, headers: { cookie: testCookie(who) } });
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
  const client = await connect(name.split(' ')[0]);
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
  await stop();
  const ids = Array.from({ length: 30 }, (_, i) => i + 1);
  await start(new Simulation({
    random: Math.random, map: testMap(),
    items: ids.map((id) => ({
      id, kind: 'bow', amount: 1, owner: null, bag: null, slot: null, x: 128, y: 128, z: 0,
      expires: 1e9, maker: null, durability: 150, maximum: 150,
    })),
  }));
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
  const dead = await connect('dee', ORIGIN, false);
  dead.send({ type: 'login', name: 'Dee', choice: CHOICE });
  expect((await dead.closed).code).toBe(1006);
  expect(annClosed).toBe(false);
});

test('pages from elsewhere cannot connect', async () => {
  await expect(connect('ann', 'http://evil.test')).rejects.toThrow('401');
});

test.each([
  ['nobody', {}, 4003],
  ['ann', { ban: { reason: 'Rude', until: null } }, 4004],
  ['ann', { agreed: false }, 1008],
])('%s with %o cannot enter', async (who, change, code) => {
  changes = change;
  const client = await connect(who);
  client.send({ type: 'login', name: 'Ann', choice: CHOICE });
  expect((await client.closed).code).toBe(code);
  expect([client.count('welcome'), simulation.everyone()]).toEqual([0, []]);
});

test('nobody enters whose session ends while it is being checked', async () => {
  const client = await connect();
  const { of } = accounts;
  let release = () => {};
  accounts.of = (session) => new Promise((resolve) => { release = () => { void of(session).then(resolve); }; });
  client.send({ type: 'login', name: 'Ann', choice: CHOICE });
  await sleep(50);
  const stale = release;
  server.kick({ account: 1 }, 4004, 'Banned');
  accounts.of = async () => null;
  stale();
  expect((await client.closed).code).toBe(4003);
  accounts.of = of;
});

test('the character of someone else cannot be entered', async () => {
  await login('Ann');
  const bob = await connect('bob');
  bob.send({ type: 'login', name: 'ann' });
  await bob.receive('denied').toEqual({ type: 'denied', reason: 'taken' });
  expect((await bob.closed).code).toBe(1008);
});

test('two characters of one account are never in the world together', async () => {
  const clients = await Promise.all([connect(), connect()]);
  for (const [i, client] of clients.entries()) client.send({ type: 'login', name: i ? 'Ann Two' : 'Ann', choice: CHOICE });
  await expect.poll(() => clients.map((client) => client.count('welcome') + client.count('denied'))).toEqual([1, 1]);
  expect(simulation.everyone()).toHaveLength(1);
  const denied = clients.find((client) => client.count('denied'))!.find('denied');
  expect(denied).toMatchObject({ reason: 'playing', name: simulation.everyone()[0]!.name });
});

test('a full world lets nobody new in, but whoever is still in it and admins', async () => {
  await stop();
  await start(new Simulation({ random: Math.random, map: testMap() }), { maxPlayers: 1 });
  const ann = await login('Ann');
  ann.close();
  await ann.closed;
  const bob = await login('Bob');
  await login('Ann'); // she still lingered
  const cid = await connect('cid');
  cid.send({ type: 'login', name: 'Cid' });
  await cid.receive('denied').toMatchObject({ reason: 'crowded' });
  expect((await cid.closed).code).toBe(1008);
  changes = { admin: true };
  await login('Dee');
  expect(bob.count('welcome')).toBe(1);
});

test('one network has only so many connections, and gets its place back', async () => {
  await stop();
  await start(new Simulation({ random: Math.random, map: testMap() }), { maxPerAddress: 2 });
  const ann = await login('Ann');
  await login('Bob');
  const third = await connect('cid');
  expect(await third.closed).toEqual({ code: 1008, reason: 'Too many connections from your network' });
  ann.close();
  await ann.closed;
  await expect.poll(async () => {
    const cid = await connect('cid');
    return Promise.race([cid.closed.then(() => 'refused'), new Promise((resolve) => { setTimeout(resolve, 100, 'open'); })]);
  }).toBe('open');
});

test('an old page is told so before anything else', async () => {
  web.version = '/assets/new.js';
  const old = await connect('nobody');
  old.send({ type: 'login', name: 'Ann', version: '/assets/old.js' });
  expect(await old.closed).toEqual({ code: 4005, reason: '/assets/new.js' });
});

test('a restart is counted down, also for those who come later, and can be cancelled', async () => {
  const ann = await login('Ann');
  let ended = false;
  server.planRestart(100, () => { ended = true; });
  await ann.receive('restart').toEqual({ type: 'restart', seconds: 100 });
  const bob = await login('Bob');
  await bob.receive('restart').toMatchObject({ seconds: expect.closeTo(100, -1) });
  server.planRestart(null, () => {});
  await expect.poll(() => bob.count('restart')).toBe(2);
  server.planRestart(0.2, () => { ended = true; });
  await expect.poll(() => simulation.closing).toBe(true);
  await expect.poll(() => ended).toBe(true);
  await server.close();
  expect((await ann.closed).code).toBe(1012);
});

test('an unknown name is asked for a choice first, and only once', async () => {
  const ann = await connect();
  ann.send({ type: 'login', name: 'Ann' });
  await ann.receive('choose').toEqual({ type: 'choose', looks: null, start: true });
  expect(ann.count('welcome')).toBe(0);
  ann.send({ type: 'login', name: 'Ann', choice: { looks: looksFrom(120), template: 'smith' } });
  await ann.receive('welcome').toMatchObject({ name: 'Ann', looks: looksFrom(120) });
  const again = await connect();
  again.send({ type: 'login', name: 'Ann' });
  await again.receive('welcome').toMatchObject({ looks: looksFrom(120) });
  expect(again.count('choose')).toBe(0);
});

test('looks alone are not enough for a new character, and others see the ones it chose', async () => {
  const bob = await login('Bob');
  const ann = await connect();
  const looks: Looks = { ...looksFrom(0), hair: 'long', beard: 'full', top: 'robe' };
  ann.send({ type: 'login', name: 'Ann', choice: { looks } });
  await ann.receive('choose').toEqual({ type: 'choose', looks: null, start: true });
  ann.send({ type: 'login', name: 'Ann', choice: { looks, template: 'smith' } });
  await bob.receive('enter').toMatchObject({ name: 'Ann', looks });
  await ann.receive('enter').toMatchObject({ name: 'Bob', looks: CHOICE.looks });
});

test('nothing can be done before the choice is made', async () => {
  const ann = await connect();
  ann.send({ type: 'login', name: 'Ann' });
  await ann.receive('choose').toBeDefined();
  ann.send({ type: 'say', text: 'Hello' });
  expect(await ann.closed).toEqual({ code: 1008, reason: 'Log in first' });
});
