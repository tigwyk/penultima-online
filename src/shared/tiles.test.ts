import { expect, test } from 'vitest';
import { STEPS, directionToward, screenToTile, tileToScreen } from './tiles.ts';

test('tile centres convert to screen and back', () => {
  expect(tileToScreen({ x: 1, y: 0 })).toEqual({ x: 32, y: 16 });
  expect(tileToScreen({ x: 0, y: 1 })).toEqual({ x: -32, y: 16 });
  for (const tile of [{ x: 0, y: 0 }, { x: 5, y: 3 }, { x: 255, y: 0 }, { x: -4, y: 9 }]) {
    expect(screenToTile(tileToScreen(tile))).toEqual(tile);
  }
});

test('points just inside a tile edge round to that tile', () => {
  const centre = tileToScreen({ x: 5, y: 3 });
  for (const [dx, dy] of [[31, 0], [-31, 0], [0, 15], [0, -15]] as const) {
    const tile = screenToTile({ x: centre.x + dx, y: centre.y + dy });
    expect([Math.round(tile.x), Math.round(tile.y)]).toEqual([5, 3]);
  }
});

test('every step points in its own direction', () => {
  STEPS.forEach((step, direction) => {
    expect(directionToward(tileToScreen(step))).toBe(direction);
  });
  expect(directionToward({ x: 0, y: 0 })).toBeNull();
});

test('directions match the compass on screen', () => {
  expect(directionToward({ x: 1, y: 0 })).toBe(0); // E
  expect(directionToward({ x: 0, y: 1 })).toBe(2); // S
  expect(directionToward({ x: -1, y: 0 })).toBe(4); // W
  expect(directionToward({ x: 0, y: -1 })).toBe(6); // N
});
