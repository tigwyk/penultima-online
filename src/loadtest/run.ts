import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { loadMap } from '../server/load-map.ts';
import { createTestDatabase } from '../server/test-database.ts';
import { createSessions, testEmail } from '../server/test-sessions.ts';
import { TICK_MS } from '../server/simulation.ts';
import { slainAs } from '../shared/monsters.ts';
import type { Point } from '../shared/tiles.ts';
import { tilesIn, type Rect, type SpawnArea, type WorldMap } from '../shared/world-map.ts';
import { distancesTo } from '../shared/world.ts';
import { Bot } from './bot.ts';
import { MELEE, RANGED, findTown, newKept, newTally, type Work } from './life.ts';
import { botName } from './names.ts';
import type { ShardReport } from './shard.ts';
import { ADMIN, kickSomeone, newTalk, type Talk } from './talk.ts';
import { builtBy, homeIn, isTaken, mapWith, planVillage, workIn } from './village.ts';

export { botName };

export const TICK_LIMIT_MS = 50;
const BOT_UPDATE_MS = 20;
const KICK_EVERY_MS = 5_000;
const ROAM = 7;
const ARRIVAL_TIMEOUT_MS = 120_000;

export interface Scenario {
  name: string;
  bots: number;
  /** How many of the bots share one screen; the others spread out over the map. */
  crowd: number;
  seconds: number;
  /** Items lying on the ground, spread over the map. */
  items?: number;
  /** Whether the bots also gather, craft, shop and trade, in a world full of houses, of which one collapses. */
  busy?: boolean;
  /** Whether the crowd is in and around the house that collapses, and takes what was in it. */
  collapse?: boolean;
  /** Delays every server tick, to prove that the test notices. */
  slowMs?: number;
}

