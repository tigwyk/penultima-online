import type { Ground } from '../shared/world-map.ts';
import { ShardDatabase } from './database.ts';
import { Saver } from './saver.ts';
import { startServer, type ServerOptions } from './server.ts';
import { Simulation } from './simulation.ts';

export interface ShardOptions extends Omit<ServerOptions, 'simulation'> {
  databaseUrl: string;
  map: Ground;
  snapshotMs?: number;
}

/** A server whose world outlives it. Waits until no other server is running the same shard. */
export async function startShard({ databaseUrl, map, snapshotMs, ...options }: ShardOptions) {
  const database = await ShardDatabase.open(databaseUrl);
  try {
    const simulation = new Simulation({
      random: Math.random, map, characters: await database.load(),
    });
    const server = await startServer({ ...options, simulation });
    const saver = new Saver(simulation, database, snapshotMs);

    let stopping: Promise<boolean> | null = null;
    return {
      port: server.port,
      /** Settles with the reason if the shard had to stop because it lost its lock. */
      failed: database.lost.then(async (reason) => {
        // Without the lock another server may already be running this world, so nothing more is saved.
        saver.abandon();
        await server.close();
        return reason;
      }),
      /** Stops commands, saves the world and releases the lock. Returns whether the save worked. */
      stop: () => stopping ??= (async () => {
        await server.close();
        const saved = await saver.finish();
        await database.close();
        return saved;
      })(),
    };
  } catch (error) {
    await database.close();
    throw error;
  }
}
