/** Usage: npm run admin -- <email> [off]. Works while the shard runs. An admin needs no invitation, so this also lets the first person in. */
import pg from 'pg';
import { cleanEmail } from './accounts.ts';
import { LOCAL_DATABASE_URL } from './local-database.ts';

const [given, off] = process.argv.slice(2);
const email = cleanEmail(given);
if (!email || (off !== undefined && off !== 'off')) throw new Error('Usage: npm run admin -- <email> [off]');
const client = new pg.Client(process.env.DATABASE_URL ?? LOCAL_DATABASE_URL);
await client.connect();
const { rowCount } = await client.query(off
  ? 'UPDATE accounts SET admin = false WHERE email = $1'
  : 'INSERT INTO accounts (email, admin) VALUES ($1, true) ON CONFLICT (email) DO UPDATE SET admin = true', [email]);
await client.end();
console.log(rowCount ? `${email} is ${off ? 'no longer' : 'now'} an admin` : 'No account has that address.');
process.exitCode = rowCount ? 0 : 1;
