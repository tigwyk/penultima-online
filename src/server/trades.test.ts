import { expect, test } from 'vitest';
import { MAX_ITEMS, MAX_STACK, type ItemKind } from '../shared/items.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import { EDGE } from '../shared/world.ts';
import type { ItemRecord } from './items.ts';
import { LINGER_MS, Simulation, TICK_MS } from './simulation.ts';
import { character } from './test-people.ts';

const [ANN, BOB, CID] = [1, 2, 3];
type Trade = Extract<ServerMessage, { type: 'trade' }>;

const item = (id: number, kind: ItemKind, owner: number | null, change: Partial<ItemRecord> = {}): ItemRecord => ({
  id, kind, amount: 1, owner, bag: null, slot: null, x: 0, y: 0, z: 0, expires: null,
  maker: null, durability: null, maximum: null, material: null, ...change,
});

/** Ann has 100 gold (1), 8 ore (2), a sword (3) and a bag (4) with a pickaxe (5); Bob has 50 gold (11) and a bow (12). */
const GOODS = [
  item(1, 'gold', ANN, { amount: 100 }), item(2, 'ore', ANN, { amount: 8 }), item(3, 'sword', ANN),
  item(4, 'bag', ANN), item(5, 'pickaxe', null, { bag: 4 }),
  item(11, 'gold', BOB, { amount: 50 }), item(12, 'bow', BOB),
];

function world(items = GOODS, map: Partial<Parameters<typeof testMap>[0]> = {}) {
  const sim = new Simulation({
    random: () => 0, items, characters: [character(ANN, 'Ann'), character(BOB, 'Bob'), character(CID, 'Cid')],
    map: testMap({ shopkeeper: { x: 128, y: 127 }, sources: [[129, 129, 'anvil'], [127, 129, 'rock'], [127, 127, 'forge']], ...map }),
  });
  const known = new Map(items.map((record) => [record.id, record]));
  let now = 0;
  let last: { to: number; message: ServerMessage }[] = [];
  const run = (ms = TICK_MS) => {
    last = sim.tick(now += ms);
    const changes = sim.takeChanges();
    for (const record of changes.items) known.set(record.id, record);
    for (const id of changes.removedItems) known.delete(id);
  };
  const told = (to: number, ...types: ServerMessage['type'][]) =>
    last.filter((entry) => entry.to === to && types.includes(entry.message.type)).map(({ message }) => message);
  const view = (to: number) => told(to, 'trade').at(-1) as Trade | undefined;
  const refusals = (to: number) => told(to, 'refused').map((message) => (message as { reason: string }).reason);
  const ended = (to: number) => told(to, 'tradeEnded').map((message) => (message as { reason: string }).reason);
  const ask = (from: number, to: number) => sim.trade(from, { type: 'trade', id: to });
  const offer = (who: number, id: number, amount = 1) => sim.trade(who, { type: 'offer', id, amount });
  const accept = (who: number, version: number) => sim.trade(who, { type: 'accept', version });
  const cancel = (who: number) => sim.trade(who, { type: 'cancel' });
  const open = () => { ask(ANN, BOB); ask(BOB, ANN); run(); };
  /** Offers these, shows them, and returns the version both see. */
  const offers = (...all: [who: number, id: number, amount?: number][]) => {
    for (const one of all) offer(...one);
    run();
    return view(ANN)!.version;
  };
  /** How much of each kind someone has, also inside bags. */
  const has = (who: number | null) => {
    const totals: Partial<Record<ItemKind, number>> = {};
    for (const record of known.values()) {
      let outer = record;
      while (outer.bag !== null) outer = known.get(outer.bag)!;
      if (outer.owner === who) totals[record.kind] = (totals[record.kind] ?? 0) + record.amount;
    }
    return totals;
  };
  for (const name of ['Ann', 'Bob', 'Cid']) sim.join(name);
  run();
  return { sim, run, known, told, view, refusals, ended, ask, offer, accept, cancel, open, offers, has };
}

