import { expect, test } from 'vitest';
import { DAY_MS, FEE, NOTICE_MS, VENDOR_STAYS_MS, WEEK_MS } from '../shared/houses.ts';
import { looksFrom } from '../shared/looks.ts';
import { parseClientMessage, type ServerMessage } from '../shared/protocol.ts';
import { COLLAPSE_GRACE_MS, LINGER_MS, TICK_MS } from './simulation.ts';
import { item } from './test-fights.ts';
import { AMY, ANN, DOORSTEP, FAY, GUS, INSIDE, NAMES, REX, SAM, home } from './test-home.ts';

/** The first vendor of a world, and what Ann asks for a day. */
const V = 1, RENT = 20;
const MACE = 201;
const GOODS = [item(MACE, 'mace', { owner: SAM }), item(202, 'gold', { owner: SAM, amount: 500 }), item(203, 'gold', { owner: FAY, amount: 500 }), item(204, 'gold', { owner: ANN, amount: 500 })];
const ALL_GOLD = 1_500;
type World = ReturnType<typeof home>;
const rent = (amount = RENT) => ({ type: 'rent', id: 5, rent: amount }) as const;

/** Sam rents a spot in Ann's house and sells a mace there for 60. */
function leased({ gold = 0, spots = 1, ...change }: Parameters<typeof home>[0] & { gold?: number; spots?: number } = {}) {
  const w = home({ items: GOODS, ...change, house: { paid: 5 * WEEK_MS, ...change.house } });
  expect(w.ask(ANN, { type: 'let', spots, rent: RENT })).toBeNull();
  expect(w.ask(SAM, rent())).toBeNull();
  expect(w.open(SAM, -V)).toBeNull();
  expect(w.ask(SAM, { type: 'stock', id: V, item: MACE, amount: 1, price: 60, each: false })).toBeNull();
  if (gold) expect(w.ask(SAM, { type: 'leaveGold', id: V, amount: gold })).toBeNull();
  return w;
}
const goldOf = ({ known }: World, id: number) => [...known.values()].filter(({ kind, owner }) => kind === 'gold' && owner === id).reduce((sum, { amount }) => sum + amount, 0);
const tillOf = ({ known }: World) => [...known.values()].filter(({ kind, vendor }) => kind === 'gold' && vendor === V).reduce((sum, { amount }) => sum + amount, 0);
const houseOf = ({ houses }: World) => houses.get(5)!;
const vendorOf = (w: World) => houseOf(w)?.vendors?.find(({ id }) => id === V);
const said = (messages: { to: number; message: ServerMessage }[], who: number, type: ServerMessage['type']) => messages.filter(({ to, message }) => to === who && message.type === type).map(({ message }) => message);
const isLyingInside = (w: World) => { const { vendor, price, x, y, expires } = w.known.get(MACE)!; return vendor === null && price === null && x === INSIDE.x && y === INSIDE.y && expires !== null; };

test('the rent reaches the owner of the house and the fee leaves the world', () => {
  const w = leased({ gold: 100 });
  expect([goldOf(w, SAM), houseOf(w).earned]).toEqual([500 - RENT - 100, RENT]); // the first day is paid at once
  expect(w.money()).toEqual([ALL_GOLD - RENT, -RENT]);
  w.skip(DAY_MS);
  expect([tillOf(w), houseOf(w).earned]).toEqual([100 - RENT - FEE, 2 * RENT]);
  w.skip(2 * DAY_MS);
  expect([tillOf(w), houseOf(w).earned, vendorOf(w)!.idle]).toEqual([10, 4 * RENT, false]);
  expect([w.ask(SAM, { type: 'collectRent' }), w.ask(FAY, { type: 'collectRent' })]).toEqual(['homeless', 'homeless']);
  expect(w.ask(ANN, { type: 'collectRent' })).toBeNull();
  w.sim.command(ANN, { type: 'collectRent' }); // once
  w.run();
  expect([goldOf(w, ANN), houseOf(w).earned]).toEqual([500 + 4 * RENT, 0]);
  expect(w.money()).toEqual([ALL_GOLD - 3 * FEE, -3 * FEE]);
});

test('a spot is rented only inside, for the rent that was seen, one per character and as many as are offered', () => {
  const w = home({ items: [...GOODS, item(205, 'gold', { owner: GUS, amount: 500 })], at: { [FAY]: DOORSTEP }, here: [ANN, FAY, REX, SAM, GUS] });
  expect(w.ask(SAM, rent())).toBe('noSpot');
  expect(w.ask(ANN, { type: 'let', spots: 1, rent: RENT })).toBeNull();
  expect([w.ask(SAM, rent(RENT - 1)), w.ask(ANN, rent()), w.ask(FAY, rent()), w.ask(REX, rent()), w.ask(GUS, rent())]).toEqual(['newRent', 'ownSpot', 'indoors', 'poor', 'ghost']);
  expect(w.ask(SAM, { ...rent(), id: 6 })).toBe('gone');
  expect(w.money()).toEqual([2_000, 0]);
  expect([w.ask(SAM, rent()), w.ask(SAM, rent())]).toEqual([null, 'oneSpot']);
  const full = leased();
  expect(full.ask(FAY, rent())).toBe('noSpot');
  expect(full.ask(ANN, { type: 'let', spots: 2, rent: RENT })).toBeNull();
  expect(full.ask(FAY, rent())).toBe('occupied');
  expect([full.ask(ANN, { type: 'hire' }), full.ask(ANN, { type: 'let', spots: 3, rent: RENT })]).toEqual(['vendorsFull', 'vendorsFull']);
});

