import { expect, test } from 'vitest';
import type { ClientMessage } from '../shared/protocol.ts';
import { maxHealth, maxMana } from '../shared/skills.ts';
import { ALERT_MS, CALM_MS, STEP_BACK_MS, TRAIL_MS, TRY_MS, stepsUnseen } from '../shared/stealth.ts';
import { HERBS } from '../shared/spells.ts';
import { testMap } from '../shared/test-map.ts';
import { TICK_MS, type Outgoing } from './simulation.ts';
import { ANN, BOB, FOE, fightWorld, item, lair, told } from './test-fights.ts';
import { AMY, DOORSTEP, FAY, SAM, home } from './test-home.ts';

const CAT = 3;
/** Everything is lawless but the corner where the map begins. */
const SOUTH = { spawn: { x: 5, y: 5 }, border: { x: 0, y: 20, width: 256, height: 1 }, spawnAreas: [] };
const BOOK = 1, SWORD = 50, BAG = 60, PLATE = 70;
const KIT = [
  item(BOOK, 'spellbook'), ...HERBS.map((kind, i) => item(10 + i, kind, { amount: 50, x: 32 * i })), item(20, 'bandage', { amount: 50 }),
  item(SWORD, 'sword', { slot: 'right', durability: 150, maximum: 150 }), item(BAG, 'bag'), item(61, 'gold', { owner: null, bag: BAG, amount: 5 }),
];

/** Ann is a master of hiding and Bob of tracking. Low rolls succeed. */
function world({ skill = 1_000, change, map = SOUTH, items = [], ...options }: Parameters<typeof fightWorld>[0] & { skill?: number } = {}) {
  return fightWorld({
    people: ['Ann', 'Bob', 'Cat'], random: () => 0, map, items: [...KIT, ...items], ...options,
    change: (records) => {
      for (const one of records) {
        one.attributes = { strength: 100, dexterity: 60, intelligence: 60 };
        one.health = maxHealth(one.attributes);
        one.mana = maxMana(one.attributes);
      }
      Object.assign(records[0]!.skills, { hiding: skill, magery: 700, swordsmanship: 700, healing: 700 });
      if (records[1]) records[1].skills.tracking = 1_000;
      change?.(records);
    },
  });
}
type World = Pick<ReturnType<typeof world>, 'sim' | 'run'>;
const person = (w: World, id: number) => w.sim['present'].get(id)!;
const hide = (w: World, id = ANN) => { w.sim.command(id, { type: 'hide' }); return w.run(); };
const step = (w: World, id: number, direction = 0, run = false) => { w.sim.step(id, direction as 0, run, person(w, id).epoch); return w.run(500); };
const put = (w: World, id: number, x: number, y: number) => { w.sim['jump'](person(w, id), { x, y }); return w.run(); };
const reasons = (messages: Outgoing[], id = ANN) => told(messages, id, 'refused').map(({ reason }) => reason);
const states = (messages: Outgoing[], id = ANN) => told(messages, id, 'hidden').map(({ steps }) => steps);
const enters = (messages: Outgoing[], to: number, id = ANN) => told(messages, to, 'enter').filter((one) => one.id === id).length;
const leaves = (messages: Outgoing[], to: number, id = ANN) => told(messages, to, 'leave').filter((one) => one.id === id).length;

test('whoever hides leaves the sight of everyone, and still sees them', () => {
  const w = world();
  const messages = hide(w);
  expect([BOB, CAT].map((id) => leaves(messages, id))).toEqual([1, 1]);
  expect(states(messages)).toEqual([20]);
  expect(told(messages, ANN, 'leave')).toEqual([]);
  const later = [...step(w, ANN), ...step(w, BOB, 4)];
  expect(told(later, ANN, 'step').map(({ id }) => id)).toEqual([BOB]);
  expect(JSON.stringify(later.filter(({ to }) => to !== ANN).filter(({ message }) => 'id' in message && message.id === ANN))).toBe('[]');
  // Someone who comes along later sees nobody either, but is seen.
  put(w, CAT, 200, 200);
  const back = put(w, CAT, 128, 128);
  expect([enters(back, CAT), enters(back, CAT, BOB), enters(back, ANN, CAT)]).toEqual([0, 1, 1]);
});

