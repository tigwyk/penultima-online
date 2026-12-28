import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';
import { STATEMENT_TIMEOUT_MS, WRITE_TIMEOUT_MS } from './database.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
export const LINK_MS = 15 * MINUTE_MS;
export const SESSION_MS = 30 * DAY_MS;
export const CHAT_KEPT_MS = 30 * DAY_MS;
export const REPORT_KEPT_MS = 180 * DAY_MS;
/** What was said this long before a report goes with it. */
export const REPORT_SPAN_MS = 10 * MINUTE_MS;
const MAX_REPORT_LINES = 500;
export const MAX_MUTES = 200;

export interface Ban {
  reason: string;
  /** Null for good. */
  until: Date | null;
}

export interface Account {
  id: number;
  email: string;
  admin: boolean;
  /** To the rules, and to being old enough. */
  agreed: boolean;
  ban: Ban | null;
  /** Whom it does not want to hear: accounts, and the names by which it knows them. */
  muted: { account: number; name: string }[];
}

/** Something a character said. */
export interface ChatLine {
  speaker: number;
  name: string;
  x: number;
  y: number;
  /** The name, for a private message. */
  receiver: string | null;
  text: string;
  /** The characters who got to read it. */
  heard: number[];
}

/** Something an admin did, as it is logged. */
export interface Deed {
  admin: number;
  action: string;
  account?: number | null;
  detail: string;
  reason?: string;
}

/** Accounts and moderation, written at once over connections of their own. See docs/adr/0008. */
export class Accounts {
  readonly pool: pg.Pool;
  private readonly now: () => number;

  constructor(url: string, now: () => number = Date.now) {
    this.now = now;
    this.pool = new pg.Pool({
      connectionString: url, max: 4, connectionTimeoutMillis: 5_000, query_timeout: WRITE_TIMEOUT_MS, keepAlive: true,
      // The database gives up first, or what this side thinks has failed could still be written later.
      statement_timeout: STATEMENT_TIMEOUT_MS,
    });
    this.pool.on('error', (error) => console.error('A connection for accounts was lost:', error.message));
  }

  /** Makes a link for an address that may sign in, and returns its secret. Null for any other. */
  async createLink(email: string, inviteOnly: boolean): Promise<string | null> {
    if (inviteOnly) {
      const { rowCount } = await this.pool.query(
        'SELECT 1 FROM invitations WHERE email = $1 UNION ALL SELECT 1 FROM accounts WHERE email = $1 AND admin', [email],
      );
      if (!rowCount) {
        await this.pool.query(
          'INSERT INTO uninvited VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET asked = EXCLUDED.asked', [email, this.after(0)],
        );
        return null;
      }
    }
    const secret = newSecret();
    await this.pool.query('INSERT INTO sign_in_links VALUES ($1, $2, $3)', [hash(secret), email, this.after(LINK_MS)]);
    return secret;
  }

  /** Uses up a link, makes the account if it is new, and returns the secret of a session. */
  async signIn(link: string): Promise<string | null> {
    return this.transaction(async (client) => {
      const { rows: [found] } = await client.query<{ email: string }>(
        'DELETE FROM sign_in_links WHERE hash = $1 AND expires > $2 RETURNING email', [hash(link), this.after(0)],
      );
      if (!found) return null;
      const { rows: [account] } = await client.query<{ id: number }>(`
        INSERT INTO accounts (email) VALUES ($1) ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id
      `, [found.email]);
      const secret = newSecret();
      await client.query('INSERT INTO sessions VALUES ($1, $2, $3)', [hash(secret), account!.id, this.after(SESSION_MS)]);
      return secret;
    });
  }

  /** Whose session this is, if anyone's. */
  async of(session: string): Promise<Account | null> {
    const { rows } = await this.pool.query<Account>(`
      SELECT a.id, a.email, a.admin, a.agreed IS NOT NULL AS agreed,
        (SELECT coalesce(json_agg(json_build_object('account', m.muted, 'name', m.name) ORDER BY m.name), '[]')
          FROM mutes m WHERE m.account = a.id) AS muted
      FROM sessions s JOIN accounts a ON a.id = s.account WHERE s.hash = $1 AND s.expires > $2
    `, [hash(session), this.after(0)]);
    return rows[0] ? { ...rows[0], ban: await this.banOf(rows[0].email) } : null;
  }

  async banOf(email: string): Promise<Ban | null> {
    const { rows } = await this.pool.query<Ban>(
      'SELECT reason, until FROM bans WHERE address = $1 AND (until IS NULL OR until > $2)', [hash(email), this.after(0)],
    );
    return rows[0] ?? null;
  }

  async signOut(session: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE hash = $1', [hash(session)]);
  }

