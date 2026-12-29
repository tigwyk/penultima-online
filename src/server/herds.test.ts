import { expect, test } from 'vitest';
import type { Herd } from '../shared/protocol.ts';
import { contains, type SpawnArea } from '../shared/world-map.ts';
import { distance } from '../shared/world.ts';
import { HUNGRY_LEASH, REFILL_MS, beyond, refillOf } from './monsters.ts';
import { HERD, HERD_REGROW_MS, Resources, SPARED, stateOf } from './resources.ts';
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
    /** The clock, so much later. */
    tock: (ms: number) => now += ms,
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

const DEN = { x: 157, y: 56, width: 28, height: 28 };
const GROUND = { ...DEN, height: 55 };
const WOLVES: SpawnArea = { monster: 'wolf', limit: 8, ...DEN, hunting: { ground: GROUND, deer: NORTH } };
const OTHERS: SpawnArea = { monster: 'wolf', limit: 4, x: 10, y: 10, width: 10, height: 10 };

/** Ann somewhere, with the wolves that live off the northern herd and others that do not. */
function wolfWoods(at = { x: 128, y: 128 }) {
  let seed = 1;
  const random = () => (seed = seed * 16_807 % 2_147_483_647) / 2_147_483_647;
  const w = woods({ random, change: ([ann]) => { Object.assign(ann!, at); }, map: { spawnAreas: [NORTH, SOUTH, WOLVES, OTHERS] } });
  const { sim } = w;
  const wolves = (area = WOLVES) => [...sim['monsters'].present.values()].filter(({ place }) => place.area === area);
  const set = (herd: number) => {
    if (w.herd() === HERD) sim['resources'].cull(NORTH, sim['time']);
    sim['resources']['used'].get(`${NORTH.x} ${NORTH.y} deer`)!.full = sim['time'] + (1 - herd / HERD) * HERD_REGROW_MS;
  };
  const roam = () => wolves().some(({ tile }) => !contains(DEN, tile));
  const go = (x: number, y: number) => { // as if walking there, without the time that takes
    const ann = sim['present'].get(ANN)!;
    sim['grid'].remove(ann);
    ann.tile = { x, y, z: 0 };
    sim['grid'].add(ann);
    sim['updateKnown'](ann);
  };
  const news = (ms = 200) => {
    const heard: string[] = [];
    for (let left = ms; left > 0; left -= 200) heard.push(...told(sim.tick(w.tock(200)), ANN, 'wolves').map(({ are }) => are));
    return heard;
  };
  return { ...w, wolves, set, roam, go, news, ann: sim['present'].get(ANN)! };
}

test('wolves turn hungry below a third of the herd and calm above half, and not in between', () => {
  const herds = new Resources([], () => 0);
  const at = (herd: number) => { // the time at which an emptied herd has grown so far
    return herd / HERD * HERD_REGROW_MS;
  };
  for (let i = 0; i < HERD; i++) herds.cull(NORTH, 0);
  expect([0, 13, 14, 19.9, 20.1, 14].map((herd) => herds.isHungry(NORTH, at(herd)))).toEqual([true, true, true, true, false, false]);
  expect(herds.isHungry(NORTH, at(13))).toBe(true);
  expect(herds.isHungry(SOUTH, 0)).toBe(false);
  // Saved in between, it stays what it was.
  herds.isHungry(NORTH, at(16));
  const again = new Resources(herds.takeChanges(), () => 0);
  expect(again.isHungry(NORTH, at(16))).toBe(true);
  expect(again.takeChanges()).toEqual([]);
  again.isHungry(NORTH, at(21));
  expect(new Resources(again.takeChanges(), () => 0).isHungry(NORTH, at(16))).toBe(false);
});

test('hungry wolves roam the hunting ground and calm ones go back, no more of them than before', () => {
  const w = wolfWoods();
  w.pass(1_000);
  expect(w.wolves()).toHaveLength(8);
  expect(w.roam()).toBe(false);
  w.set(HERD / 3 - 0.1);
  w.pass(1_000);
  expect(w.roam()).toBe(true);
  expect(w.wolves()).toHaveLength(8);
  expect(w.wolves().every(({ tile }) => contains(GROUND, tile))).toBe(true);
  expect(w.wolves(OTHERS).every(({ tile }) => contains(OTHERS, tile))).toBe(true);
  w.set(HERD / 2 - 0.5);
  w.pass(1_000);
  expect(w.roam()).toBe(true);
  w.set(HERD / 2 + 0.1);
  w.pass(1_000);
  expect(w.roam()).toBe(false);
});

