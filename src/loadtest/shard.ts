/**
 * The server under test, in its own process so that the bots cannot distort its timing.
 * Arguments: database address, milliseconds by which to slow every tick, items on the ground,
 * and the village whose first house collapses during the measurement, as JSON, if there is one.
 */
import pg from 'pg';
import { Accounts } from '../server/accounts.ts';
import { adminRoutes } from '../server/admin.ts';
import { ChatLog } from '../server/chat-log.ts';
import { ShardDatabase } from '../server/database.ts';
import { GROUND_MS, type ItemRecord } from '../server/items.ts';
import { loadMap } from '../server/load-map.ts';
import { gildMore } from '../server/monsters.ts';
import { MONSTERS } from '../shared/monsters.ts';
import { AREA_SIZE, HERD, HERD_REGROW_MS, REGROW_MS, type ResourceRecord } from '../server/resources.ts';
import { Saver } from '../server/saver.ts';
import { startServer, type TickTiming } from '../server/server.ts';
import { Simulation, type Outgoing } from '../server/simulation.ts';
import { openWeb } from '../server/web.ts';
import type { Point } from '../shared/tiles.ts';
import { contains, tilesIn } from '../shared/world-map.ts';
import { reportGold, type GoldReport } from '../server/gold.ts';
import { WEAPONS } from '../shared/combat.ts';
import { kindOfSet } from '../shared/sets.ts';
import { ARMS, findTown } from './life.ts';
import { hurryAltar } from './hurry-altar.ts';
import { botName } from './names.ts';
import { fillVillage, isTaken, type Village } from './village.ts';

export interface ShardReport {
  ticks: (TickTiming & { duringSnapshot: boolean })[];
  /** Memory in use just after garbage collection, sampled through the measurement. */
  heapMb: number[];
  /** Processor time used, as a share of one core. */
  cpu: number;
  /** The number of the first tick after the collapse. */
  fellAt: number | null;
  /** What the gold log says after a last snapshot, if there is a village. */
  gold: GoldReport | null;
}

const HEAP_SAMPLE_MS = 30_000;
const FALLS_AFTER_MS = 8_000;
const slowMs = Number(process.argv[3]);

