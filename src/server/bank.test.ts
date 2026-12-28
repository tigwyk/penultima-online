import { expect, test } from 'vitest';
import { BANK_BOX, BANK_ITEMS, type Destination } from '../shared/items.ts';
import { type ServerMessage, isReservedName, parseClientMessage } from '../shared/protocol.ts';
import { SHOP_REACH } from '../shared/shop.ts';
import { testMap } from '../shared/test-map.ts';
import type { GoldRecord, ItemRecord } from './items.ts';
import { Simulation, TICK_MS } from './simulation.ts';
import { ANN, BOB, FOE, fightWorld, item } from './test-fights.ts';
import { character } from './test-people.ts';

const IN: Destination = { in: 'bank', at: null };
const OUT: Destination = { in: 'pack', at: null };
const banked = { owner: ANN, banked: true };

function world(items: ItemRecord[], { random = () => 0.5, change = () => {} }: { random?: () => number; change?: (people: ReturnType<typeof character>[]) => void } = {}) {
  const characters = [character(ANN, 'Ann'), character(BOB, 'Bob')];
  change(characters);
  const sim = new Simulation({ random, items, characters, map: testMap({ banker: { x: 128, y: 127 } }) });
  const known = new Map(items.map((record) => [record.id, record]));
  const gold: GoldRecord[] = [];
  let now = 0;
  const run = (ms = TICK_MS) => {
    const messages = sim.tick(now += ms);
    const changes = sim.takeChanges();
    for (const record of changes.items) known.set(record.id, record);
    for (const id of changes.removedItems) known.delete(id);
    gold.push(...changes.gold);
    return messages;
  };
  for (const name of ['Ann', 'Bob']) sim.join(name);
  const arrival = run();
  /** What someone is told in answer to all of this. */
  const after = (who: number, act: () => void) => {
    act();
    return run().filter(({ to }) => to === who).map(({ message }) => message);
  };
  const open = (who = ANN) => after(who, () => sim.open(who, BANK_BOX));
  const move = (id: number, to: Destination, amount = 1, who = ANN) =>
    (after(who, () => sim.move(who, id, amount, to)).find(({ type }) => type === 'refused') as { reason: string } | undefined)?.reason ?? null;
  return { sim, known, gold, run, arrival, after, open, move };
}
const of = <T extends ServerMessage['type']>(messages: ServerMessage[], type: T) => messages.filter((message) => message.type === type) as Extract<ServerMessage, { type: T }>[];

test('beside the banker one can open the box, put gold and bags in, and take them out again', () => {
  const w = world([item(1, 'gold', { amount: 100 }), item(2, 'bag'), item(3, 'sword', { owner: null, bag: 2 })]);
  expect(w.move(1, IN, 60)).toBe('far');
  expect(of(w.open(), 'opened')).toEqual([{ type: 'opened', id: BANK_BOX, items: [] }]);
  expect(w.move(1, IN, 60)).toBeNull();
  expect(w.move(2, IN)).toBeNull();
  expect([...w.known.values()].filter((one) => one.banked).map(({ kind, amount, owner }) => [kind, amount, owner])).toEqual([['bag', 1, ANN], ['gold', 60, ANN]]);
  // It weighs nothing: only 40 gold is carried.
  const load = of(w.after(ANN, () => w.sim.move(ANN, 1, 40, IN)), 'load')[0]!;
  expect(load.weight).toBe(0);
  expect(w.move(2, OUT)).toBeNull();
  expect(w.known.get(2)).toMatchObject({ owner: ANN, banked: false });
  expect(w.gold).toEqual([]);
});

test('the box holds 60 items with those in bags, and a bag with too much in it is refused as a whole', () => {
  const inside = (bag: number, from: number, count: number) => Array.from({ length: count }, (_, i) => item(from + i, 'sword', { owner: null, bag }));
  const w = world([
    item(1, 'bag', banked), ...inside(1, 100, BANK_ITEMS - 4), // 57 in the box
    item(2, 'bag'), ...inside(2, 200, 3), item(3, 'sword'), item(4, 'log', { amount: 10 }), item(5, 'log', { ...banked, amount: 5 }), // and 58
    item(6, 'bag'), item(7, 'sword', { owner: null, bag: 6 }),
  ]);
  w.open();
  w.sim.open(ANN, 1);
  w.run();
  expect(w.move(2, IN)).toBe('bankFull');
  expect(w.move(2, { in: 'bag', id: 1, at: null })).toBe('bankFull');
  expect(w.known.get(2)!.banked).toBeFalsy();
  expect(w.move(6, { in: 'bag', id: 1, at: null })).toBeNull(); // now 60
  expect(w.move(3, { in: 'bag', id: 1, at: null })).toBe('bankFull');
  expect(w.move(3, { in: 'bag', id: 1, at: { x: 0, y: 0 } })).toBe('bankFull');
  expect(w.move(3, IN)).toBe('bankFull');
  expect(w.move(4, IN, 4)).toBeNull(); // onto the other logs
  expect(w.move(4, { in: 'stack', id: 5 }, 1)).toBeNull();
  expect(w.move(5, { in: 'bank', at: { x: 32, y: 32 } }, 2)).toBe('bankFull'); // splitting makes one more
  expect(w.move(5, { in: 'bank', at: { x: 32, y: 32 } }, 10)).toBeNull(); // moving within does not
  expect(w.move(5, { in: 'bag', id: 1, at: { x: 0, y: 0 } }, 10)).toBeNull();
  expect(w.move(100, OUT)).toBeNull();
  expect(w.move(3, IN)).toBeNull();
});

