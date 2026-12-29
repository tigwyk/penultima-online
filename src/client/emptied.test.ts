import { expect, test } from 'vitest';
import { EMPTY_MS, Emptied } from './emptied.ts';

const HERE = { x: 5, y: 5 }, NEAR = { x: 6, y: 5 }, FAR = { x: 5, y: 7 };

test('the nearest is chosen that is not known to be empty', () => {
  const emptied = new Emptied();
  expect(emptied.nearest([FAR, NEAR], HERE, 0)).toBe(NEAR);
  emptied.add(NEAR, 0);
  expect(emptied.nearest([FAR, NEAR], HERE, EMPTY_MS - 1)).toBe(FAR);
  expect(emptied.nearest([FAR, NEAR], HERE, EMPTY_MS)).toBe(NEAR); // a piece may have grown back
});

test('when all are empty the nearest is still chosen, so that the player is told', () => {
  const emptied = new Emptied();
  emptied.add(NEAR, 0);
  emptied.add(FAR, 0);
  expect(emptied.nearest([FAR, NEAR], HERE, 1)).toBe(NEAR);
  expect(emptied.nearest([], HERE, 1)).toBeNull();
});
