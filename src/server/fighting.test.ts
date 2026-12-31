import { expect, test } from 'vitest';
import { FISTS, WEAPONS, blockChance, swingMs } from '../shared/combat.ts';
import type { ItemKind } from '../shared/items.ts';
import type { Hindrance } from '../shared/protocol.ts';
import { maxHealth } from '../shared/skills.ts';
import { EDGE } from '../shared/world.ts';
import { TICK_MS } from './simulation.ts';
import { ANN, BOB, FOE, fightWorld, item, lair, told } from './test-fights.ts';

const SWORD = item(1, 'sword', { slot: 'right' });
const BOW = item(2, 'bow', { slot: 'right' });
const ARROWS = item(3, 'arrow', { amount: 20 });
const SWING = swingMs(WEAPONS.sword!, 10); // the dexterity of everyone here
/** Hits always, for the least damage. Learns every time. */
const always = () => 0;
/** Never hits. */
const never = () => 0.999;

test('a fight goes on by itself, at the pace of the swing timer, until the monster is dead', () => {
  const w = fightWorld({ items: [SWORD], random: always });
  w.do(ANN, { type: 'attack', id: FOE });
  const messages = w.run(60_000);
  const swings = told(messages, ANN, 'swing').filter(({ id }) => id === ANN);
  // 5, raised by 50 strength and rising tactics to 6 (x 1.25) and later: the monster has 50.
  expect(swings.map(({ damage }) => damage).reduce((a, b) => a + b)).toBe(50);
  expect(swings.slice(0, 3).map(({ damage }) => damage)).toEqual([6, 6, 6]);
  expect(told(messages, ANN, 'leave')).toEqual([{ type: 'leave', id: FOE, died: true }]);
  expect(told(messages, BOB, 'leave')).toEqual([{ type: 'leave', id: FOE, died: true }]);
  expect(told(messages, ANN, 'target').map(({ id }) => id)).toEqual([FOE, null]);
  expect(told(messages, BOB, 'swing')).toEqual(told(messages, ANN, 'swing'));
  expect(told(messages, ANN, 'health').filter(({ id }) => id === FOE).map(({ health }) => health))
    .toEqual([50, 44, 38, 32, 26, 20, 14, 8, 2, 0]);
  expect(told(messages, BOB, 'health').filter(({ id }) => id === FOE)).toEqual([]); // not Bob's fight
  expect(w.known.get(1)).toMatchObject({ durability: 150 - swings.length });
  expect(w.saved.get(ANN)!.skills).toMatchObject({ swordsmanship: 9, tactics: 9 });
});

test('nothing makes a swing come earlier', () => {
  const w = fightWorld({ items: [SWORD, { ...BOW, slot: null }], random: never, map: { spawnAreas: [lair(129, 128, 'skeleton', 2)] } });
  const at: number[] = [];
  for (let i = 0; i < 300; i++) {
    w.do(ANN, { type: 'attack', id: i % 2 ? FOE : FOE - 1 });
    if (i % 10 === 3) w.sim.stop(ANN);
    if (i % 10 === 5) w.sim.move(ANN, 1, 1, { in: 'pack', at: null });
    if (i % 10 === 7) w.sim.move(ANN, 1, 1, { in: 'worn' });
    at.push(...told(w.run(), ANN, 'swing').filter(({ id }) => id === ANN).map(() => w.now));
  }
  expect(at.length).toBeGreaterThan(8);
  for (const [i, time] of at.entries()) if (i > 0) expect(time - at[i - 1]!).toBeGreaterThanOrEqual(SWING - TICK_MS / 2);
});

