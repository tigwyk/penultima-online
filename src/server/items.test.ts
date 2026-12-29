import { expect, test } from 'vitest';
import {
  MAX_ITEMS, MAX_NESTING, MAX_STACK, PACK_SIZE, carryLimit, kindOf,
  type Destination, type ItemKind, type ItemView,
} from '../shared/items.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import type { Direction } from '../shared/tiles.ts';
import { EDGE, VIEW_RANGE } from '../shared/world.ts';
import { GROUND_MS, type ItemRecord } from './items.ts';
import { character, people } from './test-people.ts';
import { Simulation, TICK_MS, type Outgoing } from './simulation.ts';

const SE = 1; // tile (+1, 0)
const NW = 5; // tile (-1, 0)

const GOLD = 1, ORE = 2, PICKAXE = 4, BAG = 5, BAG_2 = 6, SWORD = 7, SHIELD = 8, BOW = 9, ARMOUR = 10;
/** How many items each character has. */
const KIT = 10;
/** Whether they join or not, these four exist from the start. */
const NAMES = ['Ann', 'Bob', 'Cid', 'Dee'];
/** The first new item, when no others were given. */
const NEXT = NAMES.length * KIT + 1;

/** Everyone first appears at (128, 128). The first has the items named above; the next, the same plus KIT. */
function world(options: Partial<ConstructorParameters<typeof Simulation>[0]> = {}) {
  const given = options.items ?? [];
  const kits = people(NAMES, 1 + Math.max(0, ...given.map(({ id }) => id)));
  const items = options.characters ? given : [...given, ...kits.items];
  const sim = new Simulation({ random: () => 0.5, map: testMap(), characters: kits.characters, ...options, items });
  let now = 0;
  const tick = (ms = TICK_MS) => sim.tick(now += ms);
  return { sim, tick, items };
}

const ground = (x: number, y: number): Destination => ({ in: 'ground', x, y });
const PACK: Destination = { in: 'pack', at: null };
const onGround = (id: number, x: number, y: number, amount = 1, kind: ItemKind = 'gold'): ItemRecord =>
  ({ id, kind, amount, owner: null, bag: null, slot: null, x, y, z: 0, expires: GROUND_MS, maker: null, durability: null, maximum: null, material: null });
const to = (messages: Outgoing[], id: number) => messages.filter((m) => m.to === id).map((m) => m.message);
const refusals = (messages: Outgoing[], id: number) =>
  to(messages, id).flatMap((m) => (m.type === 'refused' ? [m.reason] : []));

/** Updates what a client knows. News from a bag it has just closed may still arrive and means nothing. */
function hear(known: Map<number, ItemView>, open: Set<number>, message: ServerMessage) {
  if (message.type === 'items') {
    for (const item of message.items) {
      if (item.place.in === 'bag' && !open.has(item.place.bag)) known.delete(item.id);
      else known.set(item.id, item);
    }
  }
  if (message.type === 'gone') for (const id of message.ids) known.delete(id);
}

test('a dropped item is seen by others and can be taken by them, but a backpack is private', () => {
  const { sim, tick } = world();
  const ann = sim.join('Ann');
  const bob = sim.join('Bob');
  const first = to(tick(), bob).flatMap((m) => (m.type === 'items' ? m.items : []));
  expect(first.map(({ kind, amount }) => [kind, amount]))
    .toEqual([['gold', 100], ['ore', 50], ['log', 20], ['pickaxe', 1], ['bag', 1], ['bag', 1],
      ['sword', 1], ['shield', 1], ['bow', 1], ['chaintunic', 1]]);
  expect(first.every(({ place }) => place.in === 'pack' && place.owner === bob)).toBe(true);

  sim.move(ann, 4, 1, { in: 'pack', at: { x: 1, y: 2 } });
  expect(to(tick(), bob)).toEqual([]);
  sim.move(ann, 4, 1, ground(129, 129));
  const withoutLoad = (all: Outgoing[]) => all.filter(({ message }) => message.type !== 'load');
  let messages = withoutLoad(tick());
  const item = { id: 4, kind: 'pickaxe', amount: 1, durability: 150, maximum: 150 };
  const seen = { type: 'items', items: [{ ...item, place: { in: 'ground', x: 129, y: 129, z: 0 } }] };
  expect(messages).toEqual([{ to: ann, message: seen }, { to: bob, message: seen }]);

  sim.move(bob, 4, 1, { in: 'pack', at: { x: 5, y: 6 } });
  messages = withoutLoad(tick());
  expect(to(messages, ann)).toEqual([{ type: 'gone', ids: [4] }]);
  expect(to(messages, bob)).toEqual([
    { type: 'items', items: [{ ...item, place: { in: 'pack', owner: bob, x: 5, y: 6 } }] },
  ]);
});

