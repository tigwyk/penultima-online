/**
 * The real server for restart.ts and kills.ts, stopped by message because Windows has no gentle signal.
 * Arguments: database address, milliseconds between snapshots if not the usual, milliseconds before the first collapse if not the usual,
 * and the health of the champion if the altar should begin with him.
 */
import { loadMap } from '../server/load-map.ts';
import { startShard } from '../server/start-shard.ts';
import { hurryAltar } from './hurry-altar.ts';

if (process.argv[5]) hurryAltar(5, 0, Number(process.argv[5]));

const shard = await startShard({
  host: '127.0.0.1', port: 0, publicUrl: 'http://loadtest', folder: null,
  sendLink: async () => {}, inviteOnly: false, maxPlayers: Infinity, maxPerAddress: Infinity, maxRequests: Infinity,
  databaseUrl: process.argv[2]!, map: await loadMap(),
  ...(process.argv[3] && { snapshotMs: Number(process.argv[3]) }),
  ...(process.argv[4] && { graceMs: Number(process.argv[4]) }),
});
process.on('message', async () => process.exit(await shard.stop() ? 0 : 1));
process.on('disconnect', () => process.exit(1));
process.send!(shard.port);
