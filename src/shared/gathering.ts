import type { ItemKind } from './items.ts';
import type { Skill, Task } from './skills.ts';
import type { Point } from './tiles.ts';
import { canReach, type Terrain } from './world.ts';

/** What runs out and grows back, by the kind of its tiles on the map. */
export type Source = 'rock' | 'tree';
/** Every kind of tile that can be worked at. */
export const WORKPLACES = ['rock', 'tree', 'forge', 'anvil', 'workbench', 'loom', 'alchemytable'] as const;
export type Workplace = (typeof WORKPLACES)[number];

/** Work that takes nothing but the tool, or that uses the item itself up. */
type Use = ({ at: Source } | {
  at: 'forge';
  /** How many of the item one attempt takes. A failure loses half. */
  uses: number;
}) & {
  gives: ItemKind;
  skill: Skill;
  task: Task;
}

/** What each item can be used on. */
const USES: Partial<Record<ItemKind, Use>> = {
  pickaxe: { at: 'rock', gives: 'ore', skill: 'mining', task: { from: 0, sure: 100 } },
  axe: { at: 'tree', gives: 'log', skill: 'lumberjacking', task: { from: 0, sure: 100 } },
  ore: { at: 'forge', uses: 2, gives: 'ingot', skill: 'mining', task: { from: 0, sure: 100 } },
};

export function useOf({ kind }: { kind: ItemKind }): Use | undefined {
  return USES[kind];
}

/** One attempt, at a forge too. */
export const GATHER_MS = 2_000;

/** Whether a character can work on a tile: only where it could walk in two steps if nothing stood there. */
export function canWorkOn(terrain: Terrain, from: Point, target: Point): boolean {
  return canReach({
    isOpen: (tile) => (tile.x === target.x && tile.y === target.y) || terrain.isOpen(tile),
    wallsAt: (tile) => terrain.wallsAt(tile),
  }, from, target);
}
