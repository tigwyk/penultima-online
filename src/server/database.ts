import { readFile, readdir } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { noLocks, noSkills } from '../shared/skills.ts';
import type { GuildRecord, WarRecord } from './guilds.ts';
import type { ItemRecord } from './items.ts';
import type { ResourceRecord } from './resources.ts';
import type { Changes, CharacterRecord, HouseRecord, World } from './simulation.ts';

/** A write that takes longer is given up, so that it cannot push the loss from a crash past a minute. */
export const WRITE_TIMEOUT_MS = 25_000;
/** Ends one slow statement but keeps the connection, so that the write can be tried again. */
export const STATEMENT_TIMEOUT_MS = 10_000;
const RETRY_MS = 500;
/** Any fixed number will do. One database holds one shard. */
const SHARD_LOCK = 7770;
const MIGRATIONS = new URL('../../migrations/', import.meta.url);

/**
 * The world's only connection to its database; accounts have others. The same connection holds the shard lock and does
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
  static async open(url: string, onWait?: () => void): Promise<ShardDatabase> {
    const client = await connect(url);
    const database = new ShardDatabase(client);
    try {
      for (let waiting = false; ; waiting = true) {
        const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [SHARD_LOCK]);
        if (rows[0].locked) break;
        if (!waiting) {
          console.log('Another server is running this shard. Waiting for it to stop...');
          onWait?.();
        }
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

  async load(): Promise<World> {
    const world = await this.client.query<{ time: number }>('SELECT time FROM world');
    const characters = await this.client.query<CharacterRecord>(
      'SELECT id, name, account, tint, looks, x, y, z, direction, template, skills, attributes, locks, health, mana, murders, fades, orders FROM characters ORDER BY id',
    );
    const items = await this.client.query<ItemRecord>(
      'SELECT id, kind, amount, owner, bag, slot, x, y, z, expires, maker, durability, maximum, material, corpse, banked, fixed, vendor, price, each, turned, repairs, wants, doses, chart, properties FROM items',
    );
    const resources = await this.client.query<ResourceRecord>('SELECT x, y, source, "full", holds, hungry FROM resources');
    const houses = await this.client.query<HouseRecord>('SELECT id, x, y, size, design, door, name, builder, account, open, friends, paid, vendors, departed, spots, rent, earned, farewells FROM houses ORDER BY id');
    const guilds = await this.client.query<GuildRecord>('SELECT id, name, sign, won, lost, members FROM guilds ORDER BY id');
    const wars = await this.client.query<WarRecord>('SELECT id, by, against, asked, since, by_count, against_count, fallen, peace FROM wars ORDER BY id');
    // Everyone begins with gold, so the log knows even those who were deleted.
    const last = await this.client.query<{ id: number | null }>(
      'SELECT greatest((SELECT max(id) FROM characters), (SELECT max(who) FROM gold_log)) AS id',
    );
    return {
      lastCharacter: last.rows[0]!.id ?? 0,
      time: world.rows[0]!.time,
      // Skills added to the game since the last save start at 0, and rise.
      characters: characters.rows.map((row) => ({ ...row, skills: { ...noSkills(), ...row.skills }, locks: { ...noLocks(), ...row.locks } })),
      items: items.rows,
      resources: resources.rows,
      houses: houses.rows,
      guilds: guilds.rows,
      wars: wars.rows,
    };
  }

  /** Characters whose account was deleted just before a crash. */
  async orphans(): Promise<number[]> {
    const { rows } = await this.client.query<{ id: number }>(
      'SELECT id FROM characters c WHERE account IS NOT NULL AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = c.account)',
    );
    return rows.map(({ id }) => id);
  }

  /** The same for houses. */
  async orphanedHouses(): Promise<number[]> {
    const { rows } = await this.client.query<{ id: number }>('SELECT id FROM houses h WHERE account IS NOT NULL AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = h.account)');
    return rows.map(({ id }) => id);
  }

  /** Writes everything or nothing. */
  async save({ time, characters, items, removedItems, resources, gold, removedCharacters = [], houses = [], removedHouses = [], guilds = [], removedGuilds = [], wars = [], removedWars = [] }: Changes): Promise<void> {
    const deadline = setTimeout(
      () => this.lose(new Error('Writing a snapshot took too long')), WRITE_TIMEOUT_MS,
    );
    try {
      await this.transaction(async () => {
        // Somebody new may already have a name that was given up since the last snapshot.
        await this.client.query(`
          UPDATE characters c SET name = '#' || c.id WHERE id = ANY($1)
          OR EXISTS (SELECT 1 FROM jsonb_populate_recordset(NULL::characters, $2) r WHERE r.id = c.id AND r.name <> c.name)
        `, [removedCharacters, JSON.stringify(characters)]);
        await this.client.query(`
          INSERT INTO characters (id, name, account, tint, looks, x, y, z, direction, template, skills, attributes, locks, health, mana, murders, fades, orders)
          SELECT id, name, account, tint, looks, x, y, z, direction, template, skills, attributes, locks, health, mana, coalesce(murders, 0), coalesce(fades, 0), coalesce(orders, 0)
          FROM jsonb_populate_recordset(NULL::characters, $1)
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name, account = EXCLUDED.account, tint = EXCLUDED.tint, looks = EXCLUDED.looks, direction = EXCLUDED.direction,
            x = EXCLUDED.x, y = EXCLUDED.y, z = EXCLUDED.z, template = EXCLUDED.template,
            skills = EXCLUDED.skills, attributes = EXCLUDED.attributes, locks = EXCLUDED.locks, health = EXCLUDED.health, mana = EXCLUDED.mana, murders = EXCLUDED.murders, fades = EXCLUDED.fades, orders = EXCLUDED.orders
        `, [JSON.stringify(characters)]);
        await this.client.query(`
          INSERT INTO items (id, kind, amount, owner, bag, slot, x, y, z, expires, maker, durability, maximum, material, corpse, banked, fixed, vendor, price, each, turned, repairs, wants, doses, chart, properties)
          SELECT id, kind, amount, owner, bag, slot, x, y, z, expires, maker, durability, maximum, material, corpse, coalesce(banked, false), fixed, vendor, price, coalesce(each, false), coalesce(turned, 0), repairs, wants, coalesce(doses, 0), chart, properties
          FROM jsonb_populate_recordset(NULL::items, $1)
          ON CONFLICT (id) DO UPDATE SET
            kind = EXCLUDED.kind, amount = EXCLUDED.amount, owner = EXCLUDED.owner,
            bag = EXCLUDED.bag, slot = EXCLUDED.slot,
            x = EXCLUDED.x, y = EXCLUDED.y, z = EXCLUDED.z, expires = EXCLUDED.expires,
            maker = EXCLUDED.maker, durability = EXCLUDED.durability, maximum = EXCLUDED.maximum, material = EXCLUDED.material, corpse = EXCLUDED.corpse,
            banked = EXCLUDED.banked, fixed = EXCLUDED.fixed, vendor = EXCLUDED.vendor, price = EXCLUDED.price, each = EXCLUDED.each, turned = EXCLUDED.turned, repairs = EXCLUDED.repairs, wants = EXCLUDED.wants, doses = EXCLUDED.doses, chart = EXCLUDED.chart, properties = EXCLUDED.properties
        `, [JSON.stringify(items)]);
        await this.client.query('DELETE FROM items WHERE id = ANY($1)', [removedItems]);
        await this.client.query('DELETE FROM characters WHERE id = ANY($1)', [removedCharacters]);
        await this.client.query('DELETE FROM houses WHERE id = ANY($1)', [removedHouses]);
        await this.client.query(`
          INSERT INTO houses (id, x, y, size, design, door, name, builder, account, open, friends, paid, vendors, departed, spots, rent, earned, farewells)
          SELECT id, x, y, size, design, door, name, builder, account, open, coalesce(friends, '{}'), paid, coalesce(vendors, '[]'), coalesce(departed, '{}'), coalesce(spots, 0), coalesce(rent, 0), coalesce(earned, 0), coalesce(farewells, '[]') FROM jsonb_populate_recordset(NULL::houses, $1)
          ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, builder = EXCLUDED.builder, account = EXCLUDED.account, open = EXCLUDED.open, friends = EXCLUDED.friends, paid = EXCLUDED.paid,
            vendors = EXCLUDED.vendors, departed = EXCLUDED.departed, spots = EXCLUDED.spots, rent = EXCLUDED.rent, earned = EXCLUDED.earned, farewells = EXCLUDED.farewells
        `, [JSON.stringify(houses)]);
        await this.client.query('DELETE FROM wars WHERE id = ANY($1)', [removedWars]);
        await this.client.query('DELETE FROM guilds WHERE id = ANY($1)', [removedGuilds]);
        await this.client.query(`
          INSERT INTO guilds SELECT * FROM jsonb_populate_recordset(NULL::guilds, $1)
          ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, sign = EXCLUDED.sign, won = EXCLUDED.won, lost = EXCLUDED.lost, members = EXCLUDED.members
        `, [JSON.stringify(guilds)]);
        await this.client.query(`
          INSERT INTO wars SELECT * FROM jsonb_populate_recordset(NULL::wars, $1)
          ON CONFLICT (id) DO UPDATE SET since = EXCLUDED.since, by_count = EXCLUDED.by_count, against_count = EXCLUDED.against_count, fallen = EXCLUDED.fallen, peace = EXCLUDED.peace
        `, [JSON.stringify(wars)]);
        await this.client.query(`
          INSERT INTO resources SELECT * FROM jsonb_populate_recordset(NULL::resources, $1)
          ON CONFLICT (x, y, source) DO UPDATE SET "full" = EXCLUDED."full", holds = EXCLUDED.holds, hungry = EXCLUDED.hungry
        `, [JSON.stringify(resources)]);
        await this.client.query(`
          INSERT INTO gold_log (time, who, reason, amount)
          SELECT time, who, reason, amount FROM jsonb_populate_recordset(NULL::gold_log, $1)
        `, [JSON.stringify(gold)]);
        await this.client.query('UPDATE world SET time = $1', [time]);
      });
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
