import { expect, test } from 'vitest';
import { CONTRACT, CRAFTS, CRAFT_MS, repairCost, type Craftable } from '../shared/crafting.ts';
import { itemLabel, type ItemKind } from '../shared/items.ts';
import { parseClientMessage } from '../shared/protocol.ts';
import { offerFor } from '../shared/shop.ts';
import type { Skill } from '../shared/skills.ts';
import { testMap } from '../shared/test-map.ts';
import type { ItemRecord } from './items.ts';
import { Simulation, TICK_MS, type Outgoing } from './simulation.ts';
import { item } from './test-fights.ts';
import { character } from './test-people.ts';

const ANVIL = { x: 130, y: 128 };
const BENCH = { x: 128, y: 126 };
const HERE = { x: 128, y: 128 };
const [ANN, BOB] = [1, 2];
const contract = (id: number, level: number, skill: Skill = 'blacksmithing', owner = BOB) => item(id, 'contract', { owner, maker: 'Ann', repairs: { skill, level } });

/** Ann, who has these skills, and Bob, who has none. */
function world(items: ItemRecord[], skills: Partial<Record<Skill, number>> = {}, random = () => 0) {
  const people = [character(ANN, 'Ann'), character(BOB, 'Bob')];
  Object.assign(people[0]!.skills, skills);
  const sim = new Simulation({
    random, characters: people, items, map: testMap({ sources: [[ANVIL.x, ANVIL.y, 'anvil'], [BENCH.x, BENCH.y, 'workbench']] }),
  });
  for (const { name } of people) sim.join(name);
  const known = new Map(items.map((record) => [record.id, record]));
  let now = 0;
  const run = (ms = TICK_MS) => {
    const messages: Outgoing[] = [];
    for (const end = now + ms; now < end;) messages.push(...sim.tick(now += TICK_MS));
    const changes = sim.takeChanges();
    for (const record of changes.items) known.set(record.id, record);
    for (const id of changes.removedItems) known.delete(id);
    return messages;
  };
  run();
  const heard = (messages: Outgoing[], who: number, ...types: string[]) => messages.filter(({ to, message }) => to === who && types.includes(message.type)).map(({ message }) => message);
  const write = (who: number, skill: 'blacksmithing' | 'tinkering' | 'carpentry' | 'tailoring') => (sim.command(who, { type: 'write', skill }), heard(run(), who, 'refused'));
  const repair = (who: number, id: number, by?: number, at = ANVIL) => (sim.repair(who, id, at, by), heard(run(CRAFT_MS + TICK_MS), who, 'repaired', 'rest', 'learned'));
  const contracts = () => [...known.values()].filter(({ kind }) => kind === 'contract');
  const count = (kind: ItemKind, owner: number) => [...known.values()].reduce((sum, one) => sum + (one.kind === kind && one.owner === owner ? one.amount : 0), 0);
  return { sim, run, known, write, repair, contracts, count };
}

test('writing takes one cloth and 50 points, and names the writer, the craft and the skill', () => {
  for (const skill of CRAFTS) {
    const w = world([item(1, 'cloth', { owner: ANN, amount: 2 })], { [skill]: CONTRACT.from });
    expect(w.write(ANN, skill)).toEqual([]);
    expect(w.contracts()).toMatchObject([{ owner: ANN, maker: 'Ann', repairs: { skill, level: 500 } }]);
    expect(w.count('cloth', ANN)).toBe(1);
    w.write(ANN, skill);
    expect(w.write(ANN, skill)).toEqual([{ type: 'refused', reason: 'cloth' }]);
    expect([w.contracts().length, w.count('cloth', ANN)]).toEqual([2, 0]);
    for (const other of CRAFTS) if (other !== skill) expect(w.write(ANN, other)).toEqual([{ type: 'refused', reason: 'novice' }]);
  }
  const almost = world([item(1, 'cloth', { owner: ANN })], { tailoring: CONTRACT.from - 1 });
  expect([almost.write(ANN, 'tailoring'), almost.count('cloth', ANN)]).toEqual([[{ type: 'refused', reason: 'novice' }], 1]);
});

test('a repair by contract ends exactly as one by its writer, for every chance', () => {
  const things = [
    ['sword', 'ingot', 'blacksmithing', 'hammer', ANVIL], ['platetunic', 'ingot', 'blacksmithing', 'hammer', ANVIL], ['hammer', 'ingot', 'tinkering', 'tinkertools', BENCH],
    ['crossbow', 'log', 'carpentry', 'saw', BENCH], ['leathertunic', 'hide', 'tailoring', 'sewingkit', HERE],
  ] as const;
  const seen = new Set<string>();
  for (const [kind, raw, skill, tool, at] of things) {
    for (const level of [500, 650, 800, 1_000]) {
      for (const maximum of [200, 2 * repairCost(kind).loss]) {
        for (const roll of [0, 0.3, 0.6, 0.9, 0.999]) {
          const worn = (owner: number) => [item(1, kind, { owner, durability: 5, maximum }), item(2, raw, { owner, amount: 30 })];
          const herself = world([...worn(ANN), item(3, tool, { owner: ANN, durability: 100, maximum: 100 })], { [skill]: level }, () => roll);
          const byContract = world([...worn(BOB), contract(4, level, skill)], {}, () => roll);
          const own = herself.repair(ANN, 1, undefined, at);
          const his = byContract.repair(BOB, 1, 4, at);
          const what = JSON.stringify([kind, level, maximum, roll]);
          const left = ({ known }: ReturnType<typeof world>) => [known.get(1)?.durability, known.get(1)?.maximum, known.get(2)!.amount];
          expect(left(byContract), what).toEqual(left(herself));
          if (own.some((message) => message.type === 'repaired')) {
            expect(his[0], what).toEqual(own.find((message) => message.type === 'repaired'));
            expect(byContract.contracts(), what).toEqual([]); // also when it fails
            seen.add(`${kind} ${JSON.stringify(his[0])}`);
          } else {
            expect(his, what).toEqual([{ type: 'rest', id: BOB, reason: 'beyond' }]);
            expect(byContract.contracts().length, what).toBe(1);
          }
          expect(his.some((message) => message.type === 'learned'), what).toBe(false);
        }
      }
    }
  }
  expect(seen.size).toBe(2 * things.length); // each has succeeded and failed
});