test('each hungry wolf killed spares deer, up to a full herd, and no other wolf does', () => {
  const w = wolfWoods();
  w.pass(1_000);
  w.set(30);
  w.kill(WOLVES);
  expect(w.herd()).toBeCloseTo(30);
  w.set(10);
  w.pass(1_000);
  const before = w.herd();
  w.kill(OTHERS);
  expect(w.herd()).toBeCloseTo(before);
  w.kill(WOLVES);
  expect(w.herd()).toBeCloseTo(before + SPARED);
  for (let i = 0; i < 6; i++) w.kill(WOLVES);
  expect(w.herd()).toBeLessThanOrEqual(HERD / 2 + SPARED); // the last ones were calm again
  const full = new Resources([{ x: 0, y: 0, source: 'deer', full: 1 }], () => 0);
  full.spare({ x: 0, y: 0 }, 0);
  expect(full.herd({ x: 0, y: 0 }, 0)).toBe(HERD);
});

test('no wolf is moved while someone sees it, and none goes further than 5 tiles beyond the hunting ground', () => {
  const w = wolfWoods({ x: 170, y: 80 });
  let seen = 0;
  const watch = (seconds: number) => {
    for (let i = 0; i < seconds * 5; i++) {
      w.ann.health = 100; // whatever they do
      const before = new Map(w.wolves().filter(({ known }) => known.size > 0).map((wolf) => [wolf, { ...wolf.tile }]));
      seen += before.size;
      w.sim.tick(w.tock(200));
      for (const [wolf, tile] of before) expect(distance(wolf.tile, tile)).toBeLessThanOrEqual(1);
      if (w.sim['resources'].isHungry(NORTH, w.sim['time'])) {
        for (const wolf of w.wolves()) if (wolf.range !== wolf.place.usual) expect(beyond(GROUND, wolf.tile)).toBeLessThanOrEqual(HUNGRY_LEASH);
      }
    }
  };
  w.set(5);
  watch(60);
  w.go(175, 114); // out of the ground, with them behind
  watch(60);
  w.go(180, 119);
  watch(60);
  w.set(25);
  watch(60);
  expect(seen).toBeGreaterThan(500);
  w.go(20, 250);
  w.pass(2_000);
  expect(w.roam()).toBe(false);
});

test('a hungry wolf notices someone 8 tiles away, and a calm one does not', () => {
  const lone = { ...WOLVES, limit: 1, x: 160, y: 60, width: 1, height: 1, hunting: { ground: { x: 160, y: 60, width: 1, height: 2 }, deer: NORTH } };
  const hunted = (herd: number) => {
    const w = woods({
      change: ([ann]) => { Object.assign(ann!, { x: 168, y: 60 }); }, map: { spawnAreas: [NORTH, lone] },
      resources: [{ x: NORTH.x, y: NORTH.y, source: 'deer', full: (1 - herd / HERD) * HERD_REGROW_MS }],
    });
    w.pass(2_000);
    return [...w.sim['monsters'].present.values()].some(({ kind, target }) => kind === 'wolf' && target !== null);
  };
  expect(hunted(5)).toBe(true);
  expect(hunted(HERD)).toBe(false);
});

test('players are told when the wolves turn, and warned on entering their ground, at most once in 10 minutes', () => {
  const w = wolfWoods({ x: 145, y: 105 }); // among the deer, outside the ground
  w.ann.health = 100;
  expect(w.news(1_000)).toEqual([]);
  w.set(5);
  expect(w.news(1_000)).toEqual(['hungry']);
  w.go(158, 105);
  expect(w.news(1_000)).toEqual([]); // just told
  w.go(145, 105);
  w.set(5);
  w.pass(10 * MINUTE);
  expect(w.news()).toEqual([]);
  w.go(158, 108);
  expect(w.news(1_000)).toEqual(['near']);
  w.go(145, 105);
  w.news();
  w.go(158, 108);
  expect(w.news(1_000)).toEqual([]);
  w.set(25);
  expect(w.news(1_000)).toEqual(['calm']);

  const far = wolfWoods();
  far.set(5);
  expect(far.news(1_000)).toEqual([]);
});

test('the forester tells which wolves are hungry', () => {
  const w = wolfWoods();
  const ask = () => {
    w.do(ANN, { type: 'forester' });
    return told(w.sim.tick(w.tock(200)), ANN, 'woods')[0]!.woods.map(({ herd, hungry }) => [herd, hungry]);
  };
  expect(ask()).toEqual([['plenty', false], ['plenty', false]]);
  w.set(5);
  expect(ask()).toEqual([['gone', true], ['plenty', false]]);
  w.set(18);
  expect(ask()).toEqual([['scarce', true], ['plenty', false]]);
  w.set(22);
  expect(ask()).toEqual([['scarce', false], ['plenty', false]]);
  w.sim['resources']['used'].set(`${SOUTH.x} ${SOUTH.y} deer`, { x: SOUTH.x, y: SOUTH.y, source: 'deer', full: w.sim['time'] + HERD_REGROW_MS });
  expect(ask()[1]).toEqual(['gone', false]);
});
