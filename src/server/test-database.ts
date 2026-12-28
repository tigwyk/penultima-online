import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { LOCAL_DATABASE_URL } from './local-database.ts';

/** An empty database of its own beside the development one. Drop it when done. */
export async function createTestDatabase() {
  const name = `test_${randomBytes(6).toString('hex')}`;
  const admin = async (sql: string) => {
    const client = new pg.Client({ connectionString: LOCAL_DATABASE_URL, connectionTimeoutMillis: 5_000 });
    await client.connect().catch((cause) => {
      throw new Error('Cannot reach the local database. Start it with: npm run db', { cause });
    });
    try {
      await client.query(sql);
    } finally {
      await client.end();
    }
  };
  await admin(`CREATE DATABASE ${name}`);
  return {
    url: LOCAL_DATABASE_URL.replace(/[^/]*$/, name),
    drop: () => admin(`DROP DATABASE ${name} WITH (FORCE)`),
  };
}
