import { expect, test } from 'vitest';
import { CRAFTS, choicesFor, craftChances, recipeOf, type Craftable } from '../shared/crafting.ts';
import { ITEM_KINDS, MAX_ITEMS, isHard, itemDetails, itemLabel, kindOf, newDurability, type ItemKind, type Order } from '../shared/items.ts';
import { looksFrom } from '../shared/looks.ts';
import type { Material } from '../shared/materials.ts';
import { ORDERED, ORDERS_KEPT, ORDER_EVERY_MS, ORDER_FROM, STURDY, afterOrder, drawOrder, fits, ordersReady, payFor } from '../shared/orders.ts';
import { parseClientMessage } from '../shared/protocol.ts';
import { SELLS, SHOP_REACH, offerFor, type Ware } from '../shared/shop.ts';
import { noSkills, type Skill } from '../shared/skills.ts';
import { testMap } from '../shared/test-map.ts';
import type { GoldRecord, ItemRecord } from './items.ts';
import { Simulation, TICK_MS, type CharacterRecord } from './simulation.ts';
import { item } from './test-fights.ts';
import { character } from './test-people.ts';

const KEEPER = { x: 130, y: 128 };
const [ANN, BOB] = [1, 2];
const PAPER = 100;
const order = (kind: Craftable, amount: number, rest: Partial<Order> = {}): Order => ({ kind, amount, filled: 0, pays: payFor({ kind, amount, ...rest }), ...rest });
const thing = (id: number, kind: ItemKind, { maker = null, material = null, ...change }: Partial<ItemRecord> = {}) => {
  const durability = newDurability(kind, maker !== null, material ?? undefined) ?? null;
  return item(id, kind, { owner: ANN, maker, material, durability, maximum: durability, ...change });
};
const things = (count: number, kind: ItemKind, change: Partial<ItemRecord> = {}) => Array.from({ length: count }, (_, i) => thing(i + 1, kind, change));
const paper = (wants: Order, owner = ANN) => item(PAPER, 'order', { owner, wants });

function world(items: ItemRecord[] = [], { skills = {}, orders = 0, time = 0, random = () => 0, away = 0, record }: {
  skills?: Partial<Record<Skill, number>>; orders?: number; time?: number; random?: () => number; away?: number; record?: CharacterRecord;
} = {}) {
  const ann = { ...character(ANN, 'Ann'), orders, ...record };
  Object.assign(ann.skills, skills);
  ann.x -= away;
  const sim = new Simulation({ random, time, map: testMap({ shopkeeper: KEEPER }), characters: [ann, character(BOB, 'Bob')], items });
  const known = new Map(items.map((one) => [one.id, one]));
  const log: GoldRecord[] = [];
  let saved: CharacterRecord = ann;
  let now = 0;
  const run = (who = ANN) => {
    const messages = sim.tick(now += TICK_MS).filter(({ to }) => to === who).map(({ message }) => message);
    const changes = sim.takeChanges();
    for (const one of changes.items) known.set(one.id, one);
    for (const id of changes.removedItems) known.delete(id);
    saved = changes.characters.find(({ id }) => id === ANN) ?? saved;
    log.push(...changes.gold);
    return messages;
  };
  sim.join('Ann');
  const hello = run();
  sim.join('Bob');
  run();
  const answers = (who = ANN) => run(who).filter(({ type }) => ['refused', 'handedIn', 'orders'].includes(type));
  const ask = (skill: (typeof CRAFTS)[number] = 'blacksmithing') => (sim.command(ANN, { type: 'askOrder', skill }), answers());
  const handIn = (better = false, who = ANN) => (sim.command(who, { type: 'handIn', id: PAPER, better }), answers(who));
  const count = (kind: ItemKind, owner = ANN) => [...known.values()].reduce((sum, one) => sum + (one.kind === kind && one.owner === owner ? one.amount : 0), 0);
  const papers = () => [...known.values()].filter(({ kind }) => kind === 'order');
  return { sim, run, hello, known, log, ask, handIn, count, papers, get saved() { return saved; } };
}
const refused = (reason: string) => [{ type: 'refused', reason }];