test('when two grab the same item in the same tick, one gets it and the other is told', () => {
  const { sim, tick } = world({ items: [onGround(50, 129, 128)] });
  const ann = sim.join('Ann');
  const bob = sim.join('Bob');
  tick();
  sim.takeChanges();
  sim.move(bob, 50, 1, { in: 'pack', at: { x: 0, y: 99 } });
  sim.move(ann, 50, 1, { in: 'pack', at: { x: 0, y: 99 } });
  const messages = tick();
  expect([...refusals(messages, ann), ...refusals(messages, bob)]).toEqual(['gone']);
  const { items } = sim.takeChanges();
  expect(items).toHaveLength(1);
  expect(refusals(messages, items[0]!.owner!)).toEqual([]);
});

test('an item can be taken after walking to it, although the walk has yet to happen', () => {
  const { sim, tick } = world({ items: [onGround(50, 132, 128)] });
  const ann = sim.join('Ann');
  sim.move(ann, 50, 1, PACK);
  expect(refusals(tick(), ann)).toEqual(['far']);
  sim.step(ann, SE, true, 0);
  sim.step(ann, SE, true, 0);
  sim.move(ann, 50, 1, PACK);
  expect(refusals([tick(), tick(), tick(), tick()].flat(), ann)).toEqual([]);
  expect(sim.takeChanges().items.find(({ kind }) => kind === 'gold')).toMatchObject({ amount: 101 });
});

test('refused moves change nothing', () => {
  const { sim, tick, items } = world({
    map: testMap({ walls: [[128, 128, EDGE.E], [128, 127, EDGE.E], [128, 129, EDGE.E], [128, 126, EDGE.E], [128, 130, EDGE.E]], blocked: [[127, 128]] }),
    items: [onGround(50, 129, 128), onGround(51, 128, 131), onGround(52, 128, 190), onGround(53, 128, 129, 10)],
  });
  const ann = sim.join('Ann');
  const bob = sim.join('Bob');
  tick();
  const [gold, ore] = [54, 55]; // Ann's own items come after those that were loaded
  const bobs = items.find(({ owner, kind }) => owner === bob && kind === 'gold')!.id;
  const refused = (id: number, amount: number, destination: Destination) => {
    sim.move(ann, id, amount, destination);
    return refusals(tick(), ann);
  };
  expect(refused(50, 1, PACK)).toEqual(['far']); // behind a wall
  expect(refused(51, 1, PACK)).toEqual(['far']);
  expect(refused(52, 1, PACK)).toEqual(['gone']); // out of sight, so not confirmed to exist
  expect(refused(999, 1, PACK)).toEqual(['gone']);
  expect(refused(bobs, 1, PACK)).toEqual(['gone']);
  expect(refused(gold, 1, { in: 'stack', id: bobs })).toEqual(['gone']);
  expect(refused(53, 11, PACK)).toEqual(['gone']); // more than there is
  expect(refused(gold, 101, ground(128, 128))).toEqual(['gone']);
  expect(refused(gold, 1, ground(129, 128))).toEqual(['far']);
  expect(refused(gold, 1, ground(127, 128))).toEqual(['far']); // blocked
  expect(refused(gold, 1, ground(128, 131))).toEqual(['far']);
  expect(refused(gold, 1, { in: 'stack', id: ore })).not.toEqual([]); // gold onto ore
  expect(refused(gold, 1, { in: 'stack', id: gold })).not.toEqual([]); // onto itself
  expect(sim.takeChanges()).toMatchObject({ items: [], removedItems: [] });
});