test('the limit on bags inside each other holds in the box', () => {
  const chain = (from: number, count: number, first: Partial<ItemRecord>) => Array.from({ length: count }, (_, i) => item(from + i, 'bag', i ? { owner: null, bag: from + i - 1 } : first));
  const w = world([...chain(1, 3, banked), ...chain(10, 3, {})]);
  w.open();
  for (const id of [1, 2, 3]) w.sim.open(ANN, id);
  w.run();
  expect(w.move(10, { in: 'bag', id: 3, at: null })).toBe('deep');
  expect(w.move(1, { in: 'bag', id: 3, at: null })).toBe('inside');
  expect(w.move(10, IN)).toBeNull();
});

test('it closes with the bags in it when its owner steps away, and cannot be opened from afar', () => {
  const w = world([item(1, 'bag', banked), item(2, 'sword', { owner: null, bag: 1 }), item(3, 'gold', { amount: 5 })]);
  w.open();
  expect(of(w.after(ANN, () => w.sim.open(ANN, 1)), 'opened')[0]!.items).toHaveLength(1);
  for (let i = 0; i <= SHOP_REACH; i++) w.sim.step(ANN, 4, false, 0); // down the screen
  const messages = Array.from({ length: 60 }, () => w.run()).flat().filter(({ to }) => to === ANN).map(({ message }) => message);
  expect(of(messages, 'closed').flatMap(({ ids }) => ids)).toEqual([BANK_BOX, 1]);
  expect([w.move(2, OUT), w.move(1, OUT), w.move(3, IN)]).toEqual(['gone', 'gone', 'far']);
  expect(of(w.open(), 'refused')[0]!.reason).toBe('far');
  expect(w.known.get(2)!.bag).toBe(1);
});

test('nothing in a box can be used from it, and it is shown only while open', () => {
  const w = world([item(1, 'sword', banked), item(2, 'bag', banked), item(3, 'sword', { owner: null, bag: 2 }), item(4, 'hammer')]);
  expect(w.arrival.flatMap(({ message }) => (message.type === 'items' ? message.items.map(({ id }) => id) : []))).toEqual([4]);
  expect(w.move(1, OUT)).toBe('gone');
  w.open();
  w.sim.trade(ANN, { type: 'trade', id: BOB });
  w.run();
  w.sim.trade(BOB, { type: 'trade', id: ANN });
  w.run();
  w.run();
  expect(of(w.after(ANN, () => w.sim.trade(ANN, { type: 'offer', id: 1, amount: 1 })), 'refused')).toHaveLength(1);
  w.after(ANN, () => w.sim.close(ANN, BANK_BOX));
  expect(w.move(1, OUT)).toBe('gone');
});

test('nobody sees or touches the box of another, whatever they send', () => {
  const w = world([item(1, 'gold', { ...banked, amount: 50 }), item(2, 'bag', banked), item(3, 'sword', { owner: null, bag: 2 }), item(4, 'gold', { owner: BOB, amount: 9 })]);
  w.open();
  w.sim.open(ANN, 2);
  w.run();
  expect(of(w.open(BOB), 'opened')).toEqual([{ type: 'opened', id: BANK_BOX, items: [] }]);
  const before = [1, 2, 3].map((id) => structuredClone(w.known.get(id)));
  for (const id of [1, 2, 3]) for (const to of [OUT, IN, { in: 'ground', x: 128, y: 128 }, { in: 'worn' }, { in: 'stack', id: 4 }] as Destination[]) expect(w.move(id, to, 1, BOB)).toBe('gone');
  for (const to of [{ in: 'stack', id: 1 }, { in: 'bag', id: 2, at: null }] as Destination[]) expect(w.move(4, to, 1, BOB)).toBe('gone');
  expect(of(w.after(BOB, () => w.sim.open(BOB, 2)), 'opened')).toEqual([]);
  expect([1, 2, 3].map((id) => w.known.get(id))).toEqual(before);
  // Nor is Bob told what Ann does there.
  expect(w.after(BOB, () => { w.sim.move(ANN, 1, 5, OUT); w.sim.move(ANN, 3, 1, OUT); }).filter(({ type }) => type === 'items' || type === 'gone' || type === 'opened')).toEqual([]);
});

test('what is offered in a trade cannot be banked meanwhile, nor a bag around it', () => {
  const w = world([item(1, 'sword'), item(2, 'bag'), item(3, 'gold', { amount: 5 })]);
  w.open();
  w.sim.trade(ANN, { type: 'trade', id: BOB });
  w.run();
  w.sim.trade(BOB, { type: 'trade', id: ANN });
  w.run();
  w.sim.trade(ANN, { type: 'offer', id: 1, amount: 1 });
  w.sim.trade(ANN, { type: 'offer', id: 3, amount: 2 });
  w.run();
  expect([w.move(1, IN), w.move(3, IN), w.move(2, IN)]).toEqual(['locked', 'locked', null]);
});

