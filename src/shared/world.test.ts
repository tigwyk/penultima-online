import { expect, test } from 'vitest';
import { testMap } from './test-map.ts';
import type { Direction } from './tiles.ts';
import { EDGE, canStep, distancesTo } from './world.ts';

const from = { x: 5, y: 5 };

test('nobody steps off the map', () => {
  const map = testMap();
  expect(canStep(map, { x: 0, y: 5 }, 5)).toBe(false);
  expect(canStep(map, { x: map.size - 1, y: 5 }, 1)).toBe(false);
  expect(canStep(map, { x: 1, y: 5 }, 5)).toBe(true);
});

test('a diagonal passes one blocked corner but not two', () => {
  // Direction 2 leads to (6, 6).
  expect(canStep(testMap({ blocked: [[6, 5]] }), from, 2)).toBe(true);
  expect(canStep(testMap({ blocked: [[5, 6]] }), from, 2)).toBe(true);
  expect(canStep(testMap({ blocked: [[6, 5], [5, 6]] }), from, 2)).toBe(false);
  expect(canStep(testMap({ blocked: [[6, 6]] }), from, 2)).toBe(false);
});

test('a wall stops crossing its edge from both sides, and nothing else', () => {
  const map = testMap({ walls: [[5, 5, EDGE.E]] });
  expect(canStep(map, from, 1)).toBe(false); // through it
  expect(canStep(map, { x: 6, y: 5 }, 5)).toBe(false); // back through it
  expect(canStep(map, from, 3)).toBe(true);
  expect(canStep(map, from, 5)).toBe(true);
  expect(canStep(map, { x: 6, y: 4 }, 3)).toBe(true); // along it
});

test('a diagonal cannot cut through a wall or its corner', () => {
  const long = testMap({ walls: [[5, 5, EDGE.E], [5, 6, EDGE.E]] });
  expect(canStep(long, from, 2)).toBe(false);
  const corner = testMap({ walls: [[5, 5, EDGE.E | EDGE.S]] });
  expect(canStep(corner, from, 2)).toBe(false);
});

test('steps are always reversible', () => {
  const map = testMap({ blocked: [[4, 6]], walls: [[5, 5, EDGE.N | EDGE.W], [6, 6, EDGE.W]] });
  for (let x = 3; x < 8; x++) {
    for (let y = 3; y < 8; y++) {
      if (!map.isOpen({ x, y })) continue;
      for (let d = 0; d < 8; d++) {
        const there = { x: x + [1, 1, 1, 0, -1, -1, -1, 0][d]!, y: y + [-1, 0, 1, 1, 1, 0, -1, -1][d]! };
        if (map.isOpen(there)) {
          expect(canStep(map, there, ((d + 4) % 8) as Direction)).toBe(canStep(map, { x, y }, d as Direction));
        }
      }
    }
  }
});

test('distances go around walls and stop at closed rooms', () => {
  const room = EDGE.N | EDGE.E | EDGE.S | EDGE.W;
  const map = testMap({ size: 8, walls: [[2, 2, room]] });
  const distances = distancesTo(map, 8, { x: 0, y: 0 });
  expect(distances[2 * 8 + 2]).toBe(-1);
  expect(distances[7 * 8 + 7]).toBe(8); // one more than the straight diagonal
});

test('distances lead over stairs, and never past them', () => {
  const wall = Array.from({ length: 8 }, (_, y): [number, number, number] => [4, y, EDGE.W]);
  const map = testMap({ size: 8, walls: wall, stairs: [[{ x: 2, y: 0 }, { x: 6, y: 7 }], [{ x: 7, y: 7 }, { x: 1, y: 0 }]] });
  const distances = distancesTo(map, 8, { x: 0, y: 0 });
  const at = (x: number, y: number) => distances[y * 8 + x];
  expect([at(7, 7), at(6, 6), at(4, 7)]).toEqual([1, 2, 4]); // up the stairs at (7, 7) and one step west
  expect(at(2, 0)).toBe(at(6, 7)); // whoever steps there is taken down
});
