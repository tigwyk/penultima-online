import type { Point } from './tiles.ts';
import { contains, type Ground, type Rect } from './world-map.ts';

/** An empty square map for tests, with obstacles where asked. Everyone starts around `spawn`. */
export function testMap({ size = 256, blocked = [], walls = [], spawn = { x: 128, y: 128 }, inn }: {
  size?: number;
  blocked?: [x: number, y: number][];
  walls?: [x: number, y: number, edges: number][];
  spawn?: Point;
  inn?: Rect;
} = {}): Ground & { size: number } {
  const closed = new Set(blocked.map(([x, y]) => y * size + x));
  const edges = new Map(walls.map(([x, y, bits]) => [y * size + x, bits]));
  return {
    size,
    spawn: { ...spawn, width: 1, height: 1 },
    isOpen: ({ x, y }) => x >= 0 && y >= 0 && x < size && y < size && !closed.has(y * size + x),
    wallsAt: ({ x, y }) => edges.get(y * size + x) ?? 0,
    buildingAt: (tile) => (inn && contains(inn, tile) ? { name: 'inn' } : null),
  };
}
