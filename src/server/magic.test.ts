import { expect, test } from 'vitest';
import type { ItemKind } from '../shared/items.ts';
import { HERBS, SPELLS, type Spell } from '../shared/spells.ts';
import { maxHealth, maxMana } from '../shared/skills.ts';
import { testMap } from '../shared/test-map.ts';
import { ANN, BOB, FOE, fightWorld, item, lair, told } from './test-fights.ts';

const hits = () => 0;
const PEACE = { spawnAreas: [] };
/** A spellbook and ten of each herb. */
const KIT = [item(1, 'spellbook'), ...HERBS.map((kind, i) => item(10 + i, kind, { amount: 10, x: 32 * i }))];

/** Ann knows magic. Low rolls make spells work and hit. */
const world = ({ mana = 60, magery = 500, ...options }: Parameters<typeof fightWorld>[0] & { mana?: number; magery?: number } = {}) => fightWorld({
  items: KIT, random: hits, ...options,
  change: (records) => {
    Object.assign(records[0]!.attributes, { intelligence: 60 });
    records[0]!.skills.magery = magery;
    records[0]!.mana = mana;
    options.change?.(records);
  },
});
type World = ReturnType<typeof world>;
const cast = (w: World, spell: Spell, id: number) => w.do(ANN, { type: 'cast', spell, id });
const refusals = (messages: ReturnType<World['run']>) => told(messages, ANN, 'refused').map(({ reason }) => reason);
const herbs = (w: World) => HERBS.map((kind) => w.count(kind, ANN));
const ann = (w: World) => w.sim['present'].get(ANN)!;
const wounded = (records: { health: number }[]) => { for (const record of records) record.health = 30; };
const far = { map: { spawnAreas: [lair(138)] } };

test('a spell takes its moment, then its mana and herbs, and hurts what it is for', () => {
  const w = world(far);
  cast(w, 'fireball', FOE);
  const begun = w.run();
  expect(told(begun, ANN, 'casting')).toEqual([{ type: 'casting', id: ANN, spell: 'fireball' }]);
  expect(told(begun, BOB, 'casting')).toHaveLength(1);
  expect(told(begun, ANN, 'target')).toEqual([{ type: 'target', id: FOE }]);
  expect([ann(w).mana, herbs(w)]).toEqual([60, [10, 10, 10, 10]]);
  expect(told(w.run(SPELLS.fireball.ms - 200), ANN, 'spell')).toEqual([]);
  const done = w.run(200);
  expect(told(done, BOB, 'spell')).toEqual([{ type: 'spell', id: ANN, spell: 'fireball', target: FOE, direction: expect.any(Number), result: 'works', amount: 14 }]);
  expect(told(done, ANN, 'health').at(-1)).toMatchObject({ id: FOE, health: 36 });
  expect(told(done, ANN, 'mana').at(-1)).toMatchObject({ mana: 51 });
  expect(herbs(w)).toEqual([10, 10, 9, 9]);
});

test('healing works on oneself and on others, and never beyond full health', () => {
  const w = world({ map: PEACE, change: wounded });
  cast(w, 'heal', ANN);
  expect(told(w.run(1_400), ANN, 'spell')).toMatchObject([{ target: ANN, amount: 9 }]);
  cast(w, 'greaterheal', BOB);
  w.run(2_400);
  expect(w.sim['present'].get(BOB)!.health).toBe(54);
  const nearly = world({ map: PEACE, change: ([one]) => { one!.health = maxHealth(one!.attributes) - 2; } });
  cast(nearly, 'greaterheal', ANN);
  expect(told(nearly.run(2_400), ANN, 'spell')).toMatchObject([{ amount: 2 }]);
});

test('a spell that fails costs the same and does nothing', () => {
  const w = world({ ...far, random: () => 0.999 });
  cast(w, 'lightning', FOE);
  expect(told(w.run(2_400), ANN, 'spell')).toMatchObject([{ result: 'fails', amount: 0 }]);
  expect(ann(w).mana).toBe(49);
  expect(herbs(w)).toEqual([10, 9, 10, 9]);
});

