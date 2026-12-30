import type { ItemKind } from './items.ts';
import type { ChestLock } from './locks.ts';
import type { MonsterKind } from './monsters.ts';
import type { Task } from './skills.ts';
import type { Point } from './tiles.ts';

/** What is on a map: so many tiles along each side, from this corner on. */
export interface Chart extends Point {
  size: number;
  /** The region in its middle or, for treasure, around the cross. */
  of: string;
  /** Where treasure lies. */
  cross?: Point;
}

/** What anyone can tell from a map without holding it. For treasure, not even the region. */
export type Cover = Pick<Chart, 'size'> & Partial<Pick<Chart, 'of'>>;

/** The maps that people draw. */
export const DRAWN = {
  local: { name: 'local map', size: 48, task: { from: 0, sure: 50 } },
  region: { name: 'region map', size: 112, task: { from: 30, sure: 100 } },
} as const satisfies Record<string, { name: string; size: number; task: Task }>;
export type DrawnSize = keyof typeof DRAWN;

/** The maps that monsters carry, and what lies where they lead. */
export const TREASURES = {
  fadedmap: { task: { from: 20, sure: 70 }, guardians: ['skeleton', 'skeleton', 'skeleton', 'alchemist'], lock: 'strong', gold: [200, 300], piles: 1 },
  ancientmap: { task: { from: 50, sure: 90 }, guardians: ['knight', 'knight', 'alchemist', 'alchemist'], lock: 'masterly', gold: [600, 900], piles: 3 },
} as const satisfies Partial<Record<ItemKind, {
  task: Task; guardians: readonly MonsterKind[]; lock: ChestLock; gold: readonly [least: number, most: number];
  /** Of materials, each like that of a chest in the crypt. */
  piles: number;
}>>;
export type TreasureMap = keyof typeof TREASURES;

/** How many tiles a treasure map shows along each side. */
export const TREASURE_MAP_SIZE = 64;
/** One attempt at drawing or reading a map. */
export const DRAW_MS = 2_000;
export const DIG_MS = 6_000;
/** How far from the cross one can dig. */
export const DIG_REACH = 2;
/** For how long a treasure stays after it was dug up. */
export const TREASURE_MS = 15 * 60_000;
/** How far from the chest whoever dug it up can be when it is opened. */
export const NEAR_DIGGER = 10;

export function isTreasureMap(kind: ItemKind): kind is TreasureMap {
  return Object.hasOwn(TREASURES, kind);
}

export function isDrawnSize(size: unknown): size is DrawnSize {
  return typeof size === 'string' && Object.hasOwn(DRAWN, size);
}

/** What a player should know before using one of these, or null for anything else. */
export function mapDetails(kind: ItemKind, isRead: boolean): string | null {
  if (kind === 'pen') return 'Double-click it to draw a map of where you are';
  if (kind === 'paper') return 'For maps. Draw on it with a pen';
  if (kind === 'map') return 'Double-click it to look at it';
  if (kind === 'treasurechest') return 'Double-click a lockpick, then the chest.\nWhat is in it goes to whoever dug it up';
  return isTreasureMap(kind) ? isRead ? 'Double-click it to see where treasure lies.\nDig there with a pickaxe' : 'Double-click it to try to read it' : null;
}
