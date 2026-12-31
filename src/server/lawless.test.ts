import { expect, test } from 'vitest';
import { HOUSE_DESIGNS } from '../shared/houses.ts';
import type { ItemKind } from '../shared/items.ts';
import { CRIME_MS, FADE_MS, MURDERS, MURDER_MS } from '../shared/lawless.ts';
import { MOVE_REST_MS } from '../shared/moves.ts';
import { HERBS } from '../shared/spells.ts';
import { maxHealth, maxMana } from '../shared/skills.ts';
import { ANN, BOB, FOE, fightWorld, item, lair, told } from './test-fights.ts';
import { TICK_MS, type CharacterRecord, type Outgoing } from './simulation.ts';

const CAT = 3;
/** Everything from the row 100 on is lawless. The characters stand at (128, 128). */
const SOUTH = { spawn: { x: 5, y: 5 }, border: { x: 0, y: 100, width: 256, height: 1 }, spawnAreas: [] };
/** They stand one step north of the border. */
const NORTH = { ...SOUTH, border: { x: 0, y: 129, width: 256, height: 1 } };
const WEAPON = 50, BOOK = 1;
const KIT = [item(BOOK, 'spellbook'), ...HERBS.map((kind, i) => item(10 + i, kind, { amount: 50, x: 32 * i })), item(20, 'arrow', { amount: 50 }), item(21, 'gold', { owner: BOB, amount: 30 })];

/** Ann can do everything. Low rolls hit, for the least damage. */
function world({ weapon = 'dagger', doses = 0, items = [], change, map = SOUTH, ...options }: Parameters<typeof fightWorld>[0] & { weapon?: ItemKind; doses?: number } = {}) {
  return fightWorld({
    items: [...KIT, item(WEAPON, weapon, { slot: 'right', durability: 150, maximum: 150, doses }), ...items], people: ['Ann', 'Bob', 'Cat'], random: () => 0, map, ...options,
    change: (records) => {
      for (const one of records) {
        one.attributes = { strength: 100, dexterity: 60, intelligence: 60 };
        one.health = maxHealth(one.attributes);
        one.mana = maxMana(one.attributes);
      }
      Object.assign(records[0]!.skills, { swordsmanship: 700, fencing: 700, macefighting: 700, archery: 700, magery: 700 });
      change?.(records);
    },
  });
}
type World = ReturnType<typeof world>;
const person = (w: World, id: number) => w.sim['present'].get(id)!;
const reasons = (messages: Outgoing[], id = ANN) => told(messages, id, 'refused').map(({ reason }) => reason);
const attack = (w: World, who = ANN, whom = BOB, ms = 3_000) => { w.do(who, { type: 'attack', id: whom }); return w.run(ms); };
const crimes = (w: World) => [ANN, BOB, CAT].filter((id) => w.sim['present'].get(id)!.criminalUntil > w.now);
const step = (w: World, id: number, direction: 0 | 2 | 4 | 6 | 1 | 3 | 5 | 7) => { w.sim.step(id, direction, false, person(w, id).epoch); return w.run(500); };
/** Sets someone down elsewhere. */
const put = (w: World, id: number, x: number, y: number) => { w.sim['jump'](person(w, id), { x, y }); w.run(); };
/** Kills Bob by Ann's hand, whatever he has left. */
const slay = (w: World, who = ANN, whom = BOB) => { person(w, whom).health = 1; return attack(w, who, whom); };
const murderer = (records: CharacterRecord[]) => { records[0]!.murders = MURDERS; records[0]!.fades = FADE_MS; };