test('an order asks for what the shopkeeper buys and this crafter can make, as often as it should', () => {
  let seed = 1;
  const random = () => (seed = seed * 16_807 % 2_147_483_647) / 2_147_483_647;
  for (const craft of CRAFTS) {
    for (const skill of [ORDER_FROM, 500, 690, 700, 1_000]) {
      const seen = Array.from({ length: 1_000 }, () => drawOrder({ ...noSkills(), [craft]: skill }, craft, random));
      for (const { kind, amount, exceptional, material, filled } of seen) {
        const { success, exceptional: fine } = craftChances(skill, kind as Craftable, material);
        expect([recipeOf(kind as Craftable).skill, offerFor({ kind }) !== null, kindOf({ kind }).durability! > 0, filled]).toEqual([craft, true, true, 0]);
        expect(success).toBeGreaterThanOrEqual(0.25);
        if (exceptional) expect(fine).toBeGreaterThanOrEqual(0.1);
        expect(exceptional || material ? [10] : [10, 15, 20]).toContain(amount);
        expect(['starmetal', 'scaled']).not.toContain(material);
        if (material) expect(choicesFor(kind as Craftable)).toContain(material);
      }
      const share = (test: (one: Order) => unknown) => seen.filter(test).length / seen.length;
      if (skill < 700) expect(share(({ exceptional }) => exceptional)).toBe(0);
      else expect(Math.abs(share(({ exceptional }) => exceptional) - 0.25)).toBeLessThan(0.05);
      if (skill === 1_000) expect(Math.abs(share(({ material }) => material) - 0.25)).toBeLessThan(0.05);
      if (skill === ORDER_FROM) expect(share(({ material }) => material)).toBe(0);
    }
  }
});

test('the pay follows the work, and nothing from the shop is worth handing in', () => {
  const pays = (kind: Craftable, amount: number, rest: Partial<Order> = {}) => payFor(order(kind, amount, rest));
  expect([pays('dagger', 20), pays('mace', 15), pays('chaintunic', 10, { exceptional: true }), pays('platetunic', 10, { exceptional: true, material: 'steelstone' })]).toEqual([300, 450, 1_980, 4_675]);
  const times = (material?: Material, exceptional?: true) => pays('sword', 10, { material, exceptional }) / (10 * offerFor({ kind: 'sword' })!);
  expect([times(), times(undefined, true), ...(['copper', 'oak', 'ash', 'thick', 'silver', 'steelstone', 'yew'] as const).map((one) => times(one)), times('copper', true)]).toEqual([1.5, 3, 2.5, 2.5, 2.5, 2.5, 4, 4, 4, 4]);
  for (const kind of Object.values(ORDERED).flat()) if (kind in SELLS) expect([kind, pays(kind, 1) < SELLS[kind as Ware]]).toEqual([kind, true]);
});

test('only whole new pieces without magic count, and better ones only when that is said', () => {
  const ask = (wants: Order, kind: ItemKind, change: Partial<ItemRecord> = {}) => {
    const { maker, material, properties, durability, maximum } = thing(1, kind, change);
    return fits(wants, { kind, durability: durability!, maximum: maximum!, maker: maker ?? undefined, material: material ?? undefined, properties: properties ?? undefined });
  };
  const plain = order('mace', 10);
  expect([ask(plain, 'mace'), ask(plain, 'mace', { maker: 'Ann' }), ask(plain, 'mace', { material: 'copper' })]).toEqual(['exact', 'better', 'better']);
  expect([ask(plain, 'sword'), ask(plain, 'mace', { durability: 149 }), ask(plain, 'mace', { durability: 120, maximum: 120 }), ask(plain, 'mace', { properties: { damage: 1 } })]).toEqual([null, null, null, null]);
  const copper = order('mace', 10, { material: 'copper' });
  expect([ask(copper, 'mace'), ask(copper, 'mace', { material: 'silver' }), ask(copper, 'mace', { material: 'copper' }), ask(copper, 'mace', { material: 'copper', maker: 'Ann' })]).toEqual([null, null, 'exact', 'better']);
  const fine = order('mace', 10, { exceptional: true });
  expect([ask(fine, 'mace'), ask(fine, 'mace', { maker: 'Ann' }), ask(fine, 'mace', { maker: 'Ann', material: 'copper' })]).toEqual([null, 'exact', 'better']);
  const sturdy = STURDY * ITEM_KINDS.saw.durability;
  expect(ask(order('saw', 10), 'saw', { durability: sturdy, maximum: sturdy })).toBeNull();
});

