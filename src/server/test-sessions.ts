import pg from 'pg';
import { hash } from './accounts.ts';

/** The secret of a player's session in a test. */
export const testSession = (name: string) => `test-${Buffer.from(name.toLowerCase()).toString('hex')}`;
/** What the browser of that player would send. */
export const testCookie = (name: string) => `penultima=${testSession(name)}`;
export const testEmail = (name: string) => `${name.toLowerCase().replaceAll(/[^a-z]/g, '.')}@players.test`;

/**
 * Writes accounts that are signed in and have agreed to the rules into a database of a test, whose
 * schema must exist already. Does nothing for those who have one. In a new database they are numbered from 1 in the order of the names.
 */
export async function createSessions(url: string, names: string[]): Promise<void> {
  const client = new pg.Client(url);
  await client.connect();
  try {
    for (const name of names) {
      await client.query(`
        WITH account AS (INSERT INTO accounts (email, agreed) VALUES ($1, now()) ON CONFLICT DO NOTHING RETURNING id)
        INSERT INTO sessions SELECT $2, id, now() + interval '1 day' FROM account
      `, [testEmail(name), hash(testSession(name))]);
    }
  } finally {
    await client.end();
  }
}
