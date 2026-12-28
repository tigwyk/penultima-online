import { kindOf, type ItemKind, type ItemView } from './items.ts';
import { successChance, type Task } from './skills.ts';

interface Recipe {
  materials: Partial<Record<ItemKind, number>>;
  task: Task;
}

/** What can be made at an anvil with Blacksmithing, the easiest first. */
export const RECIPES = {
  pickaxe: { materials: { ingot: 4, log: 2 }, task: { from: 0, sure: 50 } },
  axe: { materials: { ingot: 6, log: 2 }, task: { from: 10, sure: 60 } },
  sword: { materials: { ingot: 10 }, task: { from: 20, sure: 70 } },
  shield: { materials: { ingot: 12 }, task: { from: 30, sure: 80 } },
  armour: { materials: { ingot: 25 }, task: { from: 50, sure: 100 } },
} as const satisfies Partial<Record<ItemKind, Recipe>>;
export type Craftable = keyof typeof RECIPES;

export const CRAFT_MS = 2_000;
/** The share of successes that is exceptional at a skill of 100. It rises evenly from none where the task becomes possible. */
const MOST_EXCEPTIONAL = 0.3;

export function materialsOf(kind: Craftable): [ItemKind, number][] {
  return Object.entries(RECIPES[kind].materials) as [ItemKind, number][];
}

/** What a failure costs of an amount of material. */
export function lossOf(amount: number): number {
  return Math.ceil(amount / 2);
}

/** The chances of one attempt, with a skill given in tenths. An exceptional result is a success too. */
export function craftChances(skill: number, kind: Craftable): { success: number; exceptional: number } {
  const { task } = RECIPES[kind];
  const success = successChance(skill, task);
  const share = MOST_EXCEPTIONAL * Math.max(0, skill / 10 - task.from) / (100 - task.from);
  return { success, exceptional: success * share };
}

/** The share of an ordinary new item's durability that a repair takes off the maximum. A failed one takes twice as much. */
const REPAIR_LOSS = 0.2;

export function isCraftable(kind: ItemKind): kind is Craftable {
  return Object.hasOwn(RECIPES, kind);
}

/** What repairing takes: ingots, whether it works or not, and part of the maximum for good. The chance is as for making one. */
export function repairCost(kind: Craftable): { ingots: number; loss: number } {
  return {
    ingots: Math.ceil(RECIPES[kind].materials.ingot / 4),
    loss: Math.ceil(kindOf({ kind }).durability! * REPAIR_LOSS),
  };
}

/** Why repairing would do no good, or null when it would. */
export function whyNotRepair({ kind, durability, maximum }: ItemView): 'unrepairable' | 'spent' | 'whole' | null {
  if (!isCraftable(kind) || durability === undefined) return 'unrepairable';
  const after = maximum! - repairCost(kind).loss;
  if (after <= 0) return 'spent';
  return durability >= after ? 'whole' : null;
}
