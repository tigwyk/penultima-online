import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { loadMap } from '../server/load-map.ts';
import { createTestDatabase } from '../server/test-database.ts';
import { createSessions } from '../server/test-sessions.ts';
import { TICK_MS } from '../server/simulation.ts';
import { MONSTERS } from '../shared/monsters.ts';
import type { Point } from '../shared/tiles.ts';
import { tilesIn, type SpawnArea, type WorldMap } from '../shared/world-map.ts';
import { distancesTo } from '../shared/world.ts';
import { Bot } from './bot.ts';
import { MELEE, RANGED, findTown, newTally, type Work } from './life.ts';
import type { ShardReport } from './shard.ts';

export const TICK_LIMIT_MS = 50;
const BOT_UPDATE_MS = 20;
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
  /** Whether the bots also gather, craft, shop and trade. */
  busy?: boolean;
  /** Delays every server tick, to prove that the test notices. */
  slowMs?: number;
}

export async function runScenario({ name, bots: count, crowd, seconds, items = 0, busy = false, slowMs = 0 }: Scenario) {
  const map = await loadMap();
  const square = tilesIn(map.spawn).find((tile) => map.isOpen(tile))!;
  const homes = [...Array<Point>(crowd).fill(square), ...spreadOut(map, square, count - crowd)];
  const database = await createTestDatabase();
  const shard = fork(fileURLToPath(new URL('./shard.ts', import.meta.url)), [database.url, String(slowMs), String(items)], {
    execArgv: ['--expose-gc'],
  });
  let players: Players | undefined;
  try {
    const [port] = await once(shard, 'message');
    await createSessions(database.url, homes.map((_, i) => botName(i)));

    players = new Players();
    const work = busy ? { town: findTown(map), tally: newTally() } : undefined;
    const roles = homes.map((_, i) => (busy && i >= crowd && i % 3 === 0 ? (['warrior', 'archer'] as const)[i % 2]! : 'worker'));
    const grounds = huntingGrounds(map, square, count);
    const pastures = huntingGrounds(map, square, count, ({ monster }) => !MONSTERS[monster].undead);
    // Some archers, and warriors with the dagger they begin with, live among the animals.
    for (const [i, role] of roles.entries()) if (role !== 'worker') homes[i] = (i % 12 === 3 || i % 48 === 0 ? pastures : grounds)[i]!;
    // And some hunt the deer whose loss makes wolves hungry.
    const wood = huntingGrounds(map, square, count, (area) => map.spawnAreas.some(({ hunting }) => hunting?.deer === area));
    for (const [i, role] of roles.entries()) if (role === 'archer' && i % 24 === 9) homes[i] = wood[i]!;
    const arms = roles.map((role, i) => { const some = role === 'archer' ? RANGED : MELEE; return some[Math.floor(i / 6) % some.length]!; });
    await players.join(port, homes, map, { work: work && ((i) => ({ ...work, role: roles[i]!, favourite: arms[i]! })) });
    const { bots } = players;

    players.lateMs = [];
    if (work) Object.assign(work.tally, newTally());
    const before = bots.map(({ steps, corrections, heard, returns, misplaced }) =>
      ({ steps, corrections, heard, returns, misplaced }));
    shard.send('measure');
    await sleep(seconds * 1000);
    const tally = work && structuredClone(work.tally);
    const botDelay = percentile(players.lateMs, 0.95);
    const disconnected = bots.filter((bot) => bot.disconnected).length;
    const neighbours = bots.map((bot) => bot.neighbours.size);
    shard.send('report');
    const [report] = await once(shard, 'message') as [ShardReport];

    const durations = report.ticks.map((tick) => tick.durationMs);
    const duringSnapshots = report.ticks.filter((tick) => tick.duringSnapshot);
    const late = report.ticks.map((tick) => tick.lateMs);
    const total = (key: 'steps' | 'corrections' | 'heard' | 'returns' | 'misplaced') =>
      bots.reduce((sum, bot, i) => sum + bot[key] - before[i]![key], 0);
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
      /** When large, this machine could not run the bots properly and the result means little. */
      botDelayP95Ms: botDelay,
    };
    return {
      ...result,
      passed: result.tickP95Ms < TICK_LIMIT_MS
        && !(result.snapshotTickP95Ms >= TICK_LIMIT_MS) // not a number in runs too short for a snapshot
        && disconnected === 0 && result.misplaced === 0
        // A server is not tested by bots that fail to do what they should.
        && (!tally || Object.values(tally).every((count) => typeof count !== 'number' || count > 0) && Object.values(tally.foughtWith).every((blows) => blows > 0)),
    };
  } finally {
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
      if (performance.now() > deadline) throw new Error('The bots did not reach their places');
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

/** Places on an even grid across the map, each moved to the nearest tile that `start` connects to. */
export function spreadOut(map: WorldMap, start: Point, count: number): Point[] {
  const distances = distancesTo(map, map.size, start);
  const reachable = Array.from(distances.keys()).filter((i) => distances[i]! >= 0)
    .map((i) => ({ x: i % map.size, y: Math.floor(i / map.size) }));
  const columns = Math.ceil(Math.sqrt(count));
  const spacing = map.size / columns;
  return Array.from({ length: count }, (_, i) => {
    const x = ((i % columns) + 0.5) * spacing;
    const y = (Math.floor(i / columns) + 0.5) * spacing;
    const away = (tile: Point) => Math.hypot(tile.x - x, tile.y - y);
    return reachable.reduce((best, tile) => (away(tile) < away(best) ? tile : best));
  });
}

/** Places spread over the areas where skeletons live, or others. */
export function huntingGrounds(map: WorldMap, start: Point, count: number, wanted: (area: SpawnArea) => boolean = ({ monster }) => monster === 'skeleton'): Point[] {
  const distances = distancesTo(map, map.size, start);
  const areas = map.spawnAreas.filter(wanted)
    .map((area) => tilesIn(area).filter(({ x, y }) => distances[y * map.size + x]! >= 0));
  return Array.from({ length: count }, (_, i) => {
    const tiles = areas[i % areas.length]!;
    return tiles[Math.floor(Math.random() * tiles.length)]!;
  });
}

/** Names hold only letters, so the number is spelled in them. */
export function botName(index: number): string {
  const letter = (n: number) => String.fromCharCode(97 + (n % 26));
  return `Bot ${letter(index / 26 / 26)}${letter(index / 26)}${letter(index)}`;
}
