import { expect, test } from 'vitest';
import { percentile, runScenario } from './run.ts';

const small = { name: 'Small', bots: 12, crowd: 12, seconds: 2 };

test('a healthy server passes, and the bots really play', async () => {
  const result = await runScenario(small);
  expect(result).toMatchObject({ passed: true, disconnected: 0, mostNeighbours: 11 });
  // Walking gives each bot 2.5 steps a second, and running 5.
  expect(result.stepsPerSecond).toBeGreaterThan(12 * 2);
  expect(result.bytesPerSecondPerPlayer).toBeGreaterThan(0);
}, 20_000);

test('a server slowed to 60 ms a tick fails', async () => {
  const result = await runScenario({ ...small, slowMs: 60 });
  expect(result.passed).toBe(false);
  expect(result.tickP95Ms).toBeGreaterThanOrEqual(60);
}, 20_000);

test('percentile', () => {
  const values = Array.from({ length: 100 }, (_, i) => 100 - i);
  expect(percentile(values, 0.95)).toBe(95);
  expect(percentile([7], 0.95)).toBe(7);
});
