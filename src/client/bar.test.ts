import { expect, test } from 'vitest';
import { ICONS } from './bar.ts';
import { ART_SIZE, PALETTE } from './item-art.ts';

test('each icon of the bar has the size of an item, and only colours that exist', () => {
  for (const [name, rows] of Object.entries(ICONS)) {
    expect(rows.trim().split('\n').map((row) => row.length), name).toEqual(Array(ART_SIZE).fill(ART_SIZE));
    expect([...rows].filter((letter) => !/[.\n]/.test(letter) && !PALETTE[letter]), name).toEqual([]);
  }
});
