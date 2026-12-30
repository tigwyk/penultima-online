import { expect, test } from 'vitest';
import type { ItemKind } from '../shared/items.ts';
import { DOSES, DRINK_MS, POISON } from '../shared/potions.ts';
import { HERBS, type Spell } from '../shared/spells.ts';
import { maxHealth } from '../shared/skills.ts';
import { testMap } from '../shared/test-map.ts';
import { ANN, BOB, FOE, fightWorld, item, lair, told } from './test-fights.ts';
import { Simulation, TICK_MS, type Character } from './simulation.ts';
import type { Monster } from './monsters.ts';

const PEACE = { spawnAreas: [] };
const FAR = { spawnAreas: [lair(138)] };
const COURSE_MS = POISON.everyMs * POISON.times;
const DAGGER = 50, POTION = 60;
const dagger = item(DAGGER, 'dagger', { slot: 'right', durability: 150, maximum: 150 });
const potion = (kind: ItemKind, amount = 3) => item(POTION, kind, { amount });
const KIT = [item(1, 'spellbook'), ...HERBS.map((kind, i) => item(10 + i, kind, { amount: 10, x: 32 * i })), item(20, 'bandage', { amount: 20 })];

const world = ({ magery = 700, healing = 0, health, ...options }: Parameters<typeof fightWorld>[0] & { magery?: number; healing?: number; health?: number } = {}) => fightWorld({
  items: KIT, random: () => 0, map: PEACE, ...options,
  change: (records) => {
    const [one] = records;
    Object.assign(one!.attributes, { intelligence: 60 });
    Object.assign(one!.skills, { magery, healing, fencing: 500 });
    one!.mana = 60;
    if (health) one!.health = health;
    options.change?.(records);
  },
});
type World = ReturnType<typeof world>;
const person = (w: World, id = ANN) => w.sim['present'].get(id)!;
const foe = (w: World) => w.sim['monsters'].get(FOE)!;
/** What a blow that poisons does. */
const poison = (w: World, who: Character | Monster, by: Character | null = null) => w.sim['poison'](who, by);
const isPoisoned = (w: World, who: Character | Monster) => w.sim['poisoned'].has(who);
const refusals = (messages: ReturnType<World['run']>) => told(messages, ANN, 'refused').map(({ reason }) => reason);
const cast = (w: World, spell: Spell, id: number) => w.do(ANN, { type: 'cast', spell, id });
const drink = (w: World) => { w.do(ANN, { type: 'drink', id: POTION }); return w.run(); };

test('poison takes 2 health ten times, stops natural healing, and tells everyone near', () => {
  const w = world();
  const full = person(w).health;
  poison(w, person(w));
  const messages = w.run(COURSE_MS - 200);
  expect(told(messages, BOB, 'poisoned')).toEqual([{ type: 'poisoned', id: ANN, poisoned: true }]);
  expect(person(w).health).toBe(full - 18);
  const end = w.run(300);
  expect(told(end, ANN, 'poisoned')).toEqual([{ type: 'poisoned', id: ANN, poisoned: false }]);
  expect(person(w).health).toBe(full - 20);
  w.run(5_000);
  expect(person(w).health).toBe(full - 19);
});

test('being poisoned again renews it without adding up, and never puts off the next loss', () => {
  const w = world();
  const full = person(w).health;
  for (let i = 0; i < 12; i++) {
    poison(w, person(w));
    w.run(1_000);
  }
  expect(person(w).health).toBe(full - 8);
  w.run(COURSE_MS);
  expect([person(w).health, isPoisoned(w, person(w))]).toEqual([full - 26, false]);
});

test('poison kills, and death ends it', () => {
  const w = world({ health: 3 });
  poison(w, person(w));
  const messages = w.run(6_500);
  expect(told(messages, ANN, 'ghost')).toEqual([{ type: 'ghost', id: ANN, ghost: true }]);
  expect(isPoisoned(w, person(w))).toBe(false);
  expect(w.corpses()).toHaveLength(1);
});

