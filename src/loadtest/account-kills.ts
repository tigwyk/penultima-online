/**
 * Usage: node src/loadtest/account-kills.ts [kills, 20 by default]
 * Kills the server again and again while players sign in with links, make and delete characters, delete their accounts,
 * mute each other and pass helms and gold around, and an admin bans them and takes that back. Whatever the server
 * confirmed about an account must still be so afterwards, and whatever it was just doing is done wholly or not at all.
 * After each start those who are banned, signed out or deleted try to get in, also with used links.
 */
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { WebSocket } from 'ws';
import { Accounts, hash } from '../server/accounts.ts';
import { ShardDatabase } from '../server/database.ts';
import { reportGold } from '../server/gold.ts';
import type { ItemRecord } from '../server/items.ts';
import { GROUND_MS } from '../server/items.ts';
import { loadMap } from '../server/load-map.ts';
import { createTestDatabase } from '../server/test-database.ts';
import type { ItemView } from '../shared/items.ts';
import { CLOSE, type ClientMessage, type ServerMessage } from '../shared/protocol.ts';
import { tilesIn } from '../shared/world-map.ts';
import { randomChoice } from './bot.ts';
import { botName } from './names.ts';

const PEOPLE = 40;
const ORIGIN = 'http://loadtest';
const ADMIN = 'warden@players.test';
const SNAPSHOT_MS = 100;
/** Each part of a write takes so long, so that many kills hit one that is half done. */
const PART_SECONDS = 0.03;

/** What the server confirmed. Null while it was asked to change that and has not answered. */
interface Person {
  index: number;
  email: string;
  names: string[];
  exists: boolean | null;
  banned: boolean | null;
  session: string | null;
  mutes: Map<number, boolean | null>;
  /** Counts the times it was deleted, so that what others did meanwhile is not taken for certain. */
  deletions: number;
  /** Must not work any more. */
  ended: string[];
  usedLinks: string[];
  socket: WebSocket | null;
  /** Whom it plays. */
  playing: string | null;
}

const kills = Number(process.argv[2] ?? 20);
const map = await loadMap();
const square = tilesIn(map.spawn).filter((tile) => map.isOpen(tile));
const people = Array.from({ length: PEOPLE }, (_, index): Person => ({
  index, email: `${botName(index).replace(' ', '.').toLowerCase()}@players.test`, names: [botName(index), `Alt ${botName(index).slice(4)}`],
  exists: false, banned: false, session: null, mutes: new Map(), deletions: 0, ended: [], usedLinks: [], socket: null, playing: null,
}));
const problems: string[] = [];
const tally = { signedIn: 0, entered: 0, muted: 0, unmuted: 0, banned: 0, unbanned: 0, charactersDeleted: 0, accountsDeleted: 0, moved: 0, refusedBanned: 0, refusedOthers: 0, refusedSessions: 0, refusedLinks: 0, killedDuringAccountWrite: 0, killedDuringSnapshot: 0, withoutAccountAtKill: 0, unanswered: 0 };
const some = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

const database = await createTestDatabase();
const look = new pg.Client(database.url);
const links = new Accounts(database.url);
let port = 0;
/** Whether the server was killed, so that failures mean nothing. */
let over = false;
let kill = 0;
const problem = (text: string) => { if (!over) problems.push(`Kill ${kill}: ${text}`); };

async function post(path: string, session: string | null, body: object): Promise<{ status: number; session: string | null }> {
  const response = await fetch(`http://127.0.0.1:${port}/api/${path}`, {
    method: 'POST', headers: { origin: ORIGIN, ...(session && { cookie: `penultima=${session}` }) }, body: JSON.stringify(body),
  });
  await response.text();
  return { status: response.status, session: /^penultima=([^;]+);/.exec(response.headers.get('set-cookie') ?? '')?.[1] ?? null };
}