export async function runScenario({ name, bots: count, crowd, seconds, items = 0, busy = false, collapse = false, slowMs = 0 }: Scenario) {
  const empty = await loadMap();
  const square = tilesIn(empty.spawn).find((tile) => empty.isOpen(tile))!;
  const village = busy ? planVillage(empty, square, count) : null;
  const map = village ? mapWith(empty, village) : empty;
  const site = collapse && village ? village.sites[0]! : null;
  const around = site ? tilesIn({ x: site.x - 3, y: site.y - 3, width: 14, height: 14 }).filter((tile) => map.isOpen(tile)) : [square];
  const looter = site && { site, taken: 0 };
  const homes = [...Array.from({ length: crowd }, (_, i) => around[i * 7 % around.length]!), ...spreadOut(map, square, count - crowd, (tile) => !village || !isTaken(village, tile))];
  const database = await createTestDatabase();
  const shard = fork(fileURLToPath(new URL('./shard.ts', import.meta.url)), [database.url, String(slowMs), String(items), ...(village ? [JSON.stringify(village)] : [])], {
    execArgv: ['--expose-gc'],
  });
  let players: Players | undefined;
  let kicking: NodeJS.Timeout | undefined;
  try {
    const [port] = await once(shard, 'message') as [number];
    await createSessions(database.url, [...homes.map((_, i) => botName(i)), ADMIN]);
    const client = new pg.Client(database.url);
    await client.connect();
    await client.query('UPDATE accounts SET admin = true WHERE email = $1', [testEmail(ADMIN)]);
    await client.end();

    players = new Players();
    const town = findTown(map);
    const talk: Talk = newTalk();
    const work = busy ? { town, tally: newTally(), talk: { bots: count, talk } } : undefined;
    const roles = homes.map((_, i) => (busy && i >= crowd && i % 3 === 0 ? (['warrior', 'archer'] as const)[i % 2]! : busy && i >= crowd && i % 12 === 1 ? 'mage' : 'worker'));
    const grounds = huntingGrounds(map, square, count, ({ monster }) => ['skeleton', 'alchemist', 'bandit'].includes(monster));
    const pastures = huntingGrounds(map, square, count, ({ monster }) => slainAs(monster) === 'animals');
    // Some archers, and warriors with the dagger they begin with, live among the animals.
    for (const [i, role] of roles.entries()) if (role !== 'worker') homes[i] = (i % 12 === 3 || i % 48 === 0 ? pastures : grounds)[i]!;
    // And some hunt the deer whose loss makes wolves hungry.
    const wood = huntingGrounds(map, square, count, (area) => map.spawnAreas.some(({ hunting }) => hunting?.deer === area));
    for (const [i, role] of roles.entries()) if (role === 'archer' && i % 24 === 9) homes[i] = wood[i]!;
    // Half of the mages live where herbs grow, and only heal.
    const herbs = placesIn(map, square, map.herbAreas);
    for (const [i, role] of roles.entries()) if (role === 'mage' && i % 24 === 1) {
      const tiles = herbs[Math.floor(i / 24) % herbs.length]!;
      homes[i] = tiles[Math.floor(Math.random() * tiles.length)]!;
    }
    if (village) for (const i of homes.keys()) homes[i] = homeIn(village, i, town.smithy.tile) ?? homes[i]!;
    const builders = new Set(village && builtBy(village).map(({ bot }) => bot));
    const kept = newKept();
    const arms = roles.map((role, i) => { if (role === 'mage') return 'dagger'; const some = role === 'archer' ? RANGED : MELEE; return some[Math.floor(i / 6) % some.length]!; });
    await players.join(port, homes, map, { work: work && ((i) => ({ ...work, guild: { founder: builders.has(i), fighter: roles[i] === 'warrior' && i < village!.firstBot }, ...(looter && i < crowd ? { looter } : i >= village!.firstBot ? workIn(village!, i, kept) : { role: roles[i]!, favourite: arms[i]! }) })) });
    const { bots } = players;

    players.lateMs = [];
    // The wolves mostly become hungry while bots still arrive, and may stay so to the end, with no other warning.
    if (work) Object.assign(work.tally, newTally(), { toldOfHungryWolves: work.tally.toldOfHungryWolves });
    Object.assign(kept, newKept());
    Object.assign(talk, newTalk());
    let failedKicks = 0;
    if (busy) kicking = setInterval(() => void kickSomeone(port, count).catch((error: unknown) => { failedKicks++; console.error(error); }), KICK_EVERY_MS);
    const before = bots.map(({ steps, corrections, heard, returns, misplaced }) =>
      ({ steps, corrections, heard, returns, misplaced }));
    shard.send('measure');
    await sleep(seconds * 1000);
    clearInterval(kicking);
    const tally = work && structuredClone(work.tally);
    const talked = work && { ...talk };
    const botDelay = percentile(players.lateMs, 0.95);
    const lost = bots.filter((bot) => bot.disconnected);
    for (const bot of lost) console.error(`A bot was disconnected: ${bot.state}`);
    const disconnected = lost.length;
    const neighbours = bots.map((bot) => bot.neighbours.size);
    shard.send('report');
    const [report] = await once(shard, 'message') as [ShardReport];

    const durations = report.ticks.map((tick) => tick.durationMs);
    const duringSnapshots = report.ticks.filter((tick) => tick.duringSnapshot);
    const late = report.ticks.map((tick) => tick.lateMs);
    const total = (key: 'steps' | 'corrections' | 'heard' | 'returns' | 'misplaced') =>
      bots.reduce((sum, bot, i) => sum + bot[key] - before[i]![key], 0);
    const afterFall = report.fellAt === null ? [] : durations.slice(report.fellAt, report.fellAt + 50);
    const result = {
      name,
      seconds,
      bots: count,
      items,
      disconnected,
      mostNeighbours: Math.max(...neighbours),
      averageNeighbours: neighbours.reduce((a, b) => a + b, 0) / count,
      returns: total('returns'),
      misplaced: total('misplaced'),
      stepsPerSecond: total('steps') / seconds,
      corrections: total('corrections'),
      speechHeardPerSecond: total('heard') / seconds,
      ticks: durations.length,
      expectedTicks: (seconds * 1000) / TICK_MS,
      tickP95Ms: percentile(durations, 0.95),
      tickP99Ms: percentile(durations, 0.99),
      tickWorstMs: Math.max(...durations),
      ...(village && { tickP95AfterCollapseMs: percentile(afterFall, 0.95), tickWorstAfterCollapseMs: Math.max(...afterFall) }),
      ...(looter && {
        taken: looter.taken, inWalls: bots.filter((bot) => !bot.isOnOpenGround).length,
      }),
      snapshotTicks: duringSnapshots.length,
      snapshotTickP95Ms: percentile(duringSnapshots.map((tick) => tick.durationMs), 0.95),
      snapshotLateWorstMs: Math.max(0, ...duringSnapshots.map((tick) => tick.lateMs)),
      lateP95Ms: percentile(late, 0.95),
      lateWorstMs: Math.max(...late),
      cpuOfOneCore: report.cpu,
      bytesPerSecondPerPlayer:
        report.ticks.reduce((sum, tick) => sum + tick.bytesSent, 0) / seconds / count,
      heapMb: report.heapMb,
      tally,
      talk: talked,
      kept: village && { ...kept },
      gold: report.gold,
      /** When large, this machine could not run the bots properly and the result means little. */
      botDelayP95Ms: botDelay,
    };
    return {
      ...result,
      passed: result.tickP95Ms < TICK_LIMIT_MS
        && !(result.snapshotTickP95Ms >= TICK_LIMIT_MS) // not a number in runs too short for a snapshot
        && disconnected === 0 && result.misplaced === 0
        // A server is not tested by bots that fail to do what they should.
        && (!village || result.corrections === 0 && result.tickP95AfterCollapseMs! < TICK_LIMIT_MS && report.gold!.logged === report.gold!.existing && Object.values(result.kept!).every((times) => times > 0))
        && (!talked || !talk.leaked && failedKicks === 0 && Object.values(talked).every((times) => times > 0))
        && (!looter || looter.taken > 0 && result.inWalls === 0)
        && (!tally || collapse || Object.values(tally).every((count) => typeof count !== 'number' || count > 0) && [tally.foughtWith, tally.moves].every((counts) => Object.values(counts).every((times) => times > 0))),
    };
  } finally {
    clearInterval(kicking);
    players?.close();
    shard.kill();
    await database.drop();
  }
}

