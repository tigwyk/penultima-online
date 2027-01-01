import { expect, test } from 'vitest';
import { STRETCH_MS, weatherAt, type Kind } from '../shared/weather.ts';
import { SETTLE_MS, Witness } from './weather.ts';

const NOON = Date.UTC(2027, 0, 1, 12);
/** The first time from noon on when one region has this weather and the other that, and neither changes for a while. */
function when(wanted: Record<string, Kind>): number {
  for (let time = NOON; ; time += 60_000) {
    if (Object.entries(wanted).every(([region, kind]) => [0, 5 * 60_000].every((later) => weatherAt(region, time + later).kind === kind))) return time;
  }
}

test('the news is told once: as it is on coming, and as it changes', () => {
  const witness = new Witness();
  const start = when({ 'Hollow Mere': 'rain' });
  const news: string[] = [];
  const kinds: Kind[] = ['rain'];
  for (let time = start; time < start + 40 * STRETCH_MS; time += 10_000) {
    const { kind } = weatherAt('Hollow Mere', time);
    if (kind !== kinds.at(-1)) kinds.push(kind);
    const told = witness.look('Hollow Mere', time).news;
    if (told) news.push(told);
  }
  const begins = { rain: 'It begins to rain.', fog: 'Fog comes up.', snow: 'It begins to snow.' };
  const ends = { rain: 'The rain stops.', fog: 'The fog lifts.', snow: 'The snow stops.' };
  expect(news).toEqual(['It is raining.', ...kinds.slice(1).map((kind, i) => (kind === 'clear' ? ends[kinds[i] as 'rain'] : begins[kind]))]);
  expect(new Set(news).size).toBe(5);
});

test('another region counts only after a while, and a gap between regions never', () => {
  const witness = new Witness();
  const time = when({ 'Hollow Mere': 'fog', 'Fallowmead': 'clear' });
  expect(witness.look('Fallowmead', time)).toMatchObject({ news: null, strengths: { fog: 0 } });
  for (let i = 1; i <= 20; i++) expect(witness.look(i % 2 ? 'Hollow Mere' : 'Fallowmead', time + i * (SETTLE_MS - 1_000)).news).toBe(null);
  const there = time + 100_000;
  witness.look('Hollow Mere', there);
  expect(witness.look('Hollow Mere', there + SETTLE_MS).news).toBe('It is foggy.');
  expect(witness.look(null, there + 3 * SETTLE_MS).news).toBe(null);
  witness.look('Kingsrest Crypt', there + 4 * SETTLE_MS);
  expect(witness.look('Kingsrest Crypt', there + 5 * SETTLE_MS)).toEqual({ news: 'The fog lifts.', strengths: { rain: 0, fog: 0, snow: 0 } });
});