test('of two who rent the last spot at once, one gets it and the other keeps the gold', () => {
  const w = home({ items: GOODS, at: { [FAY]: { x: INSIDE.x + 1, y: INSIDE.y } } });
  w.ask(ANN, { type: 'let', spots: 1, rent: RENT });
  w.sim.command(FAY, rent());
  w.sim.command(SAM, rent());
  expect(said(w.run(), SAM, 'refused')).toMatchObject([{ reason: 'noSpot' }]);
  expect([goldOf(w, FAY), goldOf(w, SAM), houseOf(w).vendors!.map(({ renter }) => renter)]).toEqual([480, 500, [FAY]]);
});

test('the owner of the house cannot open, empty or reprice what a renter sells, only buy it', () => {
  const w = leased({ gold: 100, at: { [AMY]: INSIDE }, here: [ANN, AMY, FAY, REX, SAM, GUS] });
  const before = JSON.stringify([...w.known.values()]);
  for (const who of [ANN, AMY, FAY, REX]) {
    w.sim.open(who, -V);
    const told = w.run();
    expect(JSON.stringify(said(told, who, 'opened'))).not.toContain('gold');
    expect(said(told, who, 'ledger')).toEqual([]);
    expect([
      w.ask(who, { type: 'unstock', item: MACE, amount: 1 }), w.ask(who, { type: 'collectGold', id: V, amount: 1 }), w.ask(who, { type: 'stock', id: V, item: MACE, amount: 1, price: 1, each: false }),
      w.ask(who, { type: 'dress', id: V, name: 'Mine', looks: looksFrom(1) }), w.ask(who, { type: 'dismiss', id: V }), w.ask(who, { type: 'leaveGold', id: V, amount: 1 }),
    ]).toEqual(Array(6).fill('forbidden'));
  }
  expect(JSON.stringify([...w.known.values()])).toBe(before);
  expect(w.ask(ANN, { type: 'purchase', item: MACE, amount: 1, price: 60, each: false })).toBeNull();
  expect(tillOf(w)).toBe(160);
});

test('who rents and for how much is told only to the renter and the owner of the house', () => {
  const w = leased();
  w.sim.command(ANN, { type: 'let', spots: 2, rent: 30 });
  const told = w.run();
  const seen = (who: number) => said(told, who, 'houses').flatMap((message) => (message.type === 'houses' ? message.houses : []))[0]!;
  const rental = { renter: 'Sam', rent: RENT, ends: null }; // the new rent is not for a running agreement
  expect(seen(SAM).vendors).toMatchObject([{ yours: true, rental }]);
  expect(seen(ANN).vendors).toMatchObject([{ yours: false, rental }]);
  expect(seen(ANN).letting).toEqual({ spots: 2, rent: 30, earned: RENT });
  expect(seen(FAY).vendors![0]).not.toHaveProperty('rental');
  for (const who of [FAY, SAM]) {
    expect(seen(who).offer).toEqual({ free: 1, rent: 30 });
    expect(seen(who)).not.toHaveProperty('letting');
  }
  expect(JSON.stringify(seen(FAY))).not.toMatch(/Sam|renter|earned|farewells|"spots"/);
});

test('with a rented spot the house stays open and standing until the notice has passed', () => {
  const w = leased({ gold: 400 });
  const close = { type: 'house', open: false } as const;
  expect([w.ask(ANN, close), w.ask(ANN, { type: 'demolish' })]).toEqual(['rented', 'rented']);
  expect([w.ask(FAY, { type: 'notice', id: V }), w.ask(SAM, { type: 'notice', id: V }), w.ask(ANN, { type: 'notice', id: 9 })]).toEqual(['homeless', 'homeless', 'gone']);
  w.sim.command(ANN, { type: 'notice', id: V });
  expect(said(w.run(), SAM, 'houses')).toMatchObject([{ houses: [{ vendors: [{ rental: { ends: expect.any(Number) } }] }] }]);
  const { ends } = vendorOf(w)!;
  w.skip(DAY_MS);
  expect(w.ask(ANN, { type: 'notice', id: V })).toBeNull(); // a second one changes nothing
  expect(vendorOf(w)!.ends).toBe(ends);
  w.skip(NOTICE_MS - DAY_MS - 60_000);
  expect([w.ask(ANN, close), w.ask(ANN, { type: 'demolish' }), w.ask(FAY, rent())]).toEqual(['rented', 'rented', 'noSpot']);
  const told = w.skip(60_000);
  expect(vendorOf(w)).toBeUndefined();
  expect(said(told, SAM, 'vendorsLeft')).toEqual([{ type: 'vendorsLeft', names: ['Vendor'], notice: true }]);
  expect(said(told, ANN, 'vendorsLeft')).toEqual([]);
  expect(isLyingInside(w)).toBe(true);
  expect(houseOf(w).earned).toBe(8 * RENT); // the day it was rented and seven more, the last of which had just begun
  expect([w.ask(ANN, close), w.ask(ANN, { type: 'demolish' })]).toEqual([null, null]);
  expect(w.money()).toEqual([ALL_GOLD - 7 * FEE, -7 * FEE]); // the rent that waited lies before the door
});