test('all but Lightning can miss', () => {
  const rolls = (spell: Spell) => {
    const w = world({ ...far, magery: 1_000 }); // which never fails
    cast(w, spell, FOE);
    w.run();
    w.sim['random' as never] = (() => 0.9) as never;
    return told(w.run(2_400), ANN, 'spell').map(({ result }) => result);
  };
  expect((['firedart', 'chill', 'fireball', 'lightning'] as const).map(rolls)).toEqual([['misses'], ['misses'], ['misses'], ['works']]);
});

test('a step, a blow, another order and leaving each end a spell, for free', () => {
  const calm = world({ map: PEACE, change: wounded });
  cast(calm, 'greaterheal', ANN);
  calm.run(500);
  calm.sim.step(ANN, 0, false, 0);
  expect(told(calm.run(), BOB, 'castingEnded')).toEqual([{ type: 'castingEnded', id: ANN }]);
  cast(calm, 'greaterheal', ANN);
  calm.run(500);
  calm.sim.stop(ANN);
  expect(told(calm.run(3_000), ANN, 'spell')).toEqual([]);
  expect([ann(calm).mana, herbs(calm)]).toEqual([60, [10, 10, 10, 10]]);

  const struck = world({ people: ['Ann'], change: ([one]) => { one!.health = 60; } });
  struck.run(1_000);
  cast(struck, 'greaterheal', ANN);
  const messages = struck.run(4_000);
  expect(told(messages, ANN, 'castingEnded')[0]).toEqual({ type: 'castingEnded', id: ANN, reason: 'hurt' });
  expect(herbs(struck)).toEqual([10, 10, 10, 10]);

  cast(calm, 'greaterheal', ANN);
  calm.run(500);
  calm.sim.disconnect(ANN);
  expect(told(calm.run(3_000), BOB, 'spell')).toEqual([]);
});

test('whoever casts does not strike meanwhile', () => {
  const w = world({ people: ['Ann'], items: [...KIT, item(2, 'sword', { slot: 'right' })], random: () => 0.999 });
  w.do(ANN, { type: 'attack', id: FOE });
  w.run();
  cast(w, 'greaterheal', FOE); // not for monsters
  expect(refusals(w.run())).toEqual(['inhuman']);
  cast(w, 'lightning', FOE);
  const messages = w.run(2_200);
  expect(told(messages, ANN, 'swing').filter(({ id }) => id === ANN)).toEqual([]);
  expect(told(w.run(3_500), ANN, 'swing').some(({ id }) => id === ANN)).toBe(true);
});

test('why a spell does not begin', () => {
  const why = (spell: Spell, id: number, options: Parameters<typeof world>[0] = {}) => {
    const w = world({ map: PEACE, change: wounded, ...options });
    cast(w, spell, id);
    const messages = w.run();
    expect(told(messages, ANN, 'casting')).toEqual([]);
    return refusals(messages);
  };
  const without = (kind: ItemKind) => KIT.filter((one) => one.kind !== kind);
  expect(why('firedart', BOB)).toEqual(['peaceful']);
  expect(why('firedart', ANN)).toEqual(['peaceful']);
  expect(why('firedart', FOE)).toEqual(['gone']);
  expect(why('heal', 99)).toEqual(['gone']);
  expect(why('heal', ANN, { items: without('spellbook') })).toEqual(['spellbook']);
  expect(why('heal', ANN, { items: without('garlic') })).toEqual(['noHerbs']);
  expect(why('heal', ANN, { mana: 3 })).toEqual(['mana']);
  expect(why('greaterheal', ANN, { magery: 299 })).toEqual(['unlearned']);
  expect(why('heal', ANN, { change: () => {} })).toEqual(['healthy']);
  expect(why('heal', BOB, { change: (records) => { records[1]!.health = 0; } })).toEqual(['lifeless']);
  expect(why('heal', ANN, { change: (records) => { records[0]!.health = 0; } })).toEqual(['ghost']);
  const w = world({ map: PEACE, change: wounded });
  cast(w, 'heal', ANN);
  cast(w, 'heal', ANN);
  expect(refusals(w.run())).toEqual(['casting']);
});