test('nobody is told what someone put on right before hiding', () => {
  const w = world();
  w.sim.move(ANN, SWORD, 1, { in: 'pack', at: null });
  const messages = hide(w);
  expect(told(messages, ANN, 'worn')).toHaveLength(1);
  expect(told(messages, BOB, 'worn')).toEqual([]);
});

test('nobody is told that the crime of someone hidden is over', () => {
  const w = world();
  person(w, ANN).criminalUntil = 5_000;
  const messages = [...hide(w), ...w.run(6_000)];
  expect(told(messages, ANN, 'crime').at(-1)?.crime).toBeNull();
  expect(told(messages, BOB, 'crime')).toEqual([]);
});

test('hiding takes luck, and a failed try gives away whoever was hidden', () => {
  let roll = 0;
  const w = world({ skill: 0, random: () => roll });
  hide(w);
  expect(person(w, ANN).hidden).not.toBeNull();
  expect(reasons(hide(w))).toEqual(['weary']);
  w.run(TRY_MS);
  roll = 0.9;
  const messages = hide(w);
  expect(told(messages, ANN, 'hidden').at(-1)).toEqual({ type: 'hidden', steps: null, why: 'failed' });
  expect(enters(messages, BOB)).toBe(1);
});

test('nobody hides in a fight, or while a monster that is after them sees them', () => {
  const w = world();
  w.do(BOB, { type: 'attack', id: ANN });
  w.run(1_000);
  w.sim.stop(BOB);
  expect(reasons(hide(w))).toEqual(['fighting']);
  expect(reasons(hide(w, BOB), BOB)).toEqual(['fighting']);
  w.run(CALM_MS);
  expect(reasons(hide(w))).toEqual([]);
  expect(person(w, ANN).hidden).not.toBeNull();

  const hunted = world({ people: ['Ann'], map: { spawnAreas: [lair(133, 128)] } });
  while (!hunted.sim['monsters'].present.get(FOE)!.target) hunted.run();
  expect(reasons(hide(hunted))).toEqual(['watched']);
});

test('nobody hides while trading or bandaging', () => {
  const w = world();
  w.sim.trade(ANN, { type: 'trade', id: BOB });
  w.run();
  expect(reasons(hide(w))).toEqual(['engaged']);
  w.sim.trade(ANN, { type: 'cancel' });
  person(w, ANN).health = 50;
  w.do(ANN, { type: 'bandage', id: ANN });
  w.run();
  expect(reasons(hide(w))).toEqual(['engaged']);
});

test('monsters and players lose whoever hides, and monsters do not notice it', () => {
  const w = world({ people: ['Ann'], map: { spawnAreas: [lair(150, 128)] } });
  hide(w);
  put(w, ANN, 147, 128);
  const foe = w.sim['monsters'].present.get(FOE)!;
  w.run(10_000);
  expect([foe.target?.name, person(w, ANN).health]).toEqual([undefined, maxHealth(person(w, ANN).attributes)]);
  w.sim.say(ANN, 'Here!');
  w.run(3_000);
  expect(foe.target?.name).toBe('Ann');

  const south = world();
  south.do(BOB, { type: 'attack', id: ANN });
  person(south, BOB).swingAt = Infinity;
  south.run();
  expect(person(south, BOB).target).toBe(person(south, ANN));
  const messages = hide(south);
  expect(told(messages, BOB, 'target')).toEqual([{ type: 'target', id: null }]);
  south.do(BOB, { type: 'attack', id: ANN });
  expect(reasons(south.run(), BOB)).toEqual(['gone']);
});

test('a spell at someone who hides before it is done comes to nothing', () => {
  const w = world({ change: (all) => { all[1]!.skills.hiding = 1_000; } });
  w.do(ANN, { type: 'cast', spell: 'lightning', id: BOB });
  w.run();
  hide(w, BOB);
  expect(person(w, BOB).hidden).not.toBeNull();
  expect(reasons(w.run(5_000))).toEqual(['gone']);
  expect(person(w, BOB).hidden).not.toBeNull();
});

test('steps unseen are used up and come back while standing still', () => {
  const w = world({ skill: 300 });
  hide(w);
  for (let left = 5; left >= 0; left--) expect(states(step(w, ANN, left % 2 ? 0 : 4)).at(-1)).toBe(left);
  w.run(STEP_BACK_MS);
  expect(person(w, ANN).hidden!.steps).toBe(1);
  w.run(20 * STEP_BACK_MS);
  expect(person(w, ANN).hidden!.steps).toBe(6);
  for (let i = 0; i < 6; i++) step(w, ANN, i % 2 ? 0 : 4);
  const messages = step(w, ANN);
  expect(states(messages)).toEqual([null]);
  expect(enters(messages, BOB)).toBe(1);
});

