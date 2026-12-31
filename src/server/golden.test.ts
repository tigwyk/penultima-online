import { afterEach, expect, test } from 'vitest';
import { GILDED, GOLDEN_CHANCE, MONSTERS, kindOfMonster, strideOf, type MonsterKind } from '../shared/monsters.ts';
import { kindOf } from '../shared/items.ts';
import { isLawless } from '../shared/lawless.ts';
import type { SpawnArea } from '../shared/world-map.ts';
import { loadMap } from './load-map.ts';
import { gildMore, lootOf } from './monsters.ts';
import { ANN, FOE, fightWorld, item, lair, told } from './test-fights.ts';

const SOUTH = { spawn: { x: 5, y: 5 }, border: { x: 0, y: 100, width: 256, height: 1 } };
const NORTH = { ...SOUTH, border: { x: 0, y: 200, width: 256, height: 1 } };
const SWORD = item(1, 'sword', { slot: 'right' });
afterEach(() => gildMore(GOLDEN_CHANCE));

/** Ann stands at (128, 128). Low rolls hit, for the least damage. */
const world = (area: SpawnArea, options: Parameters<typeof fightWorld>[0] = {}) => {
  gildMore(1);
  return fightWorld({ people: ['Ann'], random: () => 0, map: { ...SOUTH, spawnAreas: [area] }, ...options });
};
const foes = (w: ReturnType<typeof world>) => [...w.sim['monsters'].present.values()];
const heal = (records: { health: number; attributes: { strength: number } }[]) => { records[0]!.attributes.strength = 10_000; records[0]!.health = 5_000; };

test('one in twenty is golden, only of four kinds and only in the Lawless Lands', async () => {
  const map = await loadMap();
  const born: Partial<Record<MonsterKind, { all: number; golden: number }>> = {};
  for (let i = 0; i < 60; i++) {
    for (const { kind, golden, home, place } of foes(fightWorld({ people: [], ground: map }))) {
      if (golden) expect(isLawless(map, home), kind).toBe(true);
      if (!isLawless(map, home)) continue;
      if (place.isGuarded) { // at the altar
        expect(golden).toBe(false);
        continue;
      }
      const count = born[kind] ??= { all: 0, golden: 0 };
      count.all++;
      if (golden) count.golden++;
    }
  }
  const all = Object.values(born).reduce((sum, one) => ({ all: sum.all + one.all, golden: sum.golden + one.golden }));
  expect(all.golden / all.all).toBeGreaterThan(0.035);
  expect(all.golden / all.all).toBeLessThan(0.065);
  for (const [kind, { golden }] of Object.entries(born)) expect(golden > 0, kind).toBe((GILDED as readonly string[]).includes(kind));
}, 60_000);

test('neither the altar nor a treasure raises a golden one, and nothing north of the border is', () => {
  const w = world(lair());
  expect(foes(w).map(({ golden }) => golden)).toEqual([true]);
  const rect = { x: 140, y: 140, width: 5, height: 5 };
  expect(w.sim['monsters'].raise('knight', rect, null)!.golden).toBe(false);
  expect(w.sim['monsters'].guard(['skeleton'], { x: 150, y: 150 }, w.sim['present'].get(ANN)!)[0]!.golden).toBe(false);
  expect(foes(world(lair(), { map: { ...NORTH, spawnAreas: [lair()] } })).map(({ golden }) => golden)).toEqual([false]);
  expect(foes(world(lair(129, 128, 'lich'))).map(({ golden }) => golden)).toEqual([false]);
});

test('they are stronger than their kind in everything but speed', () => {
  for (const kind of GILDED) {
    const [usual, golden] = [kindOfMonster(kind), kindOfMonster(kind, true)];
    for (const what of ['health', 'skill', 'least', 'most'] as const) expect(golden[what], `${kind}: ${what}`).toBeGreaterThan(usual[what]);
    expect(golden.skill).toBeLessThanOrEqual(1_000);
    expect([golden.strideMs, golden.dexterity, golden.undead]).toEqual([usual.strideMs, usual.dexterity, usual.undead]);
    expect(golden.name).toBe(MONSTERS[kind].name.replace('a ', 'a golden '));
  }
  expect(strideOf('bear', true)).toBe(500);
});

