import { expect, test } from 'vitest';
import { CAST_MS, BITE_MS, FISH, PULL_MS, drawCatch } from '../shared/fishing.ts';
import { testMap } from '../shared/test-map.ts';
import { EDGE, distance } from '../shared/world.ts';
import { FishingSpots, SPOTS, SPOTS_NEAR_TOWN, SPOT_MS, watersOf } from './fishing-spots.ts';
import { loadMap } from './load-map.ts';
import { TICK_MS, type Outgoing } from './simulation.ts';
import { ANN, BOB, fightWorld, item, told } from './test-fights.ts';

const ROD = 1;
/** Water to the right of where everyone stands, with its shore at x = 129. */
const SEA = { x: 130, y: 100, width: 40, height: 60 };
const FIRST_BITE = CAST_MS + BITE_MS[0];

/** Ann and Bob on the shore, Ann with a rod, and one spot with `left` fish three tiles from both. The roll decides everything. */
function world({ skill = 500, left = 10, durability = 150, items = [], map = {}, ...options }: Parameters<typeof fightWorld>[0] & { skill?: number; left?: number; durability?: number } = {}) {
  const luck = { roll: 0 };
  const w = fightWorld({
    map: { water: SEA, spawnAreas: [], ...map }, items: [item(ROD, 'fishingrod', { durability, maximum: 150 }), ...items], random: () => luck.roll, ...options,
    change: (records) => { for (const { skills, attributes } of records) { skills.fishing = skill; attributes.strength = 100; } },
  });
  const spots = w.sim['spots'];
  for (const spot of spots.all) spots.all.delete(spot);
  const spot = { x: 131, y: 128, left, until: Infinity };
  spots.all.add(spot);
  // No others, unless a test lets them.
  Object.assign(spots, { most: 1 });
  w.run();
  luck.roll = 0.5;
  const cast = (who = ANN, rod = ROD, target = { x: 131, y: 128 }) => { luck.roll = 0; w.sim.use(who, rod, target); const messages = w.run(); luck.roll = 0.5; return messages; };
  const pull = (who = ANN) => { w.sim.command(who, { type: 'pull' }); return w.run(); };
  return { ...w, luck, spot, spots, cast, pull };
}
const hauls = (messages: Outgoing[], id = ANN) => told(messages, id, 'haul').map(({ what }) => what);
const rests = (messages: Outgoing[], who = ANN) => told(messages, who, 'rest').filter(({ id }) => id === who).map(({ reason }) => reason);

test('a fish bites after a while, and whoever pulls in time has it', () => {
  const w = world();
  expect(told(w.cast(), BOB, 'work')).toMatchObject([{ id: ANN, tool: { kind: 'fishingrod' }, spot: { x: 131, y: 128 } }]);
  // Nothing says when the fish will come.
  expect(w.run(FIRST_BITE - 2 * TICK_MS).filter(({ message }) => 'id' in message)).toEqual([]);
  const messages = w.run(2 * TICK_MS);
  expect([told(messages, ANN, 'bite'), told(messages, BOB, 'bite')]).toEqual([[{ type: 'bite', id: ANN }], [{ type: 'bite', id: ANN }]]);
  const after = w.pull();
  expect(hauls(after)).toEqual(['perch']);
  expect(told(after, BOB, 'haul')).toEqual([{ type: 'haul', id: ANN }]); // which others are not told
  expect([w.count('perch', ANN), w.spot.left, w.known.get(ROD)!.durability]).toEqual([1, 9, 149]);
  // The line is out again.
  expect(told(w.run(CAST_MS + BITE_MS[1]), ANN, 'bite')).toHaveLength(1);
});

