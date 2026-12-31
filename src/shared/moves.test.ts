import { expect, test } from 'vitest';
import { WEAPONS, knownMove, weaponDetails } from './combat.ts';
import { damageOfMove } from './moves.ts';
import { noSkills } from './skills.ts';

test('every weapon has a move, and it takes 60 points in the skill of that weapon', () => {
  for (const [kind, { move }] of Object.entries(WEAPONS)) expect(move, kind).toBeDefined();
  const skills = { ...noSkills(), swordsmanship: 600, fencing: 599 };
  expect([knownMove('sword', skills), knownMove('dagger', skills), knownMove('shield', skills)]).toEqual(['rend', null, null]);
});

test('each move adds its own to the damage', () => {
  expect(damageOfMove('crushingblow', 20, 12)).toBe(35);
  expect(damageOfMove('aimedshot', 20, 12)).toBe(25);
  expect(damageOfMove('doublestrike', 20, 12)).toBe(29);
  expect(damageOfMove('rend', 20, 12)).toBe(20);
  expect(damageOfMove('stunningblow', 20, 12)).toBe(20);
});

test('a weapon tells what its move does', () => {
  expect(weaponDetails('sword')).toContain('\nRend, from 60 Swordsmanship: whoever it hits loses another 75% of the damage over 8 seconds');
  expect(weaponDetails('bow')).toContain('\nAimed Shot, from 60 Archery: never misses, and does 25% more damage');
});
