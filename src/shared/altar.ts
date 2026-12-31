import type { MonsterKind } from './monsters.ts';
import type { Point } from './tiles.ts';
import type { Rect } from './world-map.ts';

/** What rises at the altar, wave after wave, and how many of it are there at once. */
export const WAVES: readonly { monsters: Partial<Record<MonsterKind, number>>; atOnce: number }[] = [
  { monsters: { skeleton: 64 }, atOnce: 12 },
  { monsters: { skeleton: 16, alchemist: 16 }, atOnce: 8 },
  { monsters: { alchemist: 8, knight: 8 }, atOnce: 6 },
  { monsters: { knight: 8 }, atOnce: 4 },
];
/** From one that falls, or the start of a wave, until the next rises. */
export const RISE_MS = 5_000;
/** From the last of the last wave until the champion comes. */
export const CHAMPION_MS = 10_000;
/** So long without a kill, or a wound to the champion, and it all begins again. */
export const GIVE_UP_MS = 10 * 60_000;
/** How long the altar rests once the champion has fallen: at least, and at most. */
export const REST_MS = [60 * 60_000, 120 * 60_000] as const;
/** How many knights he calls each time that he has lost another third of his health, and the most he has at once. */
export const CALLED = { each: 2, most: 4 };
/** What those who fought share by the damage they did. */
export const SPOILS = { gold: 1_200, starmetal: 36 };
/** From so far outside the clearing one sees how the altar stands. */
export const ALTAR_SIGHT = 8;

/** How the altar stands: in its waves 1 to 4, how many are left; with the champion, 5; at rest, 0. */
export interface AltarState { wave: number; left: number }

/** Where the altar itself stands in its clearing. */
export function middleOf({ x, y, width, height }: Rect): Point {
  return { x: x + (width >> 1), y: y + (height >> 1) };
}

/** Its four braziers. One more is lit for every wave that is beaten. */
export function braziersOf(altar: Rect): Point[] {
  const { x, y } = middleOf(altar);
  return [{ x: x - 2, y: y - 2 }, { x: x + 2, y: y - 2 }, { x: x + 2, y: y + 2 }, { x: x - 2, y: y + 2 }];
}

/** Divides a number of whole things by these weights, and none is lost. */
export function shareOut(total: number, weights: readonly number[]): number[] {
  const all = weights.reduce((sum, one) => sum + one, 0);
  let [before, given] = [0, 0];
  return weights.map((weight) => {
    before += weight;
    const share = Math.round((total * before) / all) - given;
    given += share;
    return share;
  });
}
