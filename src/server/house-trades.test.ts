import { expect, test } from 'vitest';
import { DAY_MS, NEGLECT_MS, WEEK_MS } from '../shared/houses.ts';
import { parseClientMessage, type ServerMessage } from '../shared/protocol.ts';
import { TICK_MS, type HouseRecord } from './simulation.ts';
import { item } from './test-fights.ts';
import { AMY, ANN, BAG, DOORSTEP, FAY, GOLD, GUS, HERS, HOUSE, INSIDE, REX, SAM, SWORD, home } from './test-home.ts';

const HOUSE_ID = 5, PRICE = 300;
/** The accounts of these, as `home` gives them out. */
const HIS = 20 + SAM;
type View = Extract<ServerMessage, { type: 'trade' }>;
type Told = { to: number; message: ServerMessage }[];

/** In the house a bag with 50 gold and a sword are fixed, and a mace lies loose. Sam can pay. */
const THINGS = [
  item(BAG, 'bag', { owner: null, ...INSIDE, fixed: 'owner' }), item(GOLD, 'gold', { owner: null, bag: BAG, amount: 50 }),
  item(SWORD, 'sword', { owner: null, ...INSIDE, fixed: 'everyone' }), item(103, 'mace', { owner: null, ...INSIDE, expires: 3.6e6 }),
  item(200, 'gold', { owner: SAM, amount: PRICE }),
];

/** Ann and Sam trade at her house. */
function deal(options: Parameters<typeof home>[0] = {}) {
  const w = home({ items: THINGS, ...options });
  const seen = new Map<number, View>();
  const ended: [number, string][] = [];
  const refused: [number, string][] = [];
  const read = (told: Told) => {
    for (const { to, message } of told) {
      if (message.type === 'trade') seen.set(to, message);
      if (message.type === 'tradeEnded') ended.push([to, message.reason]);
      if (message.type === 'refused') refused.push([to, message.reason]);
    }
    return told;
  };
  const run = (ms = TICK_MS) => read(w.run(ms));
  const skip = (ms: number) => read(w.skip(ms));
  /** What was refused to whom since the last time. */
  const refusals = () => refused.splice(0);
  const put = (who: number = ANN, on = true) => { w.sim.trade(who, { type: 'offerHouse', on }); run(); };
  const pay = (amount = PRICE) => { w.sim.trade(SAM, { type: 'offer', id: 200, amount }); run(); };
  const accept = (who: number) => { w.sim.trade(who, { type: 'accept', version: seen.get(who)!.version }); return run(); };
  const house = () => w.houses.get(HOUSE_ID) as HouseRecord;
  const offered = (who: number = SAM) => seen.get(who)![who === SAM ? 'theirs' : 'yours'].house;
  w.sim.trade(ANN, { type: 'trade', id: SAM });
  w.sim.trade(SAM, { type: 'trade', id: ANN });
  run();
  return { ...w, run, skip, put, pay, accept, house, offered, ended, refusals, seen };
}

test('house and gold change hands together, with all that is fixed', () => {
  const w = deal();
  w.put();
  w.pay();
  expect(w.offered()).toMatchObject({ name: 'Nook', size: 'small', inside: [{ kind: 'bag', amount: 1 }, { kind: 'gold', amount: 50 }, { kind: 'sword', amount: 1 }] });
  expect(w.offered(ANN)).toEqual(w.offered());
  w.accept(SAM);
  expect([w.ended, w.house().account]).toEqual([[], HERS]);
  const told = w.accept(ANN);
  expect(w.ended).toEqual([[ANN, 'done'], [SAM, 'done']]);
  expect(w.house()).toMatchObject({ account: HIS, name: 'House of Sam', builder: 'Ann', open: true, friends: [], paid: HOUSE.paid });
  expect(w.known.get(200)).toMatchObject({ owner: ANN, amount: PRICE });
  const views = (who: number) => told.flatMap(({ to, message }) => (to === who && message.type === 'houses' ? message.houses : [])).at(-1);
  expect([views(ANN)!.yours, views(SAM)!.yours, views(SAM)!.friends, views(FAY)!.friend]).toEqual([false, true, [], false]);
  // What was for its owner only is now for Sam, and Ann has lost it.
  expect([w.open(SAM), w.open(ANN), w.fix(SWORD, null), w.fix(SWORD, null, SAM)]).toEqual([null, 'forbidden', 'outside', null]);
  const again = w.restart();
  expect([again.houseOf(HIS)?.id, again.houseOf(HERS)]).toEqual([HOUSE_ID, null]);
});