test('running gives away, and so does every step in metal armour or with too little skill', () => {
  for (const [options, run] of [[{}, true], [{ skill: 200 }, false], [{ items: [item(PLATE, 'chaintunic', { slot: 'chest', durability: 50, maximum: 50 })] }, false]] as const) {
    const w = world({ ...options, items: 'items' in options ? [...options.items] : [] });
    hide(w);
    w.run(5_000);
    expect(person(w, ANN).hidden).not.toBeNull();
    expect([options, enters(step(w, ANN, 0, run), BOB)]).toEqual([options, 1]);
  }
});

const LOUD: [string, (w: ReturnType<typeof world>) => void][] = [
  ['speaking', (w) => w.sim.say(ANN, 'Boo')],
  ['attacking', (w) => w.do(ANN, { type: 'attack', id: BOB })],
  ['casting', (w) => w.do(ANN, { type: 'cast', spell: 'lightning', id: BOB })],
  ['dropping something', (w) => w.sim.move(ANN, 61, 5, { in: 'ground', ...person(w, ANN).tile })],
  ['asking for a trade', (w) => w.sim.trade(ANN, { type: 'trade', id: BOB })],
  ['bandaging', (w) => w.do(ANN, { type: 'bandage', id: ANN })],
  ['looting', (w) => w.do(ANN, { type: 'takeAll', id: 999 })],
  ['using a tool', (w) => w.sim.use(ANN, SWORD, { x: 128, y: 129 })],
  ['being hurt', (w) => w.sim['poison'](person(w, ANN), null)],
];
test.each(LOUD)('%s gives away', (_, act) => {
  const w = world();
  hide(w);
  act(w);
  const messages = w.run(6_000);
  expect(person(w, ANN).hidden).toBeNull();
  expect([BOB, CAT].map((id) => enters(messages, id))).toEqual([1, 1]);
});

test('looking into an own bag, readying a move and a private message do not', () => {
  const w = world();
  hide(w);
  w.sim.open(ANN, BAG);
  w.sim.close(ANN, BAG);
  w.do(ANN, { type: 'ready', on: true });
  w.do(ANN, { type: 'track' });
  w.do(ANN, { type: 'search' });
  w.sim.stop(ANN);
  w.sim.tell(ANN, 'I am near', 'Bob');
  const messages = w.run(1_000);
  expect(told(messages, ANN, 'opened')).toHaveLength(1);
  expect(person(w, ANN).hidden).not.toBeNull();
});

test('nobody strikes or casts in the moment of being seen again', () => {
  const w = world();
  hide(w);
  w.do(ANN, { type: 'attack', id: BOB });
  expect(told(w.run(ALERT_MS - 2 * TICK_MS), BOB, 'swing')).toEqual([]);
  expect(told(w.run(1_000), BOB, 'swing')).toHaveLength(1);
});

test('nobody is hidden in the house of another, but at home and with friends', () => {
  const w = home({ at: { [AMY]: DOORSTEP, [FAY]: DOORSTEP, [SAM]: DOORSTEP }, here: [AMY, FAY, SAM] });
  for (const id of [AMY, FAY, SAM]) {
    person(w as World, id).skills.hiding = 1_000;
    hide(w as World, id);
    expect(person(w as World, id).hidden).not.toBeNull();
    step(w as World, id);
  }
  expect([AMY, FAY, SAM].map((id) => person(w as World, id).hidden !== null)).toEqual([true, true, false]);
  w.run(TRY_MS);
  expect(reasons(hide(w as World, SAM), SAM)).toEqual(['strangeHouse']);
});

test('whoever leaves while hidden stays hidden, and learns of it on coming back', () => {
  const w = world();
  hide(w);
  w.sim.disconnect(ANN);
  expect(enters(w.run(5_000), BOB)).toBe(0);
  w.sim.join('Ann');
  const messages = w.run();
  expect(states(messages)).toEqual([20]);
  expect([enters(messages, BOB), enters(messages, ANN, BOB)]).toEqual([0, 1]);
  // One who left for good can be seen when it comes back.
  w.sim['vanish'](person(w, ANN));
  w.run();
  w.sim.join('Ann');
  expect(enters(w.run(), BOB)).toBe(1);
});

