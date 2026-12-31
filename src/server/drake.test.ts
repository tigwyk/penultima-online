import { expect, test } from 'vitest';
import { kindOf, type ItemKind } from '../shared/items.ts';
import { protectionOf } from '../shared/combat.ts';
import { MONSTERS } from '../shared/monsters.ts';
import { sightOf } from '../shared/world-map.ts';
import { EDGE, distance, hasLine } from '../shared/world.ts';
import { loadMap } from './load-map.ts';
import { gildMore, lootOf } from './monsters.ts';
import type { Outgoing } from './simulation.ts';
import { ANN, BOB, FOE, fightWorld, item, lair, told } from './test-fights.ts';

const { breath, refillMs, health } = MONSTERS.drake;
const strong = (records: { health: number; attributes: { strength: number } }[]) => {
  for (const one of records) { one.attributes.strength = 10_000; one.health = 5_000; }
};
/** Ann stands at (128, 128), and the drake `x` tiles along, which she has hurt from there. */
const world = (x = 134, options: Parameters<typeof fightWorld>[0] = {}) => {
  const w = fightWorld({
    people: ['Ann'], random: () => 0, ...options, map: { spawnAreas: [lair(x, 128, 'drake')], ...options.map },
    change: (records) => { strong(records); options.change?.(records); },
  });
  drake(w).breathAt = w.now + 200; // not before the test looks
  drake(w).burns = null;
  drake(w).damage.set(person(w, ANN), 1);
  return w;
};
type World = ReturnType<typeof fightWorld>;
const drake = (w: World) => w.sim['monsters'].get(FOE)!;
const person = (w: World, id: number) => w.sim['present'].get(id)!;
const breaths = (messages: Outgoing[], id = ANN) => told(messages, id, 'breath');
const fire = (messages: Outgoing[], id = ANN) => told(messages, id, 'swing').filter((swing) => swing.id === FOE && swing.shot);
/** Runs until it draws breath. */
const until = (w: World) => {
  for (let i = 0; i < 100; i++) {
    const drawn = breaths(w.run());
    if (drawn.length) return drawn[0]!;
  }
  throw new Error('It never draws breath');
};

test('it draws breath for a second, standing still, and then burns whom it looked at', () => {
  const w = world();
  expect(until(w)).toMatchObject({ id: FOE, target: ANN });
  const { tile } = drake(w);
  const drawing = w.run(breath.drawMs - 100);
  expect(fire(drawing)).toEqual([]);
  expect(drake(w).tile).toEqual(tile);
  expect(person(w, ANN).health).toBe(5_000);
  const [burst] = fire(w.run(200));
  expect(burst).toMatchObject({ target: ANN, blocked: false });
  expect(burst!.damage).toBeGreaterThanOrEqual(breath.least);
  expect(person(w, ANN).health).toBe(5_000 - burst!.damage);
});

test('it breathes every ten seconds', () => {
  const w = world();
  until(w);
  expect(breaths(w.run(9_800))).toEqual([]);
  expect(breaths(w.run(400))).toHaveLength(1);
});

test('it does not give up on someone it can only burn', () => {
  const water = Array.from({ length: 81 }, (_, i): [number, number] => [131, 88 + i]);
  const w = world(134, { map: { blocked: water } });
  expect(fire(w.run(45_000)).length).toBeGreaterThanOrEqual(4);
});

test('stepping behind a rock or a tree in that second avoids it, and so does running out of reach, hiding or dying', () => {
  const after = (change: (w: World) => void, x = 134) => {
    const w = world(x, { map: { sources: [[131, 130, 'rock'], [131, 126, 'tree']] } });
    until(w);
    change(w);
    const before = person(w, ANN).health;
    const messages = w.run(breath.drawMs + 100);
    return { burst: fire(messages), lost: before - person(w, ANN).health };
  };
  expect(after(() => {}).lost).toBeGreaterThan(0);
  for (const y of [132, 124]) {
    const { burst, lost } = after((w) => { person(w, ANN).tile = { x: 128, y, z: 0 }; });
    expect(lost).toBe(0);
    expect(burst).toMatchObject([{ damage: 0 }]);
  }
  expect(after((w) => { person(w, ANN).tile = { x: 120, y: 128, z: 0 }; }).lost).toBe(0);
  expect(after((w) => { person(w, ANN).hidden = { steps: 9, at: 0 }; })).toEqual({ burst: [], lost: 0 });
  expect(after((w) => { person(w, ANN).health = 0; })).toEqual({ burst: [], lost: 0 });
});

test('it does not draw breath at someone behind a wall, too far away or hidden', () => {
  const wall = Array.from({ length: 61 }, (_, i): [number, number, number] => [131, 98 + i, EDGE.W]);
  for (const [name, w] of [
    ['wall', world(134, { map: { walls: wall } })], ['hidden', world(134)],
  ] as const) {
    if (name === 'hidden') person(w, ANN).hidden = { steps: 9, at: 0 };
    expect(breaths(w.run(1_000)), name).toEqual([]);
  }
  const far = world(128 + breath.range + 2);
  drake(far).busyUntil = Infinity;
  expect(breaths(far.run(1_000))).toEqual([]);
});