test('a house can be given away, and who may not be inside any more is put out', () => {
  const w = deal({ house: { open: false }, at: { [SAM]: { x: DOORSTEP.x, y: DOORSTEP.y } } });
  w.put();
  w.accept(ANN);
  w.accept(SAM);
  expect(w.house()).toMatchObject({ account: HIS, open: false });
  w.run();
  expect([w.placeOf(ANN), w.placeOf(FAY)]).toEqual([DOORSTEP, DOORSTEP]);
});

test('only its owner can offer a house, and only while both are at it', () => {
  const w = deal();
  w.put(SAM);
  expect(w.refusals()).toEqual([[SAM, 'homeless']]);
  const apart = deal({ at: { [ANN]: { x: 90, y: 90 }, [SAM]: { x: 91, y: 90 } } });
  apart.put();
  expect(apart.refusals()).toEqual([[ANN, 'far']]);
  const none = home({ items: THINGS });
  none.sim.trade(ANN, { type: 'offerHouse', on: true });
  expect(none.run().filter(({ message }) => message.type === 'refused')).toEqual([{ to: ANN, message: { type: 'refused', reason: 'over' } }]);
  // Three steps from the door is at the house, four is not.
  const edge = deal({ at: { [ANN]: { x: DOORSTEP.x, y: DOORSTEP.y + 2 }, [SAM]: { x: DOORSTEP.x, y: DOORSTEP.y + 4 } } });
  edge.put();
  expect(edge.refusals()).toEqual([[ANN, 'apart']]);
  const leaves = deal({ at: { [ANN]: { x: DOORSTEP.x, y: DOORSTEP.y + 2 }, [SAM]: { x: DOORSTEP.x, y: DOORSTEP.y + 3 } } });
  leaves.put();
  leaves.accept(ANN);
  leaves.sim.step(SAM, 4, false, 0); // down the screen
  leaves.run(1_500);
  expect([leaves.offered(), leaves.refusals(), leaves.ended]).toEqual([undefined, [[ANN, 'apart']], []]);
  expect(leaves.house().account).toBe(HERS);
});

test('taking the house back, or any change to what is in it, takes back both acceptances', () => {
  const w = deal();
  w.put();
  w.accept(SAM);
  expect(w.seen.get(ANN)!.theirs.accepted).toBe(true);
  w.put(ANN, false);
  expect([w.offered(), w.seen.get(ANN)!.theirs.accepted]).toEqual([undefined, false]);
  w.put();
  w.accept(SAM);
  // At the last moment, and both in one tick.
  expect(w.open(ANN)).toBeNull();
  w.sim.move(ANN, GOLD, 50, { in: 'pack', at: null });
  w.accept(ANN);
  w.accept(ANN);
  expect([w.ended, w.house().account]).toEqual([[], HERS]);
  expect(w.offered()!.inside).toEqual([{ kind: 'bag', amount: 1 }, { kind: 'sword', amount: 1 }]);
  w.accept(SAM);
  expect(w.house().account).toBe(HIS);
});

test('another sword in the place of the first counts as a change, and both are told without pressing anything', () => {
  const w = deal({ items: [...THINGS, item(104, 'sword', { owner: ANN })] });
  w.put();
  const { version } = w.seen.get(SAM)!;
  expect(w.fix(SWORD, null)).toBeNull();
  w.sim.move(ANN, 104, 1, { in: 'ground', ...INSIDE });
  w.run();
  expect(w.fix(104, 'everyone')).toBeNull();
  w.run(1_500);
  expect(w.seen.get(SAM)!.version).toBeGreaterThan(version);
  expect(w.refusals()).toEqual([]);
});

test('whoever has a house cannot accept another, and only they are told', () => {
  const w = deal();
  // Of the same account, whoever of it built it.
  w.sim.putUp({ ...HOUSE, x: 80, y: 80, builder: 'Sid', account: HIS, friends: [] });
  w.put();
  w.pay();
  w.accept(ANN);
  const told = w.accept(SAM);
  expect(w.refusals()).toEqual([[SAM, 'oneHouse']]);
  expect(told.filter(({ to, message }) => to === ANN && (message.type === 'trade' || message.type === 'refused'))).toEqual([]);
  expect([w.ended, w.house().account]).toEqual([[], HERS]);
  // One who accepted first and has a house by the time the other does.
  const late = deal();
  late.put();
  late.accept(SAM);
  late.sim.putUp({ ...HOUSE, x: 80, y: 80, builder: 'Sam', account: HIS, friends: [] });
  late.accept(ANN);
  expect([late.refusals(), late.ended, late.house().account]).toEqual([[[SAM, 'oneHouse']], [], HERS]);
});

