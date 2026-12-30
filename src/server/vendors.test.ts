import { expect, test } from 'vitest';
import { DAY_MS, FEE, VENDOR_ITEMS, VENDOR_STAYS_MS, WEEK_MS, feeOwed } from '../shared/houses.ts';
import { looksFrom } from '../shared/looks.ts';
import { MAX_STACK } from '../shared/items.ts';
import { parseClientMessage, type ServerMessage } from '../shared/protocol.ts';
import { GROUND_MS, type ItemRecord } from './items.ts';
import { COLLAPSE_GRACE_MS, LINGER_MS, TICK_MS } from './simulation.ts';
import { item } from './test-fights.ts';
import { AMY, ANN, DOORSTEP, FAY, GUS, INSIDE, NAMES, REX, SAM, home } from './test-home.ts';

/** The first one of a world. */
const V = 1;
const MACE = 201, LOGS = 202, SACK = 203, HERS = 204, HIS = 205, FAYS = 206;
const GOODS = [
  item(MACE, 'mace', { material: 'copper', maker: 'Ann', durability: 30, maximum: 50 }), item(LOGS, 'log', { amount: 100 }), item(SACK, 'bag'),
  item(HERS, 'gold', { amount: 200 }), item(HIS, 'gold', { owner: SAM, amount: 500 }), item(FAYS, 'gold', { owner: FAY, amount: 500 }),
];
type World = ReturnType<typeof home>;

/** Ann has a vendor that sells a mace for 60 and logs for 2 each, and everyone looks at it. */
function shop({ gold = 0, stocked = true, ...change }: Parameters<typeof home>[0] & { gold?: number; stocked?: boolean } = {}) {
  const w = home({ items: GOODS, ...change });
  expect(w.ask(ANN, { type: 'hire' })).toBeNull();
  for (const who of change.here ?? [ANN, FAY, REX, SAM]) expect(w.open(who, -V)).toBeNull();
  if (stocked) {
    expect(w.ask(ANN, { type: 'stock', id: V, item: MACE, amount: 1, price: 60, each: false })).toBeNull();
    expect(w.ask(ANN, { type: 'stock', id: V, item: LOGS, amount: 100, price: 2, each: true })).toBeNull();
  }
  if (gold) expect(w.ask(ANN, { type: 'leaveGold', id: V, amount: gold })).toBeNull();
  return w;
}
const mace = { type: 'purchase', item: MACE, amount: 1, price: 60, each: false } as const;
const logs = (amount: number, price = 2) => ({ type: 'purchase', item: LOGS, amount, price, each: true } as const);
const goldOf = ({ known }: World, id: number) => [...known.values()].filter(({ kind, owner }) => kind === 'gold' && owner === id).reduce((sum, { amount }) => sum + amount, 0);
const tillOf = ({ known }: World) => [...known.values()].filter(({ kind, vendor }) => kind === 'gold' && vendor === V).reduce((sum, { amount }) => sum + amount, 0);
const vendorOf = ({ houses }: World) => houses.get(5)?.vendors?.find(({ id }) => id === V);
const said = (messages: { to: number; message: ServerMessage }[], who: number, type: ServerMessage['type']) => messages.filter(({ to, message }) => to === who && message.type === type).map(({ message }) => message);

test('of two who buy the last piece, one gets it and the other keeps the gold', () => {
  const w = shop();
  w.sim.command(FAY, mace);
  w.sim.command(SAM, mace);
  const messages = w.run();
  expect(said(messages, FAY, 'bought')).toEqual([{ type: 'bought', kind: 'mace', material: 'copper', amount: 1, gold: 60 }]);
  expect(said(messages, SAM, 'refused')).toMatchObject([{ reason: 'sold' }]);
  expect(w.known.get(MACE)).toMatchObject({ owner: FAY, vendor: null, price: null, maker: 'Ann', durability: 30, maximum: 50 });
  expect([goldOf(w, FAY), goldOf(w, SAM), tillOf(w)]).toEqual([440, 500, 60]);
  expect(w.money()).toEqual([1_200, 0]); // none was made or lost
});

