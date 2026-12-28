/** Usage: npm run admin -- <email> [off]. Works while the shard runs. The account must have signed in once. */
import pg from 'pg';
import { cleanEmail } from './accounts.ts';
import { LOCAL_DATABASE_URL } from './local-database.ts';

const [email, off] = process.argv.slice(2);
const client = new pg.Client(process.env.DATABASE_URL ?? LOCAL_DATABASE_URL);
await client.connect();
const { rowCount } = await client.query('UPDATE accounts SET admin = $2 WHERE email = $1', [cleanEmail(email), off !== 'off']);
await client.end();
console.log(rowCount ? `${email} is ${off === 'off' ? 'no longer' : 'now'} an admin` : 'No account has that address. Sign in with it once first.');
process.exitCode = rowCount ? 0 : 1;