test('pulling too early or too late brings nothing, teaches nothing and wears nothing', () => {
  const w = world();
  w.cast();
  w.run(2_000);
  w.luck.roll = 0;
  const early = w.pull();
  expect(hauls(early)).toEqual(['early']);
  expect(told(w.run(FIRST_BITE - 2 * TICK_MS), ANN, 'bite')).toEqual([]); // it begins anew
  expect(told(w.run(2 * TICK_MS), ANN, 'bite')).toHaveLength(1);
  const late = w.run(PULL_MS + TICK_MS);
  expect(hauls(late)).toEqual(['late']);
  expect(told([...early, ...late], ANN, 'learned')).toEqual([]);
  expect([w.spot.left, w.known.get(ROD)!.durability, w.count('perch')]).toEqual([10, 150, 0]);
});

test('just before the end is still in time', () => {
  const w = world();
  w.cast();
  w.run(FIRST_BITE);
  w.run(PULL_MS - 3 * TICK_MS);
  expect(hauls(w.pull())).toEqual(['perch']);
});

test('a strong fish gets away and leaves the spot as it was, and one pull teaches up to four times', () => {
  const w = world({ skill: 0 });
  w.cast();
  w.run(FIRST_BITE);
  w.luck.roll = 0.3; // above the chance of 0.2, and low enough to learn
  const messages = w.pull();
  expect(hauls(messages)).toEqual(['lost']);
  expect(told(messages, ANN, 'learned').filter(({ what }) => what === 'fishing').map(({ value }) => value)).toEqual([1, 2, 3, 4]);
  expect([w.spot.left, w.known.get(ROD)!.durability]).toEqual([10, 149]);
});

test('an empty spot opens elsewhere, and everyone who fished there stops', () => {
  const w = world({ left: 1, items: [item(2, 'fishingrod', { owner: BOB, durability: 150, maximum: 150 })] });
  w.cast();
  w.cast(BOB, 2);
  w.run(FIRST_BITE);
  const messages = [...w.pull(), ...w.run()];
  expect(hauls(messages)).toEqual(['perch']);
  expect([rests(messages), rests(messages, BOB)]).toEqual([['empty'], ['empty']]);
  const [next, ...others] = w.spots.all;
  expect(others).toEqual([]);
  expect(distance(next!, w.spot)).toBeGreaterThanOrEqual(8);
  expect(told(messages, ANN, 'spots').at(-1)).toEqual({ type: 'spots', spots: distance(next!, { x: 128, y: 128 }) <= 20 ? [{ x: next!.x, y: next!.y }] : [] });
});

test('a spot that nobody empties moves in the end', () => {
  const w = world();
  w.spot.until = w.now + 1_000;
  w.cast();
  const messages = w.run(1_500);
  expect(rests(messages)).toEqual(['empty']);
  expect(w.spots.all.has(w.spot)).toBe(false);
  expect(w.spots.all.size).toBe(1);
  expect([...w.spots.all][0]!.until).toBeGreaterThan(SPOT_MS);
});

test('only what is in view is told, also after coming closer or back', () => {
  const w = world();
  const ann = w.sim['present'].get(ANN)!;
  w.sim['jump'](ann, { x: 100, y: 128 });
  expect(told(w.run(), ANN, 'spots')).toEqual([{ type: 'spots', spots: [] }]);
  expect(told(w.run(1_000), ANN, 'spots')).toEqual([]);
  w.sim['jump'](ann, { x: 111, y: 128 });
  expect(told(w.run(), ANN, 'spots')).toEqual([{ type: 'spots', spots: [{ x: 131, y: 128 }] }]);
  w.sim.disconnect(ANN);
  w.sim.join('Ann');
  expect(told(w.run(), ANN, 'spots')).toEqual([{ type: 'spots', spots: [{ x: 131, y: 128 }] }]);
});

test('whoever comes along later is told where the line is', () => {
  const w = world();
  w.cast();
  w.sim.disconnect(BOB);
  w.run();
  w.sim.join('Bob');
  expect(told(w.run(), BOB, 'enter')).toMatchObject([{ id: ANN, working: true, spot: { x: 131, y: 128 } }]);
});