test('a repair contract that is sold by a vendor stays what it was, and the buyer sees what it is for', () => {
  const written = { maker: 'Ann', repairs: { skill: 'tailoring' as const, level: 640 } };
  const w = home({ items: [...GOODS, item(210, 'contract', written), item(211, 'contract', { ...written, repairs: { skill: 'tailoring', level: 700 } })] });
  expect(w.ask(ANN, { type: 'hire' })).toBeNull();
  expect(w.open(SAM, -V)).toBeNull();
  expect(w.open(ANN, -V)).toBeNull();
  for (const id of [210, 211]) w.sim.command(ANN, { type: 'stock', id: V, item: id, amount: 1, price: 25, each: false });
  const shown = said(w.run(), SAM, 'items').flatMap((message) => (message.type === 'items' ? message.items : []));
  expect(shown).toMatchObject([{ id: 210, kind: 'contract', ...written }, { id: 211 }]); // never one pile
  expect(w.ask(SAM, { type: 'purchase', item: 210, amount: 1, price: 25, each: false })).toBeNull();
  expect(w.known.get(210)).toMatchObject({ owner: SAM, vendor: null, ...written });
});

test('a vendor sells a poisoned blade with its poison', () => {
  const w = home({ items: [...GOODS, item(210, 'dagger', { owner: ANN, doses: 3 })] });
  expect(w.ask(ANN, { type: 'hire' })).toBeNull();
  for (const who of [ANN, SAM]) expect(w.open(who, -V)).toBeNull();
  w.sim.command(ANN, { type: 'stock', id: V, item: 210, amount: 1, price: 25, each: false });
  const shown = said(w.run(), SAM, 'items').flatMap((message) => (message.type === 'items' ? message.items : []));
  expect(shown).toMatchObject([{ id: 210, doses: 3 }]);
  expect(w.ask(SAM, { type: 'purchase', item: 210, amount: 1, price: 25, each: false })).toBeNull();
  expect(w.known.get(210)).toMatchObject({ owner: SAM, vendor: null, doses: 3 });
});

test('for another price than the buyer saw, nothing is sold', () => {
  const w = shop();
  w.sim.command(ANN, { type: 'stock', id: V, item: MACE, amount: 1, price: 61, each: false });
  w.sim.command(SAM, mace); // on its way before the new price was seen
  expect(said(w.run(), SAM, 'refused')).toMatchObject([{ reason: 'repriced' }]);
  expect(w.ask(SAM, { ...mace, price: 61, each: true })).toBe('repriced');
  expect(w.ask(SAM, logs(5, 1))).toBe('repriced');
  expect([goldOf(w, SAM), tillOf(w), w.known.get(MACE)!.vendor]).toEqual([500, 0, V]);
  expect(w.ask(SAM, { ...mace, price: 61 })).toBeNull();
  // Who wants all for one price gets all, not what someone else left of it.
  expect(w.ask(ANN, { type: 'stock', id: V, item: LOGS, amount: 100, price: 150, each: false })).toBeNull();
  expect(w.ask(SAM, { type: 'purchase', item: LOGS, amount: 1, price: 150, each: false })).toBe('repriced');
  expect(w.ask(SAM, { type: 'purchase', item: LOGS, amount: 100, price: 150, each: false })).toBeNull();
  expect(goldOf(w, SAM)).toBe(500 - 61 - 150);
});

test('pieces are sold from a stack, and only for gold in the backpack and with room for them', () => {
  const w = shop();
  expect(w.ask(SAM, logs(30))).toBeNull();
  expect(w.ask(SAM, logs(71))).toBe('sold');
  expect(w.ask(SAM, logs(70))).toBeNull();
  expect([goldOf(w, SAM), tillOf(w)]).toEqual([300, 200]);
  expect([...w.known.values()].filter(({ kind, owner }) => kind === 'log' && owner === SAM).map(({ amount }) => amount)).toEqual([100]);
  expect(w.ask(REX, mace)).toBe('poor');
  const full = shop({ items: [...GOODS, ...Array.from({ length: 124 }, (_, i) => item(300 + i, 'dagger', { owner: SAM }))] });
  expect(full.ask(SAM, mace)).toBe('full');
  expect(goldOf(full, SAM)).toBe(500);
});