/** Bots that all play at once. */
export class Players {
  readonly bots: Bot[] = [];
  /** How late each update of the bots was. */
  lateMs: number[] = [];
  private last = performance.now();
  private readonly updates = setInterval(() => {
    const now = performance.now();
    const delta = now - this.last;
    this.last = now;
    this.lateMs.push(delta - BOT_UPDATE_MS);
    for (const bot of this.bots) bot.update(delta);
  }, BOT_UPDATE_MS);

  /** Adds a bot for every home. */
  async join(port: number, homes: Point[], map: WorldMap, { restless = true, work, arrive = true }: {
    restless?: boolean;
    /** For all, or for each by its number. */
    work?: Work | ((index: number) => Work);
    /** Whether to wait until all have walked home. */
    arrive?: boolean;
  } = {}): Promise<void> {
    for (const [i, home] of homes.entries()) {
      this.bots.push(new Bot(`ws://127.0.0.1:${port}/ws`, botName(i), home, ROAM, map,
        typeof work === 'function' ? work(i) : work));
      this.bots[i]!.restless = restless;
      await sleep(10);
    }
    const deadline = performance.now() + ARRIVAL_TIMEOUT_MS;
    while (arrive && !this.bots.every((bot) => bot.isHome || bot.disconnected)) {
      if (performance.now() > deadline) throw new Error(`These bots did not reach their places: ${this.bots.filter((bot) => !bot.isHome).map((bot) => bot.state).join('; ')}`);
      await sleep(100);
    }
  }

  close(): void {
    clearInterval(this.updates);
    for (const bot of this.bots) bot.close();
  }
}

export function percentile(values: number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? NaN;
}

/** Places on an even grid across the land, each moved to the nearest tile that `start` connects to without stairs. */
export function spreadOut(map: WorldMap, start: Point, count: number, isFree: (tile: Point) => boolean = () => true): Point[] {
  const distances = distancesTo({ isOpen: (tile) => map.isOpen(tile), wallsAt: (tile) => map.wallsAt(tile) }, map.size, start);
  const reachable = Array.from(distances.keys()).filter((i) => distances[i]! >= 0)
    .map((i) => ({ x: i % map.size, y: Math.floor(i / map.size) })).filter(isFree);
  const columns = Math.ceil(Math.sqrt(count));
  const spacing = Math.max(...reachable.map(({ x, y }) => Math.max(x, y))) / columns;
  return Array.from({ length: count }, (_, i) => {
    const x = ((i % columns) + 0.5) * spacing;
    const y = (Math.floor(i / columns) + 0.5) * spacing;
    const away = (tile: Point) => Math.hypot(tile.x - x, tile.y - y);
    return reachable.reduce((best, tile) => (away(tile) < away(best) ? tile : best));
  });
}

/** The tiles of each area that `start` connects to. */
function placesIn(map: WorldMap, start: Point, areas: readonly Rect[]): Point[][] {
  const distances = distancesTo(map, map.size, start);
  return areas.map((area) => tilesIn(area).filter(({ x, y }) => distances[y * map.size + x]! >= 0));
}

/** Places spread over the areas where skeletons live, or others. */
export function huntingGrounds(map: WorldMap, start: Point, count: number, wanted: (area: SpawnArea) => boolean = ({ monster }) => monster === 'skeleton'): Point[] {
  const areas = placesIn(map, start, map.spawnAreas.filter(wanted));
  return Array.from({ length: count }, (_, i) => {
    const tiles = areas[i % areas.length]!;
    return tiles[Math.floor(Math.random() * tiles.length)]!;
  });
}
