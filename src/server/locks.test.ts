import { expect, test } from 'vitest';
import { recipeOf, recycled } from '../shared/crafting.ts';
import { GATHER_MS } from '../shared/gathering.ts';
import { parseClientMessage } from '../shared/protocol.ts';
import { SELLS, offerFor } from '../shared/shop.ts';
import { gearOf } from '../shared/templates.ts';
import { CHEST_LOCKS, CHEST_PICK_MS } from '../shared/locks.ts';
import { MAX_ITEMS } from '../shared/items.ts';
import { successChance } from '../shared/skills.ts';
import { chestLoot } from './monsters.ts';
import { CHEST_MS, TICK_MS } from './simulation.ts';
import { ANN, BOB, fightWorld, item, lair, told } from './test-fights.ts';

const PICKS = 50, LOCK = 60;
const picks = (amount = 5) => item(PICKS, 'lockpick', { amount });
const lock = (durability = 150) => item(LOCK, 'practicelock', { durability, maximum: 150 });

const world = ({ skill = 500, items = [picks(), lock()], random = () => 0.99 }: { skill?: number; items?: ReturnType<typeof item>[]; random?: () => number } = {}) =>
  fightWorld({ items, random, map: { spawnAreas: [] }, change: ([ann]) => { ann!.skills.lockpicking = skill; } });
type World = ReturnType<typeof world>;
const pick = (w: World, on = LOCK) => w.do(ANN, { type: 'pick', id: PICKS, lock: on });
const reasons = (messages: ReturnType<World['run']>) => told(messages, ANN, 'rest').map(({ reason }) => reason);

test('practising goes on by itself, costs a use of the lock each time, and others see it', () => {
  const w = world({ random: () => 0 });
  pick(w);
  const messages = w.run(3 * GATHER_MS + 100);
  expect(told(messages, ANN, 'picked')).toEqual([{ type: 'picked', success: true }, { type: 'picked', success: true }, { type: 'picked', success: true }]);
  expect(told(messages, BOB, 'work')).toHaveLength(1);
  expect([w.count('lockpick'), w.known.get(LOCK)!.durability]).toEqual([5, 147]);
  expect(w.saved.get(ANN)!.skills.lockpicking).toBe(503);
});

test('a failure breaks a lockpick one time in four, and work ends with the last one', () => {
  const after = (breaks: number) => {
    const w = world({ items: [picks(1), lock()], random: () => breaks });
    w.sim['useSkill'] = () => false;
    pick(w);
    const messages = w.run(GATHER_MS + 100);
    return [told(messages, ANN, 'picked'), w.count('lockpick'), told(messages, ANN, 'rest').length];
  };
  expect(after(0.24)).toEqual([[{ type: 'picked', success: false, left: 0 }], 0, 1]);
  expect(after(0.25)).toEqual([[{ type: 'picked', success: false }], 1, 0]);
});

test('a worn lock breaks, which ends the work without a second reason', () => {
  const w = world({ items: [picks(), lock(1)] });
  pick(w);
  const messages = w.run(2 * GATHER_MS + 100);
  expect(told(messages, ANN, 'wear')).toEqual([{ type: 'wear', kind: 'practicelock', broken: true }]);
  expect(told(messages, ANN, 'picked')).toHaveLength(1);
  expect(reasons(messages)).toEqual([undefined]);
  expect(w.known.has(LOCK)).toBe(false);
});

test('at 100 it never fails, and then it teaches nothing', () => {
  const w = world({ skill: 1_000 });
  pick(w);
  expect(told(w.run(GATHER_MS + 100), ANN, 'picked')).toEqual([{ type: 'picked', success: true }]);
  expect(w.saved.get(ANN)!.skills.lockpicking).toBe(1_000);
});

test('a lockpick opens nothing else, and nothing that someone else has', () => {
  const chest = item(70, 'chest', { x: 64 });
  const w = world({ items: [picks(), chest] });
  pick(w, 70);
  expect(reasons(w.run())).toEqual(['nolock']);
  for (const place of [{ owner: BOB }, { owner: null, x: 128, y: 128 }, { banked: true }]) {
    const other = world({ items: [picks(), { ...lock(), ...place }] });
    pick(other);
    expect(reasons(other.run())).toEqual(['tool']);
  }
  const wrong = world({ items: [item(PICKS, 'bandage', { amount: 5 }), lock()] });
  pick(wrong);
  expect(reasons(wrong.run())).toEqual(['tool']);
});