test('one asks, the other says yes, both offer and accept, and everything changes hands', () => {
  const w = world();
  w.ask(ANN, BOB);
  w.run();
  expect(w.view(ANN)).toMatchObject({ id: BOB, name: 'Bob', state: 'asking' });
  expect(w.view(BOB)).toMatchObject({ id: ANN, name: 'Ann', state: 'asked' });
  w.ask(BOB, ANN);
  w.run();
  expect([w.view(ANN)!.state, w.view(BOB)!.state]).toEqual(['open', 'open']);

  const version = w.offers([ANN, 1, 30], [ANN, 4], [BOB, 12]);
  expect(w.view(BOB)).toMatchObject({
    version,
    yours: { offers: [{ id: 12, kind: 'bow', durability: 150 }], accepted: false },
    theirs: { offers: [{ id: 1, kind: 'gold', amount: 30 }, { id: 4, kind: 'bag', inside: [{ kind: 'pickaxe', amount: 1 }] }] },
  });
  w.accept(ANN, version);
  w.run();
  expect(w.view(BOB)!.theirs.accepted).toBe(true);
  expect(w.has(ANN)).toEqual({ gold: 100, ore: 8, sword: 1, bag: 1, pickaxe: 1 }); // nothing yet
  w.accept(BOB, version);
  w.run();
  expect([w.ended(ANN), w.ended(BOB)]).toEqual([['done'], ['done']]);
  expect(w.has(ANN)).toEqual({ gold: 70, ore: 8, sword: 1, bow: 1 });
  expect(w.has(BOB)).toEqual({ gold: 80, bag: 1, pickaxe: 1 });
  expect(w.told(ANN, 'load')).toHaveLength(1);
});

test('an offer that changes in the same tick as an acceptance is never accepted, in either order', () => {
  // Ann acts before Bob in every tick, so between them these cover a change just before and just after.
  for (const [changer, other] of [[ANN, BOB], [BOB, ANN]] as const) {
    for (const changeFirst of [true, false]) {
      const w = world();
      w.open();
      const version = w.offers([ANN, 1, 30], [BOB, 11, 40]);
      w.accept(changer, version); // the bait
      w.run();
      const steps = [() => w.offer(changer, changer === ANN ? 1 : 11, 1), () => w.accept(other, version)];
      for (const step of changeFirst ? steps : steps.reverse()) step();
      w.run();
      const gold = [w.has(ANN).gold, w.has(BOB).gold];
      if (changer === ANN) {
        expect(w.view(ANN)).toMatchObject({ state: 'open', yours: { accepted: false }, theirs: { accepted: false } });
        expect(gold).toEqual([100, 50]);
      } else {
        expect(w.ended(ANN)).toEqual(['done']); // exactly what both had accepted
        expect(gold).toEqual([110, 40]);
        expect(w.refusals(BOB)).toEqual(['over']);
      }
    }
  }
});

test('after an acceptance, any change in the same tick takes it back', () => {
  const w = world();
  w.open();
  const version = w.offers([ANN, 1, 30], [BOB, 12]);
  w.accept(BOB, version); // first, and alone
  w.offer(ANN, 1, 1);
  w.accept(ANN, version);
  w.run();
  expect(w.ended(BOB)).toEqual([]);
  expect(w.view(BOB)).toMatchObject({ yours: { accepted: false }, theirs: { accepted: false, offers: [{ amount: 1 }] } });
  // Taking everything back counts as a change too, and an old version never comes back.
  w.offer(ANN, 1, 30);
  w.accept(ANN, version);
  w.accept(BOB, version);
  w.run();
  expect(w.ended(BOB)).toEqual([]);
  const now = w.view(BOB)!.version;
  w.accept(ANN, now);
  w.accept(BOB, now);
  w.run();
  expect(w.ended(BOB)).toEqual(['done']);
});

test('a potion or a blade on offer can be neither drunk nor used', () => {
  const w = world([item(1, 'manapotion', ANN), item(2, 'poisonpotion', ANN), item(3, 'dagger', ANN), item(4, 'poisonpotion', ANN), item(5, 'dagger', ANN)]);
  w.open();
  w.offers([ANN, 1], [ANN, 2], [ANN, 3]);
  const refused = (command: Parameters<typeof w.sim.command>[1]) => { w.sim.command(ANN, command); w.run(); return w.refusals(ANN); };
  expect(refused({ type: 'drink', id: 1 })).toEqual(['locked']);
  expect(refused({ type: 'envenom', id: 2, weapon: 5 })).toEqual(['locked']);
  expect(refused({ type: 'envenom', id: 4, weapon: 3 })).toEqual(['locked']);
});

