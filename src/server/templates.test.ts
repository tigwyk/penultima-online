import { expect, test } from 'vitest';
import { RECIPES, choicesFor, materialsOf, recipeOf, taskOf, type Craftable } from '../shared/crafting.ts';
import { carryLimit, type ItemKind } from '../shared/items.ts';
import { testMap } from '../shared/test-map.ts';
import { TEMPLATES, firstStepsFor, gearOf, type Template } from '../shared/templates.ts';
import { noSkills } from '../shared/skills.ts';
import { Simulation, type Outgoing } from './simulation.ts';
import { character } from './test-people.ts';
import { looksFrom } from '../shared/looks.ts';

const own = (messages: Outgoing[], id: number) => messages.filter(({ to }) => to === id).map((m) => m.message);

test.each(Object.keys(TEMPLATES) as Template[])('a new %s gets the right skills, attributes and gear', (name) => {
  const sim = new Simulation({ random: () => 0.5, map: testMap() });
  expect(sim.undecided('Ann')).toEqual({ looks: null, start: true });
  const ann = sim.join('Ann', { looks: looksFrom(77), template: name });
  const messages = own(sim.tick(0), ann);
  const { skills, attributes } = TEMPLATES[name];
  expect(messages.find(({ type }) => type === 'welcome')).toMatchObject({ looks: looksFrom(77) });
  const sheet = messages.find((message) => message.type === 'sheet')!;
  expect(sheet).toMatchObject({ template: name, attributes });
  expect(Object.entries(sheet.skills).filter(([, value]) => value > 0).sort())
    .toEqual(Object.entries(skills).map(([skill, points]) => [skill, points * 10]).sort());
  expect(messages.flatMap((m) => (m.type === 'items' ? m.items : [])).map(({ kind, amount }) => [kind, amount]))
    .toEqual(gearOf(skills));
  expect(messages.find(({ type }) => type === 'load')).toMatchObject({ limit: carryLimit(attributes.strength) });
});

test.each([['blacksmithing', 'dagger'], ['tinkering', 'tinkertools'], ['carpentry', 'woodenshield'], ['tailoring', 'leathercap'], ['tailoring', 'bandage']] as const)('a start in %s has what it takes to make a first %s', (skill, kind) => {
  const { tool, materials } = recipeOf(kind);
  const gear = new Map(gearOf({ [skill]: 50 }));
  expect(gear.get(tool)).toBe(1);
  for (const [material, amount] of Object.entries(materials)) expect(gear.get(material as ItemKind)).toBeGreaterThanOrEqual(amount);
});

test('whoever starts with a craft, however little of it, can make something at once and always learn from something', () => {
  for (const skill of ['blacksmithing', 'tinkering', 'carpentry', 'tailoring'] as const) {
    const recipes = (Object.keys(RECIPES) as Craftable[]).filter((kind) => recipeOf(kind).skill === skill);
    const gear = new Map(gearOf({ [skill]: 1 }));
    expect(recipes.some((kind) => recipeOf(kind).task.from === 0 && materialsOf(kind).every(([material, amount]) => (gear.get(material) ?? 0) >= amount)), skill).toBe(true);
    for (let points = 0; points < 100; points++) {
      expect(recipes.some((kind) => [undefined, ...choicesFor(kind)].some((material) => {
        const { from, sure } = taskOf(kind, material);
        return from <= points && points < sure;
      })), `${skill} ${points}`).toBe(true);
    }
  }
});

test('a newcomer is told to gather materials before making something of them', () => {
  const none = noSkills();
  expect(firstStepsFor({ ...none, mining: 500, lumberjacking: 200, blacksmithing: 500 }))
    .toEqual(['greet', 'mine', 'chop', 'smelt', 'smith', 'bandage', 'shop', 'bank']);
  expect(firstStepsFor({ ...none, tinkering: 500 })).toEqual(['greet', 'tinker', 'bandage', 'shop', 'bank']);
  expect(firstStepsFor({ ...none, carpentry: 500 })).toEqual(['greet', 'carve', 'bandage', 'shop', 'bank']);
  expect(firstStepsFor({ ...none, tailoring: 500 })).toEqual(['greet', 'sew', 'weave', 'bandage', 'shop', 'bank']);
  expect(firstStepsFor(none)).toEqual(['greet', 'bandage', 'shop', 'bank']);
});

test('a start put together by the player counts, with gear for its skills', () => {
  const sim = new Simulation({ random: () => 0.5, map: testMap() });
  const attributes = { strength: 10, dexterity: 10, intelligence: 60 };
  const ann = sim.join('Ann', { looks: looksFrom(1), template: 'custom', skills: { healing: 1, archery: 50 }, attributes });
  sim.tick(0);
  const { characters, items } = sim.takeChanges();
  expect(characters).toMatchObject([{ id: ann, template: 'custom', skills: { healing: 10, archery: 500, mining: 0 }, attributes }]);
  expect(items.map(({ kind, amount }) => [kind, amount])).toEqual([['gold', 100], ['bandage', 50], ['bow', 1], ['arrow', 50]]);
});

test('several ways to fight give all weapons but only one shield', () => {
  expect(gearOf({ swordsmanship: 40, fencing: 40, macefighting: 40 }))
    .toEqual([['gold', 100], ['sword', 1], ['shield', 1], ['dagger', 1], ['mace', 1]]);
  expect(gearOf({ parrying: 50 })).toEqual([['gold', 100], ['shield', 1]]);
  expect(gearOf({ swordsmanship: 50, parrying: 50 })).toEqual([['gold', 100], ['sword', 1], ['shield', 1]]);
  expect(gearOf({ blacksmithing: 50, tinkering: 50 }).filter(([kind]) => kind === 'ingot')).toHaveLength(2);
  expect(firstStepsFor({ ...noSkills(), fencing: 500 })).toEqual(['greet', 'holdDagger', 'fight', 'loot', 'bandage', 'shop', 'bank']);
});

