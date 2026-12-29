/**
 * The server under test, in its own process so that the bots cannot distort its timing.
 * Arguments: database address, milliseconds by which to slow every tick, items on the ground,
 * and a house that collapses during the measurement, as JSON, if there is one.
 */
import { Accounts } from '../server/accounts.ts';
import { ChatLog } from '../server/chat-log.ts';
import { ShardDatabase } from '../server/database.ts';
import { GROUND_MS, type ItemRecord } from '../server/items.ts';
import { loadMap } from '../server/load-map.ts';
import { HERD, HERD_REGROW_MS, type ResourceRecord } from '../server/resources.ts';
import { Saver } from '../server/saver.ts';
import { startServer, type TickTiming } from '../server/server.ts';
import { Simulation, type HouseRecord, type Outgoing } from '../server/simulation.ts';
import { openWeb } from '../server/web.ts';
import { areaOf, type Site } from '../shared/houses.ts';
import { tilesIn } from '../shared/world-map.ts';
import { ARMS } from './life.ts';

export interface ShardReport {
  ticks: (TickTiming & { duringSnapshot: boolean })[];
  /** Memory in use just after garbage collection, sampled through the measurement. */
  heapMb: number[];
  /** Processor time used, as a share of one core. */
  cpu: number;
  /** The number of the first tick after the collapse. */
  fellAt: number | null;
}

const HEAP_SAMPLE_MS = 30_000;
const FALLS_AFTER_MS = 8_000;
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

const map = await loadMap();
const open = tilesIn({ x: 0, y: 0, width: map.size, height: map.size }).filter((tile) => map.isOpen(tile));
const items = Array.from({ length: Number(process.argv[4]) }, (_, i): ItemRecord => ({
  // Feathers, hides and wool for the bots who make things of them, because none of them hunts too.
  id: i + 1, kind: (['feather', 'hide', 'wool'] as const)[i % 10] ?? 'gold', amount: 5, owner: null, bag: null, slot: null,
  ...open[Math.floor(Math.random() * open.length)]!, z: 0, expires: GROUND_MS, maker: null, durability: null, maximum: null, material: null,
}));
// Worn things for tinkers and tailors, because few wear down while a test lasts, and repairs should be seen in every one.
for (let i = 5; i < items.length; i += 10) Object.assign(items[i]!, { kind: i % 20 === 5 ? 'pickaxe' : 'leathertunic', amount: 1, durability: 10, maximum: 100 });
// Weapons for the fighters, who only begin with the simplest of each skill, and armour that they are strong enough for.
const lairs = map.spawnAreas.filter(({ monster }) => monster === 'skeleton').map((area) => tilesIn(area).filter((tile) => map.isOpen(tile)));
if (items.length > 0) {
  for (const tiles of lairs) {
    for (const kind of [...ARMS, 'ringgloves', 'ringsleeves', 'ringleggings', 'ringtunic'] as const) {
      for (let i = 0; i < 20; i++) items.push({ ...items[0]!, id: items.length + 1, kind, amount: 1, ...tiles[Math.floor(Math.random() * tiles.length)]! });
    }
  }
}
// So few deer are left that the hunters make the wolves hungry within a short test too.
const resources = map.spawnAreas.flatMap(({ hunting }): ResourceRecord[] => (hunting && items.length > 0
  ? [{ x: hunting.deer.x, y: hunting.deer.y, source: 'deer', full: HERD_REGROW_MS * (1 - 18 / HERD) }] : []));
const site = process.argv[5] ? JSON.parse(process.argv[5]) as Site : null;
const houses: HouseRecord[] = [];
if (site) {
  houses.push({ ...site, id: 1, name: 'Ruin', builder: 'Nobody', account: null, open: true, paid: 1e12 });
  const { x, y, width, height } = areaOf(site);
  const add = (change: Partial<ItemRecord>) => items.push({ ...items[0]!, id: items.length + 1, kind: 'dagger', amount: 1, expires: null, x: 0, y: 0, ...change });
  const some = () => ({ x: x + 1 + Math.floor(Math.random() * (width - 2)), y: y + 1 + Math.floor(Math.random() * (height - 2)) });
  // As many as may be fixed: 40 by themselves and 8 bags with 19 in each. And 100 that are not.
  for (let i = 0; i < 40; i++) add({ ...some(), fixed: 'owner' });
  for (let i = 0; i < 8; i++) {
    const bag = add({ ...some(), kind: 'bag', fixed: 'friends' });
    for (let n = 0; n < 19; n++) add({ bag });
  }
  for (let i = 0; i < 100; i++) add({ ...some(), expires: GROUND_MS });
}
const simulation = new SlowSimulation({ random: Math.random, map, items, resources, houses });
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
const web = await openWeb({ host: '127.0.0.1', port: 0, publicUrl: 'http://loadtest', folder: null });
const accounts = new Accounts(process.argv[2]!);
startServer({
  maxPlayers: Infinity, maxPerAddress: Infinity,
  web, accounts, chatLog: new ChatLog(accounts),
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
let fellAt: number | null = null;
let cpuAtStart = process.cpuUsage();
process.on('message', (command) => {
  if (command === 'measure') {
    sampleHeap();
    setInterval(sampleHeap, HEAP_SAMPLE_MS);
    startedAt = performance.now();
    cpuAtStart = process.cpuUsage();
    measuring = true;
    if (site) setTimeout(() => {
      simulation.collapse(1);
      fellAt = recorded / 4;
    }, FALLS_AFTER_MS);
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
    process.send!({ ticks, heapMb, cpu, fellAt } satisfies ShardReport, () => process.exit());
  }
});
process.on('disconnect', () => process.exit());
web.state = 'running';
process.send!(web.port);