test('it sells while its owner is away, who finds the gold and a list of what was sold', () => {
  const w = shop();
  w.sim.disconnect(ANN);
  w.run(LINGER_MS + TICK_MS);
  expect(w.sim.everyone().find(({ id }) => id === ANN)).toBeUndefined();
  expect([w.ask(SAM, mace), w.ask(SAM, logs(10)), w.ask(FAY, logs(5))]).toEqual([null, null, null]);
  // Also when the server was started again in between.
  const later = w.restart();
  later.join(NAMES[ANN - 1]!);
  let now = w.now();
  const tick = () => later.tick(now += TICK_MS);
  tick();
  later.open(ANN, -V);
  const messages = tick();
  const sales = [{ kind: 'mace', material: 'copper', amount: 1, gold: 60 }, { kind: 'log', amount: 15, gold: 30 }];
  expect(said(messages, ANN, 'ledger')).toMatchObject([{ id: V, sales }]);
  expect(JSON.stringify(said(messages, ANN, 'ledger'))).not.toMatch(/Sam|Fay/); // it does not tell to whom
  later.command(ANN, { type: 'collectGold', id: V, amount: 90 });
  expect(said(tick(), ANN, 'refused')).toEqual([]);
  later.close(ANN, -V);
  tick();
  later.open(ANN, -V);
  expect(said(tick(), ANN, 'ledger')).toMatchObject([{ sales: [] }]);
});

test('the fee comes from its gold day by day, and out of the world', () => {
  const w = shop({ gold: 25, house: { paid: 5 * WEEK_MS } });
  expect(vendorOf(w)).toMatchObject({ idle: false });
  w.skip(DAY_MS);
  expect([tillOf(w), w.money()]).toEqual([25 - FEE, [1_200 - FEE, -FEE]]);
  w.run(100 * TICK_MS);
  expect(tillOf(w)).toBe(15); // once a day
  w.skip(DAY_MS);
  expect([tillOf(w), vendorOf(w)!.idle]).toEqual([5, false]);
  w.skip(DAY_MS); // 5 are not enough
  expect([tillOf(w), vendorOf(w)!.idle]).toEqual([5, true]);
  expect(w.money()).toEqual([1_200 - 2 * FEE, -2 * FEE]);
});

test('without its fee it stops selling and says so, until what is owed is paid', () => {
  const w = shop({ house: { paid: 5 * WEEK_MS } });
  const told = w.skip(DAY_MS);
  expect(told.find(({ to, message }) => to === SAM && message.type === 'houses')?.message).toMatchObject({ houses: [{ vendors: [{ id: V, idle: true }] }] });
  expect(w.ask(SAM, mace)).toBe('idle');
  w.skip(2 * DAY_MS);
  const { paid } = vendorOf(w)!;
  expect(feeOwed(paid - w.now())).toBe(3 * FEE);
  expect(w.ask(ANN, { type: 'leaveGold', id: V, amount: 3 * FEE - 1 })).toBeNull();
  expect(w.ask(SAM, mace)).toBe('idle');
  expect(w.ask(ANN, { type: 'leaveGold', id: V, amount: 1 })).toBeNull();
  w.run();
  expect(w.ask(SAM, mace)).toBeNull();
  expect(tillOf(w)).toBe(60);
});

test('after a week without its fee it leaves, what it had lies there for an hour, and its owner is told', () => {
  for (const isThere of [true, false]) {
    const w = shop({ house: { paid: 5 * WEEK_MS } });
    if (!isThere) {
      w.sim.disconnect(ANN);
      w.run(LINGER_MS + TICK_MS);
    }
    w.skip(DAY_MS + VENDOR_STAYS_MS - w.now() - 100 * TICK_MS);
    expect(vendorOf(w)).toBeDefined();
    const messages = w.run(200 * TICK_MS);
    expect(vendorOf(w)).toBeUndefined();
    expect(said(messages, SAM, 'vendorsLeft')).toEqual([]);
    expect(said(messages, ANN, 'vendorsLeft')).toEqual(isThere ? [{ type: 'vendorsLeft', names: ['Vendor'] }] : []);
    expect(w.known.get(MACE)).toMatchObject({ vendor: null, price: null, ...INSIDE });
    expect(w.known.get(MACE)!.expires! - w.now()).toBeGreaterThan(GROUND_MS - 201 * TICK_MS);
    if (isThere) continue;
    const later = w.restart();
    later.join(NAMES[AMY - 1]!); // any of the owner's characters
    expect(said(later.tick(w.now() + TICK_MS), AMY, 'vendorsLeft')).toEqual([{ type: 'vendorsLeft', names: ['Vendor'] }]);
    later.join(NAMES[ANN - 1]!);
    expect(said(later.tick(w.now() + 2 * TICK_MS), ANN, 'vendorsLeft')).toEqual([]); // once
  }
});