test('a search finds the hidden nearby by chance, and says and teaches nothing when it does not', () => {
  let roll = 0;
  const w = world({ random: () => roll, change: (all) => { all[1]!.skills.tracking = 500; } });
  const search = () => { w.do(BOB, { type: 'search' }); const messages = w.run(); w.run(TRY_MS); return messages; };
  hide(w);
  roll = 0.06; // Ann is found by one in twenty
  const failed = search();
  expect(told(failed, BOB, 'searched')).toEqual([{ type: 'searched', found: 0 }]);
  expect(failed.filter(({ to }) => to !== ANN)).toHaveLength(1);
  roll = 0;
  put(w, BOB, 128, 133);
  expect(told(search(), BOB, 'searched')).toEqual([{ type: 'searched', found: 0 }]);
  put(w, BOB, 128, 132);
  const messages = search();
  expect(told(messages, BOB, 'searched')).toEqual([{ type: 'searched', found: 1 }]);
  expect(told(messages, ANN, 'hidden')).toEqual([{ type: 'hidden', steps: null, why: 'found' }]);
  expect([enters(messages, BOB), enters(messages, CAT)]).toEqual([1, 1]);
  expect(told(messages, BOB, 'learned').some(({ what }) => what === 'tracking')).toBe(true);
  w.do(BOB, { type: 'search' });
  w.do(BOB, { type: 'search' });
  expect(reasons(w.run(), BOB)).toEqual(['weary']);
});

test('tracks are of one of each kind of monster, and of people only where both could fight', () => {
  const spawnAreas = [lair(158, 128), lair(168, 128), lair(128, 188, 'deer'), lair(128, 190, 'bear')];
  const tracks = (map: object, move?: (w: World) => void) => {
    const w = world({ map: { ...SOUTH, spawnAreas, ...map } });
    move?.(w);
    w.do(BOB, { type: 'track' });
    return told(w.run(), BOB, 'tracks').flatMap(({ near }) => near.map(({ name, away }) => [name, away]));
  };
  const beasts = [['a skeleton', 30], ['a deer', 60]];
  expect(tracks({}, (w) => { put(w, ANN, 128, 145); put(w, CAT, 128, 150); hide(w, ANN); })).toEqual([['Cat', 25], ...beasts]);
  expect(tracks({ border: null })).toEqual(beasts);
});

test('a trail shows the way until the other is in sight, hides or a minute has passed', () => {
  const follow = () => {
    const w = world();
    put(w, ANN, 128, 160);
    w.do(BOB, { type: 'track' });
    w.do(BOB, { type: 'follow', id: ANN });
    expect(told(w.run(), BOB, 'trail')).toEqual([{ type: 'trail', name: 'Ann', direction: expect.any(Number), away: 35 }]);
    expect(told(w.run(1_000), BOB, 'trail')).toEqual([]);
    return w;
  };
  const over = (messages: Outgoing[]) => told(messages, BOB, 'trail').flatMap((one) => ('over' in one ? [one.over] : []));
  expect(over(put(follow(), ANN, 128, 140))).toEqual(['inSight']);
  expect(over(hide(follow()))).toEqual(['lost']);
  expect(over(put(follow(), ANN, 5, 5))).toEqual(['lost']);
  const w = follow();
  expect(over(w.run(TRAIL_MS))).toEqual(['lost']);
  w.do(BOB, { type: 'follow', id: CAT + 1 });
  expect(reasons(w.run(), BOB)).toEqual(['gone']);
});

/** Whether a message names someone, under any key but as the owner of a corpse. Ids of people are far above all others here. */
const names = (message: unknown, id: number) => new RegExp(`[:\\[]${id}[,}\\]]`).test(JSON.stringify(message, (key, value) => (key === 'corpse' ? null : value)));