test('one order every six hours, and three are kept', () => {
  const H = ORDER_EVERY_MS;
  expect([-5, 0, H - 1, H, 2 * H, 3 * H, 99 * H].map((age) => ordersReady(0, age))).toEqual([0, 0, 0, 1, 2, 3, ORDERS_KEPT]);
  const w = world([], { skills: { blacksmithing: 500 }, time: 100 * H });
  expect(w.hello).toContainEqual({ type: 'orders', age: 100 * H + TICK_MS - TICK_MS });
  for (let i = 1; i <= 3; i++) expect([w.ask().map(({ type }) => type), w.papers().length]).toEqual([['orders'], i]);
  expect(w.ask()).toEqual(refused('noOrder'));
  // After a restart too, until the time has passed.
  const later = (time: number) => world([], { record: w.saved, time });
  expect(later(101 * H - 1_000).ask()).toEqual(refused('noOrder'));
  expect(later(101 * H + 1_000).ask()).toMatchObject([{ type: 'orders' }]);
  expect(ordersReady(afterOrder(0, 1.5 * H), 2 * H)).toBe(1); // the half is not lost
});

test('a new character finds one order waiting', () => {
  const sim = new Simulation({ random: Math.random, time: 1_000 * ORDER_EVERY_MS, map: testMap({ shopkeeper: KEEPER }) });
  sim.join('Newt', { looks: looksFrom(1), template: 'custom', skills: { blacksmithing: 50, healing: 1 }, attributes: { strength: 40, dexterity: 30, intelligence: 10 } });
  const { orders } = sim.takeChanges().characters[0]!;
  expect(ordersReady(orders!, 1_000 * ORDER_EVERY_MS)).toBe(1);
});

test('asking takes the skill, being there and room', () => {
  expect(world([], { skills: { blacksmithing: ORDER_FROM - 1 }, orders: -ORDER_EVERY_MS }).ask()).toEqual(refused('unready'));
  expect(world([], { skills: { blacksmithing: 500 }, orders: -ORDER_EVERY_MS, away: SHOP_REACH }).ask()).toEqual(refused('far'));
  const full = world(things(MAX_ITEMS, 'dagger'), { skills: { blacksmithing: 500 }, orders: -ORDER_EVERY_MS });
  expect(full.ask()).toEqual(refused('full'));
  expect(ordersReady(full.saved.orders!, 0)).toBe(1); // still there
});

test('an order is filled bit by bit, also across a restart, and paid once with the last', () => {
  const first = world([paper(order('mace', 10)), ...things(6, 'mace')]);
  expect(first.handIn()).toEqual([{ type: 'handedIn', kind: 'mace', amount: 6, left: 4 }]);
  expect([first.count('mace'), first.count('gold'), first.papers()[0]!.wants]).toEqual([0, 0, order('mace', 10, { filled: 6 })]);
  expect(first.handIn()).toEqual(refused('unasked'));
  const second = world([...first.known.values(), ...things(7, 'mace')]);
  expect(second.handIn()).toEqual([{ type: 'handedIn', kind: 'mace', amount: 4, left: 0, gold: 300 }]);
  expect([second.count('mace'), second.count('gold'), second.papers()]).toEqual([3, 300, []]); // no more than were asked
  expect(second.log).toMatchObject([{ who: ANN, reason: 'order', amount: 300 }]);
  expect(second.handIn()).toEqual(refused('gone'));
});

test('better pieces are only taken when that is asked for', () => {
  const w = world([paper(order('mace', 10)), thing(1, 'mace', { maker: 'Ann' }), thing(2, 'mace')]);
  expect(w.handIn()).toMatchObject([{ amount: 1, left: 9 }]);
  expect([...w.known.keys()].sort()).toEqual([1, PAPER].sort());
  expect(w.handIn(true)).toMatchObject([{ amount: 1, left: 8 }]);
  expect(w.count('mace')).toBe(0);
});