test('whatever is taken up in a fight, no blow comes earlier than either weapon allows, but for rounding to ticks', () => {
  let seed = 7;
  const pick = (n: number) => Math.floor((seed = (seed * 48271) % 2147483647) / 2147483647 * n);
  const kinds = ['dagger', 'mace', 'warhammer', 'spear', 'sword'] as const;
  const w = fightWorld({ items: [...kinds.map((kind, i) => item(i + 1, kind)), item(9, 'shield', { slot: 'left' })], random: never });
  w.do(ANN, { type: 'attack', id: FOE });
  let before: { time: number; pace: number } | null = null;
  let changes = 0;
  for (let i = 0; i < 3_000; i++) {
    if (pick(8) === 0) {
      const held = [...w.known.values()].find(({ slot }) => slot === 'right');
      if (held) w.sim.move(ANN, held.id, 1, { in: 'pack', at: null });
      if (pick(6)) w.sim.move(ANN, 1 + pick(kinds.length), 1, { in: 'worn' });
    }
    if (!told(w.run(), ANN, 'swing').some(({ id }) => id === ANN)) continue;
    const held = [...w.known.values()].find(({ slot }) => slot === 'right');
    const pace = swingMs(held ? WEAPONS[held.kind]! : FISTS, 10);
    if (before) {
      expect(w.now - before.time).toBeGreaterThanOrEqual(Math.max(pace, before.pace) - TICK_MS);
      if (pace !== before.pace) changes++;
    }
    before = { time: w.now, pace };
  }
  expect(changes).toBeGreaterThan(20); // the test did what it is for
});

test('a spear and a mace are used as a sword is, and teach their own skills', () => {
  for (const [kind, skill] of [['spear', 'fencing'], ['mace', 'macefighting'], ['waraxe', 'swordsmanship']] as const) {
    const w = fightWorld({ items: [item(1, kind, { slot: 'right' })], random: always });
    w.do(ANN, { type: 'attack', id: FOE });
    const swings = told(w.run(60_000), ANN, 'swing').filter(({ id }) => id === ANN);
    expect(w.known.get(1)).toMatchObject({ durability: 150 - swings.length });
    expect(w.saved.get(ANN)!.skills).toMatchObject({ [skill]: swings.length, tactics: swings.length, lumberjacking: 0 });
  }
});

test('nobody but a monster in view can be attacked in the Heartland', () => {
  const w = fightWorld({ items: [SWORD], random: always });
  for (const id of [BOB, ANN, 77, -77]) w.do(ANN, { type: 'attack', id });
  const messages = w.run(5_000);
  expect(told(messages, ANN, 'refused').map(({ reason }) => reason)).toEqual(['peaceful', 'peaceful', 'gone', 'gone']);
  expect(told(messages, ANN, 'swing').filter(({ id }) => id === ANN)).toEqual([]);
});

test('a sword waits until its target is one step away without a wall between', () => {
  const far = fightWorld({ items: [SWORD], random: never, map: { spawnAreas: [lair(145)] } });
  far.do(ANN, { type: 'attack', id: FOE });
  expect(told(far.run(5_000), ANN, 'swing')).toEqual([]);
  // Too far to notice anyone, so it stands there until Ann comes. Walking does not end the fight.
  for (let i = 0; i < 16; i++) {
    far.sim.step(ANN, 1, true, 0);
    far.run(200);
  }
  expect(told(far.run(SWING), ANN, 'swing').some(({ id }) => id === ANN)).toBe(true);

  const wall = fightWorld({ items: [SWORD], random: always, map: { walls: [[128, 128, EDGE.E]], blocked: [[128, 127], [128, 129], [129, 127], [129, 129], [130, 128]] } });
  wall.do(ANN, { type: 'attack', id: FOE });
  expect(told(wall.run(9_000), ANN, 'swing')).toEqual([]);
});

test('a sword that breaks still counts, and the fight goes on with fists, which teach nothing', () => {
  const w = fightWorld({ items: [{ ...SWORD, durability: 2, maximum: 150 }], random: always });
  w.do(ANN, { type: 'attack', id: FOE });
  const messages = w.run(3 * SWING + 200);
  expect(told(messages, ANN, 'swing').filter(({ id }) => id === ANN).map(({ damage }) => damage)).toEqual([6, 6, 1, 1]);
  expect(told(messages, ANN, 'wear').at(-1)).toEqual({ type: 'wear', kind: 'sword', broken: true });
  expect(w.saved.get(ANN)!.skills).toMatchObject({ swordsmanship: 2, tactics: 2 });
});