test('a contract stays as it is when its writer learns, forgets or is deleted', () => {
  const w = world([item(1, 'cloth', { owner: ANN }), item(2, 'sword', { owner: BOB, durability: 5, maximum: 150 }), item(3, 'ingot', { owner: BOB, amount: 3 })], { blacksmithing: 700 });
  w.write(ANN, 'blacksmithing');
  const [{ id }] = w.contracts() as [ItemRecord];
  w.sim.move(ANN, id, 1, { in: 'ground', ...HERE });
  w.run();
  w.sim.move(BOB, id, 1, { in: 'pack', at: null });
  w.run();
  w.sim.disconnect(ANN);
  w.run(200_000);
  w.sim.remove(ANN);
  w.run();
  expect(w.contracts()).toMatchObject([{ owner: BOB, maker: 'Ann', repairs: { skill: 'blacksmithing', level: 700 } }]);
  expect(w.repair(BOB, 2, id)).toMatchObject([{ type: 'repaired', success: true }, { type: 'rest' }]);
  expect([w.contracts(), w.count('ingot', BOB)]).toEqual([[], 0]);
});

test('what cannot be done is refused with the reason, and nothing is used up', () => {
  const things = [
    item(1, 'sword', { owner: BOB, durability: 5, maximum: 150 }), item(2, 'ingot', { owner: BOB, amount: 2 }), item(3, 'platetunic', { owner: BOB, durability: 5, maximum: 200 }),
    item(4, 'sword', { owner: BOB, durability: 150, maximum: 150 }), contract(5, 700), contract(6, 1_000, 'tailoring'), contract(7, 1_000, 'blacksmithing', ANN), item(8, 'crossbow', { owner: BOB, durability: 5, maximum: 150 }),
  ];
  const w = world(things);
  const reason = (thing: number, by: number, at = ANVIL) => w.repair(BOB, thing, by, at).map((message) => 'reason' in message && message.reason);
  expect(reason(1, 6)).toEqual(['craft']);
  expect(reason(8, 5, BENCH)).toEqual(['craft']);
  expect(reason(1, 5, BENCH)).toEqual(['target']);
  expect(reason(1, 5)).toEqual(['materials']);
  expect(reason(3, 5)).toEqual(['beyond']);
  expect(reason(4, 5)).toEqual(['whole']);
  expect([reason(1, 7), reason(1, 2), reason(1, 99)]).toEqual([['tool'], ['tool'], ['tool']]); // of someone else, no contract, nothing
  expect([...w.known.values()]).toEqual(things);
});

test('a contract that is offered in a trade cannot be used', () => {
  const w = world([item(1, 'sword', { owner: BOB, durability: 5, maximum: 150 }), item(2, 'ingot', { owner: BOB, amount: 5 }), contract(5, 700)]);
  w.sim.trade(BOB, { type: 'trade', id: ANN });
  w.run();
  w.sim.trade(ANN, { type: 'trade', id: BOB });
  w.run();
  w.sim.trade(BOB, { type: 'offer', id: 5, amount: 1 });
  expect(JSON.stringify(w.run())).toContain('"repairs":{"skill":"blacksmithing","level":700}');
  expect(w.repair(BOB, 1, 5)).toMatchObject([{ type: 'rest', reason: 'locked' }]);
  expect(w.contracts().length).toBe(1);
});

test('contracts never stack, say what they are, and the shopkeeper does not buy them', () => {
  expect(offerFor({ kind: 'contract' })).toBeNull();
  expect(itemLabel({ kind: 'contract', amount: 1, maker: 'Ann', repairs: { skill: 'blacksmithing', level: 725 } })).toBe('repair contract for Blacksmithing 72.5, by Ann');
  const read = (message: object) => parseClientMessage(JSON.stringify(message));
  expect(read({ type: 'write', skill: 'tailoring', extra: 1 })).toEqual({ type: 'write', skill: 'tailoring' });
  for (const skill of ['mining', 'x', undefined, 3]) expect(read({ type: 'write', skill })).toBeNull();
  const repair = { type: 'repair', id: 1, x: 2, y: 3 };
  expect([read(repair), read({ ...repair, contract: 4 })]).toEqual([repair, { ...repair, contract: 4 }]);
  for (const bad of [0, -1, 1.5, '4', null]) expect(read({ ...repair, contract: bad })).toBeNull();
  expect(repairCost('sword' satisfies Craftable).amount).toBe(3);
});
