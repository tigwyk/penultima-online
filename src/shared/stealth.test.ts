import { expect, test } from 'vitest';
import { successChance } from './skills.ts';
import { HIDE_TASK, findChance, searchRange, stepsUnseen, trackRange } from './stealth.ts';

test('the numbers for each skill are those that were agreed', () => {
  expect([0, 300, 500, 700, 900, 1_000].map((skill) => [
    Math.round(100 * successChance(skill, HIDE_TASK)), stepsUnseen(skill, false), trackRange(skill), searchRange(skill),
  ])).toEqual([[20, 0, 10, 2], [44, 6, 25, 3], [60, 10, 35, 4], [76, 14, 45, 5], [92, 18, 55, 6], [100, 20, 60, 7]]);
  expect(stepsUnseen(299, false)).toBe(0);
  expect(stepsUnseen(1_000, true)).toBe(0);
});

test('a search never surely finds and never surely misses', () => {
  expect([[1_000, 1_000], [500, 700], [1_000, 0], [0, 1_000]].map(([tracking, hiding]) => findChance(tracking!, hiding!))).toEqual([0.5, 0.3, 0.95, 0.05]);
});