test('something much weaker teaches nothing', () => {
  const w = fightWorld({ items: [SWORD], random: always, change: ([ann]) => { ann!.skills.swordsmanship = 701; } });
  w.do(ANN, { type: 'attack', id: FOE });
  expect(told(w.run(9_000), ANN, 'learned')).toEqual([]);
});

test('work ends a fight, and a fight ends work', () => {
  const w = fightWorld({
    items: [item(1, 'pickaxe')], random: never, map: { sources: [[127, 127, 'rock']] },
  });
  const mine = () => w.sim.use(ANN, 1, { x: 127, y: 127 });
  const rest = (messages: ReturnType<typeof w.run>): (Hindrance | undefined)[] => told(messages, ANN, 'rest').map(({ reason }) => reason);
  mine();
  w.run();
  w.do(ANN, { type: 'attack', id: FOE });
  let messages = w.run();
  expect(rest(messages)).toEqual([undefined]);
  expect(told(messages, ANN, 'target')).toEqual([{ type: 'target', id: FOE }]);
  mine();
  messages = w.run();
  expect(told(messages, ANN, 'target')).toEqual([{ type: 'target', id: null }]);
  expect(told(messages, ANN, 'work')).toHaveLength(1);
});

test('health returns by a point every 5 seconds, up to the maximum, and is remembered', () => {
  const w = fightWorld({ map: { spawnAreas: [] }, change: ([ann]) => { ann!.health = 70; } });
  expect(told(w.first, ANN, 'health')).toEqual([{ type: 'health', id: ANN, health: 70, maximum: 75 }]);
  w.run(10_000);
  expect(w.saved.get(ANN)!.health).toBe(72);
  expect(told(w.run(60_000), ANN, 'health').map(({ health }) => health)).toEqual([73, 74, 75]);
});

// ---- Archery

const archer = (options: Parameters<typeof fightWorld>[0] = {}) =>
  fightWorld({ items: [BOW, ARROWS], random: never, ...options, map: { spawnAreas: [lair(138)], ...options.map } });
const shots = (messages: ReturnType<ReturnType<typeof fightWorld>['run']>) =>
  told(messages, ANN, 'swing').filter(({ id }) => id === ANN);

test('a bow shoots 10 tiles far, and every arrow is used exactly once', () => {
  let roll = 0;
  // Hits and misses in turn; of the misses, some arrows are found again.
  const w = archer({ random: () => [0.1, 0.9, 0.4, 0.95][roll++ % 4]! });
  w.do(ANN, { type: 'attack', id: FOE });
  const messages = w.run(12_000);
  const used = shots(messages);
  expect(used.length).toBeGreaterThan(3);
  expect(used.every(({ shot }) => shot)).toBe(true);
  expect(w.count('arrow', ANN)).toBe(20 - used.length);
  const lying = [...w.known.values()].filter(({ kind, owner, bag }) => kind === 'arrow' && owner === null && bag === null);
  const misses = used.filter(({ damage }) => damage === 0).length;
  expect(lying.reduce((sum, { amount }) => sum + amount, 0)).toBeLessThanOrEqual(misses);
  expect(w.known.get(2)).toMatchObject({ durability: 150 - used.length });
});

test('a crossbow shoots 8 tiles far with the same arrows', () => {
  for (const [away, reaches] of [[8, true], [9, false]] as const) {
    const w = archer({ items: [item(2, 'crossbow', { slot: 'right' }), ARROWS], map: { spawnAreas: [lair(128 + away)] } });
    w.sim.command(ANN, { type: 'attack', id: FOE });
    const used = shots(w.run(1_000)).length;
    expect([used, w.count('arrow', ANN)], String(away)).toEqual(reaches ? [1, 19] : [0, 20]);
  }
});

