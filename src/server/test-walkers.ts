/**
 * A world to be killed in tests: two characters who always step together, east along one row.
 * Arguments: database address, milliseconds between snapshots. Reports every tile reached.
 */
import { testMap } from '../shared/test-map.ts';
import { ShardDatabase } from './database.ts';
import { Saver } from './saver.ts';
import { Simulation } from './simulation.ts';

const [url, snapshotMs] = process.argv.slice(2);
const database = await ShardDatabase.open(url!);
const simulation = new Simulation({
  random: () => 0.5,
  map: testMap({ size: 100_000, spawn: { x: 10, y: 10 } }),
  characters: await database.load(),
});
const walkers = [simulation.join('Ann'), simulation.join('Bob')];
new Saver(simulation, database, Number(snapshotMs));

let now = 0;
let x = 10;
setInterval(() => {
  now += 200;
  for (const id of walkers) simulation.step(id, 1, true, 0);
  simulation.tick(now);
  process.send!(++x);
}, 5);
process.on('disconnect', () => process.exit());
