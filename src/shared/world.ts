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
  /** Where whoever steps on this tile stands at once instead, beside the other end of the stairs, if there are any. */
  stairsAt?(tile: Point): Point | null;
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

/**
 * Whether a straight line between two tiles is free, by the same rule for corners as walking. It is
 * the same line in both directions, and so is the answer.
 */
export function hasLine(terrain: Terrain, from: Point, to: Point): boolean {
  if (!terrain.isOpen(from)) return false;
  const [across, down] = [Math.abs(to.x - from.x), Math.abs(to.y - from.y)];
  const [right, below] = [Math.sign(to.x - from.x), Math.sign(to.y - from.y)];
  let tile: Point = { x: from.x, y: from.y };
  for (let i = 0, j = 0; i < across || j < down;) {
    // Which edge of the tile the line leaves by; 0 when it passes exactly through a corner.
    const side = (1 + 2 * i) * down - (1 + 2 * j) * across;
    const step = { x: side <= 0 ? right : 0, y: side >= 0 ? below : 0 };
    const direction = STEPS.findIndex(({ x, y }) => x === step.x && y === step.y) as Direction;
    if (!canStep(terrain, tile, direction)) return false;
    if (side <= 0) i++;
    if (side >= 0) j++;
    tile = { x: tile.x + step.x, y: tile.y + step.y };
  }
  return true;
}

/** Counting a diagonal as one tile. */
export function distance(a: Point, b: Point): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function stepDuration(run: boolean): number {
  return run ? RUN_MS : WALK_MS;
}

/** The number of steps to `start` from every tile that can reach it, also by stairs, by `y * width + x`; -1 elsewhere. */
export function distancesTo(terrain: Terrain, size: number, start: Point): Int32Array {
  const distances = new Int32Array(size * size).fill(-1);
  distances[start.y * size + start.x] = 0;
  const queue = [start];
  // Being on stairs is the same as being at their other end already.
  const stairs = new Map<number, Point[]>();
  if (terrain.stairsAt) {
    for (let i = 0; i < size * size; i++) {
      const at = { x: i % size, y: Math.floor(i / size) };
      const end = terrain.stairsAt(at);
      if (end) stairs.set(end.y * size + end.x, [...stairs.get(end.y * size + end.x) ?? [], at]);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const tile = queue[i]!;
    const here = tile.y * size + tile.x;
    for (const at of stairs.get(here) ?? []) {
      distances[at.y * size + at.x] = distances[here]!;
      queue.push(at);
    }
    for (let direction = 0; direction < 8; direction++) {
      if (!canStep(terrain, tile, direction as Direction)) continue;
      const next = neighbour(tile, direction as Direction);
      const index = next.y * size + next.x;
      if (distances[index] !== -1 || terrain.stairsAt?.(next)) continue;
      distances[index] = distances[tile.y * size + tile.x]! + 1;
      queue.push(next);
    }
  }
  return distances;
}