test('an ash bow shoots 5% more often, whatever the ticks', () => {
  const pause = (material: 'ash' | null) => {
    const w = archer({
      items: [{ ...BOW, material, durability: 1e6, maximum: 1e6 }, item(3, 'arrow', { amount: 5_000 })],
      change: ([ann]) => { ann!.attributes.dexterity = 25; }, map: { spawnAreas: [lair(138, 128, 'bear')], blocked: [[137, 127], [137, 128], [137, 129], [138, 127], [138, 129], [139, 127], [139, 128], [139, 129]] },
    });
    w.do(ANN, { type: 'attack', id: FOE });
    let used = 0;
    // The random numbers let every shot miss, so the bear lives.
    for (let i = 0; i < 10; i++) used += shots(w.run(60_000)).length;
    return 600_000 / used;
  };
  expect(pause(null)).toBeCloseTo(2_625, -1.3);
  expect(pause('ash') / pause(null)).toBeCloseTo(0.95, 2);
});

test('arrows that miss fall under the target or are gone, half of each, also when the bow breaks', () => {
  const w = archer({ items: [{ ...BOW, durability: 1, maximum: 150 }, ARROWS], random: () => 0.49, change: ([ann]) => { ann!.skills.archery = 0; } });
  w.do(ANN, { type: 'attack', id: FOE }); // a chance of 28%, so it misses, and then finds the arrow
  expect(shots(w.run(500))).toHaveLength(1);
  expect(w.known.has(2)).toBe(false);
  expect(w.count('arrow', ANN)).toBe(19);
  expect([...w.known.values()].filter(({ kind, owner }) => kind === 'arrow' && owner === null))
    .toMatchObject([{ amount: 1, x: 138, y: 128 }]);
});

test('no shot goes further than the range, through rock, trees or walls, or while walking', () => {
  const shut = { blocked: [[137, 127], [137, 128], [137, 129], [139, 127], [139, 128], [139, 129], [138, 127], [138, 129]] as [number, number][] };
  const cases = [
    { spawnAreas: [lair(139)] },
    { ...shut, sources: [[133, 128, 'rock']] },
    { ...shut, sources: [[133, 128, 'tree']] },
    { ...shut, walls: [[133, 128, EDGE.W]] },
  ] as NonNullable<Parameters<typeof fightWorld>[0]>['map'][];
  for (const map of cases) {
    const w = archer({ map });
    w.do(ANN, { type: 'attack', id: FOE });
    expect(shots(w.run(4_000)), JSON.stringify(map)).toEqual([]);
  }
  const water = archer({ map: { ...shut, blocked: [...shut.blocked, [133, 128]] } });
  water.do(ANN, { type: 'attack', id: FOE });
  expect(shots(water.run(4_000)).length).toBeGreaterThan(0);

  const walker = archer({ map: shut });
  walker.do(ANN, { type: 'attack', id: FOE });
  let messages: ReturnType<typeof walker.run> = [];
  for (let i = 0; i < 20; i++) {
    walker.sim.step(ANN, i % 2 ? 1 : 5, false, 0);
    messages.push(...walker.run(400));
  }
  expect(shots(messages)).toEqual([]);
  messages = walker.run(400 + 500 + TICK_MS); // the last step, and then half a second of standing still
  expect(shots(messages)).toHaveLength(1);
});

test('without arrows in the backpack nothing is shot, and the player is told once', () => {
  const w = archer({ items: [BOW, item(4, 'bag'), { ...ARROWS, owner: null, bag: 4 }] });
  w.do(ANN, { type: 'attack', id: FOE });
  const messages = w.run(3_000);
  expect(told(messages, ANN, 'noArrows')).toHaveLength(1);
  expect(shots(messages)).toEqual([]);
  expect(w.count('arrow')).toBe(20);
});

