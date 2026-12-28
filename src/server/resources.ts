import type { Source } from '../shared/gathering.ts';
import type { Point } from '../shared/tiles.ts';

/** Tiles along each side of a resource area. */
export const AREA_SIZE = 8;
/** From empty to full. */
export const REGROW_MS = 20 * 60_000;
const LEAST = 10;
const MOST = 20;
/** Sums of fractions of the regrowth may be off by less than this. */
const ROUNDING_MS = 0.01;

/** What was taken from the rock or the trees of one resource area. */
export interface ResourceRecord {
  /** The area's place, counted in areas. */
  x: number;
  y: number;
  source: Source;
  /** World time at which it will be full again. */
  full: number;
}

/**
 * How much ore and wood is left everywhere. An area regrows evenly, so the time at which it will be
 * full says how much it holds at any moment, and nothing needs doing while it regrows.
 */
export class Resources {
  /** Areas not listed are full. */
  private readonly used = new Map<string, ResourceRecord>();
  private readonly changed = new Set<ResourceRecord>();

  constructor(records: ResourceRecord[]) {
    for (const record of records) this.used.set(keyOf(record), { ...record });
  }

  /** Whether there is at least one left. */
  has(source: Source, tile: Point, time: number): boolean {
    const area = areaOf(source, tile);
    const missing = Math.max(0, (this.used.get(keyOf(area))?.full ?? 0) - time);
    return missing <= REGROW_MS - REGROW_MS / capacity(area) + ROUNDING_MS;
  }

  /** Takes one and returns whether there was any. */
  take(source: Source, tile: Point, time: number): boolean {
    if (!this.has(source, tile, time)) return false;
    const area = areaOf(source, tile);
    const key = keyOf(area);
    let record = this.used.get(key);
    if (!record) this.used.set(key, record = { ...area, full: 0 });
    record.full = Math.max(record.full, time) + REGROW_MS / capacity(area);
    this.changed.add(record);
    return true;
  }

  takeChanges(): ResourceRecord[] {
    const records = [...this.changed].map((record) => ({ ...record }));
    this.changed.clear();
    return records;
  }
}

type AreaOfSource = Omit<ResourceRecord, 'full'>;

function areaOf(source: Source, { x, y }: Point): AreaOfSource {
  return { x: Math.floor(x / AREA_SIZE), y: Math.floor(y / AREA_SIZE), source };
}

export function keyOf({ x, y, source }: AreaOfSource): string {
  return `${x} ${y} ${source}`;
}

/** Always the same for the same area, so it does not have to be saved. */
function capacity({ x, y, source }: AreaOfSource): number {
  let n = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca77) ^ (source === 'rock' ? 0 : 0x5bd1e995);
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  return LEAST + ((n ^ (n >>> 13)) >>> 0) % (MOST - LEAST + 1);
}
