import type { Point } from '../shared/tiles.ts';

/** Finds things near a tile without looking at everything in the world. */
export class SpatialGrid<T extends { tile: Point }> {
  private readonly cells = new Map<string, Set<T>>();
  private readonly range: number;

  constructor(range: number) {
    this.range = range;
  }

  add(item: T): void {
    const key = this.key(item.tile);
    const cell = this.cells.get(key);
    if (cell) cell.add(item);
    else this.cells.set(key, new Set([item]));
  }

  remove(item: T): void {
    const key = this.key(item.tile);
    const cell = this.cells.get(key);
    cell?.delete(item);
    if (cell?.size === 0) this.cells.delete(key);
  }

  /** Everything within range of the tile, counting a diagonal as one tile. */
  near(tile: Point): Set<T> {
    const found = new Set<T>();
    const cx = Math.floor(tile.x / this.range);
    const cy = Math.floor(tile.y / this.range);
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (let x = cx - 1; x <= cx + 1; x++) {
        for (const item of this.cells.get(`${x},${y}`) ?? []) {
          if (Math.abs(item.tile.x - tile.x) <= this.range
            && Math.abs(item.tile.y - tile.y) <= this.range) found.add(item);
        }
      }
    }
    return found;
  }

  private key(tile: Point): string {
    return `${Math.floor(tile.x / this.range)},${Math.floor(tile.y / this.range)}`;
  }
}
