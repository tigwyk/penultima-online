import { expect, test } from 'vitest';
import { WEAPONS, damageOf, healed, hitChance, swingMs, teaches } from './combat.ts';
import { testMap } from './test-map.ts';
import type { Point } from './tiles.ts';
import { sightOf } from './world-map.ts';
import { EDGE, hasLine } from './world.ts';

test('swings, hits and damage follow the attributes, the skills and the weapon', () => {
  expect([0, 50, 100, 200].map(swingMs)).toEqual([3_000, 2_250, 1_500, 1_500]);
  expect(hitChance(500, 500)).toBe(0.5);
  expect(hitChance(1_000, 0)).toBe(0.95);
  expect(hitChance(0, 1_000)).toBeCloseTo(1 / 6);
  const nobody = { strength: 0, tactics: 0 };
  const sword = WEAPONS.sword!;
  expect([0, 0.999].map((roll) => damageOf(sword, nobody, 0, roll))).toEqual([5, 12]);
  expect(damageOf(sword, { strength: 100, tactics: 0 }, 0, 0.999)).toBe(18);
  expect(damageOf(sword, { strength: 100, tactics: 1_000 }, 0, 0.999)).toBe(24);
  expect(damageOf(sword, nobody, 0.45, 0.999)).toBe(7);
  expect(damageOf({ least: 1, most: 1 }, nobody, 0.9, 0)).toBe(1); // a hit always hurts
  expect([teaches(500, 200), teaches(501, 200)]).toEqual([true, false]);
  expect(healed(300, 0.5)).toBeGreaterThan(healed(0, 0.5));
});

test('rock, trees and walls block the line of sight; water does not', () => {
  const see = (map: ReturnType<typeof testMap>, from: Point, to: Point) => hasLine(sightOf(map), from, to);
  const from = { x: 5, y: 5 };
  expect(see(testMap({ blocked: [[7, 5]] }), from, { x: 9, y: 5 })).toBe(true);
  for (const source of ['rock', 'tree'] as const) {
    expect(see(testMap({ sources: [[7, 5, source]] }), from, { x: 9, y: 5 })).toBe(false);
    expect(see(testMap({ sources: [[7, 5, source]] }), from, { x: 9, y: 7 })).toBe(true); // past it
  }
  const wall = testMap({ walls: [[6, 5, EDGE.E]] });
  expect(see(wall, from, { x: 9, y: 5 })).toBe(false);
  expect(see(wall, from, { x: 6, y: 5 })).toBe(true); // this side of it
  expect(see(wall, from, { x: 5, y: 9 })).toBe(true);
  // Exactly through a corner: one way around is enough, as for a step.
  expect(see(testMap({ sources: [[6, 5, 'rock']] }), from, { x: 7, y: 7 })).toBe(true);
  expect(see(testMap({ sources: [[6, 5, 'rock'], [5, 6, 'rock']] }), from, { x: 7, y: 7 })).toBe(false);
});

test('whoever can be seen can see back, between thousands of random tiles', () => {
  const some = (n: number) => Math.floor(Math.random() * n);
  const map = testMap({
    size: 30,
    sources: Array.from({ length: 90 }, () => [some(30), some(30), 'rock'] as [number, number, 'rock']),
    walls: Array.from({ length: 90 }, () => [some(30), some(30), some(16)] as [number, number, number]),
  });
  const sight = sightOf(map);
  const seen = { yes: 0, no: 0 };
  for (let i = 0; i < 20_000; i++) {
    const [a, b] = [{ x: some(30), y: some(30) }, { x: some(30), y: some(30) }];
    const there = hasLine(sight, a, b);
    expect(hasLine(sight, b, a), JSON.stringify([a, b])).toBe(there);
    seen[there ? 'yes' : 'no']++;
  }
  expect(Math.min(seen.yes, seen.no)).toBeGreaterThan(1_000);
});
