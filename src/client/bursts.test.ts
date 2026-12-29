import { expect, test } from 'vitest';
import { testMap } from '../shared/test-map.ts';
import { directionToward, tileToScreen, type Point } from '../shared/tiles.ts';
import { struckBy } from './bursts.ts';

const from = { x: 10, y: 10 };
const toward = ({ x, y }: Point) => directionToward(tileToScreen({ x: x - from.x, y: y - from.y }))!;
const map = testMap({ sources: [
  [11, 10, 'rock'], [12, 10, 'rock'], [10, 12, 'tree'], [9, 10, 'forge'], [8, 10, 'anvil'], [10, 9, 'loom'],
] });

test('a blow lands on the nearest thing ahead that the tool is for', () => {
  expect(struckBy(map, from, toward({ x: 11, y: 10 }), 'pickaxe')).toEqual({ x: 11, y: 10 });
  expect(struckBy(map, from, toward({ x: 10, y: 12 }), 'axe')).toEqual({ x: 10, y: 12 });
  expect(struckBy(map, from, toward({ x: 9, y: 10 }))).toEqual({ x: 9, y: 10 });
});

test('it lands on nothing with the wrong tool, the wrong way, or out of reach', () => {
  expect(struckBy(map, from, toward({ x: 11, y: 10 }), 'axe')).toBeNull();
  expect(struckBy(map, from, toward({ x: 10, y: 12 }), 'pickaxe')).toBeNull();
  expect(struckBy(map, from, toward({ x: 10, y: 9 }), 'sewingkit')).toBeNull();
  expect(struckBy(map, { x: 14, y: 10 }, toward({ x: 9, y: 10 }), 'pickaxe')).toEqual({ x: 12, y: 10 });
  expect(struckBy(map, { x: 15, y: 10 }, toward({ x: 9, y: 10 }), 'pickaxe')).toBeNull();
});
