import type { Workplace } from './gathering.ts';
import type { ChestLock } from './locks.ts';
import type { HerbArea } from './spells.ts';
import type { Point } from './tiles.ts';
import { contains, tilesIn, type Breakable, type Ground, type Rect, type SpawnArea } from './world-map.ts';

/** An empty square map for tests, with obstacles where asked. Everyone starts around `spawn`. */
export function testMap({ size = 256, blocked = [], walls = [], spawn = { x: 128, y: 128 }, inn, sources = [], breakables = [], locks = [], shopkeeper = null, healer = null, banker = null, forester = null, hermit = null, guards = [], town = null, border = null, altar = null, spawnAreas = [], herbAreas = [], stairs = [], regions = [], water = null }: {
  size?: number;
  blocked?: [x: number, y: number][];
  walls?: [x: number, y: number, edges: number][];
  spawn?: Point;
  inn?: Rect;
  shopkeeper?: Point | null;
  healer?: Point | null;
  banker?: Point | null;
  forester?: Point | null;
  hermit?: Point | null;
  guards?: Point[];
  town?: Rect | null;
  border?: Rect | null;
  altar?: Rect | null;
  spawnAreas?: SpawnArea[];
  herbAreas?: HerbArea[];
  /** These block their tiles. */
  sources?: [x: number, y: number, source: Workplace][];
  /** From a tile to one beside the other end. */
  stairs?: [from: Point, to: Point][];
  /** So do these. */
  breakables?: [x: number, y: number, kind: Breakable][];
  locks?: [x: number, y: number, lock: ChestLock][];
  regions?: (Rect & { name: string })[];
  /** This blocks its tiles too. */
  water?: Rect | null;
} = {}): Ground {
  const closed = new Set([...blocked, ...sources, ...breakables].map(([x, y]) => y * size + x));
  const bySource = new Map(sources.map(([x, y, source]) => [y * size + x, source]));
  const edges = new Map(walls.map(([x, y, bits]) => [y * size + x, bits]));
  return {
    size,
    spawn: { ...spawn, width: 1, height: 1 },
    shopkeeper, healer, banker, forester, hermit, guards, town, border, altar, spawnAreas, herbAreas, regions,
    buildings: inn ? [inn] : [],
    isGrass: () => true,
    water: water ? tilesIn(water) : [],
    isOpen: ({ x, y }) => x >= 0 && y >= 0 && x < size && y < size && !closed.has(y * size + x) && !(water && contains(water, { x, y })),
    wallsAt: ({ x, y }) => edges.get(y * size + x) ?? 0,
    workplaceAt: ({ x, y }) => bySource.get(y * size + x) ?? null,
    breakableAt: (tile) => breakables.find(([x, y]) => x === tile.x && y === tile.y)?.[2] ?? null,
    lockAt: (tile) => locks.find(([x, y]) => x === tile.x && y === tile.y)?.[2] ?? null,
    stairsAt: (tile) => stairs.find(([{ x, y }]) => x === tile.x && y === tile.y)?.[1] ?? null,
    buildingAt: (tile) => (inn && contains(inn, tile) ? { name: 'inn' } : null),
  };
}