test('stacks and backpacks have limits', () => {
  const full = Array.from({ length: MAX_ITEMS }, (_, i): ItemRecord =>
    ({ id: i + 1, kind: i ? 'pickaxe' : 'gold', amount: i ? 1 : MAX_STACK - 1, owner: 1, bag: null, slot: null, x: 0, y: 0, z: 0, expires: null, maker: null, durability: null, maximum: null, material: null }));
  const { sim, tick } = world({
    characters: [character(1, 'Ann')],
    items: [...full, onGround(500, 128, 128, 5)],
  });
  sim.join('Ann');
  sim.move(1, 500, 5, PACK); // neither room on the stack nor for another
  expect(refusals(tick(), 1)).toEqual(['full']);
  sim.move(1, 1, 5, PACK); // a split needs room too
  expect(refusals(tick(), 1)).toEqual(['full']);
  sim.move(1, 500, 1, PACK);
  sim.move(1, 2, 1, { in: 'pack', at: { x: 9, y: 9 } }); // moving within a full backpack is fine
  expect(refusals(tick(), 1)).toEqual([]);
  expect(sim.takeChanges().items.map(({ id, amount }) => [id, amount]).sort()).toEqual([[1, MAX_STACK], [2, 1], [500, 4]]);
});

test('items vanish after an hour on the ground, counted from the last time they were put there', () => {
  const { sim, tick } = world();
  const ann = sim.join('Ann');
  tick();
  sim.move(ann, 1, 10, ground(128, 129));
  sim.move(ann, 2, 50, ground(128, 128));
  tick();
  tick(GROUND_MS / 2);
  sim.move(ann, 1, 10, ground(128, 129)); // adds to the pile
  tick();
  const later = tick(GROUND_MS / 2);
  expect(to(later, ann)).toEqual([{ type: 'gone', ids: [2] }]);
  expect(to(tick(GROUND_MS / 2), ann)).toEqual([{ type: 'gone', ids: [NEXT] }]);
  expect(sim.takeChanges().removedItems.sort()).toEqual([2, NEXT]);
});

test('flooding moves is limited without harming anyone', () => {
  const { sim, tick } = world();
  const ann = sim.join('Ann');
  tick();
  for (let i = 0; i < 40; i++) sim.move(ann, 1, 1, ground(128, 128));
  expect(refusals(tick(), ann)).toEqual(Array(30).fill('busy'));
});

/** Sends a move and returns why it was refused, or null. */
const mover = ({ sim, tick }: ReturnType<typeof world>, player: number) =>
  (id: number, destination: Destination, amount = 1) => {
    sim.move(player, id, amount, destination);
    return refusals(tick(), player)[0] ?? null;
  };
const inBag = (id: number): Destination => ({ in: 'bag', id, at: null });
const loadOf = (messages: Outgoing[], id: number) =>
  to(messages, id).findLast((message) => message.type === 'load');

test('a bag cannot go into itself, nor into one inside it', () => {
  const w = world();
  const ann = w.sim.join('Ann');
  const move = mover(w, ann);
  expect(move(BAG, inBag(BAG))).toBe('inside');
  expect(move(BAG, inBag(BAG_2))).toBeNull();
  w.sim.open(ann, BAG_2);
  expect(move(BAG_2, inBag(BAG))).toBe('inside');
  expect(move(GOLD, inBag(PICKAXE), 100)).toBe('gone'); // not a bag
});