test('nothing goes further than 10 tiles or through rock', () => {
  const at = (map: Parameters<typeof testMap>[0]) => {
    const w = world({ map });
    cast(w, 'lightning', FOE);
    return refusals(w.run());
  };
  expect(at({ spawnAreas: [lair(138)] })).toEqual([]);
  expect(at({ spawnAreas: [lair(139)] })).toEqual(['unseen']);
  expect(at({ spawnAreas: [lair(133)], sources: Array.from({ length: 21 }, (_, i) => [131, 118 + i, 'rock']) })).toEqual(['unseen']);
});

test('nothing goes into or out of a house', () => {
  const w = world({ map: PEACE, change: wounded });
  const bob = w.sim['present'].get(BOB)!;
  w.sim.putUp({ x: 131, y: 125, size: 'small', design: 'log', door: 'S', name: 'Home', builder: 'Bob', account: null, open: true, paid: 1e12 });
  const house = [...w.sim['map'].houses.values()][0]!;
  expect(house).toBeDefined();
  bob.tile = { x: house.x + 2, y: house.y + 2, z: 0 };
  cast(w, 'heal', BOB);
  expect(refusals(w.run())).toEqual(['unseen']);
});

test('what was there at the beginning must still be there at the end', () => {
  const w = world({ map: PEACE, change: wounded });
  cast(w, 'heal', BOB);
  w.run(500);
  w.sim['present'].get(BOB)!.tile = { x: 145, y: 128, z: 0 };
  const messages = w.run(1_500);
  expect(refusals(messages)).toEqual(['unseen']);
  expect(told(messages, ANN, 'castingEnded')).toHaveLength(1);
  expect(ann(w).mana).toBe(60);
});

test('mana returns with time, faster without metal, and never beyond Intelligence', () => {
  const after = (items = KIT) => {
    const w = world({ map: PEACE, items, mana: 0, random: () => 0.999, change: ([one]) => { one!.skills.meditation = 1_000; } });
    w.run(20_000);
    return ann(w).mana;
  };
  expect(after()).toBeGreaterThanOrEqual(20);
  expect(after()).toBeLessThanOrEqual(22);
  expect(after([...KIT, item(3, 'plategorget', { slot: 'neck' })])).toBeLessThan(8);
  const full = world({ map: PEACE, mana: 59, random: () => 0.999 });
  full.run(20_000);
  expect(ann(full).mana).toBe(maxMana(ann(full).attributes));
});

test('mana that returns teaches Meditation, unless metal is in the way', () => {
  const learned = (items = KIT) => {
    const w = world({ map: PEACE, items, mana: 0 });
    return told(w.run(20_000), ANN, 'learned').some(({ what }) => what === 'meditation');
  };
  expect(learned()).toBe(true);
  expect(learned([...KIT, item(3, 'ringgloves', { slot: 'hands' })])).toBe(false);
});

test('ghosts regain no mana', () => {
  const w = world({ map: PEACE, mana: 0, change: ([one]) => { one!.health = 0; } });
  w.run(20_000);
  expect(ann(w).mana).toBe(0);
});

test('less Intelligence leaves less mana', () => {
  const w = world({ map: PEACE });
  ann(w).attributes.intelligence = 59;
  w.sim['tellLearned'](ann(w), ['intelligence']);
  expect(told(w.run(), ANN, 'mana')).toEqual([{ type: 'mana', mana: 59, maximum: 59 }]);
});