test('an acceptance never counts for a later trade', () => {
  const w = world();
  w.open();
  const version = w.offers([ANN, 1, 5]);
  w.accept(ANN, version);
  w.cancel(BOB);
  w.run(4_000);
  w.open();
  w.accept(ANN, version);
  w.accept(BOB, version);
  w.run();
  expect(w.ended(ANN)).toEqual([]);
});

test('what is offered can neither be moved, worn, used, sold, spent nor offered twice', () => {
  const w = world([...GOODS, item(6, 'pickaxe', ANN), item(7, 'ingot', ANN, { amount: 9 }), item(8, 'sword', ANN, { durability: 5, maximum: 150 }), item(9, 'hammer', ANN)]);
  w.open();
  w.offers([ANN, 1, 10], [ANN, 2, 3], [ANN, 3], [ANN, 6], [ANN, 7], [ANN, 8]);
  const before = structuredClone([...w.known.values()]);
  const { sim } = w;
  const refused = (act: () => void) => { act(); w.run(); return w.refusals(ANN); };
  expect(refused(() => sim.move(ANN, 3, 1, { in: 'ground', x: 128, y: 128 }))).toEqual(['locked']);
  expect(refused(() => sim.move(ANN, 3, 1, { in: 'worn' }))).toEqual(['locked']);
  expect(refused(() => sim.move(ANN, 2, 1, { in: 'pack', at: { x: 9, y: 9 } }))).toEqual(['locked']); // not even the rest of a stack
  expect(refused(() => sim.move(ANN, 2, 8, { in: 'bag', id: 4, at: null }))).toEqual(['locked']);
  expect(refused(() => sim.sell(ANN, 2, 1))).toEqual(['locked']);
  expect(refused(() => sim.buy(ANN, 'arrow', 1))).toEqual(['poor']);
  const hindered = (act: () => void) => { act(); w.run(); return w.told(ANN, 'rest'); };
  expect(hindered(() => sim.use(ANN, 6, { x: 127, y: 129 }))).toMatchObject([{ reason: 'locked' }]);
  expect(hindered(() => sim.use(ANN, 2, { x: 127, y: 127 }))).toMatchObject([{ reason: 'locked' }]);
  expect(hindered(() => sim.repair(ANN, 8, { x: 129, y: 129 }))).toMatchObject([{ reason: 'locked' }]);
  expect(hindered(() => sim.repair(ANN, 3, { x: 129, y: 129 }))).toMatchObject([{ reason: 'locked' }]);
  expect(hindered(() => sim.recycle(ANN, 8, { x: 129, y: 129 }))).toMatchObject([{ reason: 'locked' }]);
  expect(hindered(() => sim.craft(ANN, 'sword', { x: 129, y: 129 }))).toMatchObject([{ reason: 'skill' }]);
  expect([...w.known.values()]).toEqual(before);
  // Offering it again only changes how many.
  w.offers([ANN, 2, 5]);
  expect(w.view(BOB)!.theirs.offers.filter(({ id }) => id === 2)).toMatchObject([{ amount: 5 }]);
});

test('a bag and what is in it are locked together', () => {
  const w = world([...GOODS, item(6, 'ore', null, { bag: 4, amount: 2 })]);
  w.open();
  w.sim.open(ANN, 4);
  w.offers([ANN, 4]);
  const refused = (act: () => void) => { act(); w.run(); return w.refusals(ANN); };
  expect(refused(() => w.sim.move(ANN, 5, 1, { in: 'pack', at: null }))).toEqual(['locked']);
  expect(refused(() => w.sim.move(ANN, 3, 1, { in: 'bag', id: 4, at: null }))).toEqual(['locked']);
  expect(refused(() => w.sim.move(ANN, 2, 1, { in: 'stack', id: 6 }))).toEqual(['locked']);
  expect(refused(() => w.offer(ANN, 5))).toEqual(['locked']);
  // The other way round: the thing inside is offered, so the bag stays.
  w.offer(ANN, 4, 0);
  w.offers([ANN, 5]);
  expect(w.view(BOB)!.theirs.offers.map(({ id }) => id)).toEqual([5]);
  expect(refused(() => w.sim.move(ANN, 4, 1, { in: 'ground', x: 128, y: 128 }))).toEqual(['locked']);
  expect(refused(() => w.offer(ANN, 4))).toEqual(['locked']);
});

