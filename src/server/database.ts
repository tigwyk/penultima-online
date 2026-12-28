import { readFile, readdir } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import type { CharacterRecord } from './simulation.ts';

/** A write that takes longer is given up, so that it cannot push the loss from a crash past a minute. */
export const WRITE_TIMEOUT_MS = 25_000;
/** Ends one slow statement but keeps the connection, so that the write can be tried again. */
const STATEMENT_TIMEOUT_MS = 10_000;
const RETRY_MS = 500;
/** Any fixed number will do. One database holds one shard. */
const SHARD_LOCK = 7770;
const MIGRATIONS = new URL('../../migrations/', import.meta.url);

/**
 * The shard's only connection to its database. The same connection holds the shard lock and does
 * the writing, so a server that has lost the lock cannot overwrite the work of its successor.
 */
export class ShardDatabase {
  /** Settles with the reason when the connection, and so the lock, is lost. */
  readonly lost: Promise<Error>;
  private readonly client: pg.Client;
  private readonly lose: (reason: Error) => void;
  private closing = false;

  private constructor(client: pg.Client) {
    this.client = client;
    const { promise, resolve } = Promise.withResolvers<Error>();
    this.lost = promise;
    this.lose = resolve;
    client.on('error', resolve);
    client.on('end', () => {
      if (!this.closing) resolve(new Error('The database closed the connection'));
    });
  }

  /** Waits for the database and for any other server of this shard to finish, then updates the schema. */
  static async open(url: string): Promise<ShardDatabase> {
    const client = await connect(url);
    const database = new ShardDatabase(client);
    try {
      for (let waiting = false; ; waiting = true) {
        const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [SHARD_LOCK]);
        if (rows[0].locked) break;
        if (!waiting) console.log('Another server is running this shard. Waiting for it to stop...');
        await sleep(RETRY_MS);
      }
      await client.query(`SET statement_timeout = ${STATEMENT_TIMEOUT_MS}`);
      await database.migrate();
      return database;
    } catch (error) {
      await database.close().catch(() => {});
      throw error;
    }
  }

  async load(): Promise<CharacterRecord[]> {
    const { rows } = await this.client.query<CharacterRecord>(
      'SELECT id, name, tint, x, y, z, direction FROM characters ORDER BY id',
    );
    return rows;
  }

  /** Writes everything or nothing. */
  async save(characters: CharacterRecord[]): Promise<void> {
    const deadline = setTimeout(
      () => this.lose(new Error('Writing a snapshot took too long')), WRITE_TIMEOUT_MS,
    );
    try {
      await this.transaction(() => this.client.query(`
        INSERT INTO characters (id, name, tint, x, y, z, direction)
        SELECT id, name, tint, x, y, z, direction
        FROM jsonb_populate_recordset(NULL::characters, $1)
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name, tint = EXCLUDED.tint, direction = EXCLUDED.direction,
          x = EXCLUDED.x, y = EXCLUDED.y, z = EXCLUDED.z
      `, [JSON.stringify(characters)]));
    } finally {
      clearTimeout(deadline);
    }
  }

  /** Releases the lock. */
  async close(): Promise<void> {
    this.closing = true;
    await this.client.end();
  }

  private async migrate(): Promise<void> {
    await this.client.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)');
    const { rows } = await this.client.query<{ name: string }>('SELECT name FROM migrations');
    const done = new Set(rows.map((row) => row.name));
    const files = (await readdir(MIGRATIONS)).filter((name) => name.endsWith('.sql')).sort();
    for (const name of files.filter((file) => !done.has(file))) {
      const sql = await readFile(new URL(name, MIGRATIONS), 'utf8');
      await this.transaction(async () => {
        await this.client.query(sql);
        await this.client.query('INSERT INTO migrations (name) VALUES ($1)', [name]);
      });
      console.log(`Applied ${name}`);
    }
  }

  private async transaction(work: () => Promise<unknown>): Promise<void> {
    await this.client.query('BEGIN');
    try {
      await work();
      await this.client.query('COMMIT');
    } catch (error) {
      await this.client.query('ROLLBACK').catch(() => {}); // the first error says more
      throw error;
    }
  }
}

/** Retries while the database is not up yet; any other problem, such as a wrong password, throws. */
async function connect(url: string): Promise<pg.Client> {
  for (let waiting = false; ; waiting = true) {
    const client = new pg.Client({
      connectionString: url, connectionTimeoutMillis: 10_000, keepAlive: true,
    });
    client.on('error', () => {}); // also reported by connect, or by ShardDatabase once connected
    try {
      await client.connect();
      return client;
    } catch (error) {
      await client.end().catch(() => {});
      const { code } = error as { code?: string };
      if (code !== 'ECONNREFUSED' && code !== '57P03') throw error; // 57P03: still starting up
      if (!waiting) console.log('The database is not running yet. Waiting for it...');
      await sleep(RETRY_MS);
    }
  }
}