/** Ann, who can take every blow, is struck at by a skeleton for a long time. */
function struckAt(kind: ItemKind, parrying: number, { random = Math.random, ms = 6_000_000, durability = 1e6 } = {}) {
  const w = fightWorld({
    items: [item(1, kind, { slot: 'left', durability, maximum: durability })], random,
    change: ([ann]) => {
      ann!.attributes.strength = 1_000_000;
      ann!.health = maxHealth(ann!.attributes);
      ann!.skills.parrying = parrying;
      ann!.locks.parrying = 'stay';
    },
  });
  const messages = [...w.first, ...w.run(ms)];
  return { w, messages, swings: told(messages, ANN, 'swing').filter(({ target }) => target === ANN) };
}

test('over many blows each shield blocks its share, and wears by one for each it blocks', () => {
  for (const kind of ['buckler', 'shield', 'heater'] as const) {
    for (const parrying of [0, 500, 1_000]) {
      const { w, swings } = struckAt(kind, parrying);
      const blocked = swings.filter((swing) => swing.blocked);
      const landed = swings.filter(({ blocked, damage }) => blocked || damage > 0).length;
      const share = blockChance({ kind }, parrying);
      expect(landed).toBeGreaterThan(500);
      expect(blocked.every(({ damage }) => damage === 0)).toBe(true);
      // Five standard deviations either way.
      expect(Math.abs(blocked.length - landed * share), `${kind} at ${parrying}`).toBeLessThan(5 * Math.sqrt(landed * share * (1 - share)));
      expect(w.known.get(1)!.durability).toBe(1e6 - blocked.length);
    }
  }
});

test('a miss is no block, a shield that breaks has still blocked, and a blocked blow leaves a bandage alone', () => {
  const missed = struckAt('shield', 1_000, { random: never, ms: 60_000 });
  expect(missed.swings.length).toBeGreaterThan(5);
  expect(missed.swings.some(({ blocked }) => blocked)).toBe(false);
  expect(missed.w.known.get(1)!.durability).toBe(1e6);

  const broken = struckAt('shield', 0, { random: always, ms: 9_000, durability: 1 });
  expect(broken.swings.map(({ blocked }) => blocked).slice(0, 2)).toEqual([true, false]);
  expect(broken.swings[1]!.damage).toBeGreaterThan(0);
  expect(told(broken.messages, ANN, 'wear')).toEqual([{ type: 'wear', kind: 'shield', broken: true }]);
  expect(told(broken.messages, BOB, 'swing')).toEqual(told(broken.messages, ANN, 'swing')); // who watches sees the same

  const w = fightWorld({
    items: [item(1, 'shield', { slot: 'left' }), item(2, 'bandage', { amount: 5 })], random: always, change: ([ann]) => { ann!.health = 20; },
  });
  w.do(ANN, { type: 'bandage', id: ANN });
  const messages = w.run(6_000);
  expect(told(messages, ANN, 'swing').some(({ blocked }) => blocked)).toBe(true);
  expect(told(messages, ANN, 'healed')).toHaveLength(1);
  expect(told(messages, ANN, 'healingEnded')).toEqual([]);
});

test('Parrying rises by being struck at with a shield in hand, also by a miss, but not by the weak', () => {
  const rises = (items: Parameters<typeof item>[], parrying: number, random = always) => {
    const w = fightWorld({
      items: items.map((one) => item(...one)), random, change: ([ann]) => { ann!.skills.parrying = parrying; },
    });
    return told([...w.first, ...w.run(4_000)], ANN, 'learned').some(({ what }) => what === 'parrying');
  };
  const SHIELD: Parameters<typeof item> = [1, 'buckler', { slot: 'left' }];
  expect(rises([SHIELD], 0)).toBe(true);
  expect(rises([], 0)).toBe(false);
  expect(rises([[1, 'buckler']], 0)).toBe(false); // in the backpack
  expect(rises([SHIELD], 700)).toBe(true);
  expect(rises([SHIELD], 701)).toBe(false); // a skeleton has 40
  let call = 0;
  expect(rises([SHIELD], 0, () => (call++ % 2 ? 0 : 0.999))).toBe(true);
});
