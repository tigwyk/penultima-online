/** The real server for restart.ts, which stops it by message because Windows has no gentle signal. */
import { loadMap } from '../server/load-map.ts';
import { startShard } from '../server/start-shard.ts';

const shard = await startShard({
  host: '127.0.0.1', port: 0, origins: ['http://loadtest'], devLogin: true,
  databaseUrl: process.argv[2]!, map: await loadMap(),
});
process.on('message', async () => process.exit(await shard.stop() ? 0 : 1));
process.on('disconnect', () => process.exit(1));
process.send!(shard.port);
