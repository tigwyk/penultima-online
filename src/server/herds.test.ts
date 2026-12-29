import { expect, test } from 'vitest';
import type { Herd } from '../shared/protocol.ts';
import type { SpawnArea } from '../shared/world-map.ts';
import { REFILL_MS, refillOf } from './monsters.ts';
import { HERD, HERD_REGROW_MS, Resources, stateOf } from './resources.ts';
import { ANN, fightWorld, item, lair, told } from './test-fights.ts';

const MINUTE = 60_000;
const NORTH: SpawnArea = { monster: 'deer', limit: 8, x: 140, y: 100, width: 10, height: 10 };
const SOUTH: SpawnArea = { ...NORTH, x: 160, y: 150, width: 11 };
const FORESTER = { x: 130, y: 128 };

/** Ann at (128, 128), and a way to kill the deer of an area without hunting for them. */
function woods(options: Parameters<typeof fightWorld>[0] = {}) {
  const w = fightWorld({ people: ['Ann'], random: () => 0.5, ...options, map: { spawnAreas: [NORTH, SOUTH], forester: FORESTER, ...options.map } });
  const { sim } = w;
  let now = w.now;
  const deer = (area = NORTH) => [...sim['monsters'].present.values()].filter(({ place }) => place.area === area);
  return {
    ...w, deer,
    /** Lets time pass a second at a time. */
    pass: (ms: number) => { for (const end = now + ms; now < end;) sim.tick(now += 1_000); },
    kill: (area = NORTH) => sim['wound'](deer(area)[0]!, sim['present'].get(ANN)!, 1_000),
    herd: (area = NORTH) => sim['resources'].herd(area, sim['time']),
    ask: (): Herd[] | null => {
      w.do(ANN, { type: 'forester' });
      const messages = sim.tick(now += 1_000);
      return told(messages, ANN, 'woods')[0]?.woods.map(({ herd }) => herd) ?? null;
    },
    get now() { return now; },
  };
}

test('a herd loses one with every deer, never goes below 0, and grows from empty to full in an hour', () => {
  const herds = new Resources([], () => 0);
  expect(herds.herd(NORTH, 0)).toBe(HERD);
  herds.cull(NORTH, 0);
  expect(herds.herd(NORTH, 0)).toBeCloseTo(HERD - 1);
  expect(herds.herd(SOUTH, 0)).toBe(HERD);
  for (let i = 0; i < 100; i++) herds.cull(NORTH, 0);
  expect(herds.herd(NORTH, 0)).toBe(0);
  expect(herds.herd(NORTH, HERD_REGROW_MS / 2)).toBeCloseTo(HERD / 2);
  expect(herds.herd(NORTH, 5 * HERD_REGROW_MS)).toBe(HERD);
});

test('a dead deer is replaced after 3 minutes, and after up to 9 when its herd is below half', () => {
  expect([HERD, HERD / 2, HERD / 4, 0].map((herd) => refillOf(herd) / MINUTE)).toEqual([3, 3, 6, 9]);
  const w = woods();
  w.kill();
  expect(w.deer()).toHaveLength(7);
  w.pass(REFILL_MS - 5_000);
  expect(w.deer()).toHaveLength(7);
  w.pass(10_000);
  expect(w.deer()).toHaveLength(8);
});

test('one that died later but comes sooner does not wait for the others', () => {
  const empty = { x: NORTH.x, y: NORTH.y, source: 'deer' as const, full: HERD_REGROW_MS, holds: null };
  const w = woods({ map: { spawnAreas: [NORTH] } });
  const { resources, monsters } = { resources: w.sim['resources'], monsters: w.sim['monsters'] };
  resources['used'].set(`${NORTH.x} ${NORTH.y} deer`, { ...empty });
  w.kill(); // comes after nearly 9 minutes
  monsters.remove(w.deer()[0]!, REFILL_MS);
  expect(w.deer()).toHaveLength(6);
  w.pass(REFILL_MS + 2_000);
  expect(w.deer()).toHaveLength(7);
});