/** Tries to enter the world, and says how that ended: with a socket that is in, a denial or the code of a closed connection. */
async function enter(session: string, name: string): Promise<{ in: true; socket: WebSocket; messages: ServerMessage[] } | { in: false; why: string | number }> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: ORIGIN, headers: { cookie: `penultima=${session}` } });
  const messages: ServerMessage[] = [];
  return new Promise((resolve) => {
    let why: string | number | null = null;
    socket.on('error', () => {});
    socket.on('close', (code) => resolve({ in: false, why: why ?? code }));
    socket.on('open', () => socket.send(JSON.stringify({ type: 'login', name, choice: randomChoice() } satisfies ClientMessage)));
    socket.on('message', (data) => {
      for (const message of JSON.parse(data.toString()) as ServerMessage[]) {
        messages.push(message);
        if (message.type === 'denied') why = message.reason;
        if (message.type === 'choose') { why = 'choose'; socket.close(); }
        if (message.type === 'welcome') resolve({ in: true, socket, messages });
      }
    });
  });
}

async function signIn(person: Person): Promise<void> {
  const link = (await links.createLink(person.email, false))!;
  if (!person.exists) person.exists = null;
  const { status, session } = await post('sign-in', null, { link });
  if (status !== 200 || !session) return problem(`${person.email} could not sign in: ${status}`);
  Object.assign(person, { exists: true, session });
  person.usedLinks = [link];
  tally.signedIn++;
}

async function deleteAccount(person: Person): Promise<void> {
  const session = person.session!;
  person.exists = person.session = null;
  person.deletions++;
  for (const { mutes } of people) if (mutes.has(person.index)) mutes.set(person.index, null);
  for (const other of person.mutes.keys()) person.mutes.set(other, null);
  const { status } = await post('delete-account', session, { email: person.email });
  if (status !== 200) return problem(`${person.email} could not leave: ${status}`);
  person.exists = false;
  person.ended.push(session);
  person.mutes.clear();
  tally.accountsDeleted++;
}

/** What one person does until the server is killed. */
async function live(person: Person): Promise<void> {
  if (!person.session) await signIn(person);
  const leaves = Math.random() < 0.4;
  if (leaves) await sleep(Math.random() * 2_000); // so that some kills come right after it
  if (over) return;
  if (leaves && Math.random() < 0.4) {
    const { status } = await post('delete-character', person.session, { name: some(person.names) });
    if (status === 200) tally.charactersDeleted++;
  } else if (leaves && Math.random() < 0.7) {
    await deleteAccount(person);
    await sleep(Math.random() * 500); // so that some kills find nobody there
    await signIn(person);
  } else if (leaves) {
    const old = person.session!;
    person.session = null;
    await post('sign-out', old, { everywhere: true });
    person.ended.push(old);
    await signIn(person);
  }
  await post('agree', person.session, {});
  while (!over) {
    const [bannedBefore, { deletions }] = [person.banned, person];
    const name = some(person.names);
    const result = await enter(person.session!, name);
    if (over) return;
    const certain = bannedBefore !== null && person.banned === bannedBefore && deletions === person.deletions;
    if (!result.in) {
      if (certain && result.why === CLOSE.banned && !bannedBefore) problem(`${person.email} was refused without a ban`);
      if (result.why === CLOSE.signedOut) problem(`${person.email} was signed out by itself`);
      if (result.why === CLOSE.banned) tally.refusedBanned++;
      await sleep(100);
      continue;
    }
    if (certain && bannedBefore) problem(`${person.email} is banned and got in`);
    tally.entered++;
    Object.assign(person, { socket: result.socket, playing: name });
    await play(person, result.socket, result.messages);
    person.playing = null;
  }
}

