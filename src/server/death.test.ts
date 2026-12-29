import { expect, test } from 'vitest';
import { looksFrom } from '../shared/looks.ts';
import { MAX_NESTING, type Worn } from '../shared/items.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { CORPSE_MS, type ItemRecord } from './items.ts';
import { CLAIM_MS, TICK_MS } from './simulation.ts';
import { ANN, BOB, FOE, dressed, fightWorld, item, lair, told } from './test-fights.ts';

const SWORD = item(1, 'sword', { slot: 'right' });
/** Learns nothing worth mentioning; hits hard. */
const hits = () => 0.2;
type World = ReturnType<typeof fightWorld>;

/** Ann kills the monster, and the corpse is returned. */
function slay(w: World, who = ANN): ItemRecord {
  w.do(who, { type: 'attack', id: FOE });
  for (let i = 0; i < 2_000 && w.corpses().length === 0; i++) w.run();
  return w.corpses()[0]!;
}
const reasons = (messages: ReturnType<World['run']>, who: number) => told(messages, who, 'refused').map(({ reason }) => reason);
const inside = (w: World, bag: number) => [...w.known.values()].filter((record) => record.bag === bag);

test('only whoever did the most damage can open a corpse at first, and then anyone', () => {
  const w = fightWorld({ items: [SWORD], random: hits });
  const corpse = slay(w);
  expect(corpse.corpse).toMatchObject({ of: 'skeleton', owner: ANN, heir: 'Ann' });
  const gold = inside(w, corpse.id).find(({ kind }) => kind === 'gold')!;
  expect(w.gold).toBe(gold.amount);
  w.do(BOB, { type: 'takeAll', id: corpse.id });
  w.sim.open(BOB, corpse.id);
  w.sim.move(BOB, gold.id, 1, { in: 'pack', at: null });
  const refused = told(w.run(), BOB, 'refused');
  expect(refused.map(({ reason }) => reason)).toEqual(['gone', 'claimed', 'gone']);
  expect(refused[1]!.seconds).toBeGreaterThan(CLAIM_MS / 1000 - 3);
  w.sim.open(ANN, corpse.id);
  expect(told(w.run(), ANN, 'opened')[0]!.items.map(({ id }) => id)).toContain(gold.id);

  w.run(CLAIM_MS);
  w.sim.open(BOB, corpse.id);
  w.run();
  // Both want the same thing in the same tick.
  w.sim.move(BOB, gold.id, gold.amount, { in: 'pack', at: null });
  w.sim.move(ANN, gold.id, gold.amount, { in: 'pack', at: null });
  w.run();
  expect(w.count('gold')).toBe(gold.amount);
  expect(w.count('gold', ANN)).toBe(gold.amount); // she acts first in every tick
});

test('nobody can move a corpse or put anything into it, and it decays with its contents', () => {
  const w = fightWorld({ items: [SWORD, item(5, 'log'), item(6, 'bag')], random: hits });
  const corpse = slay(w);
  w.sim.open(ANN, corpse.id);
  w.sim.move(ANN, corpse.id, 1, { in: 'pack', at: null });
  w.sim.move(ANN, corpse.id, 1, { in: 'ground', x: 128, y: 127 });
  w.sim.move(ANN, 5, 1, { in: 'bag', id: corpse.id, at: null });
  const [gold] = inside(w, corpse.id);
  w.sim.move(ANN, gold!.id, 1, { in: 'bag', id: corpse.id, at: { x: 0, y: 0 } });
  expect(reasons(w.run(), ANN)).toEqual(['fixed', 'fixed', 'fixed', 'fixed']);
  const messages = w.run(CORPSE_MS.monster + TICK_MS);
  expect(told(messages, ANN, 'closed').at(-1)!.ids).toEqual([corpse.id]);
  expect(w.corpses().filter(({ id }) => id === corpse.id)).toEqual([]);
  expect(inside(w, corpse.id)).toEqual([]);
  expect(w.gold).toBe(w.count('gold')); // what decayed was logged
});