test('fees, stopping and leaving come on the same days across a restart', () => {
  const w = shop({ gold: 25, house: { paid: 5 * WEEK_MS } });
  w.skip(DAY_MS / 2);
  let now = w.now();
  let sim = w.restart();
  const states: [day: number, gold: number, state: string][] = [];
  for (let half = 2; half <= 22; half++) {
    sim.tick(now); // time passes from here on, not while no server runs
    sim.tick(now += DAY_MS / 2);
    const changes = sim.takeChanges();
    for (const record of changes.items) w.known.set(record.id, record);
    for (const id of changes.removedItems) w.known.delete(id);
    for (const record of changes.houses!) w.houses.set(record.id, record);
    if (half % 2 === 0) states.push([half / 2, tillOf(w), vendorOf(w) ? vendorOf(w)!.idle ? 'idle' : 'sells' : 'left']);
    sim = w.restart(now);
  }
  const at = (day: number) => states.find(([one]) => one === day)!.slice(1);
  expect([at(1), at(2), at(3), at(9), at(11)]).toEqual([[15, 'sells'], [5, 'sells'], [5, 'idle'], [5, 'idle'], [0, 'left']]);
});

test('only its owner takes goods and gold, sets prices, changes and dismisses it', () => {
  const own = { ...item(400, 'dagger'), owner: null as number | null };
  for (const who of [FAY, REX, SAM, GUS]) {
    const w = shop({ gold: 50, items: [...GOODS, { ...own, owner: who === GUS ? SAM : who }] });
    if (who === GUS) expect(w.open(GUS, -V)).toBe('ghost');
    const before = JSON.stringify([...w.known.values()]);
    const answers = [
      w.ask(who, { type: 'unstock', item: MACE, amount: 1 }), w.ask(who, { type: 'collectGold', id: V, amount: 1 }), w.ask(who, { type: 'stock', id: V, item: MACE, amount: 1, price: 1, each: false }),
      w.ask(who, { type: 'stock', id: V, item: 400, amount: 1, price: 1, each: false }), w.ask(who, { type: 'leaveGold', id: V, amount: 1 }),
      w.ask(who, { type: 'dress', id: V, name: 'Mine', looks: looksFrom(1) }), w.ask(who, { type: 'dismiss', id: V }),
      // Nor in the way things are taken from bags and the ground.
      w.take(who, MACE),
    ];
    expect(new Set(answers.slice(0, 7))).toEqual(new Set([who === GUS ? 'ghost' : 'forbidden']));
    expect(answers[7]).not.toBeNull();
    expect(JSON.stringify([...w.known.values()])).toBe(before);
    expect(vendorOf(w)).toMatchObject({ name: 'Vendor' });
  }
  const w = shop({ gold: 50, at: { [AMY]: INSIDE }, here: [ANN, AMY, SAM] });
  expect(w.ask(AMY, { type: 'unstock', item: LOGS, amount: 40 })).toBeNull(); // the other character of the account
  expect(w.ask(AMY, { type: 'collectGold', id: V, amount: 1_000 })).toBeNull(); // as much as there is
  expect([goldOf(w, AMY), tillOf(w), w.known.get(LOGS)!.amount]).toEqual([50, 0, 60]);
});