test('choosing again changes nothing and gives no second set of gear', () => {
  const sim = new Simulation({ random: () => 0.5, map: testMap() });
  const ann = sim.join('Ann', { looks: looksFrom(77), template: 'warrior' });
  const { characters: before, items } = sim.takeChanges();
  expect(items).toHaveLength(4);
  expect(sim.undecided('ANN')).toBeNull();
  expect(sim.join('ann', { looks: looksFrom(5), template: 'smith' })).toBe(ann);
  sim.disconnect(ann);
  sim.tick(1_000_000); // gone from the world
  sim.tick(2_000_000);
  expect(sim.idOf('Ann')).toBeNull();
  expect(sim.join('Ann', { looks: looksFrom(5), template: 'archer' })).toBe(ann);
  expect(sim.takeChanges()).toMatchObject({ characters: [], items: [], removedItems: [] });
  expect(before[0]).toMatchObject({ looks: looksFrom(77), template: 'warrior' });
});

test('a character older than looks chooses only those, once, and keeps all else', () => {
  const old = { ...character(1, 'Ann'), tint: 240, looks: null };
  const sim = new Simulation({ random: () => 0.5, map: testMap(), characters: [old] });
  expect(sim.undecided('Ann')).toEqual({ looks: looksFrom(240), start: false });
  expect(() => sim.join('Ann')).toThrow('still needs a choice');
  sim.join('Ann', { looks: looksFrom(120), template: 'archer' }); // the start of which does not count
  expect(sim.undecided('Ann')).toBeNull();
  expect(sim.takeChanges()).toMatchObject({ characters: [{ ...old, looks: looksFrom(120) }], items: [] });
  sim.join('Ann', { looks: looksFrom(0) });
  expect(sim.takeChanges().characters).toEqual([]);
});

test('a character older than templates chooses once and stays where it is', () => {
  const old = { ...character(1, 'Ann'), x: 40, y: 41, tint: 120, looks: null, template: null };
  const sim = new Simulation({ random: () => 0.5, map: testMap(), characters: [old] });
  expect(sim.undecided('Ann')).toEqual({ looks: looksFrom(120), start: true });
  expect(() => sim.join('Ann')).toThrow('still needs a choice');
  expect(sim.join('Ann', { looks: looksFrom(240), template: 'archer' })).toBe(1);
  expect(sim.undecided('Ann')).toBeNull();
  const { characters, items } = sim.takeChanges();
  expect(characters).toMatchObject([{ x: 40, y: 41, looks: looksFrom(240), template: 'archer', skills: { archery: 500 } }]);
  expect(items).toHaveLength(4);
});

test('using a skill tells only its owner what rose, and more strength carries more', () => {
  const sim = new Simulation({ random: () => 0, map: testMap() });
  const ann = sim.join('Ann', { looks: looksFrom(0), template: 'smith' });
  const bob = sim.join('Bob', { looks: looksFrom(0), template: 'smith' });
  sim.tick(0);
  sim.takeChanges();
  expect(sim.useSkill(ann, 'mining', { from: 0, sure: 100 })).toBe(true);
  const messages = sim.tick(100);
  expect(own(messages, ann)).toMatchObject([
    { type: 'learned', what: 'mining', value: 501 }, { type: 'learned', what: 'strength', value: 51 },
    { type: 'load', limit: carryLimit(51) }, { type: 'health', health: 75, maximum: 75 },
  ]);
  expect(own(messages, bob)).toEqual([]);
  expect(sim.takeChanges().characters).toMatchObject([{ id: ann, skills: { mining: 501 }, attributes: { strength: 51 } }]);
  expect(sim.useSkill(ann, 'swordsmanship', { from: 10, sure: 50 })).toBe(false);
  expect(sim.tick(200)).toEqual([]);
});

test('at the cap Strength can give way, which lowers health and load at once', () => {
  const ann = character(1, 'Ann');
  Object.assign(ann.attributes, { strength: 100, dexterity: 80, intelligence: 45 });
  ann.health = 100;
  const sim = new Simulation({ random: () => 0, map: testMap(), characters: [ann] });
  sim.join('Ann');
  sim.tick(0);
  sim.takeChanges();
  const archery = () => { sim.useSkill(1, 'archery', { from: 0, sure: 100 }); return own(sim.tick(100), 1).filter(({ type }) => type !== 'enter'); };
  expect(archery()).toEqual([{ type: 'learned', what: 'archery', value: 1 }]); // nothing gives way yet
  sim.setLock(1, 'strength', 'fall');
  expect(sim.takeChanges().characters).toMatchObject([{ locks: { strength: 'fall', dexterity: 'rise' } }]);
  expect(archery()).toEqual([
    { type: 'lock', what: 'strength', lock: 'fall' },
    { type: 'learned', what: 'archery', value: 2 }, { type: 'learned', what: 'dexterity', value: 81 },
    { type: 'learned', what: 'strength', value: 99 },
    expect.objectContaining({ type: 'load', limit: carryLimit(99) }), { type: 'health', id: 1, health: 99, maximum: 99 },
  ]);
  expect(sim.takeChanges().characters).toMatchObject([{ health: 99, attributes: { strength: 99, dexterity: 81 } }]);
  sim.setLock(77, 'strength', 'rise'); // nobody
});