const WAYS: [string, Parameters<typeof world>[0] & object, (w: World) => void, ms: number][] = [
  ['a blow', {}, (w) => w.do(ANN, { type: 'attack', id: BOB }), 3_000],
  ['an arrow', { weapon: 'bow' }, (w) => w.do(ANN, { type: 'attack', id: BOB }), 6_000],
  ['a spell', {}, (w) => w.do(ANN, { type: 'cast', spell: 'lightning', id: BOB }), 4_000],
  ['the spell of poison', {}, (w) => w.do(ANN, { type: 'cast', spell: 'poison', id: BOB }), 8_000],
];
test.each(WAYS)('%s harms another where both stand in the Lawless Lands, and nowhere else', (_, options, begin, ms) => {
  for (const [ann, bob, harmed] of [[128, 128, true], [128, 129, true], [99, 99, false], [99, 100, false], [100, 99, false]] as const) {
    const w = world(options);
    put(w, ANN, 128, ann);
    put(w, BOB, 128, bob);
    put(w, CAT, 128, 60);
    begin(w);
    const messages = w.run(ms);
    expect([ann, bob, person(w, BOB).health < 100]).toEqual([ann, bob, harmed]);
    expect(reasons(messages)).toEqual(harmed ? [] : ['peaceful']);
    expect(crimes(w)).toEqual(harmed ? [ANN] : []);
  }
});

test('a fight, a spell, poison and a Rend end when one of the two has left the Lawless Lands', () => {
  const w = world({ weapon: 'sword', doses: 1 });
  person(w, ANN).moveAt = 0;
  w.do(ANN, { type: 'ready', on: true });
  const first = attack(w, ANN, BOB, 1_000);
  expect(told(first, BOB, 'swing')).toMatchObject([{ id: ANN, target: BOB }]);
  expect(w.sim['poisoned'].size + w.sim['tears'].length).toBeGreaterThan(0);
  w.do(ANN, { type: 'cast', spell: 'lightning', id: BOB });
  w.run();
  person(w, BOB).tile = { ...person(w, BOB).tile, y: 99 };
  person(w, ANN).tile = { ...person(w, ANN).tile, y: 100 };
  const { health } = person(w, BOB);
  const messages = w.run(20_000);
  expect(told(messages, BOB, 'swing')).toEqual([]);
  expect(told(messages, BOB, 'torn')).toEqual([]);
  expect(reasons(messages)).toEqual(['peaceful']);
  expect(person(w, BOB).health).toBeGreaterThanOrEqual(health);
  expect(w.sim['poisoned'].size + w.sim['tears'].length).toBe(0);
});

test('a Rend and a poisoned blade go on harming, and what they do counts', () => {
  const w = world({ weapon: 'sword' });
  const [sword] = [w.sim['items'].get(WEAPON)!];
  w.do(ANN, { type: 'ready', on: true });
  const swing = told(attack(w, ANN, BOB, 1_000), CAT, 'swing')[0]!;
  expect(sword.durability).toBeLessThan(150);
  expect(swing.move).toBe('rend');
  w.sim.stop(ANN);
  const torn = told(w.run(9_000), BOB, 'torn');
  expect(torn.map(({ id }) => id)).toEqual([BOB, BOB, BOB, BOB]);
  expect(torn.reduce((sum, { damage }) => sum + damage, 0)).toBe(Math.round(swing.damage * 0.75));

  const other = world({ doses: 2 });
  const messages = attack(other);
  expect(told(messages, BOB, 'poisoned')).toEqual([{ type: 'poisoned', id: BOB, poisoned: true }]);
  person(other, BOB).health = 1;
  other.sim.stop(ANN);
  expect(told(other.run(4_000), BOB, 'murdered')).toEqual([{ type: 'murdered', by: [{ id: ANN, name: 'Ann' }] }]);
});

test('someone who is stunned neither strikes nor casts for 3 seconds, but can walk', () => {
  const w = world({ weapon: 'staff', items: [item(60, 'dagger', { owner: BOB, slot: 'right', durability: 100, maximum: 100 })] });
  w.do(BOB, { type: 'attack', id: ANN });
  w.do(ANN, { type: 'ready', on: true });
  w.do(ANN, { type: 'attack', id: BOB });
  let messages = w.run();
  while (!told(messages, BOB, 'swing').some(({ move }) => move)) messages = w.run();
  w.sim.stop(ANN);
  w.do(BOB, { type: 'cast', spell: 'heal', id: BOB });
  messages = w.run(2_700);
  expect(reasons(messages, BOB)).toEqual(['stunned']);
  expect(told(messages, BOB, 'swing').filter(({ id }) => id === BOB)).toEqual([]);
  const { x } = person(w, BOB).tile;
  step(w, BOB, 0);
  expect(person(w, BOB).tile.x).not.toBe(x);
  put(w, BOB, 128, 128);
  expect(told(w.run(5_000), BOB, 'swing').some(({ id }) => id === BOB)).toBe(true);
  expect(person(w, ANN).moveAt).toBeGreaterThan(MOVE_REST_MS / 2);
});