test('vendors of the owner must be sent away first, also when one comes later', () => {
  const w = deal();
  expect(w.ask(ANN, { type: 'hire' })).toBeNull();
  w.put();
  expect([w.refusals(), w.offered()]).toEqual([[[ANN, 'vendors']], undefined]);
  const later = deal();
  later.put();
  later.accept(SAM);
  expect(later.ask(ANN, { type: 'hire' })).toBeNull();
  later.accept(ANN);
  expect([later.refusals(), later.offered(), later.house().account]).toEqual([[[ANN, 'vendors']], undefined, HERS]);
});

const GOODS = [...THINGS, item(201, 'mace', { owner: REX }), item(202, 'gold', { owner: REX, amount: 200 }), item(203, 'gold', { owner: GUS, amount: 1 })];

test('rented spots go on, and the new owner gets the rent, also what was waiting', () => {
  const w = deal({ items: GOODS, house: { paid: 5 * WEEK_MS } });
  expect([w.ask(ANN, { type: 'let', spots: 2, rent: 20 }), w.ask(REX, { type: 'rent', id: HOUSE_ID, rent: 20 }), w.open(REX, -1)]).toEqual([null, null, null]);
  expect([w.ask(REX, { type: 'stock', id: 1, item: 201, amount: 1, price: 60, each: false }), w.ask(REX, { type: 'leaveGold', id: 1, amount: 100 })]).toEqual([null, null]);
  w.put();
  expect(w.offered()).toMatchObject({ rents: [20], earned: 20 });
  w.accept(ANN);
  w.accept(SAM);
  expect(w.house()).toMatchObject({ account: HIS, spots: 2, rent: 20, earned: 20, vendors: [{ id: 1, renter: REX, rent: 20 }] });
  expect(w.known.get(201)).toMatchObject({ vendor: 1, price: 60 });
  w.skip(DAY_MS);
  expect([w.house().earned, w.ask(ANN, { type: 'collectRent' }), w.ask(SAM, { type: 'collectRent' })]).toEqual([40, 'homeless', null]);
});

test('the spot that the buyer rents becomes their own and costs no rent', () => {
  const w = deal({ house: { paid: 5 * WEEK_MS } });
  expect([w.ask(ANN, { type: 'let', spots: 1, rent: 20 }), w.ask(SAM, { type: 'rent', id: HOUSE_ID, rent: 20 })]).toEqual([null, null]);
  w.put();
  w.accept(ANN);
  w.accept(SAM);
  expect(w.house()).toMatchObject({ account: HIS, spots: 0 });
  const [vendor] = w.house().vendors!;
  expect([vendor!.renter, vendor!.rent, vendor!.ends]).toEqual([undefined, undefined, undefined]);
  expect([w.open(SAM, -1), w.ask(SAM, { type: 'dismiss', id: 1 })]).toEqual([null, null]);
});

test('a neglected house can be offered, and drops out when it collapses', () => {
  const w = deal({ house: { paid: -NEGLECT_MS + DAY_MS }, graceMs: 0 });
  w.put();
  w.pay();
  w.accept(SAM);
  w.skip(DAY_MS);
  w.run(1_500);
  expect(w.houses.has(HOUSE_ID)).toBe(false);
  expect([w.offered(), w.seen.get(ANN)!.theirs.accepted]).toEqual([undefined, false]);
  w.accept(ANN);
  expect(w.ended).toEqual([]);
});

test('no room for what comes back means that the house stays too', () => {
  const full = Array.from({ length: 125 }, (_, i) => item(300 + i, 'dagger', { owner: ANN }));
  const w = deal({ items: [...THINGS, ...full] });
  w.put();
  w.pay(PRICE - 1);
  w.accept(ANN);
  w.accept(SAM);
  expect([w.house().account, w.ended]).toEqual([HERS, []]);
  expect(w.refusals()).toEqual([[ANN, 'full'], [SAM, 'crowded']]);
});

test('offering a house is read strictly', () => {
  expect(parseClientMessage('{"type":"offerHouse","on":true}')).toEqual({ type: 'offerHouse', on: true });
  for (const on of ['1', 'null', '"yes"']) expect(parseClientMessage(`{"type":"offerHouse","on":${on}}`)).toBeNull();
});

test('the other character of the seller has lost the house too', () => {
  const w = deal();
  w.put();
  w.accept(ANN);
  w.accept(SAM);
  w.sim.join('Amy');
  const list = w.run().flatMap(({ to, message }) => (to === AMY && message.type === 'houses' ? message.houses : []));
  expect(list.map(({ yours }) => yours)).toEqual([false]);
});
