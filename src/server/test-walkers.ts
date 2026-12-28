/**
 * A world to be killed in tests: two characters who always step together, east along one row,
 * leaving a trail of gold and handing a bag with a sword in it back and forth.
 * Arguments: database address, milliseconds between snapshots. Reports every tile reached.
 */
import { testMap } from '../shared/test-map.ts';
import { ShardDatabase } from './database.ts';
import { Saver } from './saver.ts';
import { people } from './test-people.ts';
import { Simulation } from './simulation.ts';

const [url, snapshotMs] = process.argv.slice(2);
const database = await ShardDatabase.open(url!);
const START = { x: 10, y: 10 };
const { characters, items } = people(['Ann', 'Bob']);
await database.save({
  time: 0, characters: characters.map((person) => ({ ...person, ...START })), items, removedItems: [], resources: [],
});
const simulation = new Simulation({
  random: () => 0.5,
  map: testMap({ size: 100_000, spawn: START }),
  ...await database.load(),
});
const walkers = [simulation.join('Ann'), simulation.join('Bob')];
const BAG = 5;
simulation.move(walkers[0]!, 7, 1, { in: 'bag', id: BAG, at: null });
new Saver(simulation, database, Number(snapshotMs));

let now = 0;
let x = 10;
setInterval(() => {
  now += 200;
  for (const id of walkers) simulation.step(id, 1, true, 0);
  const [ann, bob] = walkers as [number, number];
  const [from, to] = x % 2 ? [ann, bob] : [bob, ann];
  simulation.move(ann, 1, 1, { in: 'ground', x: x + 1, y: 10 });
  simulation.move(from, BAG, 1, { in: 'ground', x: x + 1, y: 10 });
  simulation.tick(now);
  simulation.move(to, BAG, 1, { in: 'pack', at: null });
  simulation.tick(now);
  process.send!(++x);
}, 5);
process.on('disconnect', () => process.exit());
