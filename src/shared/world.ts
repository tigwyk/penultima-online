import { STEPS, type Direction, type Point } from './tiles.ts';

export const VIEW_RANGE = 20;

export const WALK_MS = 400;
export const RUN_MS = 200;

/** The tile edges a wall can stand on, combined as bits. North is towards (x, y - 1). */
export const EDGE = { N: 1, E: 2, S: 4, W: 8 } as const;

/** What walking needs to know about the ground. */
export interface Terrain {
  /** Whether a character may stand there. False outside the map. */
  isOpen(tile: Point): boolean;
  /** The edges of the tile that have a wall, as EDGE bits. */
  wallsAt(tile: Point): number;
}

export function neighbour(tile: Point, direction: Direction): Point {
  const step = STEPS[direction];
  return { x: tile.x + step.x, y: tile.y + step.y };
}

/** The walking rule shared by the server and the client's prediction. */
export function canStep(terrain: Terrain, from: Point, direction: Direction): boolean {
  const to = neighbour(from, direction);
  if (to.x === from.x || to.y === from.y) return canCross(terrain, from, to);
  // A tile-diagonal step needs one free way around the corner, so nobody squeezes between two obstacles.
  return [{ x: to.x, y: from.y }, { x: from.x, y: to.y }].some(
    (corner) => canCross(terrain, from, corner) && canCross(terrain, corner, to),
  );
}

/** Whether a character can go from an open tile to one that shares an edge with it. */
function canCross(terrain: Terrain, from: Point, to: Point): boolean {
  const [leaving, entering] =
    to.y < from.y ? [EDGE.N, EDGE.S]
    : to.y > from.y ? [EDGE.S, EDGE.N]
    : to.x > from.x ? [EDGE.E, EDGE.W]
    : [EDGE.W, EDGE.E];
  return terrain.isOpen(to)
    && !(terrain.wallsAt(from) & leaving) && !(terrain.wallsAt(to) & entering);
}

/** How many steps away a character can reach things. */
const REACH = 2;

/** Whether a character can pick up from or put down on a tile: only where it could walk in two steps. */
export function canReach(terrain: Terrain, from: Point, to: Point, steps = REACH): boolean {
  if (from.x === to.x && from.y === to.y) return true;
  if (Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y)) > steps) return false;
  return STEPS.some((_, i) => canStep(terrain, from, i as Direction)
    && canReach(terrain, neighbour(from, i as Direction), to, steps - 1));
}

export function stepDuration(run: boolean): number {
  return run ? RUN_MS : WALK_MS;
}

/** The number of steps to `start` from every tile that can reach it, by `y * width + x`; -1 elsewhere. */
export function distancesTo(terrain: Terrain, size: number, start: Point): Int32Array {
  const distances = new Int32Array(size * size).fill(-1);
  distances[start.y * size + start.x] = 0;
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const tile = queue[i]!;
    for (let direction = 0; direction < 8; direction++) {
      if (!canStep(terrain, tile, direction as Direction)) continue;
      const next = neighbour(tile, direction as Direction);
      const index = next.y * size + next.x;
      if (distances[index] !== -1) continue;
      distances[index] = distances[tile.y * size + tile.x]! + 1;
      queue.push(next);
    }
  }
  return distances;
}