test('four hours of hunting 145 deer an hour never stop them from coming, and an hour of rest makes up for it', () => {
  const w = woods();
  const killed = [0, 0, 0, 0];
  let least = HERD;
  for (let hour = 0; hour < 4; hour++) {
    for (const end = w.now + HERD_REGROW_MS; w.now < end;) {
      if (w.deer().length > 0) {
        w.kill();
        killed[hour]!++;
      }
      least = Math.min(least, w.herd());
      w.pass(HERD_REGROW_MS / 145);
    }
  }
  expect(killed[0]).toBeGreaterThan(70);
  for (const later of killed.slice(1)) expect(later).toBeGreaterThan(45);
  for (const later of killed.slice(1)) expect(later).toBeLessThan(65);
  expect(least).toBeGreaterThanOrEqual(0);
  expect(stateOf(w.herd())).toBe('gone');
  expect(w.herd(SOUTH)).toBe(HERD);
  expect(w.deer(SOUTH)).toHaveLength(8);
  w.pass(HERD_REGROW_MS);
  expect(w.herd()).toBe(HERD);
  expect(w.deer()).toHaveLength(8);
});

test('an occasional hunter does not wear a herd out', () => {
  const w = woods();
  for (let i = 0; i < 120; i++) {
    if (w.deer().length > 0) w.kill();
    w.pass(HERD_REGROW_MS / 40);
  }
  expect(w.herd()).toBeGreaterThan(HERD * 2 / 3);
});

test('only deer have a herd', () => {
  const boars: SpawnArea = { ...NORTH, monster: 'boar' };
  const w = woods({ map: { spawnAreas: [boars] } });
  for (let i = 0; i < 8; i++) w.kill(boars);
  expect(w.sim.takeChanges().resources).toEqual([]);
  w.pass(REFILL_MS + 2_000);
  expect(w.deer(boars)).toHaveLength(8);
});

test('the forester tells how each wood is, also to a ghost, but not from afar', () => {
  const w = woods();
  expect(w.ask()).toEqual(['plenty', 'plenty']);
  w.sim['resources']['used'].set(`${NORTH.x} ${NORTH.y} deer`, { x: NORTH.x, y: NORTH.y, source: 'deer', full: w.now + HERD_REGROW_MS / 2, holds: null });
  expect(w.ask()).toEqual(['scarce', 'plenty']);
  w.sim['resources']['used'].get(`${NORTH.x} ${NORTH.y} deer`)!.full = w.now + HERD_REGROW_MS;
  expect(w.ask()).toEqual(['gone', 'plenty']);

  const dead = woods({ change: ([ann]) => { ann!.health = 0; } });
  expect(dead.ask()).toEqual(['plenty', 'plenty']);

  const far = woods({ map: { forester: { x: 132, y: 128 } } });
  far.do(ANN, { type: 'forester' });
  const messages = far.run();
  expect(told(messages, ANN, 'woods')).toEqual([]);
  expect(told(messages, ANN, 'refused')).toMatchObject([{ reason: 'far' }]);
  expect(woods({ map: { forester: null } }).ask()).toBeNull();
});

test('it names the middle of each wood', () => {
  const w = woods();
  w.do(ANN, { type: 'forester' });
  expect(told(w.run(), ANN, 'woods')[0]!.woods.map(({ x, y }) => [x, y])).toEqual([[145, 105], [165, 155]]);
});

test('a herd is saved as it is, and goes on from there', () => {
  const w = woods({ time: 1_000_000 });
  w.sim.takeChanges();
  for (let i = 0; i < 5; i++) w.kill();
  const { resources, time } = w.sim.takeChanges();
  expect(resources).toMatchObject([{ x: NORTH.x, y: NORTH.y, source: 'deer', holds: null }]);
  expect(w.sim.takeChanges().resources).toEqual([]);
  expect(new Resources(resources, () => 0).herd(NORTH, time)).toBeCloseTo(w.herd());
  expect(w.herd()).toBeCloseTo(HERD - 5);
});

test('a deer struck down in a real fight counts too', () => {
  const w = fightWorld({
    people: ['Ann'], random: () => 0, items: [item(1, 'sword', { slot: 'right', durability: 150, maximum: 150 })],
    change: ([ann]) => { ann!.skills.swordsmanship = 1_000; ann!.attributes.strength = 100; },
    map: { spawnAreas: [lair(129, 128, 'deer')] },
  });
  const [deer] = told(w.first, ANN, 'enter').filter(({ monster }) => monster === 'deer');
  const { sim } = w;
  sim['monsters'].present.get(deer!.id)!.health = 1;
  w.do(ANN, { type: 'attack', id: deer!.id });
  for (let i = 0; i < 400 && sim['monsters'].present.has(deer!.id); i++) w.run();
  expect(sim['monsters'].present.has(deer!.id)).toBe(false);
  expect(sim['resources'].herd({ x: 129, y: 128 }, sim['time'])).toBeLessThan(HERD);
});
