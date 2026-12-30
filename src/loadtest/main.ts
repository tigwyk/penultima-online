/**
 * Usage: npm run loadtest -- [minutes per scenario, 10 by default] [spread | crowd | collapse]
 * Runs all scenarios unless one is named.
 */
import os from 'node:os';
import { TICK_LIMIT_MS, runScenario } from './run.ts';

const minutes = Number(process.argv[2] ?? 10);
if (!(minutes > 0)) throw new Error('Give the minutes per scenario as a number above 0');
console.log(`${os.cpus()[0]!.model}, ${os.cpus().length} threads, `
  + `${Math.round(os.totalmem() / 1024 ** 3)} GB, ${os.type()} ${os.release()}, Node ${process.version}`);

const scenarios = [
  { id: 'spread', name: 'Spread out', crowd: 0 },
  { id: 'crowd', name: '100 in one screen', crowd: 100 },
  { id: 'collapse', name: '50 at a collapse', crowd: 50, collapse: true },
].filter(({ id }) => !process.argv[3] || id === process.argv[3]);
if (scenarios.length === 0) throw new Error(`Unknown scenario ${process.argv[3]}`);

let passed = true;
for (const { name, crowd, collapse } of scenarios) {
  console.log(`\n${name}: 300 bots, 20,000 items on the ground, 120 houses full of things and 100 vendors for ${minutes} minutes...`);
  const { heapMb, tally, talk, kept, gold, ...result } = await runScenario({
    name, crowd, collapse, bots: 300, items: 20_000, busy: true, seconds: minutes * 60,
  });
  console.table(Object.fromEntries(Object.entries(result).map(
    ([key, value]) => [key, typeof value === 'number' ? Number(value.toFixed(2)) : value],
  )));
  console.log(`Memory in use, MB: ${heapMb.map((mb) => mb.toFixed(2)).join(' ')}`);
  console.log('Done by the bots:', tally);
  console.log('With accounts:', talk);
  console.log('In houses:', kept);
  console.table(gold!.reasons);
  console.log(`The log says ${gold!.logged} gold and ${gold!.existing} exist`);
  passed &&= result.passed;
}
console.log(passed
  ? '\nPASSED'
  : `\nFAILED: 95% of ticks must take under ${TICK_LIMIT_MS} ms, also during snapshots, with nobody\ndisconnected or misplaced, and the bots must have done everything at least once`);
process.exit(passed ? 0 : 1);
