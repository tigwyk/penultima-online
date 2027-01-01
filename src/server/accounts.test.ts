import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { WebSocket } from 'ws';
import type { ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import { Accounts, CHAT_KEPT_MS, LINK_MS, REPORT_KEPT_MS, SESSION_MS, cleanEmail, type ChatLine } from './accounts.ts';
import { ChatLog } from './chat-log.ts';
import { claim } from './claim.ts';
import { ShardDatabase } from './database.ts';
import { reportGold } from './gold.ts';
import { startShard, type ShardOptions } from './start-shard.ts';
import { createTestDatabase } from './test-database.ts';
import { people } from './test-people.ts';
import { createSessions, testCookie, testEmail } from './test-sessions.ts';
import { looksFrom } from '../shared/looks.ts';

const ORIGIN = 'http://game.test';
const CHOICE = { looks: looksFrom(180), template: 'warrior' };
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let look: pg.Client;
let shard: Awaited<ReturnType<typeof startShard>> | null;
let links: string[];

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  database = await createTestDatabase();
  look = new pg.Client(database.url);
  look.on('error', () => {});
  await look.connect();
  links = [];
  shard = null;
});
afterEach(async () => {
  await shard?.stop();
  await look.end();
  await database.drop();
});

const start = async (options: Partial<ShardOptions> = {}) => shard = await startShard({
  host: '127.0.0.1', port: 0, publicUrl: ORIGIN, folder: null, inviteOnly: false, behindProxy: false,
  sendLink: async (_, link) => { links.push(link); }, databaseUrl: database.url, map: testMap(), ...options,
});