test('at most five bags go inside each other, counting those inside the one that moves', () => {
  // 101 to 105 lie in a row; 102 holds 103.
  const bags = [101, 102, 103, 104, 105, 106].map((id) => onGround(id, 128, 128, 1, 'bag'));
  Object.assign(bags[2]!, { bag: 102, x: 0, expires: null });
  const w = world({ items: bags });
  const ann = w.sim.join('Ann');
  const move = mover(w, ann);
  expect(move(104, inBag(105))).toBeNull();
  w.sim.open(ann, 105);
  expect(move(106, inBag(104))).toBeNull(); // 105 > 104 > 106
  expect(move(102, inBag(106))).toBe('gone'); // 104 is not open, so 106 cannot be seen
  w.sim.open(ann, 104);
  w.sim.open(ann, 106);
  expect(move(102, inBag(106))).toBe(null); // 105 > 104 > 106 > 102 > 103 is five
  expect(move(101, inBag(106))).toBe(null);
  w.sim.open(ann, 102);
  w.sim.open(ann, 103);
  expect(move(106 + BAG, inBag(103))).toBe('deep');
  expect(move(106 + PICKAXE, inBag(103))).toBeNull(); // other things may go in the innermost
  expect(move(105, inBag(106 + BAG))).toBe('deep');
  expect(move(105, { in: 'pack', at: null })).toBeNull();
});

test('each hand and the chest hold one thing, and what takes both hands sends the shield into the backpack', () => {
  const w = world();
  const move = mover(w, w.sim.join('Ann'));
  const worn: Destination = { in: 'worn' };
  expect(move(PICKAXE, worn)).toBe('unwearable');
  expect([SWORD, SHIELD, ARMOUR].map((id) => move(id, worn))).toEqual([null, null, null]);
  expect(move(BOW, worn)).toBe('worn');
  expect(move(SWORD, { in: 'pack', at: null })).toBeNull();
  expect(move(BOW, worn)).toBeNull(); // and the shield makes way
  expect(move(SHIELD, worn)).toBe('worn');
  expect(w.sim.takeChanges().items.filter(({ slot }) => slot).map(({ kind, slot }) => [kind, slot]).sort())
    .toEqual([['bow', 'right'], ['chaintunic', 'chest']]);
});

test('a shield that has no room in the backpack stays where it is, and so does the weapon', () => {
  const thing = (id: number, kind: ItemKind, change: Partial<ItemRecord> = {}): ItemRecord =>
    ({ id, kind, amount: 1, owner: 1, bag: null, slot: null, x: 0, y: 0, z: 0, expires: null, maker: null, durability: null, maximum: null, material: null, ...change });
  const sim = new Simulation({
    random: () => 0.5, map: testMap(), characters: [character(1, 'Ann')],
    items: [thing(1, 'shield', { slot: 'left' }), thing(2, 'spear'), ...Array.from({ length: MAX_ITEMS - 1 }, (_, i) => thing(3 + i, 'bag'))],
  });
  sim.join('Ann');
  sim.move(1, 2, 1, { in: 'worn' });
  expect(sim.tick(100).flatMap(({ message }) => (message.type === 'refused' ? [message.reason] : []))).toEqual(['full']);
  expect(sim.takeChanges().items).toEqual([]);
});

