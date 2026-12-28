import { fileURLToPath } from 'node:url';
import { loadMap } from './load-map.ts';
import { LOCAL_DATABASE_URL } from './local-database.ts';
import { mailer, printLink } from './mail.ts';
import { startShard } from './start-shard.ts';

const { HOST = '127.0.0.1', PORT = '7770', DATABASE_URL = LOCAL_DATABASE_URL, MAIL_KEY, MAIL_FROM, MAX_PLAYERS } = process.env;
/** Set by `npm run server`, where the page comes from `npm run dev`. */
const vite = process.argv.includes('--vite');
const PUBLIC_URL = process.env.PUBLIC_URL ?? `http://localhost:${vite ? 5173 : PORT}`;
const local = ['localhost', '127.0.0.1'].includes(new URL(PUBLIC_URL).hostname);

// Links, sessions and everything said would otherwise be open to whoever is in between, or go nowhere.
if (!local && !PUBLIC_URL.startsWith('https://')) throw new Error('PUBLIC_URL must begin with https://');
if (local && !['127.0.0.1', '::1'].includes(HOST)) throw new Error(`Others can reach ${HOST}, so set PUBLIC_URL to the address they use`);
if (!local && !(MAIL_KEY && MAIL_FROM)) throw new Error('Set MAIL_KEY and MAIL_FROM, or nobody can get a link to sign in');

if (MAX_PLAYERS && !/^[1-9]\d*$/.test(MAX_PLAYERS)) throw new Error('MAX_PLAYERS must be a whole number above 0');

const shard = await startShard({
  host: HOST, port: Number(PORT), publicUrl: PUBLIC_URL,
  folder: vite ? null : fileURLToPath(new URL('../../dist', import.meta.url)),
  databaseUrl: DATABASE_URL,
  map: await loadMap(),
  sendLink: MAIL_KEY && MAIL_FROM ? mailer(MAIL_KEY, MAIL_FROM) : printLink,
  // On this machine nobody needs an invitation, unless one wants to try it.
  inviteOnly: (process.env.INVITE_ONLY ?? String(!local)) === 'true',
  behindProxy: process.env.BEHIND_PROXY === 'true',
  ...(MAX_PLAYERS && { maxPlayers: Number(MAX_PLAYERS) }),
});
console.log(`Shard listening on port ${shard.port}. Play at ${PUBLIC_URL}`);

async function stop(): Promise<void> {
  console.log('Saving the world...');
  const saved = await shard.stop();
  console.log(saved ? 'Saved' : 'The last changes could not be saved');
  process.exit(saved ? 0 : 1);
}
void shard.failed.then((reason) => {
  console.error('Stopping, because the shard lock was lost:', reason);
  process.exit(1);
});
void shard.restart.then(stop);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, stop);
