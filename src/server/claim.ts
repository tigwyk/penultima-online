/**
 * Usage: npm run claim -- <character> <email>. Gives a character that is older than accounts to one.
 * Waits until the shard is stopped, because a running one would not notice.
 */
import { MAX_CHARACTERS } from './simulation.ts';
import { cleanEmail } from './accounts.ts';
import { ShardDatabase } from './database.ts';
import { LOCAL_DATABASE_URL } from './local-database.ts';
import pg from 'pg';

/** Returns what was wrong, or null when it worked. */
export async function claim(url: string, name: string, address: string): Promise<string | null> {
  const email = cleanEmail(address);
  if (!email) return `${address} is no email address`;
  const lock = await ShardDatabase.open(url);
  const client = new pg.Client(url);
  try {
    await client.connect();
    const { rows: [character] } = await client.query<{ id: number; account: number | null }>('SELECT id, account FROM characters WHERE lower(name) = lower($1)', [name]);
    if (!character) return `There is no character called ${name}`;
    if (character.account !== null) return `${name} already belongs to an account`;
    const { rows: [account] } = await client.query<{ id: number }>(
      'INSERT INTO accounts (email) VALUES ($1) ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id', [email],
    );
    const { rowCount } = await client.query(
      'UPDATE characters SET account = $1 WHERE id = $2 AND (SELECT count(*) FROM characters WHERE account = $1) < $3', [account!.id, character.id, MAX_CHARACTERS],
    );
    return rowCount ? null : `That account already has ${MAX_CHARACTERS} characters`;
  } finally {
    await client.end();
    await lock.close();
  }
}

if (import.meta.main) {
  const [name, email] = process.argv.slice(2);
  if (!name || !email) throw new Error('Usage: npm run claim -- <character> <email>');
  const problem = await claim(process.env.DATABASE_URL ?? LOCAL_DATABASE_URL, name, email);
  console.log(problem ?? `${name} now belongs to ${email}`);
  process.exitCode = problem ? 1 : 0;
}