test('others do not see its gold or what it sold', () => {
  const w = shop({ gold: 50 });
  w.sim.command(SAM, mace);
  const told = w.run();
  expect(said(told, SAM, 'ledger')).toEqual([]);
  expect(said(told, FAY, 'gone')).toEqual([{ type: 'gone', ids: [MACE] }]);
  expect(JSON.stringify(said(told, FAY, 'items'))).not.toContain('gold');
  w.sim.close(FAY, -V);
  w.sim.open(FAY, -V);
  w.sim.close(ANN, -V);
  w.sim.open(ANN, -V);
  const opened = w.run();
  const kinds = (who: number) => said(opened, who, 'opened').flatMap((message) => (message.type === 'opened' ? message.items.map(({ kind }) => kind) : []));
  expect(kinds(FAY)).toEqual(['log']);
  expect(kinds(ANN).sort()).toEqual(['gold', 'log']);
});

test('a house holds two or four vendors, one on a tile, and a vendor holds 40 things', () => {
  const w = home({ items: GOODS, at: { [AMY]: { x: INSIDE.x + 1, y: INSIDE.y }, [REX]: DOORSTEP }, here: [ANN, AMY, FAY, REX, SAM] });
  expect([w.ask(FAY, { type: 'hire' }), w.ask(REX, { type: 'hire' })]).toEqual(['outside', 'outside']);
  expect([w.ask(ANN, { type: 'hire' }), w.ask(ANN, { type: 'hire' }), w.ask(AMY, { type: 'hire' }), w.ask(AMY, { type: 'hire' })]).toEqual([null, 'occupied', null, 'vendorsFull']);
  expect(home({ at: { [ANN]: DOORSTEP } }).ask(ANN, { type: 'hire' })).toBe('outside');
  const daggers = Array.from({ length: VENDOR_ITEMS }, (_, i) => item(300 + i, 'dagger'));
  const full = shop({ stocked: false, items: [...GOODS, ...daggers] });
  for (const { id } of daggers) expect(full.ask(ANN, { type: 'stock', id: V, item: id, amount: 1, price: 5, each: false })).toBeNull();
  expect(full.ask(ANN, { type: 'stock', id: V, item: MACE, amount: 1, price: 5, each: false })).toBe('vendorFull');
  expect(full.ask(ANN, { type: 'stock', id: V, item: 300, amount: 1, price: 9, each: false })).toBeNull(); // another price takes no room
  expect(full.ask(ANN, { type: 'leaveGold', id: V, amount: 50 })).toBeNull(); // nor does gold
});

test('it takes no gold, no full bags, nothing worn and nothing that is not there', () => {
  const w = shop({ stocked: false, items: [...GOODS, item(400, 'dagger', { bag: SACK, owner: null }), item(401, 'platehelm', { slot: 'head' }), item(402, 'dagger', { owner: SAM })] });
  const stock = (id: number, amount = 1) => w.ask(ANN, { type: 'stock', id: V, item: id, amount, price: 5, each: false });
  expect([stock(HERS), stock(SACK), stock(401), stock(402), stock(999), stock(LOGS, 101)]).toEqual(['unwanted', 'filled', 'takeoff', 'gone', 'gone', 'gone']);
  expect(w.take(ANN, 400)).not.toBeNull(); // the bag is shut
  expect([w.open(ANN, SACK), stock(400), stock(SACK)]).toEqual([null, null, null]); // from the bag, and then the bag
});

test('alike pieces for one price are one stack', () => {
  const w = shop({ stocked: false, items: [...GOODS, item(400, 'log', { amount: 50 })] });
  const stock = (id: number, amount: number, price: number) => w.ask(ANN, { type: 'stock', id: V, item: id, amount, price, each: true });
  expect([stock(LOGS, 60, 2), stock(LOGS, 40, 2), stock(400, 50, 3)]).toEqual([null, null, null]);
  const sold = [...w.known.values()].filter(({ vendor }) => vendor === V);
  expect(sold.map(({ amount, price }) => [amount, price]).sort()).toEqual([[100, 2], [50, 3]].sort());
});