test('on a tie, the corpse is for whoever struck first', () => {
  const w = fightWorld({ items: [SWORD, { ...SWORD, id: 2, owner: BOB }], random: hits, change: (both) => both.forEach((one) => { one.attributes.strength = 100; }) });
  // The same damage each, as both begin in the same tick and strike together. Bob is asked for first, but Ann acts first.
  w.do(BOB, { type: 'attack', id: FOE });
  expect(slay(w).corpse!.owner).toBe(ANN);
});

/** Ann with 125 things in her backpack, 5 bags inside each other, and something in both hands and in every place for armour. */
function hoarder(): ItemRecord[] {
  return [
    SWORD, item(2, 'shield', { slot: 'left' }), item(3, 'platetunic', { slot: 'chest' }), item(5, 'chaincoif', { slot: 'head' }), item(6, 'plategorget', { slot: 'neck' }),
    item(7, 'platesleeves', { slot: 'arms' }), item(8, 'ringgloves', { slot: 'hands' }), item(9, 'chainleggings', { slot: 'legs' }), item(4, 'gold', { amount: 77 }),
    ...Array.from({ length: MAX_NESTING }, (_, i) => item(10 + i, 'bag', i ? { owner: null, bag: 9 + i } : {})),
    item(20, 'gold', { amount: 5, owner: null, bag: 9 + MAX_NESTING }),
    ...Array.from({ length: 123 }, (_, i) => item(100 + i, 'axe')),
    item(300, 'bow', { owner: BOB }),
  ];
}
const dying = (options: Parameters<typeof fightWorld>[0] = {}) => fightWorld({
  items: hoarder(), random: hits, change: ([ann]) => { ann!.health = 1; }, map: { spawnAreas: [lair()], healer: { x: 131, y: 128 } }, ...options,
});
/** Until Ann is dead. */
function kill(w: World): ReturnType<World['run']> {
  const messages = [...w.first];
  for (let i = 0; i < 1_000 && told(messages, ANN, 'ghost').length === 0; i++) messages.push(...w.run());
  return messages;
}

test('death moves everything into a corpse at once and loses nothing, also with a trade open', () => {
  const w = dying({ map: { spawnAreas: [lair(132)] } });
  w.sim.trade(ANN, { type: 'trade', id: BOB });
  w.sim.trade(BOB, { type: 'trade', id: ANN });
  w.sim.trade(ANN, { type: 'offer', id: 10, amount: 1 });
  w.run();
  const before = [...w.known.values()].map(({ kind, amount }) => `${kind} ${amount}`).sort();
  const messages = kill(w);
  expect(told(messages, ANN, 'tradeEnded')).toEqual([{ type: 'tradeEnded', reason: 'died' }]);
  expect(told(messages, BOB, 'ghost')).toEqual([{ type: 'ghost', id: ANN, ghost: true }]);
  const [corpse] = w.corpses();
  expect(corpse).toMatchObject({ x: 128, y: 128, corpse: { of: 'person', name: 'Ann', owner: ANN, until: null, looks: looksFrom(5) } });
  expect(told(messages, ANN, 'remains').at(-1)).toMatchObject({ at: { x: 128, y: 128 }, left: CORPSE_MS.person });
  expect([...w.known.values()].filter(({ owner }) => owner === ANN)).toEqual([]);
  expect(inside(w, corpse!.id)).toHaveLength(8 + 1 + 1 + 123);
  expect([...w.known.values()].filter(({ id }) => id !== corpse!.id).map(({ kind, amount }) => `${kind} ${amount}`).sort()).toEqual(before);
  expect(w.saved.get(ANN)!.health).toBe(0);
  expect(told(messages, ANN, 'load').at(-1)!.weight).toBe(0);
});

