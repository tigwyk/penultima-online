import { readFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { isGuildName, isGuildSign } from '../shared/guilds.ts';
import { MAX_HOUSE_NAME } from '../shared/houses.ts';
import { CLOSE, MAX_SPEECH, cleanSpeech, isHouseName, isReservedName, isValidName } from '../shared/protocol.ts';
import { cleanEmail, hash, type Account, type Accounts, type Deed } from './accounts.ts';
import type { GameServer } from './server.ts';
import type { Simulation } from './simulation.ts';
import { readBody, reply, sessionOf, type Route, type Web } from './web.ts';

const PAGE = new URL('./admin-page/', import.meta.url);
const MAX_LINES = 500;
const LONGEST_RESTART_S = 24 * 60 * 60;

export interface AdminOptions {
  web: Web;
  accounts: Accounts;
  simulation: Simulation;
  game: GameServer;
  /** Called when the time for a planned restart has come. */
  onRestart: () => void;
}

type Body = Record<string, unknown>;

/** The admins' page. For everyone else nothing here exists. */
export function adminRoutes({ web, accounts, simulation, game, onRestart }: AdminOptions): Route {
  const { pool } = accounts;

  const gets: Record<string, (query: URLSearchParams) => Promise<object | null>> = {
    overview: async () => {
      const [reports, invitations, uninvited, log] = await Promise.all([
        pool.query('SELECT id, created, reporter_name, reported_name, reported, reason, lines FROM reports WHERE closed IS NULL ORDER BY id'),
        pool.query('SELECT email, created FROM invitations ORDER BY email'),
        pool.query('SELECT email, asked FROM uninvited u WHERE NOT EXISTS (SELECT 1 FROM invitations i WHERE i.email = u.email) ORDER BY asked DESC LIMIT 100'),
        pool.query('SELECT l.time, a.email AS admin, l.action, l.account, l.detail, l.reason FROM admin_log l LEFT JOIN accounts a ON a.id = l.admin ORDER BY l.id DESC LIMIT 100'),
      ]);
      return {
        present: simulation.everyone(), restartsIn: game.restartsIn,
        reports: reports.rows, invitations: invitations.rows, uninvited: uninvited.rows, log: log.rows,
      };
    },
    chat: async (query) => {
      const from = new Date(query.get('from') ?? '');
      const to = new Date(query.get('to') ?? '');
      if (isNaN(+from) || isNaN(+to)) return null;
      const { rows } = await pool.query(`
        SELECT time, name, receiver, x, y, text FROM chat_log
        WHERE time BETWEEN $1 AND $2 AND ($3 = '' OR lower(name) = lower($3) OR lower(receiver) = lower($3))
        ORDER BY id DESC LIMIT ${MAX_LINES}
      `, [from, to, query.get('name') ?? '']);
      return { lines: rows.reverse(), most: MAX_LINES };
    },
    account: async (query) => {
      const account = await findAccount(query.get('of') ?? '');
      if (!account) return null;
      const [reports, deeds, ban] = await Promise.all([
        pool.query('SELECT id, created, reporter_name, reported_name, reason, closed, lines FROM reports WHERE reported = $1 ORDER BY id DESC', [account.id]),
        pool.query('SELECT time, action, detail, reason FROM admin_log WHERE account = $1 ORDER BY id DESC', [account.id]),
        accounts.banOf(account.email),
      ]);
      return { ...account, ban, characters: simulation.charactersOf(account.id), reports: reports.rows, deeds: deeds.rows };
    },
  };

  /** Each returns null when it was done, or else what was wrong with it. */
  const posts: Record<string, (body: Body, admin: Account) => Promise<string | null>> = {
    kick: async ({ character, reason }, admin) => {
      const found = simulation.find(String(character));
      if (!found?.account || !isText(reason)) return 'Give the name of a character, and a reason.';
      await log(admin, 'kick', found.account, found.name, reason);
      game.kick({ account: found.account, character: found.id }, CLOSE.kicked, shorten(`An admin removed you: ${reason}`));
      return null;
    },
    ban: async ({ account, reason, until }, admin) => {
      const found = await findAccount(String(account));
      const end = until ? new Date(String(until)) : null;
      if (!found || !isText(reason) || (end && !(+end > Date.now()))) return 'Give an account, a reason, and a day to come or none.';
      if (found.admin) return 'An admin cannot be banned.';
      await accounts.moderate(deed(admin, 'ban', found.id, end ? `until ${end.toISOString()}` : 'for good', reason), (client) => client.query(
        'INSERT INTO bans VALUES ($1, $2, $3) ON CONFLICT (address) DO UPDATE SET reason = EXCLUDED.reason, until = EXCLUDED.until',
        [hash(found.email), reason, end],
      ));
      game.kick({ account: found.id }, CLOSE.banned, 'You are banned');
      return null;
    },
    unban: async ({ account }, admin) => {
      const found = await findAccount(String(account));
      if (!found) return 'There is no such account.';
      await accounts.moderate(deed(admin, 'unban', found.id, ''), (client) => client.query('DELETE FROM bans WHERE address = $1', [hash(found.email)]));
      return null;
    },
    rename: async ({ character, name, reason }, admin) => {
      const found = simulation.find(String(character));
      if (!found || typeof name !== 'string' || !isValidName(name) || isReservedName(name) || !isText(reason)) return 'Give a character, a new name that players may have, and a reason.';
      const other = simulation.find(name);
      if (other && other.id !== found.id) return 'Somebody has that name.';
      const { name: old } = found;
      await log(admin, 'rename', found.account, `${old} is now ${name}`, reason);
      if (simulation.find(old)?.id !== found.id || (simulation.find(name)?.id ?? found.id) !== found.id) return 'Something changed just now. Try again.';
      simulation.rename(found.id, name);
      if (found.account) game.kick({ account: found.account, character: found.id }, CLOSE.kicked, shorten(`An admin renamed you to ${name}: ${reason}`));
      return null;
    },
    'rename-house': async ({ character, name, reason }, admin) => {
      const account = simulation.find(String(character))?.account;
      if (!account || !simulation.houseOf(account) || !isHouseName(name) || !isText(reason)) return `Give a character who has a house, a new name of up to ${MAX_HOUSE_NAME} characters, and a reason.`;
      await log(admin, 'rename house', account, `${simulation.houseOf(account)!.name} is now ${name}`, reason);
      const house = simulation.houseOf(account);
      if (!house) return 'Something changed just now. Try again.';
      simulation.renameHouse(house.id, name);
      return null;
    },
    'rename-guild': async ({ guild, name, sign, reason }, admin) => {
      const found = simulation.findGuild(String(guild));
      if (!found || !isGuildName(name) || !isGuildSign(sign) || !isText(reason)) return 'Give the name or sign of a guild, a new name of 3 to 24 letters, a new sign of 2 to 4 capital letters, and a reason.';
      if (isReservedName(name) || isReservedName(sign)) return 'That is a name that players may not have.';
      if ([name, sign].some((what) => (simulation.findGuild(what)?.id ?? found.id) !== found.id)) return 'Another guild has that name or sign.';
      await log(admin, 'rename guild', null, `${found.name} [${found.sign}] is now ${name} [${sign}]`, reason);
      return simulation.renameGuild(found.id, name, sign) && 'Something changed just now. Try again.';
    },
    'close-report': async ({ id }, admin) => {
      if (!Number.isInteger(id)) return 'There is no such report.';
      const { rows: [report] } = await pool.query<{ reported: number | null; reported_name: string }>('SELECT reported, reported_name FROM reports WHERE id = $1', [id]);
      if (!report) return 'There is no such report.';
      await accounts.moderate(deed(admin, 'close report', report.reported, `${id}, about ${report.reported_name}`),
        (client) => client.query('UPDATE reports SET closed = now() WHERE id = $1 AND closed IS NULL', [id]));
      return null;
    },
    announce: async ({ text }, admin) => {
      if (!isText(text)) return `Give a text of up to ${MAX_SPEECH} characters.`;
      await log(admin, 'announce', null, text);
      game.broadcast({ type: 'announce', text });
      return null;
    },
    invite: async ({ email }, admin) => {
      const address = cleanEmail(email);
      if (!address) return 'That is no email address.';
      await accounts.moderate(deed(admin, 'invite', null, address), (client) => client.query('INSERT INTO invitations (email) VALUES ($1) ON CONFLICT DO NOTHING', [address]));
      return null;
    },
    uninvite: async ({ email }, admin) => {
      const address = cleanEmail(email);
      if (!address) return 'That is no email address.';
      await accounts.moderate(deed(admin, 'uninvite', null, address), (client) => client.query('DELETE FROM invitations WHERE email = $1', [address]));
      return null;
    },
    restart: async ({ seconds }, admin) => {
      if (seconds !== null && !(Number.isInteger(seconds) && (seconds as number) >= 1 && (seconds as number) <= LONGEST_RESTART_S)) return 'Give a number of seconds up to a day.';
      await log(admin, seconds === null ? 'cancel restart' : 'restart', null, seconds === null ? '' : `in ${seconds as number} s`);
      game.planRestart(seconds as number | null, onRestart);
      return null;
    },
  };

  const deed = (admin: Account, action: string, account: number | null, detail: string, reason = ''): Deed =>
    ({ admin: admin.id, action, account, detail, reason });
  const log = (...about: Parameters<typeof deed>) => accounts.moderate(deed(...about));

  /** By its number, its address or one of its characters. */
  async function findAccount(of: string): Promise<{ id: number; email: string; admin: boolean; created: Date } | null> {
    const id = /^\d{1,9}$/.test(of) ? Number(of) : simulation.find(of)?.account ?? null;
    const { rows } = await pool.query('SELECT id, email, admin, created FROM accounts WHERE id = $1 OR email = $2', [id, of.trim().toLowerCase()]);
    return rows[0] ?? null;
  }

  async function adminOf(request: IncomingMessage): Promise<Account | null> {
    const session = sessionOf(request, web.secure);
    const account = session === null ? null : await accounts.of(session);
    return account?.admin ? account : null;
  }

  return async (request, response, path) => {
    if (path !== '/admin' && path !== '/admin.js' && !path.startsWith('/api/admin/')) return false;
    const admin = await adminOf(request);
    if (!admin) return false;
    if (path === '/admin' || path === '/admin.js') {
      response.writeHead(200, { 'Content-Type': path === '/admin' ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(await readFile(new URL(path === '/admin' ? 'admin.html' : 'admin.js', PAGE)));
      return true;
    }
    const action = path.slice('/api/admin/'.length);
    if (request.method === 'GET' && Object.hasOwn(gets, action)) {
      const result = await gets[action]!(new URL(request.url!, web.publicUrl).searchParams);
      reply(response, result ? 200 : 404, result ?? { error: 'Nothing was found.' });
      return true;
    }
    if (!Object.hasOwn(posts, action)) return false;
    const body = await readBody(request, web.origins);
    const problem = body ? await posts[action]!(body, admin) : 'That request did not come from this page.';
    reply(response, problem ? 400 : 200, problem ? { error: problem } : {});
    return true;
  };
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_SPEECH && value === cleanSpeech(value);
}

/** A connection can give at most 123 bytes as the reason for closing it. */
function shorten(text: string): string {
  while (Buffer.byteLength(text) > 120) text = text.slice(0, -1).toWellFormed();
  return text;
}
