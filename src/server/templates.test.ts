import { expect, test } from 'vitest';
import { carryLimit } from '../shared/items.ts';
import { testMap } from '../shared/test-map.ts';
import { TEMPLATES, firstStepsFor, gearOf, type Template } from '../shared/templates.ts';
import { Simulation, type Outgoing } from './simulation.ts';
import { character } from './test-people.ts';

const own = (messages: Outgoing[], id: number) => messages.filter(({ to }) => to === id).map((m) => m.message);

test.each(Object.keys(TEMPLATES) as Template[])('a new %s gets the right skills, attributes and gear', (name) => {
  const sim = new Simulation({ random: () => 0.5, map: testMap() });
  expect(sim.undecided('Ann')).toEqual({ tint: null });
  const ann = sim.join('Ann', { tint: 77, template: name });
  const messages = own(sim.tick(0), ann);
  const { skills, attributes } = TEMPLATES[name];
  expect(messages.find(({ type }) => type === 'welcome')).toMatchObject({ tint: 77 });
  const sheet = messages.find((message) => message.type === 'sheet')!;
  expect(sheet).toMatchObject({ template: name, attributes });
  expect(Object.entries(sheet.skills).filter(([, value]) => value > 0).sort())
    .toEqual(Object.entries(skills).map(([skill, points]) => [skill, points * 10]).sort());
  expect(messages.flatMap((m) => (m.type === 'items' ? m.items : [])).map(({ kind, amount }) => [kind, amount]))
    .toEqual(gearOf(skills));
  expect(messages.find(({ type }) => type === 'load')).toMatchObject({ limit: carryLimit(attributes.strength) });
});

test('a newcomer is told to gather materials before making something of them', () => {
  const none = { swordsmanship: 0, archery: 0, tactics: 0, healing: 0, mining: 0, lumberjacking: 0, blacksmithing: 0 };
  expect(firstStepsFor({ ...none, mining: 500, lumberjacking: 200, blacksmithing: 500 }))
    .toEqual(['greet', 'mine', 'chop', 'smelt', 'make', 'bandage', 'shop']);
  expect(firstStepsFor(none)).toEqual(['greet', 'bandage', 'shop']);
});

test('a start put together by the player counts, with gear for its skills', () => {
  const sim = new Simulation({ random: () => 0.5, map: testMap() });
  const attributes = { strength: 10, dexterity: 10, intelligence: 60 };
  const ann = sim.join('Ann', { tint: 1, template: 'custom', skills: { healing: 1, archery: 50 }, attributes });
  sim.tick(0);
  const { characters, items } = sim.takeChanges();
  expect(characters).toMatchObject([{ id: ann, template: 'custom', skills: { healing: 10, archery: 500, mining: 0 }, attributes }]);
  expect(items.map(({ kind, amount }) => [kind, amount])).toEqual([['gold', 100], ['bandage', 50], ['bow', 1], ['arrow', 50]]);
});

test('choosing again changes nothing and gives no second set of gear', () => {
  const sim = new Simulation({ random: () => 0.5, map: testMap() });
  const ann = sim.join('Ann', { tint: 77, template: 'warrior' });
  const { characters: before, items } = sim.takeChanges();
  expect(items).toHaveLength(4);
  expect(sim.undecided('ANN')).toBeNull();
  expect(sim.join('ann', { tint: 5, template: 'smith' })).toBe(ann);
  sim.disconnect(ann);
  sim.tick(1_000_000); // gone from the world
  sim.tick(2_000_000);
  expect(sim.idOf('Ann')).toBeNull();
  expect(sim.join('Ann', { tint: 5, template: 'archer' })).toBe(ann);
  expect(sim.takeChanges()).toMatchObject({ characters: [], items: [], removedItems: [] });
  expect(before[0]).toMatchObject({ tint: 77, template: 'warrior' });
});

test('a character older than templates chooses once and stays where it is', () => {
  const old = { ...character(1, 'Ann'), x: 40, y: 41, template: null };
  const sim = new Simulation({ random: () => 0.5, map: testMap(), characters: [old] });
  expect(sim.undecided('Ann')).toEqual({ tint: 5 });
  expect(() => sim.join('Ann')).toThrow('no starting template');
  expect(sim.join('Ann', { tint: 9, template: 'archer' })).toBe(1);
  expect(sim.undecided('Ann')).toBeNull();
  const { characters, items } = sim.takeChanges();
  expect(characters).toMatchObject([{ x: 40, y: 41, tint: 9, template: 'archer', skills: { archery: 500 } }]);
  expect(items).toHaveLength(4);
});

test('using a skill tells only its owner what rose, and more strength carries more', () => {
  const sim = new Simulation({ random: () => 0, map: testMap() });
  const ann = sim.join('Ann', { tint: 0, template: 'smith' });
  const bob = sim.join('Bob', { tint: 0, template: 'smith' });
  sim.tick(0);
  sim.takeChanges();
  expect(sim.useSkill(ann, 'mining', { from: 0, sure: 100 })).toBe(true);
  const messages = sim.tick(100);
  expect(own(messages, ann)).toMatchObject([
    { type: 'risen', what: 'mining', value: 501 }, { type: 'risen', what: 'strength', value: 51 },
    { type: 'load', limit: carryLimit(51) }, { type: 'health', health: 75, maximum: 75 },
  ]);
  expect(own(messages, bob)).toEqual([]);
  expect(sim.takeChanges().characters).toMatchObject([{ id: ann, skills: { mining: 501 }, attributes: { strength: 51 } }]);
  expect(sim.useSkill(ann, 'swordsmanship', { from: 10, sure: 50 })).toBe(false);
  expect(sim.tick(200)).toEqual([]);
});
