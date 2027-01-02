import type { ItemKind } from './items.ts';
import type { Task } from './skills.ts';
import type { Point } from './tiles.ts';
import { distance, hasLine, type Terrain } from './world.ts';

/** How far from a fishing spot one can stand. */
export const LINE_REACH = 4;
/** From the cast until the float lies on the water. */
export const CAST_MS = 1_000;
/** How long the float then lies there before a fish bites: the shortest and the longest. */
export const BITE_MS = [3_000, 9_000] as const;
/** How long there is to pull. */
export const PULL_MS = 3_000;
/** Pulling in time. */
export const FISHING: Task = { from: 0, sure: 100 };
/** How often one pull can teach: as often as a pickaxe strikes in that time. */
export const LESSONS = 4;

/** What lives in the water, the rarest first, with the skill it takes, in points, and its share of all that is caught. */
export const FISH = {
  sturgeon: { from: 80, share: 0.1, lawless: true },
  salmon: { from: 60, share: 0.15 },
  trout: { from: 40, share: 0.25 },
  perch: { from: 0, share: 1 }, // whatever is left
} as const satisfies Partial<Record<ItemKind, { from: number; share: number; lawless?: true }>>;
export type Fish = keyof typeof FISH;
/** The shares of what nobody expects. A boot is thrown back at once, so it is no item. */
const MAP_SHARE = 0.001;
const BOOT_SHARE = 0.05;

export type Catch = Fish | 'fadedmap' | 'boot';
/** What came of a cast: something, or nothing, because the fish was stronger or the player pulled too early or too late. */
export type Haul = Catch | 'lost' | 'early' | 'late';

/** What is on the hook of someone with this skill, in tenths. */
export function drawCatch(skill: number, lawless: boolean, random: () => number): Catch {
  let roll = random();
  if ((roll -= MAP_SHARE) < 0) return 'fadedmap';
  if ((roll -= BOOT_SHARE) < 0) return 'boot';
  roll = random();
  for (const [kind, fish] of Object.entries(FISH) as [Fish, { from: number; share: number; lawless?: true }][]) {
    if (skill < fish.from * 10 || (fish.lawless && !lawless)) continue;
    if ((roll -= fish.share) < 0) return kind;
  }
  return 'perch';
}

/** What a player should know before using a rod or a fish, or null for anything else. */
export function fishingDetails(kind: ItemKind): string | null {
  return kind === 'fishingrod' ? 'Double-click it, then ripples on the water.\nPull when the float goes under' : kind in FISH ? 'The shopkeeper buys it' : null;
}

/** Whether a line from here reaches a place in the water. `sight` is what can be seen through. */
export function canCast(sight: Terrain, from: Point, spot: Point): boolean {
  return distance(from, spot) <= LINE_REACH && hasLine(sight, from, spot);
}