test('nobody learns from fighting other people, while the things they use wear', () => {
  const w = world({
    change: ([ann, bob]) => { Object.assign(ann!.skills, { fencing: 300, tactics: 300, magery: 600 }); Object.assign(bob!.skills, { parrying: 300 }); },
    items: [item(60, 'shield', { owner: BOB, slot: 'left', durability: 100, maximum: 100 })],
  });
  const messages = [...attack(w, ANN, BOB, 20_000)];
  w.do(ANN, { type: 'cast', spell: 'lightning', id: BOB });
  messages.push(...w.run(4_000));
  expect(told(messages, ANN, 'swing').length).toBeGreaterThan(5);
  for (const id of [ANN, BOB]) expect(told(messages, id, 'learned').filter(({ what }) => what !== 'meditation' && what !== 'intelligence')).toEqual([]);
  expect(w.known.get(60)!.durability).toBeLessThan(100);
  expect(w.known.get(WEAPON)!.durability).toBeLessThan(150);
});

test('whoever fights someone sees their health and stops when they leave or die, and nobody can fight a ghost or themselves', () => {
  const w = world();
  const messages = attack(w);
  expect(told(messages, ANN, 'target')).toEqual([{ type: 'target', id: BOB }]);
  expect(told(messages, ANN, 'health').filter(({ id }) => id === BOB).at(-1)).toMatchObject({ health: person(w, BOB).health, maximum: 100 });
  expect(told(messages, CAT, 'health').filter(({ id }) => id === BOB)).toEqual([]);
  put(w, BOB, 128, 200);
  expect(person(w, ANN).target).toBeNull();
  put(w, BOB, 128, 128);
  attack(w);
  w.sim.disconnect(BOB);
  expect(told(w.run(1_000), ANN, 'target')).toEqual([]); // still there for two minutes
  expect(told(slay(w), ANN, 'target').at(-1)).toEqual({ type: 'target', id: null });
  w.sim.join('Bob');
  w.run();
  expect(reasons(attack(w))).toEqual(['lifeless']);
  expect(reasons(attack(w, ANN, ANN))).toEqual(['peaceful']);
});

test('nobody crosses the border without having agreed, which is asked once in each visit', () => {
  const w = world({ map: NORTH });
  const { epoch } = person(w, ANN);
  for (const run of [false, true, true]) w.sim.step(ANN, 2, run, epoch);
  const messages = w.run(3_000);
  // Direction 2 is down the screen, one tile south and one east.
  expect(person(w, ANN).tile).toMatchObject({ y: 128 });
  expect(told(messages, ANN, 'border')).toEqual([{ type: 'border' }]);
  expect(told(messages, ANN, 'correct')).toHaveLength(1);
  w.do(ANN, { type: 'agree' });
  expect(told(step(w, ANN, 2), ANN, 'correct')).toEqual([]);
  expect(person(w, ANN).tile.y).toBe(129);
  step(w, ANN, 6);
  expect(told(step(w, ANN, 2), ANN, 'border')).toEqual([]);
  step(w, ANN, 6);
  expect(person(w, ANN).tile.y).toBe(128);
  w.sim.join('Ann');
  expect(told(step(w, ANN, 2), ANN, 'border')).toHaveLength(1);
});