test('poison interrupts neither a bandage nor a spell, and wears no armour', () => {
  const w = world({ items: [...KIT, item(30, 'leathertunic', { slot: 'chest', durability: 200, maximum: 200 })], health: 30 });
  poison(w, person(w));
  w.run(2_000);
  cast(w, 'greaterheal', ANN);
  expect(told(w.run(3_000), ANN, 'spell')).toMatchObject([{ result: 'works' }]);
  w.do(ANN, { type: 'bandage', id: ANN });
  expect(told(w.run(5_200), ANN, 'healed')).toHaveLength(1);
  expect(w.known.get(30)!.durability).toBe(200);
});

test('a poisoned person gets half of what a bandage, a spell and a potion give', () => {
  const gains = (sick: boolean) => {
    const w = world({ items: [...KIT, potion('healingpotion')], health: 20 });
    if (sick) poison(w, person(w));
    const drunk = told(drink(w), BOB, 'drank').map(({ amount }) => amount);
    cast(w, 'heal', ANN);
    const spell = told(w.run(1_400), ANN, 'spell').map(({ amount }) => amount);
    w.do(ANN, { type: 'bandage', id: ANN });
    return [...drunk, ...spell, ...told(w.run(5_200), ANN, 'healed').map(({ amount }) => amount)];
  };
  expect(gains(false)).toEqual([14, 11, 5]);
  expect(gains(true)).toEqual([7, 6, 3]);
});

test('an alchemist poisons with three of ten blows that hurt, and a skeleton never does', () => {
  const after = (monster: 'alchemist' | 'skeleton', roll: number) => {
    const w = world({ people: ['Ann'], map: { spawnAreas: [lair(129, 128, monster)] } });
    const rolls = [0, 0, 0, roll]; // it hits, does little, strikes the first place, and then this
    w.sim['poisoned'].clear(); // it may have struck on arrival
    foe(w).swingAt = 0;
    foe(w).swungAt = -Infinity;
    let i = 0;
    w.sim['random' as never] = (() => rolls[i++ % 4]) as never;
    foe(w).target = person(w);
    w.sim['fight'](foe(w)); // once
    return isPoisoned(w, person(w));
  };
  expect([after('alchemist', 0.29), after('alchemist', 0.31), after('skeleton', 0)]).toEqual([true, false, false]);
});

test('the potion, the spell, the healer and time each end poison', () => {
  const potioned = world({ items: [potion('curepotion')] });
  poison(potioned, person(potioned));
  expect(told(drink(potioned), ANN, 'poisoned').at(-1)).toMatchObject({ poisoned: false });
  expect(potioned.count('curepotion')).toBe(2);

  const spelled = world();
  poison(spelled, person(spelled, BOB));
  spelled.run();
  cast(spelled, 'cure', BOB);
  const cured = spelled.run(1_700);
  expect(told(cured, BOB, 'spell')).toMatchObject([{ spell: 'cure', result: 'works', amount: 0 }]);
  expect(isPoisoned(spelled, person(spelled, BOB))).toBe(false);

  const healed = world({ map: { ...PEACE, healer: { x: 129, y: 128 } } });
  poison(healed, person(healed));
  healed.do(ANN, { type: 'healer' });
  const messages = healed.run();
  expect([isPoisoned(healed, person(healed)), told(messages, ANN, 'well')]).toEqual([false, []]);
});

test('a bandage cures from 60 Healing on, also someone at full health', () => {
  const bandage = (healing: number) => {
    const w = world({ healing });
    poison(w, person(w));
    w.do(ANN, { type: 'bandage', id: ANN });
    return { refused: refusals(w.run()), healed: told(w.run(5_200), ANN, 'healed'), poisoned: isPoisoned(w, person(w)) };
  };
  expect(bandage(599)).toMatchObject({ refused: ['healthy'], healed: [], poisoned: true });
  expect(bandage(600)).toMatchObject({ refused: [], healed: [{ cured: true }], poisoned: false });
});

