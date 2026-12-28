export const TILE_WIDTH = 64;
export const TILE_HEIGHT = 32;

export interface Point {
  x: number;
  y: number;
}

/**
 * One tile step per direction, named by where it points on screen:
 * E, SE, S, SW, W, NW, N, NE. The order matches the rows of the character sheets.
 */
export const STEPS = [
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
  { x: 0, y: -1 },
] as const satisfies readonly Point[];

/** Where a character stands. Height is always 0 until buildings have upper floors. */
export interface Position extends Point {
  z: number;
}

export type Direction = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Screen position of a tile's centre. */
export function tileToScreen(tile: Point): Point {
  return {
    x: ((tile.x - tile.y) * TILE_WIDTH) / 2,
    y: ((tile.x + tile.y) * TILE_HEIGHT) / 2,
  };
}

/** Fractional tile position of a screen point; round both parts to get the tile under it. */
export function screenToTile(screen: Point): Point {
  return {
    x: screen.x / TILE_WIDTH + screen.y / TILE_HEIGHT,
    y: screen.y / TILE_HEIGHT - screen.x / TILE_WIDTH,
  };
}

/** The step that best follows a screen offset, or null when the offset is zero. */
export function directionToward(offset: Point): Direction | null {
  if (offset.x === 0 && offset.y === 0) return null;
  const tile = screenToTile(offset);
  // Screen east is tile (1, -1), which is -45 degrees in tile space.
  const eighths = Math.round(Math.atan2(tile.y, tile.x) / (Math.PI / 4)) + 1;
  return ((eighths + 8) % 8) as Direction;
}