test('too much weight stops walking until something is dropped', () => {
  const w = world({ items: [onGround(100, 128, 128, 14, 'ore')] });
  const ann = w.sim.join('Ann');
  const [bag, ore] = [100 + BAG, 100 + ORE];
  const start = loadOf(w.tick(), ann);
  expect(start).toEqual({ type: 'load', weight: 19_280, limit: carryLimit(50) });
  w.sim.move(ann, ore, 50, inBag(bag)); // the weight inside a bag counts, and does not change here
  expect(loadOf(w.tick(), ann)).toEqual(start);
  w.sim.move(ann, 100, 14, { in: 'bag', id: bag, at: null }); // allowed, although it is too much
  expect(loadOf(w.tick(), ann)).toMatchObject({ weight: 22_080 });
  w.sim.step(ann, SE, true, 0);
  expect(to(w.tick(), ann)).toMatchObject([{ type: 'correct', x: 128 }]);
  w.sim.move(ann, 100 + PICKAXE, 1, ground(128, 128));
  w.sim.step(ann, SE, true, 1);
  expect(to(w.tick(), ann).filter(({ type }) => type === 'correct')).toEqual([]);
  expect(w.sim.takeChanges().characters).toMatchObject([{ x: 129 }]);
  w.sim.move(ann, bag, 1, ground(129, 128));
  expect(loadOf(w.tick(), ann)).toMatchObject({ weight: 21_080 - 12_800 - 300 });
});

test('a bag out of reach closes, and nothing more can be taken from it', () => {
  const w = world({ items: [onGround(100, 128, 128, 1, 'bag'), { ...onGround(101, 0, 0, 5), bag: 100, expires: null }] });
  const { sim, tick } = w;
  const ann = sim.join('Ann');
  const bob = sim.join('Bob');
  tick();
  sim.move(bob, 101, 1, PACK);
  expect(refusals(tick(), bob)).toEqual(['gone']); // closed bags keep their secrets
  sim.open(bob, 100);
  expect(to(tick(), bob)).toEqual([{
    type: 'opened', id: 100,
    items: [{ id: 101, kind: 'gold', amount: 5, place: { in: 'bag', bag: 100, x: 0, y: 0 } }],
  }]);
  sim.move(bob, 101, 1, ground(128, 129)); // in reach
  expect(refusals(tick(), bob)).toEqual([]);

  // Ann takes the bag away.
  sim.move(ann, 100, 1, PACK);
  expect(to(tick(), bob)).toEqual([{ type: 'gone', ids: [100] }, { type: 'closed', ids: [100] }]);
  sim.move(bob, 101, 1, PACK);
  expect(refusals(tick(), bob)).toEqual(['gone']);
  sim.move(ann, 100, 1, ground(128, 128));

  // Bob walks away.
  sim.open(bob, 100);
  tick();
  for (let i = 0; i < 3; i++) sim.step(bob, SE, true, 0);
  const messages = [tick(300), tick(300), tick(300)].flat();
  expect(to(messages, bob).filter(({ type }) => type === 'closed')).toEqual([{ type: 'closed', ids: [100] }]);
  sim.open(bob, 100);
  expect(refusals(tick(), bob)).toEqual(['far']);
});

test('a bag vanishes from the ground with everything in it', () => {
  const w = world();
  const ann = w.sim.join('Ann');
  const move = mover(w, ann);
  move(SWORD, inBag(BAG));
  move(BAG, inBag(BAG_2));
  move(BAG_2, ground(128, 128));
  w.sim.open(ann, BAG_2);
  w.tick();
  w.sim.takeChanges();
  const messages = to(w.tick(GROUND_MS), ann);
  expect(messages.filter(({ type }) => type === 'closed')).toEqual([{ type: 'closed', ids: [BAG_2] }]);
  expect(w.sim.takeChanges().removedItems.sort()).toEqual([BAG, BAG_2, SWORD]);
});

