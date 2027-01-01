import { expect, test } from 'vitest';
import { loadMap } from '../server/load-map.ts';
import { BUILD_MS, CHANCES, STRETCH_MS, weatherAt, type Kind } from './weather.ts';

const NOON = Date.UTC(2027, 0, 1, 12);
const MINUTE = 60_000;

test('every region but the crypt has weather, about as often as meant', async () => {
  const names = (await loadMap()).regions.map(({ name }) => name);
  expect(Object.keys(CHANCES).sort()).toEqual(names.filter((name) => name !== 'Kingsrest Crypt').sort());
  for (const [region, chances] of Object.entries(CHANCES)) {
    const seen = { clear: 0, rain: 0, fog: 0, snow: 0 };
    for (let i = 0; i < 10_000; i++) seen[weatherAt(region, NOON + i * STRETCH_MS).kind]++;
    for (const kind of ['rain', 'fog', 'snow'] as const) expect(Math.abs(seen[kind] / 100 - chances[kind]), `${kind} in ${region}`).toBeLessThan(2);
  }
  for (let i = 0; i < 500; i++) expect(weatherAt('Kingsrest Crypt', NOON + i * STRETCH_MS).strengths).toEqual({ rain: 0, fog: 0, snow: 0 });
});

test('it does not change everywhere at once', () => {
  const changes = (region: string) => {
    for (let minute = 1; ; minute++) {
      const [before, now] = [minute - 1, minute].map((at) => weatherAt(region, NOON + at * MINUTE).kind);
      if (before !== now) return minute % (STRETCH_MS / MINUTE);
    }
  };
  expect(new Set(Object.keys(CHANCES).map(changes)).size).toBeGreaterThan(4);
});

test('it comes and goes slowly, without a jump', () => {
  const kinds = new Set<Kind>();
  let before = weatherAt('Hollow Mere', NOON).strengths;
  for (let time = NOON; time < NOON + 24 * 60 * MINUTE; time += 1_000) {
    const { kind, strengths } = weatherAt('Hollow Mere', time);
    kinds.add(kind);
    for (const one of ['rain', 'fog', 'snow'] as const) expect(Math.abs(strengths[one] - before[one])).toBeLessThanOrEqual(1_000 / BUILD_MS + 1e-9);
    before = strengths;
  }
  expect([...kinds].sort()).toEqual(['clear', 'fog', 'rain']);
});
