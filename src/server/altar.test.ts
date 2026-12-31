import { expect, test } from 'vitest';
import { ALTAR_SIGHT, CHAMPION_MS, GIVE_UP_MS, REST_MS, RISE_MS, SPOILS, WAVES, middleOf, shareOut } from '../shared/altar.ts';
import { MAX_ITEMS } from '../shared/items.ts';
import { MONSTERS, type MonsterKind } from '../shared/monsters.ts';
import { maxHealth } from '../shared/skills.ts';
import { LEASH, type Monster } from './monsters.ts';
import { TICK_MS, type Outgoing } from './simulation.ts';
import { ANN, BOB, fightWorld, item, told } from './test-fights.ts';

const [CAT, DAN, EVE] = [3, 4, 5];
/** Everyone begins at its edge, in sight of its middle. */
const ALTAR = { x: 128, y: 116, width: 24, height: 24 };
const COUNTS = WAVES.map(({ monsters }) => Object.values(monsters).reduce((sum, one) => sum + one, 0));

/** The rolls are spread evenly, and always the same. */
function world(options: Parameters<typeof fightWorld>[0] = {}) {
  let roll = 0;
  return fightWorld({ people: ['Ann', 'Bob', 'Cat'], random: () => (roll = (roll + 0.381966) % 1), ...options, map: { spawnAreas: [], altar: ALTAR, ...options.map } });
}
type World = ReturnType<typeof world>;
const person = (w: World, id: number) => w.sim['present'].get(id)!;
const altar = (w: World) => w.sim['altar']!;
const monsters = (w: World) => [...w.sim['monsters'].present.values()];
const kinds = (w: World) => monsters(w).map(({ kind }) => kind);
const count = (all: MonsterKind[]) => Object.fromEntries([...new Set(all)].sort().map((kind) => [kind, all.filter((one) => one === kind).length]));
const king = (w: World) => monsters(w).find(({ kind }) => kind === 'king')!;
const wound = (w: World, monster: Monster, damage: number, by = ANN) => w.sim['wound'](monster, person(w, by), damage, false);
const slay = (w: World, monster: Monster, by = ANN) => wound(w, monster, monster.health, by);
const put = (w: World, id: number, x: number, y = 128) => w.sim['jump'](person(w, id), { x, y });
const everyoneTo = (w: World, x: number) => { for (const id of [ANN, BOB, CAT]) put(w, id, x); };
const states = (messages: Outgoing[], id = ANN) => told(messages, id, 'altar').map(({ state }) => state && [state.wave, state.left]);
/** Lives through time without anyone dying. */
function wait(w: World, ms: number): Outgoing[] {
  const messages: Outgoing[] = [];
  for (let at = 0; at < ms; at += 1_000) {
    messages.push(...w.run(Math.min(1_000, ms - at)));
    for (const one of w.sim['present'].values()) if (one.health > 0) one.health = maxHealth(one.attributes);
  }
  return messages;
}
/** Kills all that rises until the wave is over, and says what that was. */
function beat(w: World): MonsterKind[] {
  const { wave } = altar(w);
  const fallen: MonsterKind[] = [];
  while (altar(w).wave === wave) {
    for (const monster of monsters(w)) {
      fallen.push(monster.kind);
      slay(w, monster);
    }
    if (altar(w).wave === wave) wait(w, RISE_MS);
  }
  return fallen;
}
function wake(w: World): Outgoing[] {
  for (const _ of WAVES) beat(w);
  return wait(w, CHAMPION_MS + TICK_MS);
}

test('each wave has its own monsters, never more at once than it may, and the next begins only when it is over', () => {
  const w = world();
  expect(COUNTS).toEqual([64, 32, 16, 8]);
  for (const [i, { monsters: wave, atOnce }] of WAVES.entries()) {
    expect([altar(w).wave, altar(w).left]).toEqual([i + 1, COUNTS[i]]);
    wait(w, 4 * RISE_MS);
    expect(kinds(w)).toHaveLength(atOnce);
    const [first] = monsters(w);
    slay(w, first!);
    w.run();
    expect(kinds(w)).toHaveLength(atOnce - 1);
    wait(w, RISE_MS);
    expect([kinds(w).length, altar(w).left]).toEqual([atOnce, COUNTS[i]! - 1]);
    expect(count([first!.kind, ...beat(w)])).toEqual(wave);
    expect(monsters(w)).toEqual([]);
  }
});