test('walking away ends it at no cost, and ghosts cannot begin', () => {
  const w = world();
  pick(w);
  w.run(500);
  w.sim.step(ANN, 2, false, 0);
  expect(told(w.run(2 * GATHER_MS), ANN, 'picked')).toEqual([]);
  expect([w.count('lockpick'), w.known.get(LOCK)!.durability]).toEqual([5, 150]);
  w.sim['setHealth'](w.sim['present'].get(ANN)!, 0);
  pick(w);
  expect(told(w.run(), ANN, 'refused')).toMatchObject([{ reason: 'ghost' }]);
});

test('tinkers make both by the numbers in the spec, and the shop makes nobody rich', () => {
  expect(recipeOf('lockpick')).toMatchObject({ skill: 'tinkering', materials: { ingot: 1 }, task: { from: 25, sure: 75 } });
  expect(recipeOf('practicelock')).toMatchObject({ skill: 'tinkering', materials: { ingot: 3 }, task: { from: 10, sure: 60 } });
  expect([SELLS.lockpick, SELLS.practicelock]).toEqual([8, 25]);
  expect([offerFor({ kind: 'lockpick' }), offerFor({ kind: 'practicelock' })]).toEqual([null, null]);
  expect(recycled({ kind: 'lockpick' } as never)).toBeNull();
  const back = recycled({ kind: 'practicelock' } as never)!;
  expect(offerFor({ kind: back.kind })! * back.amount).toBeLessThan(SELLS.practicelock);
});

test('a new locksmith has what it needs, and only whole ids are understood', () => {
  expect(gearOf({ lockpicking: 50 })).toEqual([['gold', 100], ['lockpick', 20], ['practicelock', 1]]);
  expect(parseClientMessage(JSON.stringify({ type: 'pick', id: 1, lock: 2 }))).toEqual({ type: 'pick', id: 1, lock: 2 });
  expect(parseClientMessage(JSON.stringify({ type: 'pick', id: 1, x: 2, y: 3 }))).toEqual({ type: 'pick', id: 1, x: 2, y: 3 });
  for (const bad of [{ id: 1, x: 2 }, { id: 1, x: -1, y: 3 }]) expect(parseClientMessage(JSON.stringify({ type: 'pick', ...bad }))).toBeNull();
  for (const bad of [{ id: 1 }, { id: 0, lock: 2 }, { id: 1, lock: 1.5 }, { id: '1', lock: 2 }]) expect(parseClientMessage(JSON.stringify({ type: 'pick', ...bad }))).toBeNull();
});

// ---- Locked chests ----

const CHEST = { x: 129, y: 128 };
/** Ann and Bob beside a chest with the easier lock, both with five lockpicks. */
const vault = ({ skill = 900, items = [], ...options }: NonNullable<Parameters<typeof fightWorld>[0]> & { skill?: number } = {}) => fightWorld({
  random: () => 0.99, ...options, items: [picks(), item(PICKS + 1, 'lockpick', { amount: 5, owner: BOB }), ...items],
  map: { spawnAreas: [], breakables: [[CHEST.x, CHEST.y, 'chest']], locks: [[CHEST.x, CHEST.y, 'strong']], ...options.map },
  change: (all) => { for (const one of all) one.skills.lockpicking = skill; options.change?.(all); },
});
const pickChest = (w: World, id = ANN, tile = CHEST) => w.do(id, { type: 'pick', id: PICKS + id - ANN, ...tile });
const why = (messages: ReturnType<World['run']>, id = ANN) => told(messages, id, 'rest').filter((one) => one.id === id).map(({ reason }) => reason);

test('a locked chest opens only for a lockpick, and is full and locked again after half an hour', () => {
  const w = vault();
  w.do(ANN, { type: 'smash', ...CHEST });
  expect(told(w.run(), ANN, 'refused')).toEqual([{ type: 'refused', reason: 'padlocked' }]);
  pickChest(w);
  const begun = w.run(CHEST_PICK_MS - 200);
  expect(told(begun, BOB, 'work')).toMatchObject([{ id: ANN }]);
  expect(told(begun, ANN, 'chest')).toEqual([]);
  const seen = w.run(400);
  expect(told(seen, ANN, 'chest')[0]!.contents[1]).toEqual({ kind: 'gold', amount: 100 });
  expect([w.count('gold', ANN), w.gold, w.count('lockpick', ANN), why(seen)]).toEqual([100, 100, 5, [undefined]]);
  pickChest(w, BOB);
  expect(why(w.run(), BOB)).toEqual(['emptied']);
  w.run(CHEST_MS);
  w.do(BOB, { type: 'smash', ...CHEST });
  expect(told(w.run(), BOB, 'refused')).toEqual([{ type: 'refused', reason: 'padlocked' }]);
});