test('to attack an innocent is a crime for two minutes, and to strike back or to attack a criminal is none', () => {
  const w = world();
  const messages = attack(w);
  for (const id of [ANN, BOB, CAT]) expect(told(messages, id, 'crime')).toEqual([{ type: 'crime', id: ANN, crime: 'criminal' }]);
  attack(w, BOB, ANN);
  attack(w, CAT, ANN);
  expect(crimes(w)).toEqual([ANN]);
  // Ann defends herself against Cat, who began, but that Bob strikes back excuses nothing.
  w.sim.stop(BOB); w.sim.stop(CAT); w.sim.stop(ANN);
  w.run(CRIME_MS + 200);
  expect(crimes(w)).toEqual([]);
  attack(w, CAT, ANN);
  expect(crimes(w)).toEqual([CAT]);
  attack(w, ANN, CAT);
  expect(crimes(w)).toEqual([CAT]);
  expect(told(w.run(), BOB, 'crime')).toEqual([]);
});

test('a fight that began as none does not become a crime when the other is innocent again', () => {
  const w = world({ change: (records) => { records[0]!.skills.fencing = 700; records[2]!.skills.fencing = 0; } });
  attack(w, ANN, BOB, 1_500);
  w.sim.stop(ANN);
  w.do(CAT, { type: 'attack', id: ANN });
  for (let i = 0; i < 140; i++) { person(w, ANN).health = 100; w.run(1_000); }
  expect(crimes(w)).toEqual([]);
  expect(person(w, CAT).target).toBe(person(w, ANN));
});

test('who comes into view later is told of a crime, and so is the criminal who signs in again', () => {
  const w = world();
  attack(w);
  put(w, CAT, 128, 200);
  w.sim['jump'](person(w, CAT), { x: 128, y: 128 });
  expect(told(w.run(), CAT, 'enter').map(({ name, crime }) => [name, crime]).sort()).toEqual([['Ann', 'criminal'], ['Bob', undefined]]);
  w.sim.join('Ann');
  expect(told(w.run(), ANN, 'crime')).toEqual([{ type: 'crime', id: ANN, crime: 'criminal' }]);
});

test('a criminal can neither go north over the border nor into a house', () => {
  const w = world({ map: { ...SOUTH, border: { x: 0, y: 128, width: 256, height: 1 } } });
  attack(w);
  w.sim.stop(ANN);
  const messages = step(w, ANN, 6);
  expect(told(messages, ANN, 'refused')).toMatchObject([{ reason: 'criminal', seconds: expect.any(Number) }]);
  expect(person(w, ANN).tile.y).toBe(128);
  const house = { id: 1, x: 100, y: 200, size: 'small', design: Object.keys(HOUSE_DESIGNS)[0] as keyof typeof HOUSE_DESIGNS, door: 'S', name: 'Den', builder: 'Ann', account: null, open: true, paid: 1e12 } as const;
  expect(w.sim['mayEnter'](house, person(w, BOB))).toBe(true);
  expect(w.sim['mayEnter'](house, person(w, ANN))).toBe(false);
  w.run(CRIME_MS);
  expect(w.sim['mayEnter'](house, person(w, ANN))).toBe(true);
  step(w, ANN, 6);
  expect(person(w, ANN).tile.y).toBe(127);
});

test('a corpse in the Lawless Lands is open to all at once, and to take from an innocent is a crime', () => {
  const w = world({ items: [item(61, 'bag', { owner: BOB }), item(62, 'log', { owner: null, bag: 61 })] });
  slay(w);
  w.run(CRIME_MS + 1_000);
  expect(crimes(w)).toEqual([]);
  const [corpse] = w.corpses();
  expect(corpse!.corpse).toMatchObject({ owner: BOB, innocent: true });
  w.sim.open(CAT, corpse!.id);
  const opened = w.run();
  expect(told(opened, CAT, 'opened')).toHaveLength(1);
  expect(crimes(w)).toEqual([]); // to look is none
  w.sim.move(CAT, 21, 10, { in: 'pack', at: null });
  w.run();
  expect([w.count('gold', CAT), crimes(w)]).toEqual([10, [CAT]]);
  w.run(CRIME_MS + 1_000);
  w.sim.open(CAT, 61);
  w.sim.move(CAT, 62, 1, { in: 'pack', at: null });
  w.run();
  expect([w.count('log', CAT), crimes(w)]).toEqual([1, [CAT]]);
  w.sim.open(ANN, corpse!.id);
  w.do(ANN, { type: 'takeAll', id: corpse!.id });
  w.run();
  expect([w.count('gold', ANN), crimes(w)]).toEqual([20, [ANN, CAT]]);
});