test('thousands of random moves lose, duplicate and misplace nothing, and every client knows what it sees', () => {
  // A small generator with a fixed seed, so that a failure can be repeated.
  let seed = 12345;
  const random = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) / 2 ** 24;
  };
  const whole = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
  const pick = <T>(list: readonly T[]): T => list[whole(0, list.length - 1)]!;

  // Some lie just at the edge of view, so that they come and go.
  const loaded = [
    ...Array.from({ length: 60 }, (_, i) =>
      onGround(i + 1, 128 + (i % 2 ? VIEW_RANGE : -VIEW_RANGE) + (i % 5) - 2, 100 + i, 1 + i, i % 3 ? 'gold' : 'log')),
    ...Array.from({ length: 12 }, (_, i) => onGround(i + 61, 126 + (i % 4), 127 + (i % 3), 1, 'bag')),
  ];
  const { sim, tick, items: atFirst } = world({
    random, items: loaded,
    map: testMap({ blocked: [[127, 128], [130, 130]], walls: [[128, 126, EDGE.N], [126, 129, EDGE.E]] }),
  });
  const players = NAMES.map((name) => ({
    id: sim.join(name), known: new Map<number, ItemView>(), open: new Set<number>(),
    x: 128, y: 128, epoch: 0, weight: 0,
  }));
  type Player = typeof players[number];
  const truth = new Map<number, ItemRecord>(atFirst.map((item) => [item.id, item]));
  const shut = (player: Player, id: number) => {
    player.open.delete(id);
    for (const item of player.known.values()) {
      if (item.place.in === 'bag' && item.place.bag === id) player.known.delete(item.id);
    }
  };
  const listen = (messages: Outgoing[]) => {
    for (const player of players) {
      for (const message of to(messages, player.id)) {
        hear(player.known, player.open, message);
        if (message.type === 'correct') player.epoch = message.epoch;
        if (message.type === 'load') player.weight = message.weight;
        if (message.type === 'opened') {
          player.open.add(message.id);
          for (const item of message.items) player.known.set(item.id, item);
        }
        if (message.type === 'closed') for (const id of message.ids) shut(player, id);
      }
    }
    const { items, removedItems, characters } = sim.takeChanges();
    for (const item of items) truth.set(item.id, item);
    for (const id of removedItems) truth.delete(id);
    for (const { id, x, y } of characters) Object.assign(players.find((p) => p.id === id)!, { x, y });
  };
  const totals = () => {
    const sums: Record<string, number> = {};
    for (const { kind, amount } of truth.values()) sums[kind] = (sums[kind] ?? 0) + amount;
    return sums;
  };
  const bagsAround = (item: ItemRecord) => {
    const bags: ItemRecord[] = [];
    for (let bag = item.bag; bag !== null; bag = bags.at(-1)!.bag) {
      bags.push(truth.get(bag)!);
      expect(bags.length).toBeLessThanOrEqual(MAX_NESTING);
    }
    return bags;
  };
  listen(tick());
  const start = totals();
  const seen = { refused: 0, moved: 0, worn: 0, deepest: 0, closed: 0, corrected: 0 };
  for (let i = 0; i < 4_000; i++) {
    for (const player of players) {
      if (random() < 0.4) sim.step(player.id, whole(0, 7) as Direction, true, player.epoch);
      // Often back to the middle, or everyone would soon be alone.
      else if (random() < 0.4) {
        const direction = [5, 1, 7, 3, 6, 2][player.x > 130 ? 0 : player.x < 126 ? 1 : player.y > 130 ? 2 : player.y < 126 ? 3 : whole(4, 5)];
        sim.step(player.id, direction as Direction, true, player.epoch);
      }
      const all = [...truth.values()];
      const close = [...player.known.values()].filter(({ place }) => place.in !== 'ground'
        || Math.max(Math.abs(place.x - player.x), Math.abs(place.y - player.y)) <= 2);
      const known = close.length > 0 ? close : all;
      const bags = close.filter(({ kind }) => kind === 'bag');
      const item = pick<Pick<ItemView, 'id' | 'kind' | 'amount'>>(random() < 0.1 ? all : known);
      const bag = pick<{ id: number }>(bags.length > 0 ? bags : known).id;
      if (random() < 0.3) sim.open(player.id, bag);
      if (random() < 0.05 && player.open.size > 0) {
        const id = pick([...player.open]);
        sim.close(player.id, id);
        shut(player, id);
      }
      const amount = random() < 0.5 ? item.amount : whole(1, item.amount + 1);
      const spot = { x: whole(0, PACK_SIZE.width - 32), y: whole(0, PACK_SIZE.height - 32) };
      const stacks = close.filter(({ kind, id }) => kind === item.kind && id !== item.id);
      sim.move(player.id, item.id, amount, pick<Destination>([
        ground(player.x + whole(-2, 2), player.y + whole(-2, 2)), PACK, { in: 'pack', at: spot },
        inBag(bag), { in: 'bag', id: bag, at: spot }, inBag(bag), { in: 'worn' },
        { in: 'stack', id: pick<{ id: number }>(stacks.length > 0 ? stacks : known).id },
      ]));
    }
    const messages = tick(200);
    for (const { message } of messages) {
      if (message.type === 'refused') seen.refused++;
      if (message.type === 'load') seen.moved++;
      if (message.type === 'closed') seen.closed++;
      if (message.type === 'correct') seen.corrected++;
    }
    listen(messages);
    if (i % 25 !== 0 && i !== 3_999) continue;

    expect(totals()).toEqual(start);
    const slots = new Set<string>();
    const contents = new Map<string, number>();
    const weights = new Map<number, number>();
    for (const item of truth.values()) {
      expect(item.amount).toBeGreaterThan(0);
      expect(item.amount === 1 || kindOf(item).stacks).toBe(true);
      expect((item.owner === null && item.bag === null) === (item.expires !== null)).toBe(true);
      expect(item.owner === null || item.bag === null).toBe(true);
      const bags = bagsAround(item);
      expect(bags.every(({ kind }) => kind === 'bag')).toBe(true);
      expect(kindOf(item).bag ? bags.length + 1 : 0).toBeLessThanOrEqual(MAX_NESTING);
      if (kindOf(item).bag) seen.deepest = Math.max(seen.deepest, bags.length + 1);
      const outer = bags.at(-1) ?? item;
      if (outer.owner !== null) {
        weights.set(outer.owner, (weights.get(outer.owner) ?? 0) + item.amount * kindOf(item).weight);
      }
      if (item.slot) {
        seen.worn++;
        const taken = item.kind === 'bow' ? ['right', 'left'] : [item.slot];
        for (const slot of taken) {
          expect(slots.has(`${item.owner} ${slot}`)).toBe(false);
          slots.add(`${item.owner} ${slot}`);
        }
      } else if (item.expires === null) {
        const container = `${item.owner} ${item.bag}`;
        contents.set(container, (contents.get(container) ?? 0) + 1);
      }
    }
    expect(Math.max(...contents.values())).toBeLessThanOrEqual(MAX_ITEMS);
    for (const { id, known, open, x, y, weight } of players) {
      expect(weight).toBe(weights.get(id) ?? 0);
      const visible = [...truth.values()].filter((item) => (item.bag !== null ? open.has(item.bag)
        : item.owner !== null ? item.owner === id
          : Math.max(Math.abs(item.x - x), Math.abs(item.y - y)) <= VIEW_RANGE));
      const byId = (a: unknown[], b: unknown[]) => Number(a[0]) - Number(b[0]);
      expect([...known.values()].map((v) => [
        v.id, v.kind, v.amount, v.place.in === 'worn' ? v.place.slot : 'x' in v.place && `${v.place.x} ${v.place.y}`,
      ]).sort(byId)).toEqual(visible.map((v) => [
        v.id, v.kind, v.amount, v.slot ?? `${v.x} ${v.y}`,
      ]).sort(byId));
    }
  }
  // Otherwise the test went through too little to mean much.
  expect(seen.refused).toBeGreaterThan(500);
  expect(seen.moved).toBeGreaterThan(5_000);
  expect(seen.worn).toBeGreaterThan(20);
  expect(seen.closed).toBeGreaterThan(20);
  expect(seen.corrected).toBeGreaterThan(20);
  expect(seen.deepest).toBe(MAX_NESTING);
});