test('every failure at a chest breaks a lockpick, and work goes on until the last one', () => {
  const w = vault({ skill: 400 });
  pickChest(w);
  expect(told(w.run(CHEST_PICK_MS + 200), ANN, 'picked')).toEqual([{ type: 'picked', success: false, left: 4 }]);
  const seen = w.run(5 * CHEST_PICK_MS);
  expect(told(seen, ANN, 'picked').map(({ left }) => left)).toEqual([3, 2, 1, 0]);
  expect([w.count('lockpick', ANN), why(seen)]).toEqual([0, [undefined]]);
});

test('a lock out of reach teaches nothing and costs nothing', () => {
  const w = vault({ skill: 399 });
  pickChest(w);
  expect(why(w.run(CHEST_PICK_MS + 200))).toEqual(['tooHard']);
  expect([w.count('lockpick', ANN), w.saved.get(ANN)!.skills.lockpicking]).toEqual([5, 399]);
  const chances = Object.values(CHEST_LOCKS).map(({ task }) => [task.from - 0.1, task.from, task.sure].map((skill) => successChance(skill * 10, task)));
  expect(chances).toEqual([[0, 0.2, 1], [0, 0.2, 1]]);
});

test('whoever is first has the chest, and the others stop at no cost', () => {
  const w = vault();
  pickChest(w);
  w.run(1_000);
  pickChest(w, BOB);
  const seen = w.run(CHEST_PICK_MS - 800);
  expect([told(seen, ANN, 'chest').length, told(seen, BOB, 'chest').length, why(seen, BOB)]).toEqual([1, 0, ['emptied']]);
  expect([w.count('lockpick', BOB), w.count('gold', BOB)]).toEqual([5, 0]);
});

test('walking away, fighting and distance end or prevent an attempt at a chest, and so does death', () => {
  const w = vault();
  pickChest(w);
  w.run(2_000);
  w.sim.step(ANN, 5, true, 0);
  expect(told(w.run(2 * CHEST_PICK_MS), ANN, 'chest')).toEqual([]);
  pickChest(w); // from two tiles away
  expect(why(w.run())).toEqual(['far']);
  expect(w.count('lockpick', ANN)).toBe(5);
  const ghost = vault({ change: ([ann]) => { ann!.health = 0; } });
  pickChest(ghost);
  expect(told(ghost.run(), ANN, 'refused')).toEqual([{ type: 'refused', reason: 'ghost' }]);
  const nothing = vault();
  pickChest(nothing, ANN, { x: 127, y: 128 });
  expect(why(nothing.run())).toEqual(['nolock']);
});

test('nobody picks a chest while hunted, and whoever is hit lets go of it', () => {
  const w = vault({ people: ['Ann'], map: { spawnAreas: [lair(133)] } });
  pickChest(w);
  const seen = w.run(CHEST_PICK_MS + 200);
  expect(told(seen, ANN, 'chest')).toEqual([]);
  expect(['hurt', 'hunted']).toContain(why(seen)[0]);
  pickChest(w);
  expect(why(w.run())).toEqual(['hunted']);
  expect(w.count('lockpick', ANN)).toBe(5);
  const hit = vault();
  pickChest(hit);
  hit.run(1_000);
  hit.sim['hurt'](hit.sim['present'].get(ANN)!, 1);
  expect(why(hit.run(TICK_MS))).toEqual(['hurt']);
});

test('what does not fit into a full backpack lies at the feet of the locksmith', () => {
  const w = vault({ items: Array.from({ length: MAX_ITEMS - 1 }, (_, i) => item(100 + i, 'sword', { durability: 9, maximum: 9 })) });
  pickChest(w);
  w.run(CHEST_PICK_MS + 200);
  expect([w.count('gold', ANN), w.count('gold')]).toEqual([0, 100]);
});

test('locks guard more gold, and nothing else more', () => {
  for (const [lock, least, most] of [[null, 20, 40], ['strong', 60, 100], ['masterly', 100, 160]] as const) {
    const gold = Array.from({ length: 3_000 }, () => chestLoot(Math.random, lock));
    const amounts = gold.map(([, coins]) => coins!.amount), rest = gold.map(([thing]) => thing!.amount);
    expect([Math.min(...amounts), Math.max(...amounts), Math.min(...rest), Math.max(...rest)]).toEqual([least, most, 4, 10]);
  }
});
