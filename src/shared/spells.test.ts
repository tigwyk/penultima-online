import { expect, test } from 'vitest';
import { SPELLS, SPELL_RANGE, damageOfSpell, healingOf, manaMs, wearsMetal, type Spell } from './spells.ts';
import { successChance } from './skills.ts';

const mage = { intelligence: 45, magery: 500 };

test('mana returns faster with Meditation and Intelligence, but metal undoes Meditation', () => {
  expect(manaMs({ meditation: 400, intelligence: 45 }, false)).toBeCloseTo(1_633, 0);
  expect(manaMs({ meditation: 0, intelligence: 10 }, false)).toBeCloseTo(4_444, 0);
  expect(manaMs({ meditation: 400, intelligence: 45 }, true)).toBe(manaMs({ meditation: 0, intelligence: 45 }, false));
});

test('one piece of metal is enough, and a metal shield or weapon is none', () => {
  expect(wearsMetal([{ kind: 'leathertunic' }, { kind: 'studdedgloves' }, { kind: 'shield' }, { kind: 'sword' }])).toBe(false);
  for (const kind of ['ringgloves', 'chaincoif', 'plategorget'] as const) expect(wearsMetal([{ kind: 'leathertunic' }, { kind }])).toBe(true);
});

test('each spell needs so much Magery, and never fails from somewhere on', () => {
  const windows = Object.fromEntries(Object.entries(SPELLS).map(([spell, { task }]) => [spell, [task.from, task.sure]]));
  expect(windows).toEqual({ heal: [0, 40], firedart: [0, 40], chill: [10, 60], fireball: [20, 70], greaterheal: [30, 100], lightning: [40, 100], cure: [10, 60], poison: [20, 70] });
  expect(successChance(399, SPELLS.lightning.task)).toBe(0);
});

test('healing grows with Magery', () => {
  expect([healingOf('heal', 0, 0), healingOf('heal', 0, 0.99), healingOf('heal', 500, 0)]).toEqual([4, 8, 9]);
  expect([healingOf('greaterheal', 500, 0), healingOf('greaterheal', 500, 0.99)]).toEqual([24, 32]);
});

test('damage grows with Intelligence and Magery, and armour keeps off its share', () => {
  expect(damageOfSpell('fireball', { intelligence: 0, magery: 0 }, 0, 1, 0)).toBe(9);
  expect(damageOfSpell('fireball', mage, 0, 1, 0)).toBe(13);
  expect(damageOfSpell('fireball', mage, 0.25, 1, 0)).toBe(10);
});

test('only Chill gets weaker with the distance, down to a third', () => {
  const at = (spell: Spell, away: number) => damageOfSpell(spell, { intelligence: 0, magery: 0 }, 0, away, 0.99);
  expect([at('chill', 1), at('chill', SPELL_RANGE)]).toEqual([15, 5]);
  expect(at('chill', 5)).toBeLessThan(at('chill', 4));
  expect(at('fireball', 1)).toBe(at('fireball', SPELL_RANGE));
});