test('herbs grow in their places, are picked like anything on the ground, and grow back', () => {
  const place = { herb: 'garlic', limit: 3, x: 128, y: 126, width: 5, height: 5 } as const;
  const w = world({ people: ['Ann'], items: [], random: Math.random, map: { spawnAreas: [], herbAreas: [place] } });
  const wild = () => [...w.sim['items']['byId'].values()].filter(({ wild }) => wild);
  expect(wild()).toHaveLength(3);
  for (const { place: at, amount, kind } of wild()) {
    expect(kind).toBe('garlic');
    expect(amount).toBeGreaterThanOrEqual(2);
    expect(amount).toBeLessThanOrEqual(4);
    expect(at).toMatchObject({ in: 'ground' });
  }
  expect(w.count('garlic')).toBe(0); // which is what would be saved
  const one = wild().find(({ place: at }) => 'y' in at && Math.abs(at.x - 128) <= 2 && Math.abs(at.y - 128) <= 2)!;
  w.sim.move(ANN, one.id, one.amount, { in: 'pack', at: null });
  w.run();
  expect(w.count('garlic', ANN)).toBe(one.amount);
  expect(wild()).toHaveLength(2);
  w.run(3 * 60_000);
  expect(wild()).toHaveLength(2);
  w.run(61_000);
  expect(wild()).toHaveLength(3);
});

test('herbs that nobody picks do not vanish, and dropped ones do', () => {
  const place = { herb: 'garlic', limit: 1, x: 140, y: 128, width: 1, height: 1 } as const;
  const w = world({ people: ['Ann'], map: { spawnAreas: [], herbAreas: [place] } });
  const [plant] = [...w.sim['items'].at({ x: 140, y: 128 })];
  w.sim.move(ANN, 10, 10, { in: 'ground', x: 129, y: 128 });
  w.run();
  w.sim['items'].removeExpired(61 * 60_000);
  expect([...w.sim['items'].at({ x: 140, y: 128 })]).toEqual([plant]);
  expect(w.sim['items'].at({ x: 129, y: 128 }).size).toBe(0);
});

test('who comes into view sees that someone casts', () => {
  const w = world({ map: PEACE, change: wounded });
  const bob = w.sim['present'].get(BOB)!;
  cast(w, 'greaterheal', ANN);
  w.run();
  w.sim.disconnect(BOB);
  w.sim.join('Bob');
  expect(told(w.run(), BOB, 'enter').find(({ id }) => id === ANN)).toMatchObject({ casting: 'greaterheal' });
  w.run(2_400);
  w.sim.join('Bob');
  expect(bob.health).toBeGreaterThan(0);
  expect(told(w.run(), BOB, 'enter').find(({ id }) => id === ANN)?.casting).toBeUndefined();
});

test('death ends a spell, and whoever returns to life waits for its first mana', () => {
  const w = world({ mana: 20, map: { spawnAreas: [lair(131)] }, change: ([one]) => { one!.health = 1; } });
  cast(w, 'greaterheal', ANN);
  const messages = w.run(2_300);
  expect(ann(w).health).toBe(0);
  expect(told(messages, BOB, 'castingEnded')).toHaveLength(1);
  expect(told(messages, BOB, 'spell')).toEqual([]);
  w.run(20_000);
  const { mana } = ann(w);
  w.sim['resurrect'](ann(w), 0.5);
  w.run(200);
  expect(ann(w).mana).toBe(mana);
  expect(mana).toBeLessThan(22);
});

test('a blow that misses leaves a spell alone', () => {
  const w = world({ people: ['Ann'], change: ([one]) => { one!.health = 60; }, random: () => 0.6 });
  w.run(300);
  cast(w, 'greaterheal', ANN);
  w.run();
  w.sim['random' as never] = (() => 0.999) as never;
  const messages = w.run(2_400);
  expect(told(messages, ANN, 'swing').some(({ id }) => id === FOE)).toBe(true);
  expect(told(messages, ANN, 'castingEnded')).toEqual([]);
  expect(told(messages, ANN, 'spell')).toHaveLength(1);
});