test('in thousands of random turns nobody is told anything about someone hidden', () => {
  const some = (n: number) => Math.floor(Math.random() * n);
  const people = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'];
  const ids = people.map((_, i) => 900_001 + i);
  const w = world({
    people, random: Math.random,
    items: ids.flatMap((owner, i) => [
      item(200 + i, 'spellbook', { owner }), item(210 + i, 'bandage', { owner, amount: 500 }), item(220 + i, 'dagger', { owner, slot: 'right', durability: 5_000, maximum: 5_000 }),
      item(230 + i, 'gold', { owner, amount: 900 }), item(240 + i, 'bow', { owner, durability: 50, maximum: 50 }), ...HERBS.map((kind, j) => item(300 + 20 * i + j, kind, { owner, amount: 500, x: 10 * j })),
    ]),
    map: { ...SOUTH, spawnAreas: [{ monster: 'skeleton', limit: 2, x: 118, y: 118, width: 20, height: 20 }], hermit: { x: 128, y: 128 } },
    change: (all) => all.forEach((one, i) => {
      Object.assign(one, { id: ids[i] });
      Object.assign(one.skills, { hiding: 900, tracking: 300, magery: 900, healing: 900, fencing: 500 });
    }),
  });
  const hidden = () => new Map(ids.map((id) => [id, person(w, id).hidden]));
  let secret = 0, found = 0;
  /** Who was told that someone left, and not yet that they came back. Tracks may be found of someone out of sight, who hides right after. */
  const gone = new Set<string>();
  for (let turn = 0; turn < 12_000; turn++) {
    const id = ids[some(ids.length)]!, other = ids[some(ids.length)]!;
    const me = person(w, id);
    const what = some(30);
    if (some(4) === 0) { me.hideAt = me.searchAt = me.trackAt = 0; me.foughtAt = -Infinity; }
    if (some(4) === 0) me.health === 0 ? w.sim['resurrect'](me, 1) : (me.health = 1 + some(maxHealth(me.attributes)));
    if (what < 9) w.do(id, { type: 'hide' });
    else if (what < 18) w.sim.step(id, some(8) as 0, some(12) === 0, me.epoch);
    else if (what === 18) w.do(id, { type: 'attack', id: some(2) ? other : -1 - some(4) });
    else if (what === 19) w.do(id, { type: 'cast', spell: (['heal', 'lightning', 'poison'] as const)[some(3)]!, id: other });
    else if (what === 20) w.do(id, { type: 'bandage', id: other });
    else if (what === 21) w.sim.trade(id, { type: 'trade', id: other });
    else if (what === 22) w.do(id, { type: 'search' });
    else if (what === 23) w.do(id, { type: 'track' });
    else if (what === 24) w.do(id, { type: 'follow', id: other });
    else if (what === 25) w.sim.move(id, 200 + some(50), 1, some(2) ? { in: 'worn' } : { in: 'ground', x: me.tile.x, y: me.tile.y });
    else if (what === 26) w.sim.say(id, 'Hello');
    else if (what === 27) w.do(id, { type: 'healer' } as ClientMessage & { type: 'healer' });
    else if (what === 28) w.sim.stop(id);
    else if (some(4) === 0) { w.sim.disconnect(id); w.sim.join(people[ids.indexOf(id)]!); }
    if (some(3) === 0) continue; // so that several things happen in the same moment
    const before = hidden();
    const messages = w.run();
    const after = hidden();
    for (const { to, message } of messages) {
      for (const one of ids) {
        const key = `${to} ${one}`;
        if (message.type === 'enter' && message.id === one) gone.delete(key);
        if (to !== one && after.get(one) && gone.has(key) && !['murdered', 'tracks', 'trail'].includes(message.type) && names(message, one)) expect.fail(`${to} was told of ${one}, who had left: ${JSON.stringify(message)}`);
        if (message.type === 'leave' && message.id === one) gone.add(key);
        if (message.type === 'welcome') gone.delete(key);
      }
    }
    for (const one of ids) {
      if (!before.get(one) || before.get(one) !== after.get(one)) {
        if (before.get(one)) found++;
        continue;
      }
      secret++;
      for (const { to, message } of messages) if (to !== one && message.type !== 'murdered' && names(message, one)) expect.fail(`${to} was told of ${one}: ${JSON.stringify(message)}`);
      expect([...person(w, one).seenBy]).toEqual([]);
    }
    for (const one of ids) for (const seen of person(w, one).known) expect(seen.seenBy.has(person(w, one))).toBe(true);
  }
  expect(secret).toBeGreaterThan(5_000);
  expect(found).toBeGreaterThan(200);
}, 60_000);

test('the number of steps is that of the skill', () => {
  const w = world({ skill: 700, map: {}, ground: testMap(SOUTH) });
  expect(states(hide(w))).toEqual([stepsUnseen(700, false)]);
});