test('a ghost can do nothing but walk, and the living hear only OooOoo from it', () => {
  const w = dying();
  kill(w);
  w.sim.open(ANN, w.corpses()[0]!.id);
  w.sim.move(ANN, 4, 1, { in: 'pack', at: null });
  w.sim.use(ANN, 1, { x: 127, y: 127 });
  w.sim.craft(ANN, 'sword', { x: 127, y: 127 });
  w.sim.buy(ANN, 'arrow', 1);
  w.sim.sell(ANN, 4, 1);
  w.sim.trade(ANN, { type: 'trade', id: BOB });
  w.do(ANN, { type: 'attack', id: FOE });
  w.do(ANN, { type: 'bandage', id: BOB });
  let messages = w.run();
  expect(reasons(messages, ANN)).toEqual(Array(9).fill('ghost'));
  w.sim.trade(BOB, { type: 'trade', id: ANN });
  w.sim.say(ANN, 'Help me');
  w.sim.say(BOB, 'What?');
  w.sim.step(ANN, 1, true, 0);
  messages = w.run();
  expect(reasons(messages, BOB)).toEqual(['dead']);
  expect(told(messages, ANN, 'say').map(({ text }) => text)).toEqual(['Help me', 'What?']);
  expect(told(messages, BOB, 'say').map(({ text }) => text)).toEqual(['OooOoo', 'What?']);
  expect(told(messages, BOB, 'step')).toMatchObject([{ id: ANN, x: 129 }]);
  expect(told(w.run(30_000), ANN, 'swing').filter(({ target }) => target === ANN)).toEqual([]); // the monster looks elsewhere
  expect(w.saved.get(ANN)!.health).toBe(0);
});

test('nobody else can ever open the corpse of a player, and its owner can take everything back', () => {
  const w = dying({
    random: Math.random, change: ([ann, bob]) => { ann!.health = 1; bob!.attributes.strength = 20_000; bob!.health = 10_000; },
  });
  kill(w);
  const [corpse] = w.corpses();
  w.run(CLAIM_MS + 1_000);
  w.sim.open(BOB, corpse!.id);
  w.do(BOB, { type: 'takeAll', id: corpse!.id });
  expect(reasons(w.run(), BOB)).toEqual(['owned', 'gone']);

  // The healer stands three steps away.
  w.do(ANN, { type: 'healer' });
  const back = w.run();
  expect(told(back, BOB, 'ghost')).toEqual([{ type: 'ghost', id: ANN, ghost: false }]);
  expect(told(back, ANN, 'health').at(-1)).toEqual({ type: 'health', id: ANN, health: 38, maximum: 75 });
  w.do(ANN, { type: 'healer' });
  expect(told(w.run(), ANN, 'well')).toHaveLength(1);

  // The monster is still there, but one tick is all it takes.
  w.sim.open(ANN, corpse!.id);
  w.do(ANN, { type: 'takeAll', id: corpse!.id });
  const messages = w.run();
  // 133 things do not fit where 125 may be, but all the rest does.
  expect(reasons(messages, ANN)).toEqual(['full']);
  expect(inside(w, corpse!.id)).toHaveLength(8);
  expect([...w.known.values()].filter(({ owner, slot }) => owner === ANN && slot === null)).toHaveLength(125);
  expect(w.count('gold')).toBe(82);
  w.do(ANN, { type: 'healer' });
  w.run();
});

test('the bag limits hold again for what comes out of a corpse', () => {
  const w = dying({ random: Math.random });
  kill(w);
  const [corpse] = w.corpses();
  w.do(ANN, { type: 'healer' });
  w.sim.open(ANN, corpse!.id);
  w.sim.move(ANN, 100, 1, { in: 'pack', at: null });
  w.run();
  // The whole nest may go into the backpack, but not into a bag that is in it, nor may its inside get deeper.
  w.sim.move(ANN, 10, 1, { in: 'pack', at: null });
  expect(reasons(w.run(), ANN)).toEqual([]);
  expect(w.known.get(10)).toMatchObject({ owner: ANN, bag: null });
});

test('closing the browser in a fight does not save a character, who returns as a ghost', () => {
  const w = dying({ change: ([ann]) => { ann!.health = 8; }, items: [item(1, 'gold', { amount: 9 })] });
  w.sim.disconnect(ANN);
  const messages = w.run(20_000);
  expect(told(messages, BOB, 'ghost')).toHaveLength(1);
  expect(told(messages, BOB, 'leave')).toMatchObject([{ id: ANN }]); // the ghost of someone away vanishes at once
  w.sim.join('Ann');
  const back = w.run();
  expect(told(back, ANN, 'health')[0]!.health).toBe(0);
  expect(told(back, ANN, 'remains')[0]!.at).toEqual({ x: 128, y: 128 });
  expect(told(back, BOB, 'enter')).toMatchObject([{ id: ANN, ghost: true }]);
  w.sim.disconnect(ANN);
  expect(told(w.run(), BOB, 'leave')).toHaveLength(1);
});

