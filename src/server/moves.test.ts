import { expect, test } from 'vitest';
import type { ItemKind } from '../shared/items.ts';
import type { MonsterKind } from '../shared/monsters.ts';
import { MOVES, MOVE_MANA, MOVE_REST_MS, REND } from '../shared/moves.ts';
import { ANN, BOB, FOE, fightWorld, item, lair, told } from './test-fights.ts';

const WEAPON = 50, OTHER = 51;
/** Hits always, or with a `luck` near 1 never, for the least or most damage. */
const world = (weapon: ItemKind, { luck = { value: 0 }, monster = 'bear', skill = 700, mana = 60, away = 129 }: { luck?: { value: number }; monster?: MonsterKind; skill?: number; mana?: number; away?: number } = {}) => {
  const w = fightWorld({
    items: [item(WEAPON, weapon, { slot: 'right', durability: 100, maximum: 100 }), item(OTHER, 'waraxe', { durability: 100, maximum: 100 }), item(52, 'arrow', { amount: 50 })],
    random: () => luck.value, map: { spawnAreas: [lair(away, 128, monster)] },
    change: ([ann]) => {
      Object.assign(ann!.attributes, { intelligence: 60 });
      Object.assign(ann!.skills, { swordsmanship: skill, fencing: skill, macefighting: skill, archery: skill });
      ann!.mana = mana;
    },
  });
  foe(w).swingAt = Infinity;
  return w;
};
type World = ReturnType<typeof fightWorld>;
const foe = (w: World) => w.sim['monsters'].get(FOE)!;
const ann = (w: World) => w.sim['present'].get(ANN)!;
const ready = (w: World, on = true) => { w.do(ANN, { type: 'ready', on }); return w.run(); };
const refusals = (messages: ReturnType<World['run']>) => told(messages, ANN, 'refused').map(({ reason }) => reason);
/** Runs until Ann has struck once more, and returns everything until then. */
const strike = (w: World) => {
  w.do(ANN, { type: 'attack', id: FOE });
  const all: ReturnType<World['run']> = [];
  while (told(all, ANN, 'swing').length === 0) all.push(...w.run());
  return all;
};
/** What a blow does with and without its move. */
const damages = (weapon: ItemKind, options = {}) => [false, true].map((on) => {
  const w = world(weapon, options);
  if (on) ready(w);
  return told(strike(w), ANN, 'swing')[0]!.damage;
}) as [number, number];

test('a readied move works with the next hit, costs mana, and everyone sees it', () => {
  const w = world('warhammer');
  expect(told(ready(w), ANN, 'ready')).toEqual([{ type: 'ready', on: true, rest: 0 }]);
  expect(ann(w).mana).toBe(60);
  const messages = strike(w);
  expect(told(messages, BOB, 'swing')).toMatchObject([{ move: 'crushingblow' }]);
  expect(told(messages, ANN, 'ready')).toEqual([{ type: 'ready', on: false, rest: MOVE_REST_MS }]);
  expect(told(messages, ANN, 'mana')[0]).toMatchObject({ mana: 60 - MOVE_MANA });
  expect(told(strike(w), ANN, 'swing')[0]).not.toHaveProperty('move');
});

test('crushing, striking twice and aiming add to the damage', () => {
  const [plain, crushing] = damages('warhammer');
  expect(crushing).toBe(Math.round(plain * 1.75));
  const [one, two] = damages('dagger');
  expect(two).toBe(one + Math.round(one * 0.75));
  const [shot, aimed] = damages('bow', { away: 132 });
  expect(aimed).toBe(Math.round(shot * 1.25));
});

test('a miss costs nothing and leaves the move ready, but an aimed shot never misses', () => {
  const luck = { value: 0.99 };
  const w = world('sword', { luck });
  ready(w);
  expect(told(strike(w), ANN, 'swing')).toMatchObject([{ damage: 0 }]);
  expect([ann(w).mana, ann(w).readied]).toEqual([60, WEAPON]);
  luck.value = 0;
  expect(told(strike(w), ANN, 'swing')).toMatchObject([{ move: 'rend' }]);
  const archer = world('bow', { luck: { value: 0.99 }, away: 132 });
  ready(archer);
  expect(told(strike(archer), ANN, 'swing')[0]!.damage).toBeGreaterThan(0);
});

test('a rend takes three quarters of the damage again in four parts', () => {
  const w = world('waraxe');
  ready(w);
  const [{ damage }] = [told(strike(w), ANN, 'swing')[0]!];
  w.sim.stop(ANN);
  const torn = told(w.run(REND.times * REND.everyMs + 1_000), BOB, 'torn');
  expect(torn).toHaveLength(REND.times);
  expect(torn.reduce((sum, one) => sum + one.damage, 0)).toBe(Math.round(damage * 0.75));
  expect(foe(w).health).toBe(110 - damage - Math.round(damage * 0.75));
});