test('a spell of Cure is refused and free without poison, also when that ends meanwhile', () => {
  const w = world();
  cast(w, 'cure', ANN);
  expect(refusals(w.run())).toEqual(['unpoisoned']);
  poison(w, person(w));
  cast(w, 'cure', ANN);
  w.run(1_000);
  w.sim['cure'](person(w));
  expect(refusals(w.run(1_000))).toEqual(['unpoisoned']);
  expect([person(w).mana, w.count('garlic')]).toEqual([60, 10]);
});

test('the spell of poison harms a monster, never a player, and nothing that is immune', () => {
  const w = world({ map: FAR });
  cast(w, 'poison', BOB);
  expect(refusals(w.run())).toEqual(['peaceful']);
  cast(w, 'poison', FOE);
  expect(told(w.run(2_000), BOB, 'spell')).toMatchObject([{ spell: 'poison', result: 'works', amount: 0 }]);
  expect(isPoisoned(w, foe(w))).toBe(true);
  expect(foe(w).target).toBe(person(w)); // it does not take that quietly
  const immune = world({ map: { spawnAreas: [lair(138, 128, 'alchemist')] } });
  cast(immune, 'poison', FOE);
  expect(refusals(immune.run())).toEqual(['immune']);
});

test('what poison kills counts for who poisoned it, also as a ghost', () => {
  const w = world({ map: FAR });
  foe(w).health = 4;
  w.sim['monsters'].wounded(foe(w), person(w, BOB), 0);
  poison(w, foe(w), person(w));
  w.run(3_200);
  w.sim['setHealth'](person(w), 0);
  w.sim['die'](person(w));
  w.run(3_200);
  expect(w.corpses().find(({ corpse }) => corpse!.of === 'skeleton')).toMatchObject({ corpse: { owner: ANN, heir: 'Ann' } });
  expect(w.gold).toBeGreaterThan(0);
});

test('poison in a monster ends when it goes home and when its poisoner leaves the world', () => {
  const home = world({ map: FAR });
  home.sim['wound'](foe(home), person(home), 1);
  poison(home, foe(home), person(home));
  foe(home).goingHome = true;
  expect(told(home.run(), BOB, 'poisoned').at(-1)).toMatchObject({ id: FOE, poisoned: false });
  const left = world({ map: FAR });
  left.sim['wound'](foe(left), person(left), 1);
  poison(left, foe(left), person(left));
  left.sim['vanish'](person(left));
  expect(isPoisoned(left, foe(left))).toBe(false);
});

test('one drink every 20 seconds, and a potion that would do nothing is kept', () => {
  for (const kind of ['curepotion', 'healingpotion'] as const) {
    const w = world({ items: [potion(kind)] });
    expect([refusals(drink(w)), w.count(kind)]).toEqual([['useless'], 3]);
  }
  const tired = world({ items: [potion('manapotion')], change: ([one]) => { one!.mana = 0; } });
  expect(told(drink(tired), ANN, 'drank')).toEqual([{ type: 'drank', id: ANN, kind: 'manapotion', amount: 10 }]);
  expect(person(tired).mana).toBe(10);
  const w = world({ items: [potion('healingpotion')], health: 5 });
  expect(told(drink(w), ANN, 'drank')).toHaveLength(1);
  expect(told(drink(w), ANN, 'refused')).toEqual([{ type: 'refused', reason: 'sated', seconds: 20 }]);
  w.run(DRINK_MS - 200);
  expect(told(drink(w), ANN, 'drank')).toHaveLength(1);
  expect(w.count('healingpotion')).toBe(1);
});

test('drinking interrupts nothing, and neither ghosts nor strangers can', () => {
  const w = world({ items: [...KIT, potion('healingpotion')], health: 20 });
  cast(w, 'greaterheal', ANN);
  w.run(500);
  expect(told(drink(w), ANN, 'drank')).toHaveLength(1);
  expect(told(w.run(2_000), ANN, 'spell')).toMatchObject([{ result: 'works' }]);
  w.do(BOB, { type: 'drink', id: POTION });
  expect(told(w.run(), BOB, 'refused')).toMatchObject([{ reason: 'gone' }]);
  w.sim['setHealth'](person(w), 0);
  w.do(ANN, { type: 'drink', id: POTION });
  expect(refusals(w.run())).toEqual(['ghost']);
});