test('an emptied corpse stays, but its owner is no longer sent there', () => {
  const w = dying({ random: Math.random, items: [item(1, 'gold', { amount: 9 })] });
  kill(w);
  const [corpse] = w.corpses();
  w.do(ANN, { type: 'healer' });
  w.sim.open(ANN, corpse!.id);
  w.do(ANN, { type: 'takeAll', id: corpse!.id });
  const messages = w.run();
  expect(w.count('gold', ANN)).toBe(9);
  expect(told(messages, ANN, 'remains').at(-1)!.at).toBeNull();
  expect(w.corpses()).toHaveLength(1);
});

// ---- Bandages

const HEALER = item(1, 'bandage', { amount: 10 });
const hospital = (options: Parameters<typeof fightWorld>[0] = {}) => fightWorld({
  items: [HEALER, { ...HEALER, id: 2, owner: BOB }], random: hits, map: { spawnAreas: [], healer: { x: 131, y: 128 } },
  change: (all) => all.forEach((one) => { one.health = 20; one.skills.healing = 300; }), ...options,
});
const ended = (messages: ReturnType<World['run']>, who: number) => told(messages, who, 'healingEnded').map(({ reason }) => reason);

test('a bandage takes its time, uses one, and heals more with more skill', () => {
  const w = hospital({ people: ['Ann', 'Bob'] });
  w.do(ANN, { type: 'bandage', id: ANN });
  let messages = w.run(5_000);
  expect(told(messages, BOB, 'healing')).toEqual([{ type: 'healing', id: ANN, patient: ANN }]);
  expect(told(messages, ANN, 'healed')).toEqual([]);
  messages = w.run();
  // 5 + 30 / 5 + a fifth of 13.5.
  expect(told(messages, ANN, 'healed')).toEqual([{ type: 'healed', id: ANN, patient: ANN, amount: 13 }]);
  expect(w.saved.get(ANN)!.health).toBe(34); // and one that returned by itself
  expect(w.count('bandage', ANN)).toBe(9);

  w.do(ANN, { type: 'bandage', id: BOB });
  expect(told(w.run(4_000), BOB, 'healed')).toEqual([]);
  expect(told(w.run(), BOB, 'healed')).toHaveLength(1);

  const failing = hospital({ random: () => 0.99 });
  failing.do(ANN, { type: 'bandage', id: ANN });
  expect(told(failing.run(5_100), ANN, 'healed')).toEqual([{ type: 'healed', id: ANN, patient: ANN, amount: 0 }]);
  expect(failing.count('bandage', ANN)).toBe(9);
});

test('one bandage at a time for each healer and each patient, and none for the healthy or without one', () => {
  const w = hospital({ people: ['Ann', 'Bob', 'Cid', 'Dan'], change: (all) => all.forEach((one, i) => { one.health = i === 3 ? 75 : 20; }) });
  w.do(ANN, { type: 'bandage', id: 4 });
  w.do(ANN, { type: 'bandage', id: 3 });
  w.do(ANN, { type: 'bandage', id: 3 });
  w.do(BOB, { type: 'bandage', id: 3 });
  w.do(3, { type: 'bandage', id: ANN });
  w.do(ANN, { type: 'bandage', id: 99 });
  const messages = w.run();
  expect(reasons(messages, ANN)).toEqual(['healthy', 'healing', 'gone']);
  expect(reasons(messages, BOB)).toEqual(['tended']);
  expect(reasons(messages, 3)).toEqual(['bandage']);
  expect(told(messages, 4, 'healing')).toHaveLength(1);
  w.run(10_000);
  expect(w.count('bandage')).toBe(19);
});

