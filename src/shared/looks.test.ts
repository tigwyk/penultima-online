import { expect, test } from 'vitest';
import { LOOK_OPTIONS, looksFrom, parseLooks, randomLooks, type Looks } from './looks.ts';

const looks = looksFrom(0);

test('every option of every part is accepted, and nothing else is kept', () => {
  for (const [part, options] of Object.entries(LOOK_OPTIONS)) {
    for (const option of options) expect(parseLooks({ ...looks, [part]: option, hat: 'crown' })).toEqual({ ...looks, [part]: option });
  }
});

test('a missing or unknown option is refused', () => {
  for (const part of Object.keys(LOOK_OPTIONS) as (keyof Looks)[]) {
    for (const bad of [undefined, null, '', 'toString', 'Bald', 0, {}, [looks[part]]]) expect(parseLooks({ ...looks, [part]: bad }), part).toBeNull();
  }
  for (const bad of [undefined, null, 'robe', 5, []]) expect(parseLooks(bad)).toBeNull();
});

test('looks from an old colour, and random ones, are ones that a player could choose', () => {
  for (let tint = 0; tint < 360; tint++) expect(parseLooks(looksFrom(tint))).toEqual(looksFrom(tint));
  expect([0, 60, 120, 240, 359].map((tint) => looksFrom(tint).topDye)).toEqual(['red', 'ochre', 'green', 'blue', 'red']);
  for (const random of [0, 0.5, 0.9999]) expect(parseLooks(randomLooks(() => random))).not.toBeNull();
});