async function call(path: string, { cookie = '', body, origin = ORIGIN, headers = {} }: {
  cookie?: string; body?: unknown; origin?: string; headers?: Record<string, string>;
} = {}) {
  const response = await fetch(`http://127.0.0.1:${shard!.port}${path}`, {
    headers: { cookie, ...(body !== undefined && { origin }), ...headers }, ...(body !== undefined && { method: 'POST', body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() as any, cookie: response.headers.get('set-cookie') };
}

async function play(name: string, cookie = testCookie(name)) {
  const socket = new WebSocket(`ws://127.0.0.1:${shard!.port}/ws`, { origin: ORIGIN, headers: { cookie } });
  const messages: ServerMessage[] = [];
  socket.on('message', (data) => messages.push(...JSON.parse(data.toString())));
  const closed = new Promise<number>((resolve) => { socket.on('close', resolve); });
  await new Promise((resolve) => { socket.on('open', resolve); });
  const send = (message: object) => socket.send(JSON.stringify(message));
  send({ type: 'login', name, choice: CHOICE });
  const all = <T extends ServerMessage['type']>(type: T) => messages.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
  return { closed, send, all, close: () => socket.close(), in: () => expect.poll(() => all('welcome').length).toBe(1) };
}
async function enter(name: string) {
  const player = await play(name);
  await player.in();
  return player;
}

const askLink = async (email: string) => {
  links = [];
  await call('/api/link', { body: { email } });
  await expect.poll(() => links.length).toBeGreaterThan(0);
  return links.pop()!.split('#sign-in=')[1]!;
};
const signIn = async (email: string) => (await call('/api/sign-in', { body: { link: await askLink(email) } })).cookie!.split(';')[0]!;
const everything = async () => {
  const { rows } = await look.query<{ name: string }>("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public'");
  let text = '';
  for (const { name } of rows) text += JSON.stringify((await look.query(`SELECT t::text FROM ${name} t`)).rows);
  return text;
};

test('a link signs in once, and only its secret can; the session lasts until it is ended', async () => {
  await start();
  const link = await askLink(' Ann@Example.com ');
  expect(await everything()).not.toContain(link);
  expect((await call('/api/me')).body.account).toBeNull();
  const signedIn = await call('/api/sign-in', { body: { link } });
  expect(signedIn.cookie).toMatch(/^penultima=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000$/);
  const cookie = signedIn.cookie!.split(';')[0]!;
  expect((await call('/api/me', { cookie })).body.account).toMatchObject({ email: 'ann@example.com', agreed: false, admin: false, characters: [] });
  expect(await everything()).not.toContain(cookie.split('=')[1]);
  expect((await call('/api/sign-in', { body: { link } })).status).toBe(403);

  await call('/api/agree', { cookie, body: {} });
  const ann = await play('Ann', cookie);
  await ann.in();
  const elsewhere = await signIn('ann@example.com');
  await call('/api/sign-out', { cookie: elsewhere, body: {} });
  expect((await call('/api/me', { cookie: elsewhere })).body.account).toBeNull();
  expect((await call('/api/me', { cookie })).body.account.characters).toMatchObject([{ name: 'Ann', present: true, seconds: null }]);
  await call('/api/sign-out', { cookie, body: { everywhere: true } });
  expect(await ann.closed).toBe(4003);
  const again = await play('Ann', cookie);
  expect(await again.closed).toBe(4003);
});

test('links and sessions run out, and old records are forgotten', async () => {
  let now = Date.now();
  await (await ShardDatabase.open(database.url)).close();
  const accounts = new Accounts(database.url, () => now);
  const late = (await accounts.createLink('ann@example.com', false))!;
  now += LINK_MS;
  expect(await accounts.signIn(late)).toBeNull();
  const session = (await accounts.signIn((await accounts.createLink('ann@example.com', false))!))!;
  const { id } = (await accounts.of(session))!;
  const line: ChatLine = { speaker: 7, name: 'Bob', x: 1, y: 2, receiver: null, text: 'Boo', heard: [5, 7] };
  await accounts.log([{ ...line, time: now }]);
  await accounts.report({ account: id, id: 5, name: 'Ann' }, { account: null, name: 'Bob' }, 'Rude');
  const left = async () => (await look.query(`SELECT (SELECT count(*) FROM chat_log)::int AS chat, (SELECT count(*) FROM reports)::int AS reports,
    (SELECT count(*) FROM sessions)::int AS sessions, (SELECT count(*) FROM sign_in_links)::int AS links`)).rows[0];
  await accounts.forgetOld();
  expect(await left()).toEqual({ chat: 1, reports: 1, sessions: 1, links: 0 });
  now += Math.max(SESSION_MS, CHAT_KEPT_MS) + 1;
  expect(await accounts.of(session)).toBeNull();
  await accounts.forgetOld();
  expect(await left()).toEqual({ chat: 0, reports: 1, sessions: 0, links: 0 });
  now += REPORT_KEPT_MS;
  await accounts.forgetOld();
  expect(await left()).toMatchObject({ reports: 0 });
  await accounts.close();
});

test('asking for links is limited for each address and each network, and never says who is known', async () => {
  await start({ inviteOnly: true, behindProxy: true });
  await look.query("INSERT INTO invitations VALUES ('known@example.com')");
  const ask = (email: unknown, ip = '1.1.1.1') => call('/api/link', { body: { email }, headers: { 'x-real-ip': ip } });
  const known = await ask('known@example.com');
  const unknown = await ask('unknown@example.com');
  expect(known).toEqual(unknown);
  await expect.poll(async () => (await look.query('SELECT email FROM uninvited')).rows).toEqual([{ email: 'unknown@example.com' }]);
  expect(links).toHaveLength(1);
  const answers = [];
  for (let i = 0; i < 3; i++) answers.push((await ask('unknown@example.com', `2.2.2.${i}`)).status);
  expect(answers).toEqual([200, 200, 429]);
  answers.length = 0;
  for (let i = 0; i < 9; i++) answers.push((await ask(`p${i}@example.com`)).status);
  expect(answers).toEqual([200, 200, 200, 200, 200, 200, 200, 200, 429]);
  expect((await ask('no address')).status).toBe(400);
  expect((await call('/api/link', { body: { email: 'known@example.com' }, origin: 'http://evil.test' })).status).toBe(400);
  expect([cleanEmail('a@b'), cleanEmail('a@b.c\n'), cleanEmail('a@b.c, d@e.f'), cleanEmail('<a@b.c>'), cleanEmail({})]).toEqual([null, 'a@b.c', null, null, null]);
});

/** How many of 150 requests at once are answered with each status. */
async function flood(path: string, options: (i: number) => Parameters<typeof call>[1]) {
  const tally: Record<number, number> = {};
  for (const { status } of await Promise.all(Array.from({ length: 150 }, (_, i) => call(path, options(i))))) tally[status] = (tally[status] ?? 0) + 1;
  return tally;
}

test('a flood from one address is refused, whatever it asks for and claims, and others are not affected', async () => {
  await start({ behindProxy: true });
  const from = (ip: string, more = {}) => ({ headers: { 'x-real-ip': ip, ...more } });
  expect(await flood('/api/me', (i) => from('1.1.1.1', { 'x-forwarded-for': `3.3.3.${i}` }))).toEqual({ 200: 100, 429: 50 });
  expect((await call('/api/sign-in', { ...from('1.1.1.1'), body: { link: 'x' } })).status).toBe(429);
  expect((await call('/admin', from('1.1.1.1'))).status).toBe(429);
  expect((await call('/health', from('1.1.1.1'))).status).toBe(200);
  expect((await call('/api/me', from('2.2.2.2'))).status).toBe(200);
  expect(await flood('/api/sign-in', () => ({ ...from('4.4.4.4'), body: { link: 'x' } }))).toEqual({ 403: 100, 429: 50 });
});

test('without a proxy in front, a claimed address does not get around the limit', async () => {
  await start();
  expect(await flood('/api/me', (i) => ({ headers: { 'x-real-ip': `3.3.3.${i}`, 'x-forwarded-for': `3.3.3.${i}` } }))).toEqual({ 200: 100, 429: 50 });
});

test('an account has two characters, plays one at a time and enters no others', async () => {
  await start();
  await createSessions(database.url, ['Ann', 'Bob']);
  const cookie = testCookie('Ann');
  const denied = async (name: string) => {
    const player = await play(name, cookie);
    await player.closed;
    return player.all('denied')[0];
  };
  await (await enter('Bob')).close();
  expect(await denied('BOB')).toMatchObject({ reason: 'taken' });
  expect(await denied('Healer Ann')).toMatchObject({ reason: 'reserved' });
  expect(await denied('Ann  Lee')).toMatchObject({ reason: 'reserved' }); // looks like Ann Lee
  const ann = await enter('Ann');
  expect(await denied('Annie')).toEqual({ type: 'denied', reason: 'playing', name: 'Ann' });
  ann.close();
  await ann.closed;
  await expect.poll(() => denied('Annie')).toMatchObject({ reason: 'playing', name: 'Ann', seconds: 120 });
  await shard!.stop();
  await start();
  const annie = await play('Annie', cookie);
  await annie.in();
  await shard!.stop();
  await start();
  expect(await denied('Annika')).toMatchObject({ reason: 'full' });
  const { rows } = await look.query('SELECT name, account FROM characters ORDER BY id');
  expect(rows).toEqual([{ name: 'Bob', account: 2 }, { name: 'Ann', account: 1 }, { name: 'Annie', account: 1 }]);
});

test('private messages reach one player only, and a mute hides an account for good', async () => {
  await start();
  await createSessions(database.url, ['Ann', "Bob O'Neil", 'Cid']);
  const ann = await enter('Ann');
  const bob = await enter("Bob O'Neil");
  const cid = await enter('Cid');
  ann.send({ type: 'tell', text: "bob o'neil <b>Meet me</b>" });
  await expect.poll(() => bob.all('tell')).toEqual([{ type: 'tell', name: 'Ann', text: '<b>Meet me</b>' }]);
  expect(ann.all('told')).toEqual([{ type: 'told', name: "Bob O'Neil", text: '<b>Meet me</b>' }]);
  bob.send({ type: 'tell', to: 'Ann', text: 'Yes' });
  await expect.poll(() => ann.all('tell')).toHaveLength(1);
  expect([cid.all('tell'), cid.all('told')]).toEqual([[], []]);
  ann.send({ type: 'tell', text: 'Nobody hello' });
  await expect.poll(() => ann.all('unknown')).toEqual([{ type: 'unknown', name: 'Nobody' }]);

  ann.send({ type: 'mute', name: "bob o'neil" });
  await expect.poll(() => ann.all('mutes').at(-1)).toEqual({ type: 'mutes', names: ["Bob O'Neil"] });
  bob.send({ type: 'tell', to: 'Ann', text: 'Hey' });
  bob.send({ type: 'say', text: 'HEY' });
  bob.send({ type: 'trade', id: ann.all('welcome')[0]!.id });
  await expect.poll(() => cid.all('say')).toHaveLength(1);
  await expect.poll(() => bob.all('refused')).toMatchObject([{ reason: expect.stringMatching(/trading|far/) }]);
  expect([ann.all('say'), ann.all('tell').length, ann.all('trade'), bob.all('told').length]).toEqual([[], 1, [], 2]);

  await shard!.stop();
  await start();
  const back = await enter('Ann');
  await expect.poll(() => back.all('mutes')).toEqual([{ type: 'mutes', names: ["Bob O'Neil"] }]);
  const other = await play('Bobby', testCookie("Bob O'Neil"));
  await other.in();
  other.send({ type: 'tell', to: 'Ann', text: 'It is me' });
  await expect.poll(() => other.all('told')).toHaveLength(1);
  back.send({ type: 'unmute', name: "Bob O'Neil" });
  await expect.poll(() => back.all('mutes').at(-1)).toEqual({ type: 'mutes', names: [] });
  other.send({ type: 'tell', to: 'Ann', text: 'Again' });
  await expect.poll(() => back.all('tell')).toEqual([{ type: 'tell', name: 'Bobby', text: 'Again' }]);
});

test('a report holds what the reporter could hear and nothing else, and too many are refused', async () => {
  await start();
  await createSessions(database.url, ['Ann', 'Bob', 'Cid']);
  const [ann, bob, cid] = [await enter('Ann'), await enter('Bob'), await enter('Cid')];
  bob.send({ type: 'say', text: 'Silly' });
  bob.send({ type: 'tell', to: 'Cid', text: 'Secret' });
  await expect.poll(() => cid.all('tell')).toHaveLength(1);
  ann.send({ type: 'report', name: 'Bob', reason: 'Rude' });
  await expect.poll(() => ann.all('outcome')).toEqual([{ type: 'outcome', of: 'reported' }]);
  const { rows } = await look.query('SELECT reporter, reported, reported_name, reason, lines FROM reports');
  expect(rows).toMatchObject([{ reporter: 1, reported: 2, reported_name: 'Bob', reason: 'Rude', lines: [{ name: 'Bob', text: 'Silly', receiver: null }] }]);
  expect(rows[0].lines).toHaveLength(1);
  for (let i = 0; i < 5; i++) ann.send({ type: 'report', name: 'Bob', reason: 'Rude' });
  await expect.poll(() => ann.all('outcome').map((outcome) => outcome.of).sort()).toEqual([...Array(5).fill('reported'), 'tooManyReports']);
  expect(bob.all('outcome')).toEqual([]);
});

test('chat waits for a database that does not answer, and loses only the oldest', async () => {
  let written: string[] = [];
  let works = false;
  const log = new ChatLog({ log: async (lines) => {
    if (!works) throw new Error('Down');
    written = lines.map(({ text }) => text);
  } });
  const say = (text: string) => log.add([{ speaker: 1, name: 'Ann', x: 0, y: 0, receiver: null, text, heard: [1] }]);
  say('one');
  await log.write();
  for (let i = 0; i < 10_000; i++) say(`line ${i}`);
  await log.write();
  works = true;
  await log.close();
  expect([written.length, written[0], written.at(-1)]).toEqual([10_000, 'line 0', 'line 9999']);
});

const ADMIN_PATHS = ['/admin', '/admin.js', '/api/admin/overview', '/api/admin/ban', '/api/admin/account?of=1'];

test('for everyone but admins, their page does not exist', async () => {
  await start();
  await createSessions(database.url, ['Ann', 'Bob']);
  const missing = await call('/nothing-here');
  for (const cookie of ['', testCookie('Ann')]) {
    for (const path of ADMIN_PATHS) {
      expect(await call(path, { cookie })).toEqual(missing);
      expect(await call(path, { cookie, body: { account: '2', reason: 'Ha' } })).toEqual(missing);
    }
  }
  expect((await look.query('SELECT 1 FROM bans')).rowCount).toBe(0);
  await look.query('UPDATE accounts SET admin = true WHERE id = 1');
  expect((await call('/api/admin/overview', { cookie: testCookie('Ann') })).body).toMatchObject({ reports: [], present: [] });
  const forged = await call('/api/admin/ban', { cookie: testCookie('Ann'), body: { account: '2', reason: 'Ha' }, origin: 'http://evil.test' });
  expect(forged.status).toBe(400);
  expect((await look.query('SELECT 1 FROM bans')).rowCount).toBe(0);
});

test('an admin bans, renames, invites and announces, and all of it is logged', async () => {
  await start();
  await createSessions(database.url, ['Ann', 'Bob']);
  await look.query("INSERT INTO houses (id, x, y, size, design, door, name, builder, account, open, paid) VALUES (1, 60, 60, 'small', 'log', 'S', 'Nook', 'Ann', 2, true, 1e12)");
  for (const name of ['Ann', 'Bob']) await enter(name);
  await shard!.stop();
  await look.query(`INSERT INTO guilds (id, name, sign, won, lost, members) VALUES (1, 'Rudes', 'RUD', 0, 0, '[{"id": 2, "rank": "leader", "since": 0, "seen": 0}]'), (2, 'Oaks', 'OAK', 0, 0, '[{"id": 1, "rank": "leader", "since": 0, "seen": 0}]')`);
  await start({ inviteOnly: true });
  await look.query('UPDATE accounts SET admin = true WHERE id = 1');
  const act = async (action: string, body: object) => (await call(`/api/admin/${action}`, { cookie: testCookie('Ann'), body })).body.error ?? null;
  let bob = await enter('Bob');
  expect(await act('announce', { text: 'Hello all' })).toBeNull();
  await expect.poll(() => bob.all('announce')).toEqual([{ type: 'announce', text: 'Hello all' }]);

  const renameHouse = (character: string, name: string) => act('rename-house', { character, name, reason: 'Rude' });
  for (const [character, name] of [['Ann', 'Hall'], ['Bob', ''], ['Bob', 'x'.repeat(31)]] as const) expect(await renameHouse(character, name)).toContain('who has a house');
  expect(await renameHouse('Bob', 'Hall')).toBeNull();
  await expect.poll(() => bob.all('houses').at(-1)).toMatchObject({ houses: [{ id: 1, name: 'Hall', yours: true }] });
  const renameGuild = (guild: string, name: string, sign: string) => act('rename-guild', { guild, name, sign, reason: 'Rude' });
  for (const [guild, name, sign] of [['Nobody', 'Kind', 'KND'], ['RUD', 'K', 'KND'], ['RUD', 'Kind', 'knd']] as const) expect(await renameGuild(guild, name, sign)).not.toBeNull();
  expect(await renameGuild('RUD', 'The Admins', 'ADM')).toContain('may not have');
  expect(await renameGuild('RUD', 'Kind', 'OAK')).toContain('Another guild');
  expect(await renameGuild('RUD', 'Kind', 'KND')).toBeNull();
  await expect.poll(() => bob.all('guild').at(-1)?.guild).toMatchObject({ name: 'Kind', sign: 'KND' });
  expect(await act('rename', { character: 'Bob', name: 'Rob', reason: 'Rude' })).toBeNull();
  expect(await bob.closed).toBe(4002);
  bob = await play('Rob', testCookie('Bob'));
  await bob.in();
  expect(await act('ban', { account: 'Rob', reason: 'Rude <b>words</b>', until: '' })).toBeNull();
  expect(await bob.closed).toBe(4004);
  expect((await call('/api/me', { cookie: testCookie('Bob') })).body.account.ban).toEqual({ reason: 'Rude <b>words</b>', until: null });
  for (const name of ['Rob', 'Robert']) expect(await (await play(name, testCookie('Bob'))).closed).toBe(4004);
  expect(await act('ban', { account: '1', reason: 'Oops', until: '' })).toContain('admin');
  expect(await act('ban', { account: '2', reason: 'Late', until: '2020-01-01T00:00:00Z' })).toContain('a day to come');
  expect(await act('unban', { account: testEmail('Bob') })).toBeNull();
  await (await play('Rob', testCookie('Bob'))).in();

  expect(await act('invite', { email: 'New@example.com' })).toBeNull();
  await askLink('new@example.com');
  expect(await act('uninvite', { email: 'new@example.com' })).toBeNull();
  await call('/api/link', { body: { email: 'new@example.com' } });
  await expect.poll(async () => (await look.query('SELECT 1 FROM uninvited')).rowCount).toBe(1);
  const overview = (await call('/api/admin/overview', { cookie: testCookie('Ann') })).body;
  expect(overview.log.map(({ action }: { action: string }) => action)).toEqual(['uninvite', 'invite', 'unban', 'ban', 'rename', 'rename guild', 'rename house', 'announce']);
  expect(overview.present).toMatchObject([{ name: 'Rob', account: 2 }]);
});

test('only admins can give themselves things, which is logged and leaves the gold right', async () => {
  await start();
  await createSessions(database.url, ['Ann', 'Bob']);
  await look.query('UPDATE accounts SET admin = true WHERE id = 1');
  const ann = await enter('Ann');
  const bob = await enter('Bob');
  bob.send({ type: 'give', kind: 'gold', amount: 5_000 });
  await expect.poll(() => bob.all('outcome')).toEqual([{ type: 'outcome', of: 'noCommand' }]);
  ann.send({ type: 'give', kind: 'gold', amount: 5_000 });
  await expect.poll(() => ann.all('given')).toEqual([{ type: 'given', kind: 'gold', amount: 5_000 }]);
  ann.send({ type: 'give', kind: 'smalldeed', amount: 1 });
  await expect.poll(() => ann.all('given')).toHaveLength(2);
  await look.query('UPDATE accounts SET admin = false WHERE id = 1');
  ann.send({ type: 'give', kind: 'gold', amount: 5_000 });
  await expect.poll(() => ann.all('outcome')).toEqual([{ type: 'outcome', of: 'noCommand' }]);

  await shard!.stop();
  shard = null;
  expect((await look.query('SELECT admin, action, account, detail FROM admin_log ORDER BY id')).rows).toEqual([
    { admin: 1, action: 'give', account: 1, detail: '5000 gold' }, { admin: 1, action: 'give', account: 1, detail: '1 smalldeed' },
  ]);
  expect((await look.query("SELECT owner FROM items WHERE kind = 'smalldeed'")).rows).toHaveLength(1);
  const report = await reportGold(look);
  expect(report.reasons).toContainEqual({ reason: 'admin', created: 5_000, destroyed: 0 });
  expect(report.logged).toBe(report.existing);
});

test('a deleted character takes everything along, and its name is free at once', async () => {
  const seeding = await ShardDatabase.open(database.url);
  await createSessions(database.url, ['Ann', 'Bob']);
  const { characters, items, resources } = people(['Ann', 'Bob']);
  const corpse = { id: 90, kind: 'corpse' as const, amount: 1, owner: null, bag: null, slot: null, x: 100, y: 100, z: 0, expires: 1e9, maker: null, durability: null, maximum: null, material: null,
    corpse: { of: 'person' as const, name: 'Ann', direction: 0 as const, owner: 1, heir: 'Ann', until: null } };
  const inCorpse = { ...corpse, id: 91, kind: 'gold' as const, amount: 7, bag: 90, expires: null, corpse: null };
  await seeding.save({
    time: 0, resources, removedItems: [], items: [...items, corpse, inCorpse], characters: characters.map((one, i) => ({ ...one, account: i + 1 })),
    gold: [{ time: 0, who: null, reason: 'start', amount: 207 }],
  });
  await seeding.close();
  await start();
  const ann = await enter('Ann');
  const drop = (body: object, name = 'Ann') => call('/api/delete-character', { cookie: testCookie(name), body });
  expect((await drop({ name: 'Ann' })).status).toBe(409);
  ann.close();
  await ann.closed;
  await shard!.stop();
  await start();
  expect((await drop({ name: 'Ann' }, 'Bob')).status).toBe(404);
  expect((await drop({ name: 'Ann' })).status).toBe(200);
  await (await play('Ann', testCookie('Bob'))).in(); // before the next snapshot
  expect(await shard!.stop()).toBe(true);
  expect((await look.query('SELECT id, name, account FROM characters ORDER BY id')).rows).toEqual([{ id: 2, name: 'Bob', account: 2 }, { id: 3, name: 'Ann', account: 2 }]);
  expect((await look.query('SELECT DISTINCT owner, corpse FROM items ORDER BY owner')).rows).toEqual([{ owner: 2, corpse: null }, { owner: 3, corpse: null }]);
  const { logged, existing } = await reportGold(look);
  expect([logged, existing]).toEqual([200, 200]);
  // Not even the highest number is given again.
  await start();
  expect((await drop({ name: 'Ann' }, 'Bob')).status).toBe(200);
  expect(await shard!.stop()).toBe(true);
  await start();
  const next = await play('Zed', testCookie('Ann'));
  await next.in();
  expect(next.all('welcome')[0]!.id).toBe(4);
});

test('a deleted account leaves neither its address nor its characters, also after a crash', async () => {
  await start({ snapshotMs: 100 });
  await createSessions(database.url, ['Ann', 'Bob']);
  await look.query('UPDATE accounts SET admin = true WHERE id = 2');
  const email = testEmail('Ann');
  await call('/api/admin/invite', { cookie: testCookie('Bob'), body: { email } });
  await call('/api/admin/ban', { cookie: testCookie('Bob'), body: { account: email, reason: 'Rude', until: '' } });
  await call('/api/admin/unban', { cookie: testCookie('Bob'), body: { account: email } });
  await call('/api/link', { body: { email } });
  const ann = await enter('Ann');
  await expect.poll(async () => (await look.query('SELECT 1 FROM characters')).rowCount).toBe(1);
  const leave = (address: string) => call('/api/delete-account', { cookie: testCookie('Ann'), body: { email: address } });
  expect((await leave(email)).status).toBe(409);
  ann.close();
  await ann.closed;
  await shard!.stop();
  const settle = () => look.query("INSERT INTO houses (id, x, y, size, design, door, name, builder, account, open, paid) VALUES (1, 60, 60, 'small', 'log', 'S', 'Nook', 'Ann', 1, true, 1e12)");
  await settle();
  await start({ snapshotMs: 1e6 });
  expect((await leave('other@example.com')).status).toBe(400);
  expect((await leave(email)).status).toBe(200);
  expect(await everything()).not.toContain(email);
  // As after a crash: the character is still saved, and nobody owns it.
  expect((await look.query('SELECT account FROM characters')).rows).toEqual([{ account: 1 }]);
  await shard!.stop();
  expect((await look.query('SELECT 1 FROM houses')).rowCount).toBe(0); // it was taken down with the account
  await settle();
  await look.query("INSERT INTO characters SELECT 1, 'Ann', 5, 128, 128, 0, 2, 'smith', '{}', '{\"strength\": 1, \"dexterity\": 1, \"intelligence\": 1}', 10, 1");
  await start({ snapshotMs: 50 });
  await expect.poll(async () => (await look.query('SELECT 1 FROM houses')).rowCount).toBe(0);
  await expect.poll(async () => (await look.query('SELECT 1 FROM characters')).rowCount).toBe(0);
  const cookie = await signIn(email);
  expect((await call('/api/me', { cookie })).body.account).toMatchObject({ agreed: false, characters: [] });
});

test('an old character is claimed once, with everything it has', async () => {
  const seeding = await ShardDatabase.open(database.url);
  const world = people(['Tom', 'Tim', 'Tam']);
  await seeding.save({ time: 0, ...world, removedItems: [], gold: [] });
  await seeding.close();
  const all = async () => [(await look.query('SELECT * FROM items ORDER BY id')).rows, (await look.query('SELECT name, x, y, skills, health FROM characters ORDER BY id')).rows];
  const before = await all();
  expect(await claim(database.url, 'tom', 'T@example.com')).toBeNull();
  expect(await claim(database.url, 'Tom', 'x@example.com')).toContain('already belongs');
  expect(await claim(database.url, 'Nobody', 'x@example.com')).toContain('no character');
  expect(await claim(database.url, 'Tim', 't@example.com')).toBeNull();
  expect(await claim(database.url, 'Tam', 't@example.com')).toContain('already has');
  expect(await all()).toEqual(before);
  await start();
  const cookie = await signIn('t@example.com');
  await call('/api/agree', { cookie, body: {} });
  expect((await call('/api/me', { cookie })).body.account.characters).toMatchObject([{ name: 'Tom' }, { name: 'Tim' }]);
  await (await play('Tom', cookie)).in();
});

/** Without the tidying that `fetch` does to paths. */
const raw = (path: string, range?: string) => new Promise<{ status: number; type?: string; text: string; cache?: string; csp?: string; part?: string }>((resolve, reject) => {
  request({ host: '127.0.0.1', port: shard!.port, path, headers: range ? { range } : {} }, async (response) => {
    let text = '';
    for await (const chunk of response) text += chunk;
    resolve({
      status: response.statusCode!, type: response.headers['content-type'], text, cache: response.headers['cache-control'],
      csp: response.headers['content-security-policy'] as string, part: response.headers['content-range'],
    });
  }).on('error', reject).end();
});

test('the page is served, and nothing outside its folder', async () => {
  const outside = await mkdtemp(join(tmpdir(), 'penultima-'));
  try {
    const folder = join(outside, 'dist');
    await mkdir(join(folder, 'assets'), { recursive: true });
    await writeFile(join(outside, 'package.json'), 'secret');
    await writeFile(join(folder, 'index.html'), '<script type="module" src="/assets/index-1.js"></script>');
    await writeFile(join(folder, 'assets', 'index-1.js'), 'play()');
    await writeFile(join(folder, 'assets', 'Ground A2.png'), 'grass');
    await writeFile(join(folder, 'song.mp3'), '0123456789');
    await start({ folder });
    expect(await raw('/assets/Ground%20A2.png')).toMatchObject({ status: 200, text: 'grass' });
    expect(await raw('/')).toMatchObject({ status: 200, type: 'text/html; charset=utf-8', cache: 'no-store', csp: expect.stringContaining("frame-ancestors 'none'") });
    expect(await raw('/assets/index-1.js?x')).toMatchObject({ status: 200, text: 'play()', cache: expect.stringContaining('immutable') });
    expect(await raw('/song.mp3')).toMatchObject({ status: 200, type: 'audio/mpeg', text: '0123456789', part: undefined });
    for (const [range, text, part] of [['0-1', '01', '0-1'], ['4-', '456789', '4-9'], ['8-99', '89', '8-9'], ['-3', '789', '7-9'], ['-99', '0123456789', '0-9']]) {
      expect(await raw('/song.mp3', `bytes=${range}`)).toMatchObject({ status: 206, text, part: `bytes ${part}/10` });
    }
    for (const range of ['bytes=10-', 'bytes=-0']) expect(await raw('/song.mp3', range)).toMatchObject({ status: 416, text: '', part: 'bytes */10' });
    for (const range of ['bytes=5-2', 'bytes=0-1,4-5', 'bytes=-', 'lines=1-2']) expect(await raw('/song.mp3', range)).toMatchObject({ status: 200, text: '0123456789' });
    for (const path of ['/../package.json', '/assets/../../package.json', '/%2e%2e/package.json', '/..%2fpackage.json', '/..\\package.json', '/%2e%2e%5cpackage.json',
      '//package.json', '/assets', '/assets/', '/__proto__', join(outside, 'package.json')]) {
      const { status, text } = await raw(path);
      expect([path, status >= 400, text.includes('secret')]).toEqual([path, true, false]);
    }
    const ann = await play('Ann', '');
    expect(await ann.closed).toBe(4003);
  } finally {
    await rm(outside, { recursive: true });
  }
});

test('whoever comes by another address is sent to the right one, but the host still learns how it goes', async () => {
  await start({ publicUrl: 'https://game.test' });
  const get = (path: string) => fetch(`http://127.0.0.1:${shard!.port}${path}`, { redirect: 'manual' });
  const response = await get('/rules.html?a');
  expect([response.status, response.headers.get('location')]).toEqual([302, 'https://game.test/rules.html?a']);
  expect((await get('//evil.test')).headers.get('location')).toBe('https://game.test//evil.test');
  expect((await get('/health')).status).toBe(200);
});

test('a second server says that it waits, and takes over when the first stops', async () => {
  const first = await start();
  const port = await new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port: free } = probe.address() as { port: number };
      probe.close(() => resolve(free));
    });
  });
  const second = start({ port });
  const health = async () => (await fetch(`http://127.0.0.1:${port}/health`)).json();
  await expect.poll(health).toEqual({ state: 'waiting' });
  expect((await fetch(`http://127.0.0.1:${port}/api/me`)).status).toBe(503);
  await sleep(600);
  await first.stop();
  await second;
  expect(await health()).toEqual({ state: 'running' });
});