test('nobody commits a crime by taking their own things back, or those of a criminal', () => {
  const w = world();
  slay(w);
  person(w, BOB).health = 50;
  const [corpse] = w.corpses();
  w.sim.open(BOB, corpse!.id);
  w.do(BOB, { type: 'takeAll', id: corpse!.id });
  w.run();
  expect([w.count('gold', BOB), crimes(w)]).toEqual([30, [ANN]]);
  slay(w, BOB, ANN);
  const theirs = w.corpses().find(({ corpse }) => corpse!.owner === ANN)!;
  expect(theirs.corpse).not.toHaveProperty('innocent');
  w.sim.open(CAT, theirs.id);
  w.do(CAT, { type: 'takeAll', id: theirs.id });
  w.run();
  expect([w.count('spellbook', CAT), crimes(w)]).toEqual([1, [ANN]]);
});

test('in the Heartland a corpse stays that of its owner', () => {
  const w = world({ map: NORTH });
  w.sim['drain'](person(w, BOB), 100, null);
  w.run();
  const [corpse] = w.corpses();
  expect(corpse!.corpse).toMatchObject({ until: null });
  expect(corpse!.corpse).not.toHaveProperty('innocent');
  w.sim.open(CAT, corpse!.id);
  expect(reasons(w.run(), CAT)).toEqual(['owned']);
});

test('the dead can report each of those who wounded them in the last minute, once', () => {
  const w = world();
  attack(w, CAT, BOB); // whoever wounded earlier is not named
  w.sim.stop(CAT);
  w.run(MURDER_MS);
  const messages = slay(w);
  expect(told(messages, BOB, 'murdered')).toEqual([{ type: 'murdered', by: [{ id: ANN, name: 'Ann' }] }]);
  w.do(BOB, { type: 'accuse', id: CAT, yes: true });
  for (let i = 0; i < 3; i++) w.do(BOB, { type: 'accuse', id: ANN, yes: true });
  expect(told(w.run(), ANN, 'murders')).toEqual([{ type: 'murders', count: 1 }]);
  expect([w.saved.get(ANN)!.murders, person(w, CAT).murders]).toEqual([1, 0]);

  const kind = world();
  slay(kind);
  kind.do(BOB, { type: 'accuse', id: ANN, yes: false });
  kind.do(BOB, { type: 'accuse', id: ANN, yes: true });
  kind.run();
  expect(person(kind, ANN).murders).toBe(0);
});

test('a criminal who dies names nobody, and neither does whoever a monster kills', () => {
  const w = world();
  attack(w);
  expect(told(slay(w, BOB, ANN), ANN, 'murdered')).toEqual([]);
  w.sim['drain'](person(w, CAT), 100, null);
  expect(told(w.run(), CAT, 'murdered')).toEqual([]);
});

test('whoever died while away is asked when they return, and one deleted since is not written back', () => {
  const w = world();
  w.sim.disconnect(BOB);
  slay(w);
  w.sim.remove(ANN);
  w.run();
  w.sim.join('Bob');
  expect(told(w.run(), BOB, 'murdered')).toHaveLength(1);
  w.do(BOB, { type: 'accuse', id: ANN, yes: true });
  w.sim.tick(w.now + TICK_MS);
  expect(w.sim.takeChanges().characters.map(({ name }) => name)).not.toContain('Ann');
});

