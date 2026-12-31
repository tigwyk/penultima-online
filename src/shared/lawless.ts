import type { Point } from './tiles.ts';
import { contains, tilesIn, type Ground } from './world-map.ts';
import { distancesTo } from './world.ts';

/** How long someone stays a criminal, and for how long after a blow it is still the same attack. */
export const CRIME_MS = 120_000;
/** How long before a death someone can have wounded the dead and be named as its murderer. */
export const MURDER_MS = 60_000;
/** From how many murders on someone is a murderer. */
export const MURDERS = 5;
/** Of play, until one murder is forgotten. */
export const FADE_MS = 8 * 60 * 60_000;

/** What everyone sees of someone's crimes. */
export type Crime = 'criminal' | 'murderer';

const known = new WeakMap<Ground, Uint8Array>();

/** Whether a tile is in the Lawless Lands: on the border or beyond it, where nobody gets to without crossing it. */
export function isLawless(map: Ground, { x, y }: Point): boolean {
  if (!map.border) return false;
  let lawless = known.get(map);
  if (!lawless) known.set(map, lawless = beyondBorder(map));
  return lawless[y * map.size + x] === 1;
}

function beyondBorder(map: Ground): Uint8Array {
  const { size, spawn, border } = map;
  const start = tilesIn(spawn).find((tile) => map.isOpen(tile))!;
  const land = { wallsAt: (tile: Point) => map.wallsAt(tile), stairsAt: (tile: Point) => map.stairsAt(tile) };
  const all = distancesTo({ ...land, isOpen: (tile) => map.isOpen(tile) }, size, start);
  const here = distancesTo({ ...land, isOpen: (tile) => map.isOpen(tile) && !contains(border!, tile) }, size, start);
  return Uint8Array.from(all, (steps, i) => (steps >= 0 && here[i]! < 0 ? 1 : 0));
}