test('a monster that dies of a rend leaves its corpse to whoever did it, and one that goes home is whole', () => {
  const w = world('sword');
  ready(w);
  strike(w);
  w.sim.stop(ANN);
  foe(w).health = 1;
  w.run(REND.everyMs + 200);
  expect(foe(w)).toBeUndefined();
  expect(w.corpses()).toMatchObject([{ corpse: { owner: ANN } }]);
  w.run(REND.everyMs * REND.times);
  expect(w.sim['tears']).toEqual([]);

  const home = world('sword');
  ready(home);
  strike(home);
  home.sim.stop(ANN);
  home.sim['monsters']['goHome'](foe(home));
  expect(told(home.run(9_000), ANN, 'torn')).toEqual([]);
});

test('a stunned monster neither strikes nor moves for 3 seconds, unless it goes home', () => {
  const w = world('spear');
  ready(w);
  strike(w);
  foe(w).swingAt = foe(w).stunnedUntil; // it waited forever until now
  w.sim.stop(ANN);
  for (let i = 0; i < 2; i++) w.sim.step(ANN, 6, false, ann(w).epoch);
  const quiet = w.run(MOVES.stunningblow.stunMs - 200);
  expect(told(quiet, ANN, 'step').filter(({ id }) => id === FOE)).toEqual([]);
  expect(told(quiet, ANN, 'swing')).toEqual([]);
  const after = w.run(3_000);
  expect(after.some(({ message }) => (message.type === 'step' || message.type === 'swing') && message.id === FOE)).toBe(true);

  const home = world('spear');
  ready(home);
  strike(home);
  home.sim['monsters']['goHome'](foe(home));
  expect(foe(home).busyUntil).toBeLessThanOrEqual(home.now);
});

test('nothing stuns the lich, and trying costs nothing', () => {
  const w = world('staff', { monster: 'lich' });
  ready(w);
  const messages = strike(w);
  expect(refusals(messages)).toEqual(['steadfast']);
  expect(told(messages, ANN, 'swing')[0]).not.toHaveProperty('move');
  expect([ann(w).mana, ann(w).readied, foe(w).stunnedUntil]).toEqual([60, null, 0]);
});

test('a move takes a weapon, 60 points, mana and a pause since the last', () => {
  expect(refusals(ready(world('pickaxe')))).toEqual(['moveless']);
  expect(refusals(ready(world('sword', { skill: 599 })))).toEqual(['untrained']);
  expect(refusals(ready(world('sword', { mana: MOVE_MANA - 1 })))).toEqual(['mana']);
  const w = world('sword');
  ready(w);
  strike(w);
  w.sim.stop(ANN);
  expect(told(ready(w), ANN, 'refused')).toEqual([{ type: 'refused', reason: 'resting', seconds: 10 }]);
  w.run(MOVE_REST_MS);
  expect(told(ready(w), ANN, 'ready')).toMatchObject([{ on: true }]);
});

test('someone whose mana is gone by then strikes an ordinary blow and is told', () => {
  const w = world('sword');
  ready(w);
  ann(w).mana = 3;
  const messages = strike(w);
  expect(told(messages, ANN, 'swing')[0]).not.toHaveProperty('move');
  expect(refusals(messages)).toEqual(['mana']);
  expect(ann(w).readied).toBeNull();
});

test('taking it back, another weapon, death and leaving end readiness', () => {
  const off = [{ type: 'ready', on: false, rest: 0 }];
  const back = world('sword');
  ready(back);
  expect(told(ready(back, false), ANN, 'ready')).toEqual(off);
  expect(told(ready(back, false), ANN, 'ready')).toEqual([]);
  const swapped = world('sword');
  ready(swapped);
  swapped.sim.move(ANN, WEAPON, 1, { in: 'pack', at: null });
  expect(told(swapped.run(), ANN, 'ready')).toEqual(off);
  const dead = world('sword');
  ready(dead);
  dead.sim['die'](ann(dead));
  expect(told(dead.run(), ANN, 'ready')).toEqual(off);
  const left = world('sword');
  ready(left);
  left.sim.disconnect(ANN);
  expect(ann(left).readied).toBeNull();
});

test('someone who comes back learns how long the pause still lasts', () => {
  const w = world('sword');
  ready(w);
  strike(w);
  w.sim.disconnect(ANN);
  w.sim.join('Ann');
  const [message] = told(w.run(), ANN, 'ready');
  expect(message).toMatchObject({ on: false });
  expect(message!.rest).toBeGreaterThan(9_000);
});

test('a poisoned dagger uses one dose for a double strike', () => {
  const w = world('dagger');
  w.sim['items'].setDoses(w.sim['items'].get(WEAPON)!, 3);
  ready(w);
  strike(w);
  expect(w.known.get(WEAPON)!.doses).toBe(2);
});

test('two fighters can rend the same monster, and the tears of someone who left are gone', () => {
  const w = world('sword');
  const tear = { monster: foe(w), damage: 8, left: 4 };
  foe(w).damage.set(ann(w), 1);
  const bob = w.sim['present'].get(BOB)!;
  w.sim['tears'].push({ ...tear, by: ann(w), due: w.now + 100 }, { ...tear, by: bob, due: w.now + 100 });
  expect(told(w.run(200), BOB, 'torn')).toHaveLength(2);
  w.sim['vanish'](bob);
  expect(w.sim['tears'].map(({ by }) => by)).toEqual([ann(w)]);
});