test('nobody fishes from too far away, through a wall, where nothing ripples or without a rod', () => {
  const far = world();
  far.sim['jump'](far.sim['present'].get(ANN)!, { x: 126, y: 128 });
  expect(rests(far.cast())).toEqual(['far']);
  expect(rests(world({ map: { walls: [[129, 128, EDGE.W]] } }).cast())).toEqual(['far']);
  const w = world();
  expect(rests(w.cast(ANN, ROD, { x: 132, y: 128 }))).toEqual(['nospot']);
  expect(rests(w.cast(BOB), BOB)).toEqual(['tool']);
  w.sim.command(BOB, { type: 'pull' }); // means nothing
  expect(hauls(w.run(), BOB)).toEqual([]);
});

test('a step ends it, a rod breaks in the end, and too heavy a load does too', () => {
  const walks = world();
  walks.cast();
  walks.sim.step(ANN, 4, false, walks.sim['present'].get(ANN)!.epoch);
  expect(rests(walks.run())).toEqual([undefined]);
  expect(told(walks.run(20_000), ANN, 'bite')).toEqual([]);

  const breaks = world({ durability: 1 });
  breaks.cast();
  breaks.run(FIRST_BITE);
  const messages = breaks.pull();
  expect(told(messages, ANN, 'wear')).toEqual([{ type: 'wear', kind: 'fishingrod', broken: true }]);
  expect(rests(messages)).toEqual([undefined]);

  const laden = world({ items: [item(2, 'ore', { amount: 1_000 })] });
  expect(rests(laden.cast())).toEqual(['heavy']);
});

test('what is caught follows the skill and the place', () => {
  const shares = (skill: number, lawless: boolean) => {
    const counts: Record<string, number> = {};
    for (let i = 0; i < 40_000; i++) { const kind = drawCatch(skill, lawless, Math.random); counts[kind] = (counts[kind] ?? 0) + 1 / 40_000; }
    return counts;
  };
  expect(Object.keys(shares(399, true)).filter((kind) => kind in FISH)).toEqual(['perch']);
  expect(Object.keys(shares(1_000, false))).not.toContain('sturgeon');
  const best = shares(1_000, true);
  const fish = 1 - 0.05 - 0.001;
  expect(best.sturgeon! / fish).toBeCloseTo(0.1, 1);
  expect(best.salmon! / fish).toBeCloseTo(0.15, 1);
  expect(best.trout! / fish).toBeCloseTo(0.25, 1);
  expect(best.boot).toBeCloseTo(0.05, 1);
  expect(best.fadedmap ?? 0).toBeLessThan(0.003);
});

test('the sturgeon lives in the Lawless Lands', () => {
  const border = { x: 0, y: 110, width: 256, height: 1 };
  for (const [lawless, kind] of [[true, 'sturgeon'], [false, 'salmon']] as const) {
    const w = world({ skill: 1_000, map: lawless ? { border, spawn: { x: 5, y: 5 } } : {} });
    w.cast();
    w.run(FIRST_BITE);
    w.luck.roll = 0.0999;
    expect(hauls(w.pull())).toEqual([kind]);
  }
});

test('the world has its spots along every shore, and always two near the town', async () => {
  const map = await loadMap();
  const { all, near } = watersOf(map);
  expect(all.length).toBeGreaterThan(3_000);
  const spots = new FishingSpots(map, Math.random);
  const isNear = ({ x, y }: { x: number; y: number }) => near.some((place) => place.x === x && place.y === y);
  for (let now = 0; now < 10 * SPOT_MS; now += SPOT_MS / 4) {
    spots.tick(now);
    const open = [...spots.all];
    expect(open).toHaveLength(SPOTS);
    expect(open.filter(isNear).length).toBeGreaterThanOrEqual(SPOTS_NEAR_TOWN);
    expect(Math.min(...open.flatMap((one, i) => open.slice(i + 1).map((other) => distance(one, other))))).toBeGreaterThanOrEqual(8);
    for (const spot of open.slice(0, 10)) spot.left = 0;
  }
});
