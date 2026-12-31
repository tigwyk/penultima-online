import { TREASURE_MAP_SIZE, type Chart } from '../shared/charts.ts';
import type { Direction, Point } from '../shared/tiles.ts';
import { contains, tilesIn, type Ground } from '../shared/world-map.ts';
import { canStep, distance, distancesTo } from '../shared/world.ts';

/** How many steps from the square treasure lies at least. */
const LEAST_STEPS = 40;
/** How close to the edge of its map a cross can be. */
const MARGIN = 12;

const known = new WeakMap<Ground, TreasureLand>();

/** The land that maps show, and the places where treasure can lie in it. */
export class TreasureLand {
  readonly spots: Point[];
  private readonly map: Ground;
  private readonly steps: Int32Array;
  /** One past the last place that can be walked to, in both directions. What is under the ground is beyond it. */
  private readonly end: number;

  /** Working it out takes a while, and the ground never changes. */
  static of(map: Ground): TreasureLand {
    if (!known.has(map)) known.set(map, new TreasureLand(map));
    return known.get(map)!;
  }

  constructor(map: Ground) {
    this.map = map;
    const { size } = map;
    // Without the stairs, so that it ends where the land does.
    const land = { isOpen: (tile: Point) => map.isOpen(tile), wallsAt: (tile: Point) => map.wallsAt(tile) };
    this.steps = distancesTo(land, size, tilesIn(map.spawn).find((tile) => map.isOpen(tile))!);
    this.spots = [];
    let end = 0;
    for (const [i, steps] of this.steps.entries()) {
      if (steps < 0) continue;
      const tile = { x: i % size, y: Math.floor(i / size) };
      end = Math.max(end, tile.x + 1, tile.y + 1);
      if (steps >= LEAST_STEPS && isFree(map, tile) && !(map.altar && contains(map.altar, tile))) this.spots.push(tile);
    }
    this.end = end;
  }

  isUnderground({ x, y }: Point): boolean {
    return this.steps[y * this.map.size + x]! < 0;
  }

  regionAt(tile: Point): string {
    return this.map.regions.findLast((region) => contains(region, tile))?.name ?? 'the wilds';
  }

  /** A map to a place for treasure where no house stands now. */
  hide(now: Ground, random: () => number): Chart {
    return this.leadingTo(this.nearest(now, this.spots[Math.floor(random() * this.spots.length)]!), random);
  }

  /** The same map if one can dig at its cross, or else with the cross at the nearest place where one can. */
  corrected(chart: Chart, now: Ground, random: () => number): Chart {
    const { x, y, size } = chart;
    if (!chart.cross || isFree(now, chart.cross)) return chart;
    const cross = this.nearest(now, chart.cross);
    return contains({ x, y, width: size, height: size }, cross) ? { ...chart, cross, of: this.regionAt(cross) } : this.leadingTo(cross, random);
  }

  private nearest(now: Ground, to: Point): Point {
    if (isFree(now, to)) return to;
    return this.spots.toSorted((a, b) => distance(a, to) - distance(b, to)).find((spot) => isFree(now, spot)) ?? to;
  }

  /** The land around someone. */
  around(tile: Point, size: number): Chart {
    return { ...this.corner(tile, size, size / 2, size / 2), size, of: this.regionAt(tile) };
  }

  /** The land around treasure, which is not in the middle. */
  private leadingTo(cross: Point, random: () => number): Chart {
    const size = TREASURE_MAP_SIZE;
    const off = () => MARGIN + Math.floor(random() * (size - 2 * MARGIN));
    return { ...this.corner(cross, size, off(), off()), size, of: this.regionAt(cross), cross };
  }

  private corner({ x, y }: Point, size: number, right: number, down: number): Point {
    const within = (value: number) => Math.max(0, Math.min(this.end - size, value));
    return { x: within(x - right), y: within(y - down) };
  }
}

/** Whether one can step from there in every direction, and no building is on it. */
export function isFree(map: Ground, tile: Point): boolean {
  return !map.buildingAt(tile) && !map.stairsAt(tile) && [0, 1, 2, 3, 4, 5, 6, 7].every((direction) => canStep(map, tile, direction as Direction));
}