test('distance, damage and the departure of either end it, at the cost of that one bandage', () => {
  const away = hospital();
  away.do(ANN, { type: 'bandage', id: BOB });
  away.run();
  for (let i = 0; i < 2; i++) away.sim.step(BOB, 1, true, 0);
  expect(ended(away.run(1_000), ANN)).toEqual([]); // still within reach
  away.sim.step(BOB, 1, true, 0);
  expect(ended(away.run(6_000), ANN)).toEqual(['far']);
  expect(away.count('bandage', ANN)).toBe(9);
  expect(away.saved.get(BOB)!.health).toBe(21);

  const gone = hospital();
  gone.do(ANN, { type: 'bandage', id: BOB });
  gone.run();
  gone.sim.disconnect(ANN);
  expect(told(gone.run(6_000), BOB, 'healed')).toEqual([]);

  const hurt = hospital({ map: { spawnAreas: [lair()] } });
  hurt.do(ANN, { type: 'bandage', id: ANN });
  expect(ended(hurt.run(4_000), ANN)).toEqual(['hurt']);
  expect(hurt.count('bandage', ANN)).toBe(9);
  // A blow that misses does not.
  const missed = hospital({ map: { spawnAreas: [lair()] }, random: () => 0.9 });
  missed.do(ANN, { type: 'bandage', id: ANN });
  expect(ended(missed.run(6_000), ANN)).toEqual([]);
});

test('a skilled healer brings a ghost back, if its player agrees', () => {
  const ward = (skill: number, options = {}) => hospital({
    change: ([ann, bob]) => { ann!.skills.healing = skill; bob!.health = 0; }, ...options,
  });
  const unskilled = ward(799);
  unskilled.do(ANN, { type: 'bandage', id: BOB });
  expect(reasons(unskilled.run(), ANN)).toEqual(['unskilled']);

  const w = ward(800, { random: () => 0.1 });
  w.do(ANN, { type: 'bandage', id: BOB });
  expect(told(w.run(), BOB, 'offerLife')).toEqual([{ type: 'offerLife', name: 'Ann' }]);
  w.do(BOB, { type: 'answer', yes: false });
  let messages = w.run();
  expect(ended(messages, ANN)).toEqual(['declined']);
  expect(told(messages, BOB, 'offerLife')).toEqual([{ type: 'offerLife', name: null }]);
  expect(w.count('bandage', ANN)).toBe(10);
  w.do(BOB, { type: 'answer', yes: true }); // nobody asks any more
  w.run();
  w.do(ANN, { type: 'bandage', id: BOB });
  w.run(12_000);
  expect(w.saved.get(BOB)!.health).toBe(0); // without an answer nothing happens
  w.do(BOB, { type: 'answer', yes: true });
  messages = w.run(10_000);
  expect(told(messages, BOB, 'ghost')).toEqual([]);
  messages = w.run(200);
  expect(told(messages, BOB, 'ghost')).toEqual([{ type: 'ghost', id: BOB, ghost: false }]);
  expect(w.saved.get(BOB)!.health).toBe(8);
  expect(w.count('bandage', ANN)).toBe(9);

  const silent = ward(800);
  silent.do(ANN, { type: 'bandage', id: BOB });
  expect(ended(silent.run(31_000), ANN)).toEqual(['silent']);
  expect(silent.count('bandage', ANN)).toBe(10);
});

// ---- Everything at once

test('thousands of random fights, deaths, thefts and decays lose and copy nothing, and the gold log agrees', () => {
  const seen = { ghost: 0, healed: 0, opened: 0, corpses: 0, swing: 0 };
  // Several short lives of a world, since in a long one everything decays.
  for (let round = 0; round < 12; round++) randomWorld(seen);
  expect(Math.min(...Object.values(seen)), JSON.stringify(seen)).toBeGreaterThan(5);
}, 60_000);