test('a dagger takes five doses and no more, and other weapons none', () => {
  const w = world({ items: [dagger, potion('poisonpotion'), item(70, 'sword', { durability: 9, maximum: 150 })] });
  const coat = (weapon: number) => { w.do(ANN, { type: 'envenom', id: POTION, weapon }); return w.run(); };
  expect(refusals(coat(70))).toEqual(['blunt']);
  expect(told(coat(DAGGER), ANN, 'coated')).toEqual([{ type: 'coated', kind: 'dagger', doses: DOSES }]);
  expect(refusals(coat(DAGGER))).toEqual(['coated']);
  expect([w.count('poisonpotion'), w.known.get(DAGGER)!.doses]).toEqual([2, DOSES]);
  w.sim['items'].setDoses(w.sim['items'].get(DAGGER)!, 2);
  coat(DAGGER);
  expect(w.known.get(DAGGER)!.doses).toBe(DOSES);
});

test('a hit with a poisoned blade uses a dose only on what is not poisoned yet and can be', () => {
  const fight = (monster: 'skeleton' | 'alchemist') => {
    const w = world({ people: ['Ann'], items: [{ ...dagger, doses: 5 }], map: { spawnAreas: [lair(129, 128, monster)] } });
    foe(w).swingAt = Infinity;
    w.do(ANN, { type: 'attack', id: FOE });
    w.run(6_000);
    return [w.known.get(DAGGER)!.doses, isPoisoned(w, foe(w))];
  };
  expect(fight('skeleton')).toEqual([4, true]);
  expect(fight('alchemist')).toEqual([5, false]);
});

test('a blade that breaks with its blow still poisons', () => {
  const w = world({ people: ['Ann'], items: [{ ...dagger, durability: 1, doses: 1 }], map: { spawnAreas: [lair()] } });
  foe(w).swingAt = Infinity;
  w.do(ANN, { type: 'attack', id: FOE });
  w.run(200);
  expect([w.known.has(DAGGER), isPoisoned(w, foe(w))]).toEqual([false, true]);
});

test('doses outlast a restart and a drop, and poison in a person does not', () => {
  const w = world({ items: [{ ...dagger, slot: null, doses: 3 }] });
  poison(w, person(w));
  w.sim.move(ANN, DAGGER, 1, { in: 'ground', x: 128, y: 128 });
  w.run();
  expect(w.known.get(DAGGER)).toMatchObject({ owner: null, doses: 3 });
  const later = new Simulation({ random: Math.random, map: testMap(), characters: [...w.saved.values()], items: [...w.known.values()] });
  later.join('Ann');
  expect(JSON.stringify(later.tick(TICK_MS))).toContain('"doses":3');
  expect(later['poisoned'].size).toBe(0);
});

test('someone who comes back while its character lingers learns that it is poisoned, and so does who comes near', () => {
  const w = world();
  poison(w, person(w));
  w.sim.disconnect(ANN);
  w.run();
  w.sim.join('Ann');
  expect(told(w.run(), ANN, 'poisoned')).toEqual([{ type: 'poisoned', id: ANN, poisoned: true }]);
  expect(w.sim['arrival'](person(w))).toMatchObject({ poisoned: true });
  expect(person(w).health).toBeLessThanOrEqual(maxHealth(person(w).attributes));
});

test('coming back does not end the wait for the next drink', () => {
  const w = world({ health: 20, items: [potion('healingpotion')] });
  drink(w);
  w.sim.disconnect(ANN);
  w.sim.join('Ann');
  expect(refusals(drink(w))).toEqual(['sated']);
});

test('nobody poisons a blade that is not on them', () => {
  const elsewhere = [item(DAGGER, 'dagger', { owner: BOB }), item(DAGGER, 'dagger', { owner: null, x: 128, y: 128 }), item(DAGGER, 'dagger', { banked: true })];
  for (const blade of elsewhere) {
    const w = world({ items: [blade, potion('poisonpotion')] });
    w.do(ANN, { type: 'envenom', id: POTION, weapon: DAGGER });
    expect(refusals(w.run())).toEqual(['gone']);
  }
});
