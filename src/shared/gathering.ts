import type { ItemKind } from './items.ts';
import type { Skill, Task } from './skills.ts';
import type { Point } from './tiles.ts';
import { canReach, type Terrain } from './world.ts';

/** What the map can hold that is worth working on, by the kind of its tiles. */
export type Source = 'rock' | 'tree';

interface Gathering {
  source: Source;
  gives: ItemKind;
  skill: Skill;
  task: Task;
}

/** What each tool is for. */
const TOOLS: Partial<Record<ItemKind, Gathering>> = {
  pickaxe: { source: 'rock', gives: 'ore', skill: 'mining', task: { from: 0, sure: 100 } },
  axe: { source: 'tree', gives: 'log', skill: 'lumberjacking', task: { from: 0, sure: 100 } },
};

export function toolFor({ kind }: { kind: ItemKind }): Gathering | undefined {
  return TOOLS[kind];
}

/** One attempt. */
export const GATHER_MS = 2_000;

/** Whether a character can work on a tile: only where it could walk in two steps if nothing stood there. */
export function canWorkOn(terrain: Terrain, from: Point, target: Point): boolean {
  return canReach({
    isOpen: (tile) => (tile.x === target.x && tile.y === target.y) || terrain.isOpen(tile),
    wallsAt: (tile) => terrain.wallsAt(tile),
  }, from, target);
}
