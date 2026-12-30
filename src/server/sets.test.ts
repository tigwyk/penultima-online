import { expect, test } from 'vitest';
import { FISTS, WEAPONS, swingMs } from '../shared/combat.ts';
import { kindOf, type ItemKind, type Slot } from '../shared/items.ts';
import type { MonsterKind } from '../shared/monsters.ts';
import { POISON } from '../shared/potions.ts';
import { SETS, kindOfSet, type SetKind } from '../shared/sets.ts';
import { SPELLS } from '../shared/spells.ts';
import type { ItemRecord } from './items.ts';
import { TICK_MS } from './simulation.ts';
import { ANN, BOB, FOE, fightWorld, item, lair, told } from './test-fights.ts';

/** Every piece, worn. Numbered from 10 on in the order of `SETS`. */
const wearing = (set: SetKind, change: Partial<ItemRecord> = {}) => kindOfSet(set).pieces.map((kind, i) =>
  item(10 + i, kind, { slot: kindOf({ kind }).slot as Slot, material: kindOfSet(set).material, ...change }));
/** Everything hits, for the least damage, on the chest. */
const always = () => 0;
const never = () => 0.999;
const alone = (monster: MonsterKind) => ({ people: ['Ann'], random: always, map: { spawnAreas: [lair(129, 128, monster)] } });
/** What the first blows do to Ann, who has far more health than anyone. */
const blows = (monster: MonsterKind, items: ItemRecord[], ms = 8_000) => {
  const w = fightWorld({ ...alone(monster), items });
  if (monster === 'boar' || monster === 'bear') w.do(ANN, { type: 'attack', id: FOE });
  return [...w.first, ...w.run(ms)].flatMap(({ message }) => (message.type === 'swing' && message.target === ANN ? [message.damage] : []));
};

test('Gravewatch keeps off part of what the undead do, and nothing of what animals do', () => {
  // A knight's least blow is 6, and 10.2 with its strength and tactics. The pieces keep off 17.75%.
  const iron = wearing('gravewatch', { material: null });
  expect(blows('knight', iron).slice(0, 2)).toEqual([8, 8]);
  expect(blows('knight', wearing('gravewatch')).slice(0, 2)).toEqual([7, 7]); // 10.2 x 0.8225 x 0.85
  expect(blows('bear', wearing('gravewatch')).slice(0, 2)).toEqual(blows('bear', iron).slice(0, 2));
  // Neither for two of three, nor with one of another metal.
  expect(blows('knight', wearing('gravewatch').with(0, { ...iron[0]!, material: 'copper' }))[0]).toBe(8);
  expect(blows('knight', wearing('gravewatch').slice(1))[0]).toBe(9); // 10.2 x 0.8575
});

test('Gravewatch does nothing against poison', () => {
  const w = fightWorld({ ...alone('alchemist'), items: wearing('gravewatch') });
  const messages = [...w.first, ...w.run(POISON.everyMs * 2)];
  const struck = messages.flatMap(({ message }) => (message.type === 'swing' && message.target === ANN ? [message.damage] : []));
  const before = 75; // of someone with 50 Strength
  const lost = before - w.saved.get(ANN)!.health - struck.reduce((sum, damage) => sum + damage, 0);
  expect(lost).toBeGreaterThan(0);
  expect(lost % POISON.damage).toBe(0);
});

