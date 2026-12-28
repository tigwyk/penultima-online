import { loadMap } from './load-map.ts';
import { LOCAL_DATABASE_URL } from './local-database.ts';
import { startShard } from './start-shard.ts';

const shard = await startShard({
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 7770),
  origins: (process.env.ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173').split(','),
  devLogin: process.argv.includes('--dev-login'),
  databaseUrl: process.env.DATABASE_URL ?? LOCAL_DATABASE_URL,
  map: await loadMap(),
});
console.log(`Shard listening on port ${shard.port}`);

void shard.failed.then((reason) => {
  console.error('Stopping, because the shard lock was lost:', reason);
  process.exit(1);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    console.log('Saving the world...');
    const saved = await shard.stop();
    console.log(saved ? 'Saved' : 'The last changes could not be saved');
    process.exit(saved ? 0 : 1);
  });
}
