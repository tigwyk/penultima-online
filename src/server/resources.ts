import type { Source } from '../shared/gathering.ts';
import { drawMaterial, type Material } from '../shared/materials.ts';
import type { Herd } from '../shared/protocol.ts';
import type { Point } from '../shared/tiles.ts';

/** Tiles along each side of a resource area, whose rocks or trees all hold the same material. */
export const AREA_SIZE = 8;
/** For one rock or tree from empty to full, and for how long an area holds the same material. */
export const REGROW_MS = 60 * 60_000;
const LEAST = 3;
const MOST = 6;
/** How many deer a full herd can bring forth, and how long it takes to grow from none to that. */
export const HERD = 40;
export const HERD_REGROW_MS = 60 * 60_000;
/** How many deer are spared by the death of one hungry wolf. */
export const SPARED = 2;
/** Sums of fractions of the regrowth may be off by less than this. */
const ROUNDING_MS = 0.01;

/** What was taken from one rock or tree or from the herd of a spawn area of deer, or what a resource area holds. */
export interface ResourceRecord {
  /** The tile; for a resource area its place, counted in areas; for deer, the first tile of theirs. */
  x: number;
  y: number;
  source: Source | `${Source} area` | 'deer';
  /** World time at which it will be full again, or for a resource area, at which what it holds is drawn anew. */
  full: number;
  /** For a resource area, what is found there besides the plain material. */
  holds?: Material | 'plain' | null;
  /** For a herd, whether the wolves that live off it are hungry. */
  hungry?: boolean | null;
}

/**
 * How much ore and wood is left everywhere. A rock or tree regrows evenly, so the time at which it will be
 * full says how much it holds at any moment, and nothing needs doing while it regrows.
 */
export class Resources {
  /** What is not listed is full. */
  private readonly used = new Map<string, ResourceRecord>();
  private readonly changed = new Set<ResourceRecord>();
  private readonly random: () => number;

  constructor(records: ResourceRecord[], random: () => number) {
    this.random = random;
    for (const record of records) this.used.set(keyOf(record), { ...record });
  }

  /** Whether there is at least one left. */
  has(source: Source, tile: Point, time: number): boolean {
    return this.backAt(source, tile) <= time;
  }

  /** From when on there is at least one. */
  private backAt(source: Source, { x, y }: Point): number {
    const place = { x, y, source };
    return (this.used.get(keyOf(place))?.full ?? 0) - REGROW_MS + REGROW_MS / capacity(place) - ROUNDING_MS;
  }

  /** Every rock and tree that has none left, and until when. */
  emptied(time: number): (Point & { source: Source; until: number })[] {
    return [...this.used.values()].flatMap(({ x, y, source }) => {
      if (source !== 'rock' && source !== 'tree') return [];
      const until = this.backAt(source, { x, y });
      return until > time ? [{ x, y, source, until }] : [];
    });
  }

  /**
   * Takes one, and returns from which area and what better material that holds; null when nothing was left.
   * `emptyUntil` is when there will be one again, if this was the last.
   * What the area holds is drawn when a piece is taken and the last draw is too old. Nobody can tell it was not there
   * before, nor work it out from this code. `lawless` is whether the tile is in the Lawless Lands.
   */
  take(source: Source, tile: Point, time: number, lawless = false): { area: string; holds: Material | null; emptyUntil: number | null } | null {
    if (!this.has(source, tile, time)) return null;
    const place = { x: tile.x, y: tile.y, source };
    const record = this.recordOf(place);
    record.full = Math.max(record.full, time) + REGROW_MS / capacity(place);
    this.changed.add(record);
    const area = this.recordOf({ x: Math.floor(tile.x / AREA_SIZE), y: Math.floor(tile.y / AREA_SIZE), source: `${source} area` });
    if (area.full <= time) {
      area.full = time + REGROW_MS;
      area.holds = drawMaterial(source, this.random(), lawless) ?? 'plain';
      this.changed.add(area);
    }
    const until = this.backAt(source, tile);
    return { area: keyOf(area), holds: !area.holds || area.holds === 'plain' ? null : area.holds, emptyUntil: until > time ? until : null };
  }

  private recordOf(place: Place): ResourceRecord {
    const key = keyOf(place);
    let record = this.used.get(key);
    if (!record) this.used.set(key, record = { ...place, full: 0 });
    return record;
  }

  /** How many deer the herd of a spawn area can still bring forth. */
  herd({ x, y }: Point, time: number): number {
    const missing = Math.max(0, (this.used.get(keyOf({ x, y, source: 'deer' }))?.full ?? 0) - time);
    return HERD * (1 - missing / HERD_REGROW_MS);
  }

  /** A deer of that area was killed. */
  cull({ x, y }: Point, time: number): void {
    const key = keyOf({ x, y, source: 'deer' });
    let record = this.used.get(key);
    if (!record) this.used.set(key, record = { x, y, source: 'deer', full: 0, holds: null });
    record.full = Math.min(time + HERD_REGROW_MS, Math.max(record.full, time) + HERD_REGROW_MS / HERD);
    this.changed.add(record);
  }

  /** Whether the wolves that live off a herd are hungry: from when less than a third is left until more than half is there again. */
  isHungry({ x, y }: Point, time: number): boolean {
    const record = this.used.get(keyOf({ x, y, source: 'deer' }));
    if (!record) return false;
    const herd = this.herd({ x, y }, time);
    const hungry = record.hungry ? herd <= HERD / 2 : herd < HERD / 3;
    if (hungry !== Boolean(record.hungry)) {
      record.hungry = hungry;
      this.changed.add(record);
    }
    return hungry;
  }

  /** A hungry wolf that lived off that herd was killed. */
  spare({ x, y }: Point, time: number): void {
    const record = this.used.get(keyOf({ x, y, source: 'deer' }));
    if (!record) return;
    record.full = Math.max(time, record.full - SPARED * HERD_REGROW_MS / HERD);
    this.changed.add(record);
  }

  takeChanges(): ResourceRecord[] {
    const records = [...this.changed].map((record) => ({ ...record }));
    this.changed.clear();
    return records;
  }
}

/** What the forester says of a herd. */
export function stateOf(herd: number): Herd {
  return herd > HERD * 2 / 3 ? 'plenty' : herd >= HERD / 3 ? 'scarce' : 'gone';
}

type Place = Pick<ResourceRecord, 'x' | 'y' | 'source'>;

export function keyOf({ x, y, source }: Place): string {
  return `${x} ${y} ${source}`;
}

/** Always the same for the same rock or tree, so it does not have to be saved. */
function capacity({ x, y, source }: Place & { source: Source }): number {
  let n = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca77) ^ (source === 'rock' ? 0 : 0x5bd1e995);
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  return LEAST + ((n ^ (n >>> 13)) >>> 0) % (MOST - LEAST + 1);
}