test('Bearskin makes blows and shots quicker, with every weapon and with fists, and together with ash', () => {
  const pace = (kind: ItemKind | null, material: ItemRecord['material'], worn: ItemRecord[]) => {
    const items = [...worn, ...(kind ? [item(1, kind, { slot: 'right', material, durability: 1e6, maximum: 1e6 })] : []), item(2, 'arrow', { amount: 500 })];
    const w = fightWorld({ people: ['Ann'], items, random: never });
    w.do(ANN, { type: 'attack', id: FOE });
    const at: number[] = [];
    while (at.length < 21) at.push(...told(w.run(), ANN, 'swing').filter(({ id }) => id === ANN).map(() => w.now));
    return (at[20]! - at[0]!) / 20;
  };
  for (const kind of [null, ...Object.keys(WEAPONS)] as (ItemKind | null)[]) {
    const weapon = kind ? WEAPONS[kind]! : FISTS;
    const usual = swingMs(weapon, 10);
    expect(Math.abs(pace(kind, null, wearing('bearskin')) - usual * 0.9), String(kind)).toBeLessThanOrEqual(TICK_MS / 10);
    if (kind) continue;
    expect(Math.abs(pace(kind, null, wearing('bearskin').slice(1)) - usual)).toBeLessThanOrEqual(TICK_MS / 10);
  }
  expect(Math.abs(pace('bow', 'ash', wearing('bearskin')) - swingMs(WEAPONS.bow!, 10, 'ash') * 0.9)).toBeLessThanOrEqual(TICK_MS / 10);
});

test('Bearskin makes no spell quicker', () => {
  const time = (items: ItemRecord[]) => {
    const w = fightWorld({ people: ['Ann'], random: never, map: { spawnAreas: [lair(133, 128, 'chicken')] }, items: [...items, item(1, 'spellbook'), item(2, 'nightshade', { amount: 5 })], change: ([ann]) => { ann!.skills.magery = 1_000; } });
    w.do(ANN, { type: 'cast', spell: 'firedart', id: FOE });
    const begun = w.now;
    for (let i = 0; i < 100; i++) if (told(w.run(), ANN, 'spell').length > 0) return w.now - begun;
    return null;
  };
  const usual = time([]);
  expect(usual).toBeGreaterThanOrEqual(SPELLS.firedart.ms);
  expect(time(wearing('bearskin'))).toBe(usual);
});

test('the bonus ends the moment a piece breaks in a fight, and everyone sees it', () => {
  const pieces = wearing('gravewatch');
  const tunic = pieces.findIndex(({ kind }) => kind === 'chaintunic');
  const w = fightWorld({ ...alone('knight'), people: ['Ann', 'Bob'], change: (all) => { all[1]!.x = 120; }, items: pieces.with(tunic, { ...pieces[tunic]!, durability: 2, maximum: 200 }) });
  const messages = [...w.first, ...w.run(12_000)];
  const damage = told(messages, BOB, 'swing').filter(({ target }) => target === ANN).map((swing) => swing.damage);
  expect(damage.slice(0, 3)).toEqual([7, 7, 9]); // the coif and leggings alone keep off 9%
  expect(told(messages, BOB, 'worn')[0]!.worn.map(({ kind }) => kind)).toEqual(['chaincoif', 'chainleggings']);
});

test('the last piece brings the bonus, and taking one off ends it', () => {
  const pieces = wearing('gravewatch');
  const w = fightWorld({ ...alone('knight'), items: pieces.with(0, { ...pieces[0]!, slot: null }) });
  const next = () => {
    for (let i = 0; i < 200; i++) {
      const [blow] = told(w.run(), ANN, 'swing').filter(({ target }) => target === ANN);
      if (blow) return blow.damage;
    }
    return null;
  };
  expect(next()).toBe(9);
  w.sim.move(ANN, 10, 1, { in: 'worn' });
  expect(next()).toBe(7);
  w.sim.move(ANN, 10, 1, { in: 'pack', at: null });
  expect(next()).toBe(9);
});

test('whoever dies in a set leaves it in the corpse, which still shows all of it', () => {
  for (const set of Object.keys(SETS) as SetKind[]) {
    const w = fightWorld({ ...alone('knight'), change: ([ann]) => { ann!.health = 1; }, items: wearing(set) });
    for (let i = 0; i < 400 && w.corpses().length === 0; i++) w.run();
    const [corpse] = w.corpses();
    expect(corpse!.corpse!.worn).toEqual(kindOfSet(set).pieces.map((kind) => ({ kind, material: kindOfSet(set).material })));
    expect([...w.known.values()].filter(({ bag }) => bag === corpse!.id)).toHaveLength(kindOfSet(set).pieces.length);
  }
});
