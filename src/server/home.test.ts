import { expect, test } from 'vitest';
import { DAY_MS, FIXED_ITEMS, NEGLECT_MS, UPKEEP, WEEK_MS, conditionOf, doorstepOf, type Site } from '../shared/houses.ts';
import type { Access } from '../shared/items.ts';
import { parseClientMessage, type ClientMessage, type Refusal, type ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import type { Direction, Point } from '../shared/tiles.ts';
import type { Ground } from '../shared/world-map.ts';
import { GROUND_MS, type ItemRecord } from './items.ts';
import { COLLAPSE_GRACE_MS, Simulation, TICK_MS, type HouseRecord } from './simulation.ts';
import { FOE, item, lair } from './test-fights.ts';
import { character } from './test-people.ts';

/** Ann owns the house, Amy is her other character, Fay a friend, Rex a former friend, Sam a stranger, and Gus the ghost of a friend. */
const [ANN, AMY, FAY, REX, SAM, GUS] = [1, 2, 3, 4, 5, 6] as const;
const NAMES = ['Ann', 'Amy', 'Fay', 'Rex', 'Sam', 'Gus'];
const HERS = 7;
const SITE = { x: 60, y: 60, size: 'small', design: 'log', door: 'S' } as const satisfies Site;
const DOORSTEP = doorstepOf(SITE);
const INSIDE = { x: DOORSTEP.x, y: DOORSTEP.y - 1 };
const HOUSE: HouseRecord = { ...SITE, id: 5, name: 'Nook', builder: 'Ann', account: HERS, open: true, friends: [FAY, GUS], paid: WEEK_MS };
const BAG = 100, GOLD = 101, SWORD = 102;
const THINGS = [item(BAG, 'bag', { owner: null, ...INSIDE, expires: GROUND_MS }), item(GOLD, 'gold', { owner: null, bag: BAG, amount: 50 }), item(SWORD, 'sword', { owner: null, ...INSIDE, expires: GROUND_MS })];

function home({ items = THINGS, house = {}, at = {}, health = {}, map = testMap(), graceMs, here = [ANN, FAY, REX, SAM, GUS] }: {
  items?: ItemRecord[]; house?: Partial<HouseRecord> | null; at?: Record<number, Point>; health?: Record<number, number>; map?: Ground; graceMs?: number; here?: number[];
} = {}) {
  const characters = NAMES.map((name, i) => {
    const id = i + 1;
    return { ...character(id, name), account: id === AMY ? HERS : id === ANN ? HERS : 20 + id, ...INSIDE, ...at[id], ...(id === GUS && { health: 0 }), ...(health[id] !== undefined && { health: health[id] }) };
  });
  const world = { characters, items, houses: house ? [{ ...HOUSE, ...house }] : [] };
  const sim = new Simulation({ random: Math.random, map, graceMs, ...world });
  const known = new Map(items.map((record) => [record.id, record]));
  const houses = new Map(world.houses.map((record) => [record.id, record]));
  let now = 0;
  let gold = 0;
  const run = (ms = TICK_MS) => {
    const messages: { to: number; message: ServerMessage }[] = [];
    for (const end = now + ms; now < end;) messages.push(...sim.tick(now += TICK_MS));
    return sync(messages);
  };
  /** Lets much time pass at once. */
  const skip = (ms: number) => sync(sim.tick(now += ms));
  const sync = (messages: { to: number; message: ServerMessage }[]) => {
    const changes = sim.takeChanges();
    gold += changes.gold.reduce((sum, { amount }) => sum + amount, 0);
    for (const record of changes.items) known.set(record.id, record);
    for (const id of changes.removedItems) known.delete(id);
    for (const record of changes.houses!) houses.set(record.id, record);
    for (const id of changes.removedHouses!) houses.delete(id);
    for (const record of changes.characters) characters[record.id - 1] = record as typeof characters[number];
    return messages;
  };
  for (const id of here) sim.join(NAMES[id - 1]!);
  run();
  const refusal = (id: number): Refusal | null => {
    const answer = run().find(({ to, message }) => to === id && message.type === 'refused')?.message;
    return answer?.type === 'refused' ? answer.reason : null;
  };
  /** Why something was refused, or null when it worked. */
  const ask = (id: number, message: ClientMessage & { type: 'house' | 'evict' | 'upkeep' | 'fix' | 'demolish' }) => (sim.command(id, message), refusal(id));
  const fix = (thing: number, access: Access | null, who: number = ANN) => ask(who, { type: 'fix', id: thing, access });
  const open = (id: number, bag = BAG) => (sim.open(id, bag), refusal(id));
  const take = (id: number, thing: number, amount = 1) => (sim.move(id, thing, amount, { in: 'pack', at: null }), refusal(id));
  const put = (id: number, thing: number, bag = BAG, amount = 1) => (sim.move(id, thing, amount, { in: 'bag', id: bag, at: null }), refusal(id));
  const placeOf = (id: number) => { const { x, y } = sim.everyone().find((one) => one.id === id)!; return { x, y }; };
  /** The same world, loaded again from what was saved. */
  const restart = () => new Simulation({ random: Math.random, map: testMap(), characters, items: [...known.values()], houses: [...houses.values()], time: now - TICK_MS });
  /** All gold that exists, and what was made of it or destroyed since the beginning. */
  const money = () => [[...known.values()].reduce((sum, { kind, amount }) => sum + (kind === 'gold' ? amount : 0), 0), gold];
  return { sim, run, skip, money, ask, fix, open, take, put, placeOf, now: () => now - TICK_MS, known, houses, restart };
}

test('a fixed bag is for whom its owner says, and nobody else can open it, put in or take out', () => {
  const allowed: Record<Access, number[]> = { owner: [ANN, AMY], friends: [ANN, AMY, FAY], everyone: [ANN, AMY, FAY, REX, SAM] };
  for (const access of ['owner', 'friends', 'everyone'] as const) {
    for (const who of [ANN, AMY, FAY, REX, SAM, GUS]) {
      const own = item(200, 'arrow', { owner: who, amount: 5 });
      // Two characters of one account are never in the world together, but the rules do not depend on that.
      const w = home({ items: [...THINGS, own], here: [ANN, AMY, FAY, REX, SAM, GUS], house: { friends: [FAY, GUS, REX] } });
      expect(w.ask(ANN, { type: 'house', unfriend: 'Rex' })).toBeNull();
      expect(w.fix(BAG, access)).toBeNull();
      const can = allowed[access].includes(who);
      const no = who === GUS ? 'ghost' : 'forbidden';
      const what = `${NAMES[who - 1]} at a bag for ${access}`;
      expect(w.put(who, 200), what).toBe(can ? null : no);
      expect(w.open(who), what).toBe(can ? null : no);
      expect(w.take(who, GOLD, 20), what).toBe(can ? null : who === GUS ? 'ghost' : 'gone');
      expect(w.known.get(GOLD)!.amount, what).toBe(can ? 30 : 50);
      expect([...w.known.values()].filter(({ kind, bag }) => kind === 'arrow' && bag === BAG).length, what).toBe(can ? 1 : 0);
      // The bag itself stays, also for those who may use it.
      expect(w.take(who, BAG), what).toBe(can ? 'secured' : no);
    }
  }
});

test('only the owner fixes and releases, and only what lies in the own house', () => {
  const outside = item(300, 'bag', { owner: null, x: DOORSTEP.x, y: DOORSTEP.y, expires: GROUND_MS });
  const corpse = item(301, 'corpse', { owner: null, ...INSIDE, expires: GROUND_MS, corpse: { of: 'wolf', name: 'a wolf', direction: 0, owner: ANN, heir: 'Ann', until: null } });
  const w = home({ items: [...THINGS, outside, corpse, item(302, 'sword', { owner: ANN })], here: [ANN, AMY, FAY, REX, SAM, GUS] });
  for (const who of [FAY, REX, SAM]) expect(w.fix(SWORD, 'owner', who)).toBe('outside');
  expect(w.fix(SWORD, 'owner', GUS)).toBe('ghost');
  expect([w.fix(300, 'owner'), w.fix(301, 'owner'), w.fix(302, 'owner'), w.fix(GOLD, 'owner'), w.fix(999, 'owner')]).toEqual(['outside', 'fixed', 'outside', 'gone', 'gone']);
  expect(w.fix(SWORD, 'owner', AMY)).toBeNull();
  expect(w.known.get(SWORD)).toMatchObject({ fixed: 'owner', expires: null });
  for (const who of [ANN, AMY]) expect(w.take(who, SWORD)).toBe('secured');
  for (const who of [FAY, REX, SAM]) expect([w.fix(SWORD, null, who), w.take(who, SWORD)]).toEqual(['forbidden', 'forbidden']);
  expect(w.fix(SWORD, null)).toBeNull();
  expect(w.known.get(SWORD)!.fixed).toBeNull();
  expect(w.take(SAM, SWORD)).toBeNull();
});

test('nothing dropped is added to a fixed pile', () => {
  const pile = item(400, 'gold', { owner: null, ...INSIDE, amount: 10, expires: GROUND_MS });
  const w = home({ items: [pile, item(401, 'gold', { owner: SAM, amount: 7 })] });
  w.fix(400, 'owner');
  w.sim.move(SAM, 401, 7, { in: 'ground', ...INSIDE });
  w.run();
  expect([w.known.get(400)!.amount, w.known.get(401)]).toEqual([10, expect.objectContaining({ owner: null, amount: 7 })]);
});

test('the limit counts what is inside, and full bags cannot get around it', () => {
  const limit = FIXED_ITEMS.small;
  const fill = (bag: number, first: number, count: number) => Array.from({ length: count }, (_, i) => item(first + i, 'dagger', { owner: null, bag }));
  const lies = (id: number) => item(id, 'bag', { owner: null, ...INSIDE, expires: GROUND_MS });
  const items = [
    lies(1), ...fill(1, 1_000, limit - 4), // with the bag, three less than the limit
    lies(2), ...fill(2, 2_000, 3),
    item(3, 'bag', { owner: ANN }), ...fill(3, 3_000, 3),
    item(4, 'arrow', { owner: ANN, amount: 9 }), item(5, 'dagger', { owner: ANN }), lies(6), item(7, 'dagger', { owner: ANN }), item(8, 'dagger', { owner: ANN }),
  ];
  const w = home({ items });
  expect(w.fix(1, 'everyone')).toBeNull();
  expect(w.fix(2, 'owner')).toBe('houseFull'); // four in all
  expect(w.put(ANN, 3, 1)).toBe('houseFull');
  expect(w.fix(6, 'owner')).toBeNull();
  expect(w.put(ANN, 3, 6)).toBe('houseFull'); // nor into another one
  expect(w.put(SAM, 5, 1)).toBe('gone'); // which is Ann's
  expect(w.put(ANN, 5, 6)).toBeNull();
  expect(w.put(ANN, 4, 1, 5)).toBeNull(); // the last one
  expect(w.put(ANN, 7, 6)).toBe('houseFull');
  expect(w.put(ANN, 4, 6, 1)).toBe('houseFull'); // half a pile is one more
  const inside = [...w.known.values()].find(({ kind, bag }) => kind === 'arrow' && bag === 1)!;
  w.open(ANN, 1);
  expect(w.put(ANN, 4, 1, 1)).toBeNull(); // joins the pile there
  expect(w.known.get(inside.id)!.amount).toBe(6);
  expect(w.put(ANN, 1_000, 6)).toBeNull(); // moved about within the house
  expect(w.fix(1, 'friends')).toBeNull();
  // A bag that is not fixed does not count, until it is.
  expect(w.put(ANN, 7, 2)).toBeNull();
  expect(w.fix(2, 'owner')).toBe('houseFull');
});

test('friends are named by their owner, ten at most, and only the owner is told who they are', () => {
  const w = home({ house: { open: false, friends: [] }, at: { [FAY]: DOORSTEP, [REX]: DOORSTEP, [SAM]: DOORSTEP, [GUS]: DOORSTEP } });
  w.sim.command(ANN, { type: 'house', befriend: 'fay' });
  const told = w.run().flatMap(({ to, message }) => (message.type === 'houses' ? [[to, message.houses[0]!.friend, message.houses[0]!.yours, message.houses[0]!.friends]] : []));
  expect(told).toEqual([[ANN, false, true, ['Fay']], [FAY, true, false, undefined], [REX, false, false, undefined], [SAM, false, false, undefined], [GUS, false, false, undefined]]);
  expect(w.houses.get(5)!.friends).toEqual([FAY]);
  w.sim.command(ANN, { type: 'house', befriend: 'Nobody' });
  expect(w.run().map(({ message }) => message)).toEqual([{ type: 'unknown', name: 'Nobody' }]);
  expect(w.ask(FAY, { type: 'house', befriend: 'Rex' })).toBe('homeless');
  // A new name changes nothing, and a deleted character is no friend any more.
  w.sim.rename(FAY, 'Faye');
  expect(w.run().find(({ to, message }) => to === ANN && message.type === 'houses')?.message).toMatchObject({ houses: [{ friends: ['Faye'] }] });
  w.sim.remove(FAY);
  w.run();
  expect(w.houses.get(5)!.friends).toEqual([]);
  const crowd = home({ house: { friends: Array.from({ length: 10 }, (_, i) => 50 + i) } });
  expect(crowd.ask(ANN, { type: 'house', befriend: 'Fay' })).toBe('friendsFull');
});

test('only owner, friends and whoever seeks its own corpse enter a private house', () => {
  const corpse = item(500, 'corpse', { owner: null, x: 63, y: 63, expires: 900_000, corpse: { of: 'person', name: 'Rex', direction: 0, owner: REX, heir: 'Rex', until: null } });
  const items = [...THINGS, corpse, item(501, 'gold', { owner: null, bag: 500, amount: 3 })];
  const mayEnter = (who: number, change: Parameters<typeof home>[0] = {}) => {
    const w = home({ house: { open: false }, at: { [who]: DOORSTEP }, here: [who], ...change });
    w.sim.step(who, 7 as Direction, false, 0);
    w.run(600);
    return w.placeOf(who).y === INSIDE.y;
  };
  expect([ANN, AMY, FAY, REX, SAM, GUS].map((who) => mayEnter(who))).toEqual([true, true, true, false, false, true]);
  expect([REX, SAM].map((who) => mayEnter(who, { items }))).toEqual([true, false]);
  expect(mayEnter(REX, { items, health: { [REX]: 0 } })).toBe(true); // as a ghost
  // Once it is empty, there is nothing more to do there.
  const w = home({ house: { open: false }, items, at: { [REX]: { x: 63, y: 63 } }, here: [REX] });
  w.sim.open(REX, 500);
  w.sim.command(REX, { type: 'takeAll', id: 500 });
  const told = w.run().map(({ message: { type } }) => type);
  expect([told.includes('putOut'), w.placeOf(REX), w.known.get(501)!.owner]).toEqual([true, DOORSTEP, REX]);
});

test('a former friend is put out of a private house, also after being away', () => {
  const w = home({ house: { open: false, friends: [FAY, REX] }, here: [ANN, FAY, REX] });
  w.fix(BAG, 'friends');
  w.open(REX);
  w.sim.command(ANN, { type: 'house', unfriend: 'Rex' });
  const told = w.run().filter(({ to }) => to === REX).map(({ message: { type } }) => type);
  expect(told).toEqual(expect.arrayContaining(['putOut', 'closed']));
  expect([w.placeOf(REX), w.placeOf(FAY)]).toEqual([DOORSTEP, INSIDE]);
  w.sim.disconnect(FAY); // vanishes at once
  w.run();
  w.ask(ANN, { type: 'house', unfriend: 'Fay' });
  w.sim.join('Fay');
  w.run();
  expect(w.placeOf(FAY)).toEqual(DOORSTEP);
  // In an open house a former friend may stay, but loses sight of what was for friends.
  const open = home({ house: { friends: [REX] }, here: [ANN, REX] });
  open.fix(BAG, 'friends');
  expect(open.open(REX)).toBeNull();
  open.sim.command(ANN, { type: 'house', unfriend: 'Rex' });
  expect(open.run().filter(({ to, message }) => to === REX && message.type === 'closed').length).toBe(1);
  expect([open.placeOf(REX), open.take(REX, GOLD)]).toEqual([INSIDE, 'gone']);
});

test('the owner can put anyone else out', () => {
  const w = home();
  expect([w.ask(SAM, { type: 'evict', id: REX }), w.ask(ANN, { type: 'evict', id: ANN }), w.ask(ANN, { type: 'evict', id: 99 })]).toEqual(['homeless', 'gone', 'gone']);
  for (const who of [SAM, FAY, GUS]) {
    expect(w.ask(ANN, { type: 'evict', id: who })).toBeNull();
    expect(w.placeOf(who)).toEqual(DOORSTEP);
  }
  expect(w.ask(ANN, { type: 'evict', id: SAM })).toBe('gone'); // is outside already
});

test('owner and friends vanish at once when they leave there, and others linger', () => {
  const w = home({ here: [ANN, FAY, REX, SAM] });
  for (const who of [ANN, FAY, REX, SAM]) w.sim.disconnect(who);
  expect(w.sim.everyone().map(({ id }) => id)).toEqual([REX, SAM]);
  // Not right after a fight before the door.
  const fight = home({ here: [ANN], at: { [ANN]: DOORSTEP }, map: testMap({ spawnAreas: [lair(DOORSTEP.x, DOORSTEP.y + 1)] }) });
  fight.sim.command(ANN, { type: 'attack', id: FOE });
  fight.run(3_000);
  fight.sim.step(ANN, 7 as Direction, true, 0);
  fight.run(500);
  expect(fight.placeOf(ANN)).toEqual(INSIDE);
  fight.sim.disconnect(ANN);
  expect(fight.sim.everyone().length).toBe(1);
});

test('fixed things outlast time and a restart, and lie there for an hour once the house is gone', () => {
  const w = home({ here: [ANN] });
  w.fix(BAG, 'friends');
  w.run(GROUND_MS + 60_000);
  expect([w.known.has(BAG), w.known.get(GOLD)!.amount, w.known.has(SWORD)]).toEqual([true, 50, false]);
  const again = w.restart();
  again.join('Sam');
  again.tick(TICK_MS);
  again.open(SAM, BAG);
  const told = again.tick(2 * TICK_MS).map(({ message }) => message);
  expect(told).toContainEqual({ type: 'refused', reason: 'forbidden' });
  expect(w.ask(ANN, { type: 'demolish' })).toBeNull();
  expect(w.known.get(BAG)!.fixed).toBeNull();
  w.run(GROUND_MS - 60_000);
  expect([w.known.has(BAG), w.known.has(GOLD)]).toEqual([true, true]);
  w.run(120_000);
  expect([w.known.has(BAG), w.known.has(GOLD)]).toEqual([false, false]);
});

const paying = (weeks: number) => ({ type: 'upkeep', id: 5, weeks }) as const;
const purse = (owner: number, amount: number) => item(600 + owner, 'gold', { owner, amount });

test('over ten weeks each condition comes on its day, paying sets it right, and in the end everything lies on the ground', () => {
  const w = home({ items: [...THINGS, purse(FAY, 5_000)], here: [ANN, FAY] });
  w.fix(BAG, 'friends');
  const left = () => w.houses.get(5)!.paid - w.now();
  const condition = () => conditionOf(left());
  expect(w.ask(FAY, paying(7))).toBeNull(); // a friend helps: eight weeks in all
  expect(w.houses.get(5)!.paid).toBe(8 * WEEK_MS);
  const seen: string[] = [];
  // Just after the beginning of each day, for nine weeks and six days.
  for (let day = 1; day < 70; day++) {
    w.skip(DAY_MS);
    seen.push(condition());
  }
  expect(seen.map((one, i) => [one, i + 1 - 56] as const).filter(([one], i) => one !== seen[i - 1])).toEqual([['good', -55], ['worn', 1], ['rundown', 5], ['falling', 10]]);
  expect([w.houses.has(5), w.known.get(BAG)!.fixed]).toEqual([true, 'friends']);
  // Two weeks set it right, and it falls that much later.
  expect(w.ask(FAY, paying(1))).toBeNull();
  expect(condition()).toBe('rundown'); // six days are still owed
  expect(w.ask(FAY, paying(1))).toBeNull();
  expect(condition()).toBe('good');
  for (let day = 0; day < 14; day++) w.skip(DAY_MS);
  expect(w.houses.has(5)).toBe(true);
  const told = w.skip(DAY_MS + TICK_MS);
  expect(told.filter(({ message }) => message.type === 'houseGone')).toEqual([ANN, FAY].map((to) => ({ to, message: { type: 'houseGone', id: 5, collapsed: true } })));
  expect([w.houses.has(5), w.sim.houseOf(HERS)]).toEqual([false, null]);
  expect(w.known.get(BAG)).toMatchObject({ fixed: null, owner: null, expires: w.now() + GROUND_MS });
  expect(w.known.get(GOLD)).toMatchObject({ bag: BAG, amount: 50 });
  expect(w.known.get(601 + 2)!.amount).toBe(5_000 - 9 * UPKEEP.small);
  w.run(GROUND_MS - 60_000);
  expect(w.known.has(GOLD)).toBe(true);
  w.run(120_000);
  expect([w.known.has(BAG), w.known.has(GOLD)]).toEqual([false, false]);
});

test('whatever lies in a house that falls gets its full hour, and anyone may take it', () => {
  const w = home({ house: { open: false, paid: 30 * 60_000 - NEGLECT_MS }, here: [ANN, SAM], at: { [SAM]: DOORSTEP }, items: [...THINGS, item(500, 'corpse', { owner: null, ...INSIDE, expires: 40 * 60_000, corpse: { of: 'person', name: 'Rex', direction: 0, owner: REX, heir: 'Rex', until: null } })] });
  w.fix(BAG, 'owner');
  w.skip(30 * 60_000);
  expect([BAG, SWORD, 500].map((id) => w.known.get(id)!.expires)).toEqual([w.now() + GROUND_MS, w.now() + GROUND_MS, 40 * 60_000]);
  expect([w.open(SAM), w.take(SAM, GOLD, 50), w.take(SAM, SWORD)]).toEqual([null, null, null]);
});

test('nothing collapses in the first ten minutes after a start, and time without a server does not count', () => {
  const w = home({ house: { paid: 5_000 - NEGLECT_MS }, here: [ANN] });
  w.run(COLLAPSE_GRACE_MS - TICK_MS);
  expect(w.houses.has(5)).toBe(true);
  w.run(2 * TICK_MS);
  expect(w.houses.has(5)).toBe(false);
  // The clock of a new process begins anywhere.
  const next = home({ house: { paid: DAY_MS - NEGLECT_MS }, here: [ANN], graceMs: 0 });
  next.skip(DAY_MS / 2);
  const again = next.restart();
  const start = 500 * DAY_MS;
  again.tick(start);
  again.tick(start + DAY_MS / 2 - TICK_MS);
  expect(again.houseOf(HERS)).not.toBeNull();
  again.tick(start + DAY_MS / 2 + TICK_MS);
  expect(again.houseOf(HERS)).toBeNull();
});

test('two who pay at the same moment never pay too far ahead, and gold is only spent on time', () => {
  const w = home({ items: [purse(ANN, 1_000), purse(SAM, 1_000), purse(REX, 199), purse(GUS, 1_000)], house: { open: true, paid: 4 * WEEK_MS }, here: [ANN, REX, SAM, GUS] });
  const [before] = w.money() as [number, number];
  w.sim.command(ANN, paying(4));
  w.sim.command(SAM, paying(4));
  const told = w.run().flatMap(({ to, message }) => (message.type === 'paid' || message.type === 'refused' ? [[to, message]] : []));
  expect(told).toEqual([[ANN, { type: 'paid', weeks: 4, gold: 800 }], [SAM, { type: 'refused', reason: 'paidAhead' }]]);
  expect([w.houses.get(5)!.paid, w.money()]).toEqual([8 * WEEK_MS, [before - 800, -800]]);
  w.skip(WEEK_MS);
  expect([w.ask(REX, paying(1)), w.ask(GUS, paying(1)), w.ask(SAM, { type: 'upkeep', id: 6, weeks: 1 }), w.ask(SAM, paying(1))]).toEqual(['poor', 'ghost', 'gone', null]);
  const far = home({ items: [purse(SAM, 1_000)], at: { [SAM]: { x: DOORSTEP.x, y: DOORSTEP.y + 4 } }, here: [SAM] });
  expect(far.ask(SAM, paying(1))).toBe('far');
  const medium = home({ items: [purse(SAM, 1_000)], house: { size: 'medium' }, here: [SAM] });
  expect([medium.ask(SAM, paying(2)), medium.money()]).toEqual([null, [200, -800]]);
});

test('messages about fixed things and friends are checked completely', () => {
  const read = (message: object) => parseClientMessage(JSON.stringify(message));
  for (const access of ['owner', 'friends', 'everyone', null]) expect(read({ type: 'fix', id: 3, access })).toEqual({ type: 'fix', id: 3, access });
  for (const change of [{ id: 0 }, { access: 'all' }, { access: undefined }, { access: ['owner'] }]) expect(read({ type: 'fix', id: 3, access: 'owner', ...change })).toBeNull();
  expect([read(paying(10)), read(paying(11)), read(paying(0)), read(paying(1.5))]).toEqual([paying(10), null, null, null]);
  expect([read({ type: 'evict', id: 3 }), read({ type: 'evict', id: -3 })]).toEqual([{ type: 'evict', id: 3 }, null]);
  expect(read({ type: 'house', befriend: 'Fay' })).toEqual({ type: 'house', befriend: 'Fay' });
  expect([read({ type: 'house', befriend: '1' }), read({ type: 'house', unfriend: 3 })]).toEqual([null, null]);
});