function randomWorld(seen: Record<'ghost' | 'healed' | 'opened' | 'corpses' | 'swing', number>) {
  const epochs: number[] = [];
  const some = (n: number) => Math.floor(Math.random() * n);
  const people = ['Ann', 'Bob', 'Cid', 'Dan'];
  const start = people.flatMap((_, i) => [
    ...dressed(i % 2 ? 'archer' : 'warrior', i + 1).items, item(1_000 + i, 'bag', { owner: i + 1 }),
    item(1_100 + i, 'log', { owner: null, bag: 1_000 + i, amount: 3 }),
  ]);
  const w = fightWorld({
    people, items: start, change: (all) => all.forEach((one, i) => { Object.assign(one, dressed(i % 2 ? 'archer' : 'warrior', i + 1).record); one.skills.healing = 900; one.attributes.strength = 300; one.health = 200; }),
    map: { spawnAreas: [{ monster: 'skeleton', limit: 3, x: 118, y: 118, width: 20, height: 20 }, lair(134, 128, 'knight')], healer: { x: 128, y: 128 } },
  });
  const goldAtFirst = w.count('gold');
  const known = people.map(() => new Set<number>());
  /** What each was told that the people in its view wear, itself too. */
  const worn = people.map(() => new Map<number, Worn>());
  let logs = 0;
  for (let i = 0; i < 5_000; i++) {
    const id = 1 + some(people.length);
    const ghost = w.saved.get(id)!.health === 0;
    const all = [...w.known.values()];
    const any = all[some(all.length)]!;
    const corpses = w.corpses();
    const corpse = corpses[some(corpses.length)];
    const foes = [...known[id - 1]!];
    const what = some(ghost ? 3 : 12);
    if (what < 2) w.sim.step(id, some(8) as 0, some(2) === 0, epochs[id] ?? 0);
    else if (what === 2) w.do(id, some(2) ? { type: 'healer' } : { type: 'answer', yes: some(4) > 0 });
    else if (what < 6 && foes.length > 0) w.do(id, { type: 'attack', id: foes[some(foes.length)]! });
    else if (what === 6) w.do(id, { type: 'bandage', id: 1 + some(people.length) });
    else if (what === 7) w.sim.move(id, any.id, 1 + some(any.amount), { in: 'pack', at: null });
    else if (what === 8) w.sim.move(id, any.id, any.amount, { in: 'worn' });
    else if (what === 9) w.sim.move(id, any.id, 1 + some(any.amount), { in: 'bag', id: all[some(all.length)]!.id, at: null });
    else if (corpse && what === 10) w.sim.open(id, corpse.id);
    else if (corpse) w.do(id, { type: 'takeAll', id: corpse.id });
    if (some(400) === 0) { w.sim.disconnect(id); w.sim.join(people[id - 1]!); epochs[id] = 0; }
    for (const { to, message } of w.run()) listen(to, message);
    if (i % 100) continue;
    for (const [who, wears] of worn.flatMap((each) => [...each])) {
      const really = [...w.known.values()].filter(({ owner, slot }) => owner === who && slot).map(({ kind }) => kind);
      expect(wears.map(({ kind }) => kind).sort(), `worn by ${who}`).toEqual(really.sort());
    }
    expect(w.gold + goldAtFirst).toBe(w.count('gold'));
    const records = new Map([...w.known.values()].map((record) => [record.id, record]));
    for (const { bag, owner, expires, id: which } of records.values()) {
      expect(Number(bag !== null) + Number(owner !== null) + Number(expires !== null), `item ${which}`).toBe(1);
      if (bag !== null) expect(['bag', 'corpse']).toContain(records.get(bag)?.kind);
      if (owner !== null) expect(w.saved.get(owner)!.health, `item ${which} of a ghost`).toBeGreaterThan(0);
    }
    logs = w.count('log');
  }
  function listen(to: number, message: ServerMessage) {
    if (message.type === 'correct') epochs[to] = message.epoch;
    if (message.type === 'welcome') {
      known[to - 1]!.clear();
      worn[to - 1]!.clear();
    }
    if (message.type === 'welcome' || message.type === 'worn' || (message.type === 'enter' && message.worn)) worn[to - 1]!.set(message.id, message.worn!);
    if (message.type === 'leave') worn[to - 1]!.delete(message.id);
    if (message.type === 'enter' && message.monster) known[to - 1]!.add(message.id);
    if (message.type === 'leave') known[to - 1]!.delete(message.id);
    if (message.type in seen) seen[message.type as keyof typeof seen]++;
    seen.corpses = Math.max(seen.corpses, w.corpses().length);
  }
  expect(logs).toBeLessThanOrEqual(12); // nothing makes logs here; some decayed
}