test('what rises carries nothing', () => {
  const w = world();
  beat(w);
  expect(w.corpses().length).toBeGreaterThan(20);
  expect([...w.known.values()].filter(({ bag }) => bag !== null)).toEqual([]);
  expect(w.gold).toBe(0);
});

test('whoever is near reads how the altar stands, and nobody else', () => {
  const w = world({ change: (records) => { records[1]!.x = ALTAR.x - ALTAR_SIGHT - 1; } });
  expect([states(w.first), states(w.first, BOB)]).toEqual([[[1, 64]], []]);
  wait(w, RISE_MS);
  slay(w, monsters(w)[0]!);
  expect(states(w.run())).toEqual([[1, 63]]);
  expect(states(w.run(1_000))).toEqual([]);
  put(w, ANN, ALTAR.x - ALTAR_SIGHT - 1);
  put(w, BOB, ALTAR.x - ALTAR_SIGHT);
  const messages = w.run();
  expect([states(messages), states(messages, BOB)]).toEqual([[null], [[1, 63]]]);
  w.sim['vanish'](person(w, BOB));
  w.sim.join('Bob');
  expect(states(w.run(), BOB)).toEqual([[1, 63]]);
});

test('without a kill for ten minutes it all begins again', () => {
  const w = world();
  beat(w);
  wait(w, RISE_MS + 1_000);
  slay(w, monsters(w)[0]!);
  everyoneTo(w, 20);
  wait(w, GIVE_UP_MS - 1_000);
  expect([altar(w).wave, altar(w).left]).toEqual([2, 31]);
  wait(w, 1_000 + TICK_MS);
  expect([altar(w).wave, altar(w).left]).toEqual([1, 64]);
  wait(w, RISE_MS);
  expect(count(kinds(w))).toEqual({ skeleton: 12 });
  expect(altar(w).takeDamage().size).toBe(0);
});

test('the champion comes once, after the last wave, and everyone in the world reads it', () => {
  const w = world({ change: (records) => { records[2]!.x = 20; } });
  for (const _ of WAVES) beat(w);
  expect(told(wait(w, CHAMPION_MS - 1_000), ANN, 'champion')).toEqual([]);
  const messages = wait(w, 30_000);
  for (const id of [ANN, BOB, CAT]) expect(told(messages, id, 'champion')).toEqual([{ type: 'champion', is: 'risen' }]);
  expect(count(kinds(w))).toEqual({ king: 1 });
  expect(states(messages).at(-1)).toEqual([5, 1]);
});

test('he calls two knights at two thirds and at one third of his health, never has more than four, and is healed when nobody is left', () => {
  const w = world();
  wake(w);
  const down = (share: number) => { wound(w, king(w), king(w).health - Math.floor(MONSTERS.king.health * share)); w.run(); };
  const knights = () => kinds(w).filter((kind) => kind === 'knight').length;
  down(0.7);
  expect(knights()).toBe(0);
  down(0.66);
  expect(knights()).toBe(2);
  wait(w, 1_000);
  expect(knights()).toBe(2);
  down(0.33);
  expect(knights()).toBe(4);
  everyoneTo(w, 20);
  wait(w, 60_000);
  expect(king(w).health).toBe(MONSTERS.king.health);
  put(w, ANN, 128);
  w.run();
  down(0.6);
  expect(knights()).toBe(4);
  everyoneTo(w, 20);
  wait(w, GIVE_UP_MS + 60_000);
  expect([altar(w).wave, count(kinds(w))]).toEqual([1, { skeleton: 12 }]);
});