test('it breathes at who hurt it most from a distance, before the one it fights', () => {
  const w = world(129, { people: ['Ann', 'Bob'], change: (records) => { records[1]!.y = 133; } });
  drake(w).damage.set(person(w, BOB), 5);
  drake(w).damage.set(person(w, ANN), 50);
  expect(until(w).target).toBe(BOB);
  const alone = world(129);
  expect(until(alone).target).toBe(ANN);
});

test('only the drake breathes, it strikes in between, nothing stuns it, and it is never golden', () => {
  for (const [kind, { ...one }] of Object.entries(MONSTERS)) expect('breath' in one, kind).toBe(kind === 'drake');
  const w = world(129);
  const blows = told(w.run(9_000), ANN, 'swing').filter(({ id }) => id === FOE);
  expect(new Set(blows.map(({ shot }) => shot))).toEqual(new Set([true, false]));
  expect(MONSTERS.drake).toMatchObject({ steadfast: true, undead: false, strideMs: MONSTERS.bear.strideMs });
  gildMore(1);
  const south = fightWorld({ people: [], map: { spawnAreas: [lair(129, 128, 'drake')], spawn: { x: 5, y: 5 }, border: { x: 0, y: 100, width: 256, height: 1 } } });
  gildMore(0.05);
  expect(drake(south).golden).toBe(false);
});

test('it is back after half an hour, and leaves gold, a faded map, three herbs and ten scaled hides', () => {
  const w = world(129, { change: (records) => { records[0]!.x = 60; } });
  w.sim['wound'](drake(w), person(w, ANN), health);
  w.run(refillMs - 1_000);
  expect(w.sim['monsters'].present.size).toBe(0);
  w.run(2_000);
  expect([...w.sim['monsters'].present.values()].map(({ kind }) => kind)).toEqual(['drake']);
  for (const roll of [0, 0.5, 0.999]) {
    const [gold, map, herbs, hides, ...rest] = lootOf('drake', () => roll);
    expect(gold!.amount).toBeGreaterThanOrEqual(120); expect(gold!.amount).toBeLessThanOrEqual(160);
    expect([map, herbs!.amount, hides, rest]).toEqual([{ kind: 'fadedmap', amount: 1 }, 3, { kind: 'hide', amount: 10, material: 'scaled' }, []]);
    expect(['garlic', 'ginseng', 'nightshade', 'mandrake']).toContain(herbs!.kind);
  }
});

test('scaled leather is better than thick, needs 90 Tailoring, and a whole suit protects less than plain plate', () => {
  const worn = (suit: string, material?: 'thick' | 'scaled') => (['tunic', 'leggings', 'sleeves', 'gloves', 'gorget'] as const)
    .map((part) => ({ kind: `${suit}${part}` as ItemKind, material })).concat({ kind: suit === 'plate' ? 'platehelm' : 'leathercap', material })
    .reduce((sum, one) => sum + protectionOf(one), 0);
  expect(worn('studded', 'scaled')).toBeGreaterThan(worn('studded', 'thick'));
  expect(worn('studded', 'scaled')).toBeLessThan(worn('plate'));
  for (const [tailoring, made] of [[899, 0], [900, 1]] as const) {
    const w = fightWorld({
      people: ['Ann'], random: () => 0, map: { spawnAreas: [] }, items: [item(1, 'hide', { amount: 12, material: 'scaled' }), item(2, 'sewingkit', { durability: 50, maximum: 50 })],
      change: (records) => { records[0]!.skills.tailoring = tailoring; },
    });
    w.sim.command(ANN, { type: 'work', job: { type: 'craft', kind: 'leathertunic', material: 'scaled', target: { x: 128, y: 128 } } } as never);
    w.run(20_000);
    expect(w.count('leathertunic')).toBe(made);
  }
  expect(kindOf({ kind: 'hide' }).stacks).toBe(true);
});

test('it lives alone in the south, away from the bears, with cover all around', async () => {
  const map = await loadMap();
  const areas = map.spawnAreas.filter(({ monster }) => monster === 'drake');
  expect(areas).toMatchObject([{ limit: 1 }]);
  const [{ x, y, width, height }] = areas as [typeof areas[0]];
  const sight = sightOf(map);
  let [open, covered] = [0, 0];
  for (let ty = y; ty < y + height; ty++) for (let tx = x; tx < x + width; tx++) {
    if (!map.isOpen({ x: tx, y: ty })) continue;
    open++;
    // Behind something within three steps, as seen from the middle.
    const middle = { x: x + 9, y: y + 8 };
    let near = false;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const tile = { x: tx + dx, y: ty + dy };
      if (map.isOpen(tile) && (!hasLine(sight, middle, tile) || distance(middle, tile) > breath.range)) near = true;
    }
    if (near) covered++;
  }
  expect(covered / open).toBeGreaterThan(0.7);
});