test('a hard order also brings a sturdy tool, for which the shopkeeper pays no more', () => {
  const wants = order('leathercap', 10, { exceptional: true });
  const w = world([paper(wants), ...things(10, 'leathercap', { maker: 'Bob' })]); // whoever made them
  expect([isHard(wants), isHard(order('mace', 20))]).toEqual([true, false]);
  expect(w.handIn()).toEqual([{ type: 'handedIn', kind: 'leathercap', amount: 10, left: 0, gold: 150, tool: 'sewingkit' }]);
  const kit = [...w.known.values()].find(({ kind }) => kind === 'sewingkit')!;
  expect([kit.durability, kit.maximum]).toEqual([750, 750]);
  const offer = (durability: number, maximum: number) => offerFor({ kind: 'sewingkit', durability, maximum });
  expect([offer(750, 750), offer(300, 750), offer(75, 750), offer(150, 150)]).toEqual([7, 7, 3, 7]);
});

test('with a full backpack the gold still finds room', () => {
  const w = world([paper(order('saw', 10, { material: 'copper', filled: 9 })), thing(1, 'saw', { material: 'copper' }), ...Array.from({ length: MAX_ITEMS - 2 }, (_, i) => thing(200 + i, 'dagger'))]);
  w.handIn();
  expect([w.count('gold'), w.count('tinkertools')]).toEqual([350, 1]);
});

test('someone else can fill an order, and nobody can with what lies in a trade', () => {
  const mine = [paper(order('mace', 10, { filled: 8 }), BOB), ...things(2, 'mace', { owner: BOB })];
  const bob = world(mine);
  expect(bob.handIn()).toEqual(refused('gone')); // Ann has not got it
  expect(bob.handIn(false, BOB)).toMatchObject([{ gold: 300 }]);

  const w = world([paper(order('mace', 10)), ...things(2, 'mace')]);
  w.sim.trade(ANN, { type: 'trade', id: BOB });
  w.run();
  w.sim.trade(BOB, { type: 'trade', id: ANN });
  w.run();
  w.sim.trade(ANN, { type: 'offer', id: 1, amount: 1 });
  w.run();
  expect(w.handIn()).toMatchObject([{ amount: 1, left: 9 }]);
  w.sim.trade(ANN, { type: 'offer', id: PAPER, amount: 1 });
  w.run();
  expect(w.handIn()).toEqual(refused('locked'));
});

test('handing in takes being there', () => {
  expect(world([paper(order('mace', 10)), thing(1, 'mace')], { away: SHOP_REACH }).handIn()).toEqual(refused('far'));
});

test('the paper says what it asks, and both messages are read strictly', () => {
  const label = (wants: Order) => itemLabel({ kind: 'order', amount: 1, wants });
  expect(label(order('mace', 15, { filled: 6 }))).toBe('order for 15 maces, 6 handed in');
  expect(label(order('plategloves', 10, { exceptional: true, material: 'copper' }))).toBe('order for 10 exceptional pairs of copper plate gloves, 0 handed in');
  expect(itemDetails({ id: 1, kind: 'order', amount: 1, wants: order('mace', 10, { material: 'copper' }) })).toBe('order for 10 copper maces, 0 handed in,\nNew and without magic, ordinary or better, of copper,\nPays 500 gold and a sturdy tool, which lasts five times as long');
  const read = (message: object) => parseClientMessage(JSON.stringify(message));
  expect([read({ type: 'askOrder', skill: 'tailoring' }), read({ type: 'askOrder', skill: 'alchemy' }), read({ type: 'askOrder' })]).toEqual([{ type: 'askOrder', skill: 'tailoring' }, null, null]);
  expect([read({ type: 'handIn', id: 5, better: true }), read({ type: 'handIn', id: 5 }), read({ type: 'handIn', id: 0, better: false })]).toEqual([{ type: 'handIn', id: 5, better: true }, null, null]);
});
