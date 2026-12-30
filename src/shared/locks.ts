import type { ItemKind } from './items.ts';
import type { Task } from './skills.ts';

/** A practice lock can teach all the way. */
export const PRACTICE: Task = { from: 0, sure: 100 };
/** How often failing at a practice lock breaks the lockpick. */
export const PRACTICE_BREAKS = 0.25;

/** The locks on chests in a dungeon, by the names they have on the map. The harder ones guard more gold. */
export const CHEST_LOCKS = {
  strong: { task: { from: 40, sure: 90 }, gold: [60, 100] },
  masterly: { task: { from: 60, sure: 100 }, gold: [100, 160] },
} as const satisfies Record<string, { task: Task; gold: readonly [least: number, most: number] }>;
export type ChestLock = keyof typeof CHEST_LOCKS;
/** One attempt at a locked chest. */
export const CHEST_PICK_MS = 5_000;

export function isChestLock(name: string): name is ChestLock {
  return Object.hasOwn(CHEST_LOCKS, name);
}

/** What a player should know before using one of these, or null for anything else. */
export function lockDetails(kind: ItemKind): string | null {
  return kind === 'lockpick' ? 'Double-click it, then a practice lock\nor a locked chest next to you' : kind === 'practicelock' ? 'Teaches Lockpicking. Use a lockpick on it' : null;
}