test('those who fought and live share all there is by the damage they did, and everyone near reads who got what', () => {
  const w = world({ people: ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'] });
  wake(w);
  const inWaves = WAVES.reduce((sum, { monsters }) => sum + Object.entries(monsters).reduce((all, [kind, many]) => all + MONSTERS[kind as MonsterKind].health * many, 0), 0);
  const bobs = MONSTERS.king.health - 200;
  wound(w, king(w), 100, DAN);
  wound(w, king(w), 100, EVE);
  person(w, DAN).health = 0;
  put(w, EVE, ALTAR.x - LEASH - 1);
  slay(w, king(w), BOB);
  const messages = w.run();
  const all = [...w.known.values()].filter(({ kind }) => kind !== 'corpse');
  const starmetal = (id: number) => all.filter(({ kind, material, owner }) => kind === 'ingot' && material === 'starmetal' && owner === id).reduce((sum, { amount }) => sum + amount, 0);
  expect(starmetal(ANN) + starmetal(BOB)).toBe(SPOILS.starmetal);
  expect(Math.abs(starmetal(BOB) - (SPOILS.starmetal * bobs) / (inWaves + bobs))).toBeLessThanOrEqual(1);
  expect([w.count('gold', ANN) + w.count('gold', BOB), w.gold]).toEqual([SPOILS.gold, SPOILS.gold]);
  expect([w.count('kingsarmour'), all.filter(({ properties }) => properties).length]).toEqual([1, 1]);
  expect(all.every(({ owner }) => owner === ANN || owner === BOB)).toBe(true);
  for (const id of [ANN, CAT, DAN]) expect(told(messages, id, 'spoils').map(({ name }) => name).sort()).toEqual(['Ann', 'Bob']);
  expect(told(messages, ANN, 'spoils').reduce((sum, { gold }) => sum + gold, 0)).toBe(SPOILS.gold);
  expect(told(messages, EVE, 'spoils')).toEqual([]);
  expect(told(messages, EVE, 'champion')).toEqual([{ type: 'champion', is: 'fallen', by: expect.arrayContaining(['Ann', 'Bob']) }]);
});

test('what does not fit into a full backpack lies at the feet of whoever got it', () => {
  const w = world({ items: Array.from({ length: MAX_ITEMS }, (_, i) => item(100 + i, 'dagger', { x: i })) });
  wake(w);
  slay(w, king(w));
  w.run();
  expect([...w.known.values()].filter(({ kind }) => kind === 'gold')).toMatchObject([{ amount: SPOILS.gold, owner: null, bag: null }]);
  expect([w.count('ingot'), w.count('kingsarmour')]).toEqual([SPOILS.starmetal, 1]);
});

test('his knights fall with him, and the altar rests for one to two hours', () => {
  for (const [roll, rest] of [[0, REST_MS[0]], [0.9999, REST_MS[1]]] as const) {
    const w = world();
    wake(w);
    wound(w, king(w), 1_100);
    wait(w, 1_000);
    expect(kinds(w)).toContain('knight');
    Object.assign(altar(w), { random: () => roll });
    slay(w, king(w));
    const at = w.now;
    expect(states(w.run())).toEqual([[0, 0]]);
    expect(monsters(w)).toEqual([]);
    altar(w).tick(at + rest * 0.99);
    expect(altar(w).wave).toBe(0);
    altar(w).tick(at + rest + TICK_MS);
    expect(altar(w).wave).toBe(1);
  }
});

test('nothing is lost when a number is shared', () => {
  for (const weights of [[1], [1, 1, 1, 1, 1], [5_000, 1, 1], [0.3, 7, 12.5, 90], [0, 3]]) {
    const shares = shareOut(36, weights);
    expect(shares.reduce((sum, one) => sum + one, 0)).toBe(36);
    for (const [i, share] of shares.entries()) expect(Math.abs(share - (36 * weights[i]!) / weights.reduce((a, b) => a + b))).toBeLessThanOrEqual(1);
  }
  expect(middleOf(ALTAR)).toEqual({ x: 140, y: 128 });
});
