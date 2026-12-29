import { WEEK_MS, doorstepOf, type Site } from '../shared/houses.ts';
import type { Access } from '../shared/items.ts';
import type { ClientMessage, Refusal, ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import type { Point } from '../shared/tiles.ts';
import type { Ground } from '../shared/world-map.ts';
import { GROUND_MS, type ItemRecord } from './items.ts';
import { Simulation, TICK_MS, type HouseRecord } from './simulation.ts';
import { item } from './test-fights.ts';
import { character } from './test-people.ts';

/** Ann owns the house, Amy is her other character, Fay a friend, Rex a former friend, Sam a stranger, and Gus the ghost of a friend. */
export const [ANN, AMY, FAY, REX, SAM, GUS] = [1, 2, 3, 4, 5, 6] as const;
export const NAMES = ['Ann', 'Amy', 'Fay', 'Rex', 'Sam', 'Gus'];
export const HERS = 7;
const SITE = { x: 60, y: 60, size: 'small', design: 'log', door: 'S' } as const satisfies Site;
export const DOORSTEP = doorstepOf(SITE);
export const INSIDE = { x: DOORSTEP.x, y: DOORSTEP.y - 1 };
export const HOUSE: HouseRecord = { ...SITE, id: 5, name: 'Nook', builder: 'Ann', account: HERS, open: true, friends: [FAY, GUS], paid: WEEK_MS };
export const BAG = 100, GOLD = 101, SWORD = 102;
export const THINGS = [item(BAG, 'bag', { owner: null, ...INSIDE, expires: GROUND_MS }), item(GOLD, 'gold', { owner: null, bag: BAG, amount: 50 }), item(SWORD, 'sword', { owner: null, ...INSIDE, expires: GROUND_MS })];

export function home({ items = THINGS, house = {}, at = {}, health = {}, map = testMap(), graceMs, here = [ANN, FAY, REX, SAM, GUS] }: {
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
  const ask = (id: number, message: ClientMessage & { type: 'house' | 'evict' | 'upkeep' | 'fix' | 'turn' | 'demolish' | 'hire' | 'dress' | 'dismiss' | 'stock' | 'unstock' | 'leaveGold' | 'collectGold' | 'purchase' | 'let' | 'rent' | 'notice' | 'collectRent' }) => (sim.command(id, message), refusal(id));
  const fix = (thing: number, access: Access | null, who: number = ANN) => ask(who, { type: 'fix', id: thing, access });
  const open = (id: number, bag = BAG) => (sim.open(id, bag), refusal(id));
  const take = (id: number, thing: number, amount = 1) => (sim.move(id, thing, amount, { in: 'pack', at: null }), refusal(id));
  const put = (id: number, thing: number, bag = BAG, amount = 1) => (sim.move(id, thing, amount, { in: 'bag', id: bag, at: null }), refusal(id));
  const placeOf = (id: number) => { const { x, y } = sim.everyone().find((one) => one.id === id)!; return { x, y }; };
  /** The same world, loaded again from what was saved. */
  const restart = (time = now - TICK_MS) => new Simulation({ random: Math.random, map: testMap(), characters, items: [...known.values()], houses: [...houses.values()], time });
  /** All gold that exists, and what was made of it or destroyed since the beginning. */
  const money = () => [[...known.values()].reduce((sum, { kind, amount }) => sum + (kind === 'gold' ? amount : 0), 0), gold];
  return { sim, run, skip, money, ask, fix, open, take, put, placeOf, now: () => now - TICK_MS, known, houses, restart };
}