test('everyone is told that it is golden: in sight, by its tracks, in a fight and by its corpse', () => {
  const w = world(lair(129, 128, 'bear'), { items: [SWORD], change: (all) => { heal(all); all[0]!.skills.tracking = 1_000; } });
  expect(told(w.first, ANN, 'enter')).toMatchObject([{ id: FOE, name: 'a golden bear', monster: 'bear', golden: true }]);
  w.do(ANN, { type: 'track' });
  expect(told(w.run(), ANN, 'tracks')[0]!.near).toMatchObject([{ name: 'a golden bear', monster: 'bear' }]);
  w.do(ANN, { type: 'attack', id: FOE });
  expect(told(w.run(5_000), ANN, 'health').find(({ id }) => id === FOE)!.maximum).toBe(330);
  foes(w)[0]!.health = 1;
  const messages = w.run(5_000);
  expect(told(messages, ANN, 'found')).toMatchObject([{ on: 'bear', golden: true }]);
  expect(w.corpses()[0]!.corpse).toMatchObject({ of: 'bear', name: 'a golden bear', golden: true });
  expect(w.count('hide')).toBe(18);
});

test('tracks show a golden one and an ordinary one of the same kind', () => {
  const w = world(lair(150, 128, 'bear', 2), { change: (all) => { all[0]!.skills.tracking = 1_000; } });
  foes(w)[1]!.golden = false;
  w.do(ANN, { type: 'track' });
  expect(told(w.run(), ANN, 'tracks')[0]!.near.map(({ name }) => name).sort()).toEqual(['a bear', 'a golden bear']);
});

test('they hit harder', () => {
  const blow = (golden: boolean) => {
    const w = world(lair(129, 128, 'bear'), { change: heal });
    foes(w)[0]!.golden = golden;
    return told(w.run(5_000), ANN, 'swing').find(({ target }) => target === ANN)!.damage!;
  };
  expect(blow(true)).toBeGreaterThan(blow(false));
});

test('they get back a point of health each second, and others none', () => {
  for (const golden of [true, false]) {
    const w = world(lair(), { change: heal });
    const [foe] = foes(w);
    foe!.golden = golden;
    foe!.damage.set(w.sim['present'].get(ANN)!, 1);
    foe!.health = 20;
    w.run(5_000);
    expect(foe!.health).toBe(golden ? 25 : 20);
  }
});

test('they notice someone eight tiles away, and others only five', () => {
  for (const [x, golden, hunts] of [[136, true, true], [138, true, false], [136, false, false], [133, false, true]] as const) {
    const w = world(lair(x), { change: heal });
    Object.assign(foes(w)[0]!, { golden, target: null });
    // It may have taken a step for no reason.
    foes(w)[0]!.wanderAt = Infinity;
    w.run(600);
    expect(foes(w)[0]!.target !== null, `${x} ${golden}`).toBe(hunts);
  }
});

test('they leave three times as much, a better map, and a magic item one time in four', () => {
  const mean = (kind: MonsterKind, golden: boolean, of: string) => {
    let sum = 0;
    for (let i = 0; i < 20_000; i++) for (const one of lootOf(kind, Math.random, golden)) if (of === 'magic' ? one.properties : one.kind === of && !one.properties) sum += one.amount;
    return sum / 20_000;
  };
  for (const [kind, of] of [['skeleton', 'gold'], ['skeleton', 'arrow'], ['knight', 'gold'], ['knight', 'ingot'], ['wolf', 'hide'], ['bear', 'hide']] as const) {
    expect(mean(kind, true, of) / mean(kind, false, of), `${kind}: ${of}`).toBeCloseTo(3, 0);
  }
  expect(mean('knight', true, 'sword')).toBeCloseTo(mean('knight', false, 'sword'), 1);
  expect(mean('skeleton', true, 'fadedmap')).toBe(0);
  expect(mean('skeleton', true, 'ancientmap')).toBeGreaterThan(0.005);
  for (const kind of GILDED) expect(mean(kind, true, 'magic'), kind).toBeCloseTo(0.25, 1);
  for (let i = 0; i < 2_000; i++) {
    const found = lootOf('bear', Math.random, true).find(({ properties }) => properties);
    if (!found) continue;
    expect(kindOf(found).slot).toBeDefined();
    for (const [property, step] of Object.entries(found.properties!)) expect(step, property).toBeGreaterThanOrEqual(['undead', 'animals'].includes(property) ? 1 : 2);
  }
});