test('a ghost cannot open its box', () => {
  const w = world([item(1, 'gold', { ...banked, amount: 5 })], { change: ([ann]) => { ann!.health = 0; } });
  expect(w.open()).toEqual([{ type: 'refused', reason: 'ghost' }]);
  expect(w.move(1, OUT)).toBe('ghost');
});

test('after a death the corpse holds nothing from the box, which stays as it was and is closed', () => {
  const box = [item(1, 'gold', { ...banked, amount: 70 }), item(2, 'bag', banked), item(3, 'sword', { owner: null, bag: 2 })];
  const w = fightWorld({ items: [...box, item(4, 'log')], random: () => 0.2, change: ([ann]) => { ann!.health = 1; } });
  w.do(ANN, { type: 'attack', id: FOE });
  for (let i = 0; i < 2_000 && w.corpses().length === 0; i++) w.run();
  const [corpse] = w.corpses();
  expect(corpse!.corpse).toMatchObject({ of: 'person', owner: ANN });
  expect([...w.known.values()].filter(({ bag }) => bag === corpse!.id).map(({ id }) => id)).toEqual([4]);
  expect(box.map(({ id }) => w.known.get(id))).toEqual(box);
});

test('deleting a character removes its box with the bags in it, and the gold is logged', () => {
  const w = world([item(1, 'gold', { ...banked, amount: 70 }), item(2, 'bag', banked), item(3, 'gold', { owner: null, bag: 2, amount: 5 }), item(4, 'gold', { owner: BOB, banked: true })]);
  w.sim.remove(ANN);
  w.run();
  expect([...w.known.keys()]).toEqual([4]);
  expect(w.gold.map(({ amount, reason, who }) => [amount, reason, who]).sort()).toEqual([[-5, 'deleted', ANN], [-70, 'deleted', ANN]]);
});

test('no number of random moves in and out makes or loses anything, or gets past the limit', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  const upTo = (n: number) => Math.floor(random() * n);
  const w = world([
    ...Array.from({ length: 110 }, (_, i) => item(i + 1, 'sword', i % 2 ? banked : {})), ...Array.from({ length: 6 }, (_, i) => item(200 + i, 'bag')),
    item(210, 'gold', { amount: 500 }), item(211, 'log', { amount: 90 }), item(212, 'gold', { owner: BOB, amount: 300 }),
  ], { random });
  const totals = () => [...w.known.values()].reduce<Record<string, number>>((all, { kind, amount }) => ({ ...all, [kind]: (all[kind] ?? 0) + amount }), {});
  const before = totals();
  const refused: Record<string, number> = {};
  let most = 0;
  for (let i = 0; i < 6_000; i++) {
    const all = [...w.known.values()];
    const [one, other] = [all[upTo(all.length)]!, all[upTo(all.length)]!];
    const who = random() < 0.9 ? ANN : BOB;
    const at = random() < 0.5 ? null : { x: upTo(200), y: upTo(120) };
    w.sim.open(who, BANK_BOX);
    if (other.kind === 'bag') w.sim.open(who, other.id);
    const to: Destination = [IN, OUT, { in: 'bank', at }, { in: 'bag', id: other.id, at }, { in: 'stack', id: other.id }, IN, IN, { in: 'ground', x: 128, y: 128 }][upTo(8)] as Destination;
    const reason = w.move(one.id, to, random() < 0.5 ? one.amount : 1 + upTo(one.amount), who) ?? 'done';
    refused[reason] = (refused[reason] ?? 0) + 1;
    const counts = new Map<number, number>();
    for (let record of w.known.values()) {
      while (record.bag !== null) record = w.known.get(record.bag)!;
      if (record.banked) counts.set(record.owner!, (counts.get(record.owner!) ?? 0) + 1);
    }
    most = Math.max(most, ...counts.values());
    expect(totals()).toEqual(before);
  }
  expect(most).toBe(BANK_ITEMS);
  expect(refused.bankFull).toBeGreaterThan(20);
  expect(refused.done).toBeGreaterThan(1_000);
  expect(w.gold).toEqual([]);
});

test('only opening and closing can name the box, and no player can be called Banker', () => {
  const parse = (message: object) => parseClientMessage(JSON.stringify(message));
  expect(parse({ type: 'open', id: BANK_BOX })).toEqual({ type: 'open', id: BANK_BOX });
  expect(parse({ type: 'takeAll', id: BANK_BOX })).toBeNull();
  expect(parse({ type: 'move', id: 1, amount: 1, to: IN })).toMatchObject({ to: IN });
  expect(parse({ type: 'move', id: 1, amount: 1, to: { in: 'bank', at: { x: -1, y: 0 } } })).toBeNull();
  expect(isReservedName('The Banker')).toBe(true);
});
