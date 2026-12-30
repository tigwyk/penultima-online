import type { Ground } from '../shared/world-map.ts';
import { Accounts } from './accounts.ts';
import { adminRoutes } from './admin.ts';
import { accountRoutes, type ApiOptions } from './api.ts';
import { ChatLog } from './chat-log.ts';
import { ShardDatabase } from './database.ts';
import { Saver } from './saver.ts';
import { startServer, type ServerOptions } from './server.ts';
import { Simulation } from './simulation.ts';
import { TreasureLand } from './treasure-land.ts';
import { openWeb, type WebOptions } from './web.ts';

const FORGET_EVERY_MS = 60 * 60_000;

export interface ShardOptions extends WebOptions, Pick<ApiOptions, 'sendLink' | 'inviteOnly'>,
  Pick<ServerOptions, 'heartbeatMs' | 'onTick' | 'maxPlayers' | 'maxPerAddress'> {
  databaseUrl: string;
  map: Ground;
  snapshotMs?: number;
  /** For how long after the start no neglected house collapses. */
  graceMs?: number;
}

/** A server whose world outlives it. Waits until no other server is running the same shard. */
export async function startShard({ databaseUrl, map, snapshotMs, graceMs, heartbeatMs, onTick, maxPlayers, maxPerAddress, ...options }: ShardOptions) {
  const web = await openWeb(options);
  let database: ShardDatabase | undefined;
  let accounts: Accounts | undefined;
  try {
    const world = database = await ShardDatabase.open(databaseUrl, () => { web.state = 'waiting'; });
    const people = accounts = new Accounts(databaseUrl);
    TreasureLand.of(map); // now rather than while people play
    const simulation = new Simulation({ random: Math.random, map, graceMs, ...await world.load() });
    for (const id of await world.orphans()) simulation.remove(id);
    for (const id of await world.orphanedHouses()) simulation.collapse(id);
    const chatLog = new ChatLog(people);
    const forget = () => people.forgetOld().catch((error: unknown) => console.error('Old records could not be deleted:', error));
    void forget();
    const forgetting = setInterval(forget, FORGET_EVERY_MS);
    const game = startServer({ web, accounts: people, chatLog, simulation, heartbeatMs, onTick, maxPlayers, maxPerAddress });
    const saver = new Saver(simulation, world, snapshotMs);
    const { promise: restart, resolve: onRestart } = Promise.withResolvers<void>();
    const forPlayers = accountRoutes({ ...options, web, accounts: people, simulation, game });
    const forAdmins = adminRoutes({ web, accounts: people, simulation, game, onRestart });
    web.route = async (...request) => await forPlayers(...request) || forAdmins(...request);
    web.state = 'running';

    const end = async () => {
      web.state = 'stopping';
      await game.close();
      clearInterval(forgetting);
      await Promise.all([web.close(), chatLog.close()]);
    };
    let stopping: Promise<boolean> | null = null;
    return {
      port: web.port,
      /** Settles when a planned restart is due. */
      restart,
      /** Settles with the reason if the shard had to stop because it lost its lock. */
      failed: world.lost.then(async (reason) => {
        // Without the lock another server may already be running this world, so nothing more is saved.
        saver.abandon();
        await end();
        await people.close();
        return reason;
      }),
      /** Stops commands, saves the world and releases the lock. Returns whether the save worked. */
      stop: () => stopping ??= (async () => {
        await end();
        const saved = await saver.finish();
        await people.close();
        await world.close();
        return saved;
      })(),
    };
  } catch (error) {
    await Promise.all([web.close(), accounts?.close(), database?.close()]);
    throw error;
  }
}