/** Mutes, and picks up and drops helms and gold, until the connection ends. */
async function play(person: Person, socket: WebSocket, messages: ServerMessage[]): Promise<void> {
  const items = new Map<number, ItemView>();
  const send = (message: ClientMessage) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)); };
  const { x, y } = messages.find((message) => message.type === 'welcome')!;
  let read = 0;
  while (!over && socket.readyState === WebSocket.OPEN) {
    for (; read < messages.length; read++) {
      const message = messages[read]!;
      if (message.type === 'items') for (const item of message.items) items.set(item.id, item);
      if (message.type === 'gone') for (const id of message.ids) items.delete(id);
    }
    const wanted = [...items.values()].filter(({ kind }) => kind === 'platehelm' || kind === 'gold');
    const carried = wanted.find(({ place }) => place.in === 'pack');
    const lying = some(wanted.filter(({ place }) => place.in === 'ground' && Math.abs(place.x - x) < 2 && Math.abs(place.y - y) < 2));
    if (carried && Math.random() < 0.5) send({ type: 'move', id: carried.id, amount: Math.ceil(Math.random() * carried.amount), to: { in: 'ground', x, y } });
    else if (lying) send({ type: 'move', id: lying.id, amount: lying.amount, to: { in: 'pack', at: null } });
    tally.moved++;
    if (Math.random() < 0.3) await changeMute(person, messages, send);
    await sleep(120);
  }
}

async function changeMute(person: Person, messages: ServerMessage[], send: (message: ClientMessage) => void): Promise<void> {
  const other = some(people);
  const known = person.mutes.get(other.index);
  const name = other.playing;
  if (other === person || known === null || !name) return;
  const { deletions } = other;
  const from = messages.length;
  person.mutes.set(other.index, null);
  send({ type: known ? 'unmute' : 'mute', name });
  let answer: ServerMessage | undefined;
  for (let waited = 0; !answer && !over && waited < 3_000; waited += 20) {
    await sleep(20);
    answer = messages.slice(from).find((message) => message.type === 'mutes' || message.type === 'unknown' || message.type === 'outcome');
  }
  if (answer?.type === 'unknown') person.mutes.set(other.index, known ?? false);
  // A mute is known by the name it was made with, so taking it back may need the other name.
  else if (answer?.type === 'mutes' && other.deletions === deletions && answer.names.some((muted) => other.names.includes(muted)) !== Boolean(known)) {
    person.mutes.set(other.index, !known);
    if (known) tally.unmuted++;
    else tally.muted++;
  } else if (answer?.type === 'mutes' && known && other.deletions === deletions) person.mutes.set(other.index, true);
}

/** The admin bans people and takes that back. */
async function moderate(session: string): Promise<void> {
  while (!over) {
    await sleep(40);
    if (over) return;
    const person = some(people);
    if (person.banned === null || person.exists !== true) continue;
    const { banned } = person;
    person.banned = null;
    const { status } = banned ? await post('admin/unban', session, { account: person.email })
      : await post('admin/ban', session, { account: person.email, reason: 'Rude <b>words</b>', until: Math.random() < 0.5 ? '' : new Date(Date.now() + 86_400_000).toISOString() });
    person.banned = status === 200 ? !banned : banned; // the account may just have been deleted
    if (status !== 200) continue;
    if (banned) tally.unbanned++;
    else {
      tally.banned++;
      const { socket } = person;
      await sleep(50);
      if (socket?.readyState === WebSocket.OPEN && person.banned) problem(`${person.email} is banned and still in`);
    }
  }
}

const query = async <T extends object>(sql: string, values: unknown[] = []) => (await look.query<T>(sql, values)).rows;
const orphans = () => query<{ id: number }>('SELECT id FROM characters c WHERE account IS NULL OR NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = c.account)');

