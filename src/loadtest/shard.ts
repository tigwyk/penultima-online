/**
 * The server under test, in its own process so that the bots cannot distort its timing.
 * Arguments: database address, milliseconds by which to slow every tick.
 */
import { ShardDatabase } from '../server/database.ts';
import { loadMap } from '../server/load-map.ts';
import { Saver } from '../server/saver.ts';
import { startServer, type TickTiming } from '../server/server.ts';
import { Simulation, type Outgoing } from '../server/simulation.ts';

export interface ShardReport {
  ticks: (TickTiming & { duringSnapshot: boolean })[];
  /** Memory in use just after garbage collection, sampled through the measurement. */
  heapMb: number[];
  /** Processor time used, as a share of one core. */
  cpu: number;
}

const HEAP_SAMPLE_MS = 30_000;
const slowMs = Number(process.argv[3]);

class SlowSimulation extends Simulation {
  override tick(now: number): Outgoing[] {
    const until = performance.now() + slowMs;
    while (performance.now() < until);
    return super.tick(now);
  }
}

/** Reserved in advance, so that recording does not look like a memory leak. Enough for an hour. */
const records = new Float64Array(4 * 36_000);
let recorded = 0;
let measuring = false;
const heapMb: number[] = [];
const sampleHeap = () => {
  globalThis.gc!();
  heapMb.push(process.memoryUsage().heapUsed / 1024 / 1024);
};

const simulation = new SlowSimulation({ random: Math.random, map: await loadMap() });
const database = await ShardDatabase.open(process.argv[2]!);
let saving = false;
/** Stays set until the next tick, which is the one a slow snapshot would delay. */
let snapshotSinceTick = false;
new Saver(simulation, {
  save: async (changes) => {
    saving = snapshotSinceTick = true;
    await database.save(changes).finally(() => { saving = false; });
  },
});
const server = await startServer({
  host: '127.0.0.1', port: 0, origins: ['http://loadtest'], devLogin: true,
  onTick: ({ durationMs, lateMs, bytesSent }) => {
    const duringSnapshot = snapshotSinceTick;
    snapshotSinceTick = saving;
    if (!measuring) return;
    if (recorded === records.length) throw new Error('The load test is limited to one hour');
    records[recorded++] = durationMs;
    records[recorded++] = lateMs;
    records[recorded++] = bytesSent;
    records[recorded++] = Number(duringSnapshot);
  },
  simulation,
});

let startedAt = 0;
let cpuAtStart = process.cpuUsage();
process.on('message', (command) => {
  if (command === 'measure') {
    sampleHeap();
    setInterval(sampleHeap, HEAP_SAMPLE_MS);
    startedAt = performance.now();
    cpuAtStart = process.cpuUsage();
    measuring = true;
  } else {
    const { user, system } = process.cpuUsage(cpuAtStart);
    const cpu = (user + system) / 1000 / (performance.now() - startedAt);
    measuring = false;
    sampleHeap();
    const ticks: ShardReport['ticks'] = [];
    for (let i = 0; i < recorded; i += 4) {
      ticks.push({
        durationMs: records[i]!, lateMs: records[i + 1]!, bytesSent: records[i + 2]!,
        duringSnapshot: records[i + 3] === 1,
      });
    }
    process.send!({ ticks, heapMb, cpu } satisfies ShardReport, () => process.exit());
  }
});
process.on('disconnect', () => process.exit());
process.send!(server.port);
