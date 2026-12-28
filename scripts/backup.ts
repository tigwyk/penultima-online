/**
 * Usage: npm run backup [-- <file>]. Copies the live world from Railway into backups/, then restores the
 * copy into a database of its own on this machine to prove that it works. With a file, only checks that one.
 * Players do not notice. Copies older than a month go once a new one has passed. Needs `railway login`, a registered SSH key and `npm run db`.
 */
import { execSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { reportGold } from '../src/server/gold.ts';
import { createTestDatabase } from '../src/server/test-database.ts';

const LIVE_DATABASE = '-p 0aaa6dc3-0e07-4bca-9f2e-098fbe02f377 -e b7b13716-2cad-43e8-b4cf-bf77fbf8ab82 -s 02ad4e45-0f14-4d5d-9ffa-7fd78bb10927';
// shortcut: the copy passes through memory; stream it to the file once worlds get near this size
const MAX_BYTES = 2 ** 30;
/** The privacy page promises 30; the next backup may be a day away. */
const KEEP_DAYS = 29;

/** Saved before it is checked, so that a problem on this machine cannot cost the copy. */
function download(): string {
  const dump = execSync(`npx -y @railway/cli ssh ${LIVE_DATABASE} -- pg_dump -Fc`, { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: MAX_BYTES });
  mkdirSync('backups', { recursive: true });
  const file = `backups/${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.dump`;
  writeFileSync(file, dump, { flag: 'wx' });
  return file;
}

function forgetOld(): void {
  const oldest = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 19).replaceAll(':', '-');
  for (const name of readdirSync('backups')) {
    if (!/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.dump$/.test(name) || name >= oldest) continue;
    rmSync(`backups/${name}`);
    console.log(`Deleted the old backup ${name}`);
  }
}

const file = process.argv[2] ?? download();
const database = await createTestDatabase();
try {
  const name = new URL(database.url).pathname.slice(1);
  execSync(`docker compose exec -T db pg_restore -U postgres --no-owner --exit-on-error -d ${name}`, { input: readFileSync(file), stdio: ['pipe', 'inherit', 'inherit'] });
  const client = new pg.Client(database.url);
  await client.connect();
  try {
    const { rows: [found] } = await client.query('SELECT (SELECT count(*) FROM accounts) AS accounts, (SELECT count(*) FROM characters) AS characters, (SELECT count(*) FROM items) AS items');
    const { logged, existing } = await reportGold(client);
    if (logged !== existing) throw new Error(`The gold does not add up: ${logged} logged, ${existing} existing`);
    console.log(`${file} works: ${found.accounts} accounts, ${found.characters} characters, ${found.items} items, ${existing} gold`);
  } finally {
    await client.end();
  }
} catch (cause) {
  throw new Error(`${file} could not be checked, so do not rely on it`, { cause });
} finally {
  await database.drop();
}
// Only after a good new copy, so the last one that works is never lost.
if (!process.argv[2]) forgetOld();
