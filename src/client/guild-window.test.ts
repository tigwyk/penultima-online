import { expect, test } from 'vitest';
import { newsOf, spanOf, victoryOf } from './guild-window.ts';

test('times are rounded up, in the largest unit that still says enough', () => {
  const [minute, hour, day] = [60_000, 3_600_000, 86_400_000];
  const spans = [-5, 0, 1, minute, minute + 1, 2 * hour - 1, 2 * hour, 2 * hour + 1, day, 2 * day - hour, 2 * day - 1, 2 * day, 6.2 * day];
  expect(spans.map(spanOf)).toEqual(['1 minute', '1 minute', '1 minute', '1 minute', '2 minutes', '2 hours', '2 hours', '3 hours', '24 hours', '47 hours', '2 days', '2 days', '7 days']);
});

test('news speaks to the player it is about', () => {
  expect(newsOf('joined', 'Ann', false)).toBe('Ann joined your guild.');
  expect(newsOf('joined', 'Ann', true)).toContain('You joined the guild.');
  expect(victoryOf({ winner: 'Oakhearts', loser: 'Elm Watch', how: 'givenUp' })).toBe('Oakhearts won the war against Elm Watch, who gave up.');
});