test('a renter leaves at any time, once the vendor has nothing', () => {
  const w = leased();
  expect(w.ask(SAM, { type: 'dismiss', id: V })).toBe('stocked');
  expect([w.ask(SAM, { type: 'unstock', item: MACE, amount: 1 }), w.ask(SAM, { type: 'dismiss', id: V })]).toEqual([null, null]);
  expect(houseOf(w).vendors).toEqual([]);
  expect(w.ask(SAM, rent())).toBeNull(); // the spot is free again
  expect(w.ask(ANN, { type: 'house', open: false })).toBe('rented');
});

test('a renter who does not pay stops selling, leaves after a week and is told on coming back, also after a restart', () => {
  const w = leased({ gold: RENT + FEE - 1 });
  w.sim.disconnect(SAM);
  w.run(LINGER_MS + TICK_MS);
  w.skip(DAY_MS);
  expect([vendorOf(w)!.idle, tillOf(w), houseOf(w).earned]).toEqual([true, RENT + FEE - 1, RENT]);
  w.skip(VENDOR_STAYS_MS);
  expect([vendorOf(w), isLyingInside(w)]).toEqual([undefined, true]);
  const later = w.restart();
  later.join(NAMES[ANN - 1]!);
  later.join(NAMES[SAM - 1]!);
  const told = later.tick(w.now() + TICK_MS);
  expect(said(told, SAM, 'vendorsLeft')).toEqual([{ type: 'vendorsLeft', names: ['Vendor'] }]);
  expect(said(told, ANN, 'vendorsLeft')).toEqual([]);
  expect(later.takeChanges().houses).toMatchObject([{ farewells: [] }]);
});

test('when the house collapses, the goods, the gold and the rent that waited lie there', () => {
  const w = leased({ gold: 100, house: { paid: -14 * DAY_MS + 60_000 } });
  w.run(60_000 + COLLAPSE_GRACE_MS + 2_000);
  expect(w.houses.size).toBe(0);
  expect(isLyingInside(w)).toBe(true);
  const lying = [...w.known.values()].filter(({ kind, expires }) => kind === 'gold' && expires !== null).map(({ amount, x, y }) => ({ amount, x, y }));
  expect(lying).toEqual(expect.arrayContaining([{ amount: 100, ...INSIDE }, { amount: RENT, ...DOORSTEP }]));
  expect(w.money()).toEqual([ALL_GOLD, 0]);
});

test('spots are offered only in an open house, and not any more once it is closed', () => {
  const w = home({ items: GOODS, house: { open: false }, here: [ANN, FAY] });
  expect(w.ask(ANN, { type: 'let', spots: 1, rent: RENT })).toBe('private');
  w.ask(ANN, { type: 'house', open: true });
  expect(w.ask(ANN, { type: 'let', spots: 1, rent: RENT })).toBeNull();
  w.ask(ANN, { type: 'house', open: false });
  expect(houseOf(w).spots).toBe(0);
  expect(w.ask(FAY, rent())).toBe('noSpot');
});

test('the vendor of a deleted renter goes, and one who gets another name keeps it', () => {
  const w = leased();
  w.sim.rename(SAM, 'Sal');
  expect(JSON.stringify(said(w.run(), ANN, 'houses'))).toContain('"renter":"Sal"');
  w.sim.remove(SAM);
  w.run();
  expect([vendorOf(w), isLyingInside(w)]).toEqual([undefined, true]);
});

test('messages about rent are checked', () => {
  const parse = (message: object) => parseClientMessage(JSON.stringify(message));
  for (const good of [{ type: 'let', spots: 0, rent: 1 }, { type: 'let', spots: 4, rent: 10_000 }, rent(), { type: 'notice', id: 1 }, { type: 'collectRent' }]) expect(parse({ ...good, extra: 1 })).toEqual(good);
  for (const bad of [{ type: 'let', spots: 5, rent: 1 }, { type: 'let', spots: -1, rent: 1 }, { type: 'let', spots: 1, rent: 0 }, { type: 'let', spots: 1, rent: 10_001 }, rent(0), rent(1.5), { type: 'rent', rent: 5 }, { type: 'notice' }]) {
    expect(parse(bad), JSON.stringify(bad)).toBeNull();
  }
});