/** Compares what is stored with what the server confirmed, and learns what became of the rest. */
async function check(): Promise<void> {
  const wrong = (text: string) => problems.push(`Kill ${kill}: ${text}`);
  const accounts = new Map((await query<{ id: number; email: string }>('SELECT id, email FROM accounts')).map(({ id, email }) => [email, id]));
  const bans = new Set((await query<{ address: string }>("SELECT encode(address, 'hex') AS address FROM bans")).map(({ address }) => address));
  const mutes = new Set((await query<{ pair: string }>("SELECT account || ' ' || muted AS pair FROM mutes")).map(({ pair }) => pair));
  const deeds = await query<{ action: string; account: number }>("SELECT DISTINCT ON (account) account, action FROM admin_log WHERE action IN ('ban', 'unban') ORDER BY account, id DESC");
  const lastDeed = new Map(deeds.map(({ account, action }) => [account, action]));
  for (const person of people) {
    const { email } = person;
    const id = accounts.get(email);
    if (person.exists !== null && person.exists !== (id !== undefined)) wrong(`the account of ${email} ${id === undefined ? 'is gone' : 'is back'}`);
    if (person.exists === null) tally.unanswered++;
    person.exists = id !== undefined;
    if (id === undefined) person.session = null;
    const banned = bans.has(hash(email).toString('hex'));
    if (person.banned !== null && person.banned !== banned) wrong(`the ban of ${email} ${banned ? 'is back' : 'is gone'}`);
    if (person.banned === null) tally.unanswered++;
    person.banned = banned;
    // An account that was made anew has no deeds yet, but its address may be banned.
    if (id !== undefined && (lastDeed.has(id) || !person.deletions) && (lastDeed.get(id) === 'ban') !== banned) wrong(`${email} is ${banned ? '' : 'not '}banned, but the log says ${lastDeed.get(id) ?? 'nothing'}`);
  }
  for (const person of people) for (const [other, known] of person.mutes) {
    const muted = mutes.has(`${accounts.get(person.email)} ${accounts.get(people[other]!.email)}`);
    if (known !== null && known !== muted) wrong(`${person.email} ${muted ? 'still has' : 'no longer has'} ${people[other]!.email} muted`);
    if (known === null) tally.unanswered++;
    person.mutes.set(other, muted);
  }
  const [world] = await query<{ twice: number; lost: number; many: number; names: number }>(`SELECT
    (SELECT count(*) FROM (SELECT 1 FROM items WHERE kind = 'platehelm' GROUP BY maker HAVING count(*) > 1 OR sum(amount) > 1) t)::int AS twice,
    (SELECT count(*) FROM items i WHERE owner IS NOT NULL AND NOT EXISTS (SELECT 1 FROM characters c WHERE c.id = i.owner))::int AS lost,
    (SELECT count(*) FROM (SELECT 1 FROM characters GROUP BY account HAVING count(*) > 2) t)::int AS many,
    (SELECT count(*) FROM (SELECT 1 FROM characters GROUP BY lower(name) HAVING count(*) > 1) t)::int AS names`);
  if (Object.values(world!).some((count) => count > 0)) wrong(`something exists twice or belongs to nobody: ${JSON.stringify(world)}`);
  const { logged, existing } = await reportGold(look);
  if (logged !== existing) wrong(`${existing} gold exists instead of ${logged}`);
  tally.withoutAccountAtKill += (await orphans()).length;
}

/** After a start, before anyone plays: nobody gets in who should not. */
async function knock(): Promise<void> {
  // The first snapshot takes away the characters of those who deleted their accounts just before the kill.
  let left = await orphans();
  for (let waited = 0; left.length && waited < 5_000; waited += 100) {
    await sleep(100);
    left = await orphans();
  }
  if (left.length) problem(`${left.length} characters have no account`);
  const characters = await query<{ name: string; email: string }>('SELECT c.name, a.email FROM characters c JOIN accounts a ON a.id = c.account');
  await Promise.all(people.map(async (person) => {
    const others = characters.filter(({ email }) => email !== person.email);
    if (person.session && !person.banned && others.length) {
      await post('agree', person.session, {});
      const { name } = some(others);
      const result = await enter(person.session, name);
      if (result.in || result.why !== 'taken') problem(`${person.email} tried to enter as ${name}: ${result.in ? 'in' : result.why}`);
      else tally.refusedOthers++;
    }
    for (const session of person.ended.splice(0)) {
      const result = await enter(session, person.names[0]!);
      if (result.in || result.why !== CLOSE.signedOut) problem(`${person.email} used a session that had ended: ${result.in ? 'in' : result.why}`);
      else tally.refusedSessions++;
    }
    for (const link of person.usedLinks.splice(0)) {
      const { status } = await post('sign-in', null, { link });
      if (status !== 403) problem(`${person.email} used a link twice: ${status}`);
      else tally.refusedLinks++;
    }
    if (!person.banned) return;
    await signIn(person); // that works, so that one can read why and delete the account
    await post('agree', person.session, {});
    for (const name of [...person.names, `New ${botName(person.index).slice(4)}`]) {
      const result = await enter(person.session!, name);
      if (result.in || result.why !== CLOSE.banned) problem(`${person.email} is banned and was told ${result.in ? 'welcome' : result.why}`);
      else tally.refusedBanned++;
    }
  }));
}