test('it is seen into only from nearby and inside, and closes for whoever walks away', () => {
  const w = shop({ at: { [REX]: DOORSTEP }, house: { open: false }, here: [ANN, FAY] });
  w.sim.join(NAMES[REX - 1]!);
  w.sim.join(NAMES[SAM - 1]!);
  w.run();
  expect(w.open(REX, -V)).toBe('far'); // the door is closed to them
  expect(w.open(FAY, -99)).toBe('gone');
  expect(w.ask(ANN, { type: 'house', unfriend: 'Fay' })).toBeNull(); // and put out
  w.run();
  expect(w.ask(FAY, mace)).toBe('far');
});

test('a vendor gets a name and looks, and can be sent away once it has nothing', () => {
  const w = shop({ gold: 20 });
  w.sim.command(ANN, { type: 'dress', id: V, name: 'Bea', looks: looksFrom(3) });
  expect(said(w.run(), SAM, 'houses')).toMatchObject([{ houses: [{ vendors: [{ id: V, name: 'Bea', looks: looksFrom(3), ...INSIDE }] }] }]);
  expect([w.ask(ANN, { type: 'demolish' }), w.ask(ANN, { type: 'dismiss', id: V })]).toEqual(['vendors', 'stocked']);
  w.ask(ANN, { type: 'unstock', item: MACE, amount: 1 });
  w.ask(ANN, { type: 'unstock', item: LOGS, amount: 100 });
  expect(w.ask(ANN, { type: 'dismiss', id: V })).toBe('stocked');
  w.ask(ANN, { type: 'collectGold', id: V, amount: 20 });
  w.sim.command(ANN, { type: 'dismiss', id: V });
  expect(said(w.run(), SAM, 'closed')).toEqual([{ type: 'closed', ids: [-V] }]);
  expect([vendorOf(w), w.ask(ANN, { type: 'demolish' })]).toEqual([undefined, null]);
});

test('when the house collapses, goods and gold of its vendors lie there for an hour', () => {
  const w = shop({ gold: 50, house: { paid: -14 * DAY_MS + 60_000 } });
  w.run(60_000 + COLLAPSE_GRACE_MS + 2_000);
  expect(w.houses.size).toBe(0);
  const lying = [...w.known.values()].filter(({ expires }) => expires !== null);
  expect(lying.map(({ kind, amount, vendor, price, x, y }: ItemRecord) => [kind, amount, vendor, price, x, y])).toEqual(
    expect.arrayContaining([['mace', 1, null, null, INSIDE.x, INSIDE.y], ['log', 100, null, null, INSIDE.x, INSIDE.y], ['gold', 50, null, null, INSIDE.x, INSIDE.y]]),
  );
  expect(w.money()).toEqual([1_200, 0]);
  expect(w.take(SAM, MACE)).toBeNull();
});

test('messages for vendors are checked', () => {
  const parse = (message: object) => parseClientMessage(JSON.stringify(message));
  const good = [
    { type: 'hire' }, { type: 'dress', id: 1, name: 'Bea', looks: looksFrom(1) }, { type: 'dismiss', id: 1 }, { type: 'stock', id: 1, item: 2, amount: 3, price: 4, each: true },
    { type: 'unstock', item: 2, amount: 3 }, { type: 'leaveGold', id: 1, amount: 5 }, { type: 'collectGold', id: 1, amount: 5 }, mace, { type: 'open', id: -7 }, { type: 'close', id: -7 },
  ];
  for (const message of good) expect(parse({ ...message, extra: 1 })).toEqual(message);
  for (const bad of [
    { ...mace, price: 0 }, { ...mace, price: 1.5 }, { ...mace, price: 1_000_001 }, { ...mace, each: 1 }, { ...mace, amount: 0 }, { ...mace, amount: MAX_STACK + 1 }, { type: 'purchase', item: 1, amount: 1 },
    { type: 'stock', item: 2, amount: 3, price: 4, each: true }, { type: 'dress', id: 1, name: '<b>', looks: looksFrom(1) }, { type: 'dress', id: 1, name: 'Bea', looks: {} }, { type: 'dismiss', id: -1 },
    { type: 'collectGold', id: 1, amount: -5 }, { type: 'leaveGold', id: 1, amount: 0 }, { type: 'open', id: -1.5 }, { type: 'move', id: -7, amount: 1, to: { in: 'pack', at: null } },
  ]) expect(parse(bad), JSON.stringify(bad)).toBeNull();
});