test('five reports make a murderer, whom anyone may attack, and one is forgotten for every eight hours of play', () => {
  const w = world({ change: ([ann]) => { ann!.murders = MURDERS - 1; ann!.fades = 90_000; } });
  slay(w);
  w.do(BOB, { type: 'accuse', id: ANN, yes: true });
  const messages = w.run();
  for (const id of [ANN, BOB, CAT]) expect(told(messages, id, 'crime')).toEqual([{ type: 'crime', id: ANN, crime: 'murderer' }]);
  attack(w, CAT, ANN);
  expect(crimes(w)).toEqual([ANN]);
  w.sim.stop(ANN);
  w.sim.stop(CAT);
  w.sim.disconnect(ANN);
  const left = person(w, ANN).fades;
  w.run(30_000);
  expect(person(w, ANN).fades).toBe(left); // that is no play
  w.sim.join('Ann');
  const faded = w.run(90_000);
  expect(told(faded, ANN, 'murders').at(-1)).toEqual({ type: 'murders', count: MURDERS - 1 });
  expect(w.saved.get(ANN)).toMatchObject({ murders: MURDERS - 1 });
  expect(w.saved.get(ANN)!.fades).toBeGreaterThan(FADE_MS - 120_000);
  expect(told(faded, CAT, 'crime').map(({ crime }) => crime)).toEqual(['criminal', null]);
});

test('how long a murder is still remembered is saved every minute', () => {
  const w = world({ change: murderer });
  w.run(5 * 60_000);
  expect(FADE_MS - w.saved.get(ANN)!.fades!).toBeGreaterThanOrEqual(4 * 60_000);
});

test('guards kill murderers in the town and nobody else, and the corpse stays theirs', () => {
  const w = world({ map: { ...SOUTH, town: { x: 120, y: 40, width: 20, height: 20 } }, change: murderer });
  put(w, BOB, 130, 50);
  put(w, CAT, 131, 50);
  person(w, CAT).criminalUntil = Infinity;
  w.run(1_000);
  expect(told(w.run(), BOB, 'guards')).toEqual([]);
  w.sim['jump'](person(w, ANN), { x: 119, y: 50 });
  w.run(1_000);
  expect(person(w, ANN).health).toBe(100);
  w.sim['jump'](person(w, ANN), { x: 120, y: 50 });
  expect(told(w.run(200), BOB, 'guards')).toEqual([{ type: 'guards', id: ANN }]);
  expect([ANN, BOB, CAT].map((id) => person(w, id).health)).toEqual([0, 100, 100]);
  expect(w.corpses().map(({ corpse }) => corpse)).toMatchObject([{ owner: ANN, until: null }]);
  expect(told(w.run(5_000), BOB, 'guards')).toEqual([]);
});

test('the healer of the town brings back no murderer, but the hermit everyone', () => {
  const w = world({ map: { ...SOUTH, healer: { x: 128, y: 50 }, hermit: { x: 128, y: 127 } }, change: (records) => { murderer(records); for (const one of records) one.health = 0; } });
  for (const id of [ANN, BOB]) {
    put(w, id, 128, 50);
    w.do(id, { type: 'healer' });
    expect(reasons(w.run(), id)).toEqual(id === ANN ? ['murderer'] : []);
  }
  expect([ANN, BOB].map((id) => person(w, id).health > 0)).toEqual([false, true]);
  put(w, ANN, 128, 128);
  w.do(ANN, { type: 'healer' });
  w.run();
  expect(person(w, ANN).health).toBeGreaterThan(0);
});

test('starmetal is found only beyond the border', () => {
  const dig = (y: number) => {
    const w = fightWorld({
      items: [item(1, 'pickaxe', { durability: 50, maximum: 50 })], random: () => 0.6, map: { ...SOUTH, sources: [[129, y, 'rock']] },
      change: ([ann]) => { ann!.skills.mining = 1_000; ann!.y = y; },
    });
    w.sim.use(ANN, 1, { x: 129, y });
    w.run(4_000);
    return [...w.sim['resources']['used'].values()].find(({ source }) => source === 'rock area')?.holds;
  };
  expect(dig(99)).toBe('plain');
  expect(dig(100)).toBe('starmetal');
});

test('monsters fight there as everywhere, and a player fights either', () => {
  const w = world({ map: { ...SOUTH, spawnAreas: [lair(129, 128)] } });
  attack(w, ANN, FOE);
  expect(crimes(w)).toEqual([]);
  expect(told(attack(w), ANN, 'target')).toEqual([{ type: 'target', id: BOB }]);
});