  async signOutEverywhere(account: number): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE account = $1', [account]);
  }

  async agree(account: number): Promise<void> {
    await this.pool.query('UPDATE accounts SET agreed = $2 WHERE id = $1', [account, this.after(0)]);
  }

  /** Forgets the address everywhere. A ban stays, as a hash. The characters go with the next snapshot. */
  async delete({ id, email }: Pick<Account, 'id' | 'email'>): Promise<void> {
    await this.transaction(async (client) => {
      await client.query('DELETE FROM accounts WHERE id = $1', [id]);
      await client.query('DELETE FROM sign_in_links WHERE email = $1', [email]);
      await client.query('DELETE FROM invitations WHERE email = $1', [email]);
      await client.query('DELETE FROM uninvited WHERE email = $1', [email]);
      await client.query("UPDATE admin_log SET detail = '(deleted)' WHERE detail = $1", [email]);
    });
  }

  async mute(account: number, muted: number, name: string): Promise<void> {
    await this.pool.query(
      'INSERT INTO mutes VALUES ($1, $2, $3) ON CONFLICT (account, muted) DO UPDATE SET name = EXCLUDED.name', [account, muted, name],
    );
  }

  async unmute(account: number, muted: number): Promise<void> {
    await this.pool.query('DELETE FROM mutes WHERE account = $1 AND muted = $2', [account, muted]);
  }

  async log(lines: (ChatLine & { time: number })[]): Promise<void> {
    await this.pool.query(`
      INSERT INTO chat_log (time, speaker, name, x, y, receiver, text, heard)
      SELECT time, speaker, name, x, y, receiver, text, heard FROM jsonb_populate_recordset(NULL::chat_log, $1)
    `, [JSON.stringify(lines.map((line) => ({ ...line, time: new Date(line.time) })))]);
  }

  /** Keeps a report together with what the reporting character lately got to read. */
  async report(from: { account: number; id: number; name: string }, about: { account: number | null; name: string }, reason: string): Promise<void> {
    await this.pool.query(`
      INSERT INTO reports (created, reporter, reporter_name, reported, reported_name, reason, lines)
      SELECT $1::timestamptz, $2::integer, $3, $4::integer, $5, $6, (SELECT coalesce(json_agg(l), '[]') FROM (
        SELECT * FROM (
          SELECT id, time, name, receiver, x, y, text FROM chat_log WHERE time > $7 AND $8 = ANY (heard) ORDER BY id DESC LIMIT ${MAX_REPORT_LINES}
        ) latest ORDER BY id) l)
    `, [this.after(0), from.account, from.name, about.account, about.name, reason, this.after(-REPORT_SPAN_MS), from.id]);
  }

  /** Forgets whatever has been kept for long enough. */
  async forgetOld(): Promise<void> {
    await this.pool.query('DELETE FROM chat_log WHERE time < $1', [this.after(-CHAT_KEPT_MS)]);
    await this.pool.query('DELETE FROM reports WHERE created < $1', [this.after(-REPORT_KEPT_MS)]);
    await this.pool.query('DELETE FROM uninvited WHERE asked < $1', [this.after(-CHAT_KEPT_MS)]);
    for (const table of ['sign_in_links', 'sessions']) await this.pool.query(`DELETE FROM ${table} WHERE expires <= $1`, [this.after(0)]);
    await this.pool.query('DELETE FROM bans WHERE until <= $1', [this.after(0)]);
  }

  /** Does something for an admin, and logs it in the same transaction, so that neither happens alone. */
  async moderate(deed: Deed, work?: (client: pg.PoolClient) => Promise<unknown>): Promise<void> {
    await this.transaction(async (client) => {
      await work?.(client);
      await client.query('INSERT INTO admin_log (time, admin, action, account, detail, reason) VALUES ($1, $2, $3, $4, $5, $6)', [
        this.after(0), deed.admin, deed.action, deed.account ?? null, deed.detail, deed.reason ?? '',
      ]);
    });
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private after(ms: number): Date {
    return new Date(this.now() + ms);
  }

  private async transaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken: Error | undefined;
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch((cause: Error) => { broken = cause; });
      throw error;
    } finally {
      client.release(broken);
    }
  }
}

/** In the one form in which addresses are stored, or null when it is none. */
export function cleanEmail(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const email = text.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>()"',;:\\]+@[^\s@<>()"',;:\\]+\.[^\s@<>()"',;:\\.]+$/.test(email) ? email : null;
}

// shortcut: whoever steals the database can test guesses of banned addresses; add a secret key if that ever matters
export function hash(text: string): Buffer {
  return createHash('sha256').update(text).digest();
}

function newSecret(): string {
  return randomBytes(32).toString('base64url');
}