test('a tool that is offered while it is at work stops working', () => {
  const w = world([item(6, 'pickaxe', ANN)]);
  w.open();
  w.sim.use(ANN, 6, { x: 127, y: 129 });
  w.offer(ANN, 6);
  w.run(2_000);
  w.run(2_000);
  expect(w.has(ANN)).toEqual({ pickaxe: 1 });
  expect(w.known.get(6)!.durability ?? 150).toBe(150);
});

test('only what is really there can be offered', () => {
  const w = world([...GOODS, item(6, 'shield', ANN, { slot: 'left' }), item(7, 'gold', null, { x: 128, y: 128, expires: 1e9 })]);
  w.offer(ANN, 1);
  w.run();
  expect(w.refusals(ANN)).toEqual(['over']);
  w.open();
  for (const [id, amount, reason] of [[1, 101, 'gone'], [11, 1, 'gone'], [7, 1, 'gone'], [99, 1, 'gone'], [5, 1, 'gone'], [6, 1, 'takeoff']] as const) {
    w.offer(ANN, id, amount); // 5 is in a bag that is not open
    w.run();
    expect(w.refusals(ANN), String(id)).toEqual([reason]);
  }
});

test('every way of ending a trade leaves both with what they had, and nothing locked', () => {
  const ways: [string, (w: ReturnType<typeof world>) => void, string, string?][] = [
    ['one cancels', (w) => w.cancel(ANN), 'cancelled'],
    ['the other cancels', (w) => w.cancel(BOB), 'cancelled'],
    ['one walks off', (w) => { for (let i = 0; i < 3; i++) w.sim.step(ANN, 1, true, 0); }, 'far'],
    ['the other walks off', (w) => { for (let i = 0; i < 3; i++) w.sim.step(BOB, 1, true, 0); }, 'far'],
    ['one disconnects', (w) => w.sim.disconnect(ANN), 'left'],
    ['one logs in again', (w) => w.sim.join('Ann'), 'left'],
  ];
  for (const [name, end, reason] of ways) {
    const w = world();
    const before = [w.has(ANN), w.has(BOB)];
    w.open();
    const version = w.offers([ANN, 1, 30], [ANN, 4], [BOB, 12]);
    w.accept(ANN, version);
    w.run();
    end(w);
    const reasons: string[] = [];
    for (let i = 0; i < 10; i++) { w.run(); reasons.push(...w.ended(BOB)); }
    expect(reasons, name).toEqual([reason]);
    w.accept(BOB, version);
    w.run();
    expect([w.has(ANN), w.has(BOB)], name).toEqual(before);
    w.sim.move(BOB, 12, 1, { in: 'worn' });
    w.run();
    expect(w.known.get(12)!.slot, name).toBe('right');
  }
});

test('asking can be answered with no, and only one trade goes on at a time', () => {
  const w = world();
  w.ask(ANN, BOB);
  w.ask(CID, BOB);
  w.ask(BOB, CID);
  w.run();
  expect([w.refusals(CID), w.refusals(BOB)]).toEqual([['trading'], ['trading']]);
  w.cancel(BOB);
  w.run();
  expect([w.ended(ANN), w.ended(BOB)]).toEqual([['declined'], ['declined']]);
  w.ask(ANN, BOB);
  w.run();
  expect(w.refusals(ANN)).toEqual(['soon']); // or anyone could be pestered without end
  w.run(3_000);
  w.ask(ANN, BOB);
  w.ask(ANN, BOB); // twice is not an answer
  w.run();
  expect(w.view(BOB)!.state).toBe('asked');
  w.cancel(ANN);
  w.run();
  expect(w.ended(BOB)).toEqual(['cancelled']);
});

test('nobody can ask themselves, someone far away, behind a wall, unknown or gone', () => {
  const asked = (w: ReturnType<typeof world>, who: number) => { w.ask(ANN, who); w.run(); return w.refusals(ANN); };
  const w = world();
  expect(asked(w, ANN)).toEqual(['absent']);
  expect(asked(w, 99)).toEqual(['absent']);
  w.sim.disconnect(CID);
  expect(asked(w, CID)).toEqual(['absent']);
  w.run(LINGER_MS + TICK_MS);
  expect(asked(w, CID)).toEqual(['absent']);
  for (let i = 0; i < 3; i++) w.sim.step(BOB, 1, true, 0);
  for (let i = 0; i < 10; i++) w.run();
  expect(asked(w, BOB)).toEqual(['far']);

  const walled = world(GOODS, { walls: Array.from({ length: 9 }, (_, i): [number, number, number] => [128, 124 + i, EDGE.E]) });
  walled.sim.step(BOB, 2, true, 0); // around no corner: the wall is in the way
  walled.run(1_000);
  expect(asked(walled, BOB)).toEqual([]);
});