class SlowSimulation extends Simulation {
  /** Fighters come good enough for the special move of their weapon, which would take them hours to learn. */
  override join(...all: Parameters<Simulation['join']>): number {
    const id = super.join(...all);
    const { skills } = this['present'].get(id)!;
    for (const { skill } of Object.values(WEAPONS)) if (skill && skills[skill] >= 400) skills[skill] = Math.max(skills[skill], 650);
    return id;
  }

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
const village = process.argv[5] ? JSON.parse(process.argv[5]) as Village : null;
const open = tilesIn({ x: 0, y: 0, width: map.size, height: map.size }).filter((tile) => map.isOpen(tile) && !(village && isTaken(village, tile)));
const items = Array.from({ length: Number(process.argv[4]) }, (_, i): ItemRecord => ({
  // Feathers, hides and wool for the bots who make things of them, because none of them hunts too.
  id: i + 1, kind: (['feather', 'hide', 'wool'] as const)[i % 10] ?? 'gold', amount: 5, owner: null, bag: null, slot: null,
  ...open[Math.floor(Math.random() * open.length)]!, z: 0, expires: GROUND_MS, maker: null, durability: null, maximum: null, material: null,
}));
// Worn things for tinkers and tailors, because few wear down while a test lasts, and repairs should be seen in every one.
for (let i = 5; i < items.length; i += 10) Object.assign(items[i]!, { kind: i % 20 === 5 ? 'pickaxe' : 'leathertunic', amount: 1, durability: 10, maximum: 100 });
// Potions for the fighters, none of whom brews.
for (let i = 6; i < items.length; i += 10) Object.assign(items[i]!, { kind: (['curepotion', 'healingpotion', 'manapotion', 'poisonpotion'] as const)[(i - 6) / 10 % 4]!, amount: 1 });
// Weapons for the fighters, who only begin with the simplest of each skill, and armour that they are strong enough for.
const pick = (tiles: Point[]) => tiles[Math.floor(Math.random() * tiles.length)]!;
const lairs = map.spawnAreas.filter(({ monster }) => monster === 'skeleton').map((area) => tilesIn(area).filter((tile) => map.isOpen(tile)));
// A worn tunic there would take the place of one from a set.
const byLair = (tile: Point) => map.spawnAreas.some(({ monster, x, y, width, height }) => monster === 'skeleton' && contains({ x: x - 10, y: y - 10, width: width + 20, height: height + 20 }, tile));
for (const item of items) if (item.kind === 'leathertunic' && byLair(item)) item.kind = 'pickaxe';
if (items.length > 0) {
  const { pieces, material } = kindOfSet('bearskin');
  for (const [lair, tiles] of lairs.entries()) {
    const put = (thing: Partial<ItemRecord>, tile: Point) => items.push({ ...items[0]!, id: items.length + 1, amount: 1, ...thing, ...tile });
    // A set in every other lair, its pieces together, or hardly anybody would find a whole one.
    const armour: Partial<ItemRecord>[] = lair % 2 ? pieces.map((kind) => ({ kind, material })) : (['ringgloves', 'ringsleeves', 'ringleggings', 'ringtunic'] as const).map((kind) => ({ kind }));
    for (let i = 0; i < 20; i++) {
      // Every other one is magic, because few are found while a test lasts.
      for (const kind of ARMS) put({ kind, properties: i % 2 ? { damage: 3 } : null }, pick(tiles));
      const tile = pick(tiles);
      for (const piece of armour) put({ ...piece, properties: i % 2 && !piece.material ? { health: 3 } : null }, tile);
    }
  }
}
// So few deer are left that the hunters make the wolves hungry within a short test too.
const resources = map.spawnAreas.flatMap(({ hunting }): ResourceRecord[] => (hunting && items.length > 0
  ? [{ x: hunting.deer.x, y: hunting.deer.y, source: 'deer', full: HERD_REGROW_MS * (1 - 18 / HERD) }] : []));
// Starmetal is rare, so that the few who dig for it find some within the test.
if (village) {
  const { x, y } = village.south.mine;
  for (const area of tilesIn({ x: Math.floor(x / AREA_SIZE) - 2, y: Math.floor(y / AREA_SIZE) - 2, width: 5, height: 5 })) resources.push({ ...area, source: 'rock area', full: REGROW_MS, holds: 'starmetal' });
}
Object.assign(MONSTERS.drake, { refillMs: 30_000 }); // or it would be dead before anything is counted, and stay away
gildMore(0.25); // or a run could end before a bot meets a golden one
const database = await ShardDatabase.open(process.argv[2]!);
let world: ConstructorParameters<typeof Simulation>[0] = { random: Math.random, map, items, resources };
if (village) {
  // Through the database, so that everything is saved later as in the real world.
  const filled = fillVillage(village, botName, findTown(map).smithy.tile, items.length + 1);
  items.push(...filled.items);
  const amount = items.reduce((sum, item) => sum + (item.kind === 'gold' ? item.amount : 0), 0);
  await database.save({ time: 0, characters: filled.characters, houses: filled.houses, guilds: filled.guilds, wars: filled.wars, items, removedItems: [], resources, gold: [{ time: 0, who: null, reason: 'start', amount }] });
  world = { random: Math.random, map, ...await database.load() };
}
hurryAltar(3, 5_000);
const simulation = new SlowSimulation(world);
let saving = false;
/** Stays set until the next tick, which is the one a slow snapshot would delay. */
let snapshotSinceTick = false;
const saver = new Saver(simulation, {
  save: async (changes) => {
    saving = snapshotSinceTick = true;
    await database.save(changes).finally(() => { saving = false; });
  },
});
const web = await openWeb({ host: '127.0.0.1', port: 0, publicUrl: 'http://loadtest', folder: null });
const accounts = new Accounts(process.argv[2]!);
const game = startServer({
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
web.route = adminRoutes({ web, accounts, simulation, game, onRestart: () => {} });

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
    if (village) setTimeout(() => {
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
    void finish({ ticks, heapMb, cpu, fellAt });
  }
});
/** Says whether the gold log agrees with the gold that there is after all that happened. */
async function finish(report: Omit<ShardReport, 'gold'>): Promise<void> {
  let gold: GoldReport | null = null;
  if (village) {
    if (!await saver.finish()) throw new Error('The last snapshot failed');
    const client = new pg.Client(process.argv[2]);
    await client.connect();
    gold = await reportGold(client);
    await client.end();
  }
  process.send!({ ...report, gold } satisfies ShardReport, () => process.exit());
}
process.on('disconnect', () => process.exit());
web.state = 'running';
process.send!(web.port);
