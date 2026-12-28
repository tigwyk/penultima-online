/**
 * A world to be killed in tests: two characters who always step together, east along one row,
 * leaving a trail of gold and handing a bag with a sword in it back and forth. A shopkeeper
 * goes with them, to whom Ann sells ore and from whom she buys arrows.
 * Bob, at the cap, learns Strength for Dexterity and back, changing what may rise each time.
 * Carl and Dora stay behind and swap a bow for a chainmail tunic, over and over.
 * Arguments: database address, milliseconds between snapshots. Reports every tile reached.
 */
import { testMap } from '../shared/test-map.ts';
import { ShardDatabase } from './database.ts';
import { Saver } from './saver.ts';
import { character, people } from './test-people.ts';
import { Simulation } from './simulation.ts';

const CARL = 3, DORA = 4, BOW = 201, ARMOUR = 202;
const [url, snapshotMs] = process.argv.slice(2);
const database = await ShardDatabase.open(url!);
const START = { x: 10, y: 10 };
const { characters, items } = people(['Ann', 'Bob']);
items[1]!.amount = 50_000;
characters[0]!.attributes.strength = 100_000; // to carry that
items.push({ ...items[0]!, id: 99, amount: 40, owner: null, x: 10, y: 10, expires: 1_000 }); // vanishes on the way
// At the cap, so that in him one falls whenever the other rises.
Object.assign(characters[1]!.attributes, { strength: 60, dexterity: 100, intelligence: 65 });
characters.push(character(CARL, 'Carl'), character(DORA, 'Dora'));
items.push({ ...items[8]!, id: BOW, owner: CARL }, { ...items[9]!, id: ARMOUR, owner: DORA });
await database.save({
  time: 0, characters: characters.map((person) => ({ ...person, ...START })), items, removedItems: [], resources: [],
  gold: [{ time: 0, who: null, reason: 'start', amount: 240 }],
});
const map = { ...testMap({ size: 100_000, spawn: START }), shopkeeper: START };
let luck = 0.5;
const simulation = new Simulation({
  random: () => luck,
  map,
  ...await database.load(),
});
const walkers = [simulation.join('Ann'), simulation.join('Bob')];
for (const name of ['Carl', 'Dora']) simulation.join(name);
let version = 0;
let asked = false;
const BAG = 5;
simulation.move(walkers[0]!, 7, 1, { in: 'bag', id: BAG, at: null });
new Saver(simulation, database, Number(snapshotMs));

let now = 0;
let x = 10;
setInterval(() => {
  now += 200;
  for (const id of walkers) simulation.step(id, 1, true, 0);
  const [ann, bob] = walkers as [number, number];
  const strong = x % 2 === 0;
  simulation.setLock(bob, 'strength', strong ? 'rise' : 'fall');
  simulation.setLock(bob, 'dexterity', strong ? 'fall' : 'rise');
  luck = 0;
  simulation.useSkill(bob, strong ? 'mining' : 'archery', { from: 0, sure: 101 });
  luck = 0.5;
  const [from, to] = x % 2 ? [ann, bob] : [bob, ann];
  simulation.trade(CARL, { type: 'trade', id: DORA });
  // Dora never asks, or they would swap back at once and look as if they had never traded.
  if (asked) simulation.trade(DORA, { type: 'trade', id: CARL });
  for (const id of [CARL, DORA]) {
    for (const offered of [BOW, ARMOUR]) simulation.trade(id, { type: 'offer', id: offered, amount: 1 });
    simulation.trade(id, { type: 'accept', version });
  }
  simulation.move(ann, 1, 1, { in: 'ground', x: x + 1, y: 10 });
  simulation.move(from, BAG, 1, { in: 'ground', x: x + 1, y: 10 });
  const messages = simulation.tick(now);
  simulation.move(to, BAG, 1, { in: 'pack', at: null });
  for (const { message } of messages) {
    if (message.type !== 'trade') continue;
    version = message.version;
    asked = message.state === 'asked';
  }
  map.shopkeeper = { x, y: 10 };
  simulation.sell(ann, 2, 5);
  simulation.buy(ann, 'arrow', 1);
  simulation.tick(now);
  process.send!(++x);
}, 5);
process.on('disconnect', () => process.exit());