test('without room for everything on either side, nothing changes hands', () => {
  const full = (owner: number, from: number, count: number) => Array.from({ length: count }, (_, i) => item(from + i, 'bag', owner));
  const goods = [item(1, 'gold', ANN, { amount: 10 }), item(2, 'sword', ANN), ...full(BOB, 100, MAX_ITEMS)];
  const w = world(goods);
  const trade = (...all: Parameters<typeof w.offers>) => {
    const version = w.offers(...all);
    w.accept(ANN, version);
    w.accept(BOB, version);
    w.run();
  };
  w.open();
  trade([ANN, 2]);
  expect([w.refusals(ANN), w.refusals(BOB)]).toEqual([['crowded'], ['full']]);
  expect(w.view(ANN)).toMatchObject({ state: 'open', yours: { accepted: false }, theirs: { accepted: false } });
  expect(w.has(BOB)).toEqual({ bag: MAX_ITEMS });
  trade([BOB, 100]); // which makes room for the sword
  expect(w.ended(ANN)).toEqual(['done']);
  expect(w.has(BOB)).toEqual({ bag: MAX_ITEMS - 1, sword: 1 });
});

test('stacks join up to their limit, also when gold goes both ways', () => {
  const w = world([item(1, 'gold', ANN, { amount: 100 }), item(11, 'gold', BOB, { amount: MAX_STACK - 10 })]);
  w.open();
  const version = w.offers([ANN, 1, 100], [BOB, 11, 20]);
  w.accept(BOB, version);
  w.accept(ANN, version);
  w.run();
  expect([w.has(ANN).gold, w.has(BOB).gold]).toEqual([20, MAX_STACK + 70]);
  expect(Math.max(...[...w.known.values()].map(({ amount }) => amount))).toBeLessThanOrEqual(MAX_STACK);
});

test('thousands of random trades neither lose nor copy anything', () => {
  let seed = 11;
  const random = (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  const w = world([...GOODS, item(13, 'bag', BOB), item(14, 'ore', null, { bag: 13, amount: 40 })]);
  const sum = () => {
    const totals: Record<string, number> = {};
    for (const { kind, amount } of w.known.values()) totals[kind] = (totals[kind] ?? 0) + amount;
    return totals;
  };
  const before = sum();
  let done = 0;
  for (let i = 0; i < 20_000; i++) {
    const who = 1 + random(3);
    const all = [...w.known.values()];
    const thing = all[random(all.length)]!;
    const amount = random(thing.amount + 1);
    const choice = random(12);
    if (choice === 0) w.ask(who, 1 + random(3));
    else if (choice < 5) w.offer(who, thing.id, amount);
    else if (choice < 9) w.accept(who, (w.view(who)?.version ?? 0));
    else if (choice === 9 && random(10) === 0) w.cancel(who);
    else if (choice === 10 && amount) w.sim.move(who, thing.id, amount, random(2) ? { in: 'bag', id: random(2) ? 4 : 13, at: null } : { in: 'pack', at: null });
    else w.sim.open(who, random(2) ? 4 : 13);
    if (random(3) === 0) {
      w.run(random(20) ? TICK_MS : 3_000);
      done += w.ended(ANN).concat(w.ended(BOB), w.ended(CID)).filter((reason) => reason === 'done').length / 2;
    }
  }
  w.run();
  expect(sum()).toEqual(before);
  expect([...w.known.values()].every(({ owner, bag }) => owner !== null || bag !== null)).toBe(true);
  expect(done).toBeGreaterThan(50); // the test did what it is for
});

test('a poisoned blade changes hands with its poison, which both see beforehand', () => {
  const w = world([...GOODS, item(6, 'dagger', ANN, { doses: 4 })]);
  w.open();
  const version = w.offers([ANN, 6]);
  expect(w.view(BOB)!.theirs.offers).toMatchObject([{ id: 6, doses: 4 }]);
  w.accept(ANN, version);
  w.accept(BOB, version);
  w.run();
  expect(w.known.get(6)).toMatchObject({ owner: BOB, doses: 4 });
});