try {
  const seeding = await ShardDatabase.open(database.url);
  const helms = square.map((tile, i): ItemRecord => ({
    id: i + 1, kind: 'platehelm', amount: 1, owner: null, bag: null, slot: null, ...tile, z: 0, expires: GROUND_MS,
    maker: `Smith ${i}`, durability: 100, maximum: 100, material: null, corpse: null,
  }));
  await seeding.save({ time: 0, characters: [], items: helms, removedItems: [], resources: [], gold: [] });
  await seeding.close();
  await look.connect();
  await query("INSERT INTO accounts (email, admin) VALUES ($1, true)", [ADMIN]);
  await query(`CREATE FUNCTION dawdle() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(CASE TG_TABLE_NAME WHEN 'admin_log' THEN ${3 * PART_SECONDS} ELSE ${PART_SECONDS} END); RETURN NULL; END $$`);
  for (const table of ['characters', 'items', 'gold_log', 'accounts', 'sessions', 'bans', 'mutes', 'admin_log']) {
    await query(`CREATE TRIGGER slow AFTER INSERT OR DELETE ON ${table} FOR EACH STATEMENT EXECUTE FUNCTION dawdle()`);
  }
  const adminSession = (await links.signIn((await links.createLink(ADMIN, false))!))!;

  for (kill = 1; kill <= kills; kill++) {
    over = false;
    const child = fork(fileURLToPath(new URL('./restart-shard.ts', import.meta.url)), [database.url, String(SNAPSHOT_MS)]);
    [port] = await once(child, 'message') as [number];
    await knock();
    const lives = [...people.map(live), moderate(adminSession)].map((life) => life.catch((error: Error) => problem(error.stack ?? error.message)));
    await sleep(300 + Math.random() * 2_500);
    const writes = await query<{ query: string }>("SELECT query FROM pg_stat_activity WHERE datname = current_database() AND wait_event = 'PgSleep'");
    over = true;
    child.kill('SIGKILL');
    for (const { query: text } of writes) tally[/characters|items|gold_log/.test(text) ? 'killedDuringSnapshot' : 'killedDuringAccountWrite']++;
    await once(child, 'exit');
    for (const person of people) {
      person.socket?.terminate();
      person.playing = null;
    }
    await Promise.all(lives); // each ends by itself, because nothing answers any more
    // PostgreSQL still ends the statement it was at, which then counts as done but unanswered.
    while ((await query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid()")).length) await sleep(20);
    await check();
    console.log(`Kill ${kill}: ${problems.length} problems so far`);
  }
} finally {
  await links.close().catch(() => {});
  await look.end().catch(() => {});
  await database.drop();
}
console.log(tally);
if (kills >= 10) for (const [what, count] of Object.entries(tally)) if (count === 0) problems.push(`Never happened: ${what}`);
for (const text of problems) console.log(text);
console.log(problems.length ? 'FAILED' : `PASSED: ${kills} kills`);
process.exit(problems.length ? 1 : 0);
