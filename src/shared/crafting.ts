import type { Workplace } from './gathering.ts';
import { kindOf, type ItemKind, type ItemView } from './items.ts';
import { materialsFor, rankOf, type Material } from './materials.ts';
import { successChance, type Skill, type Task } from './skills.ts';

export interface Recipe {
  skill: Skill;
  /** Where it is made and repaired, or null for anywhere. */
  station: Workplace | null;
  /** Must be in the backpack. Every attempt, repair and recycling wears it. */
  tool: ItemKind;
  /** The main one first, of which a repair takes some too and recycling gives some back. */
  materials: Partial<Record<ItemKind, number>>;
  task: Task;
  /** How many come of one attempt, if more than one. */
  makes?: number;
  /** Only made of the plain material. */
  plain?: boolean;
}

const SMITHING = { skill: 'blacksmithing', station: 'anvil', tool: 'hammer' } as const;
const TINKERING = { skill: 'tinkering', station: 'workbench', tool: 'tinkertools' } as const;
const CARPENTRY = { skill: 'carpentry', station: 'workbench', tool: 'saw' } as const;
const SEWING = { skill: 'tailoring', station: null, tool: 'sewingkit' } as const;
const ALCHEMY = { skill: 'alchemy', station: 'alchemytable', tool: 'mortar', plain: true } as const;

/** What can be made, group by group, the easiest first in each. */
export const RECIPES = {
  dagger: { ...SMITHING, materials: { ingot: 3 }, task: { from: 0, sure: 50 } },
  mace: { ...SMITHING, materials: { ingot: 6 }, task: { from: 15, sure: 65 } },
  sword: { ...SMITHING, materials: { ingot: 10 }, task: { from: 20, sure: 70 } },
  waraxe: { ...SMITHING, materials: { ingot: 14 }, task: { from: 30, sure: 80 } },
  warhammer: { ...SMITHING, materials: { ingot: 16 }, task: { from: 35, sure: 85 } },
  rapier: { ...SMITHING, materials: { ingot: 8 }, task: { from: 35, sure: 85 } },
  katana: { ...SMITHING, materials: { ingot: 8 }, task: { from: 45, sure: 95 } },
  spear: { ...SMITHING, materials: { ingot: 12, log: 2 }, task: { from: 50, sure: 100 } },
  buckler: { ...SMITHING, materials: { ingot: 8 }, task: { from: 0, sure: 50 } },
  shield: { ...SMITHING, materials: { ingot: 12 }, task: { from: 30, sure: 80 } },
  heater: { ...SMITHING, materials: { ingot: 18 }, task: { from: 45, sure: 95 } },
  ringgloves: { ...SMITHING, materials: { ingot: 10 }, task: { from: 12, sure: 62 } },
  ringsleeves: { ...SMITHING, materials: { ingot: 14 }, task: { from: 17, sure: 67 } },
  ringleggings: { ...SMITHING, materials: { ingot: 16 }, task: { from: 20, sure: 70 } },
  ringtunic: { ...SMITHING, materials: { ingot: 18 }, task: { from: 22, sure: 72 } },
  chaincoif: { ...SMITHING, materials: { ingot: 10 }, task: { from: 15, sure: 65 } },
  chainleggings: { ...SMITHING, materials: { ingot: 18 }, task: { from: 37, sure: 87 } },
  chaintunic: { ...SMITHING, materials: { ingot: 20 }, task: { from: 39, sure: 89 } },
  plategorget: { ...SMITHING, materials: { ingot: 10 }, task: { from: 56, sure: 100 } },
  plategloves: { ...SMITHING, materials: { ingot: 12 }, task: { from: 59, sure: 100 } },
  platehelm: { ...SMITHING, materials: { ingot: 15 }, task: { from: 63, sure: 100 } },
  platesleeves: { ...SMITHING, materials: { ingot: 18 }, task: { from: 66, sure: 100 } },
  plateleggings: { ...SMITHING, materials: { ingot: 20 }, task: { from: 69, sure: 100 } },
  platetunic: { ...SMITHING, materials: { ingot: 25 }, task: { from: 75, sure: 100 } },
  tinkertools: { ...TINKERING, materials: { ingot: 2 }, task: { from: 0, sure: 50 } },
  sewingkit: { ...TINKERING, materials: { ingot: 2 }, task: { from: 10, sure: 60 } },
  practicelock: { ...TINKERING, materials: { ingot: 3 }, task: { from: 10, sure: 60 }, plain: true },
  pen: { ...TINKERING, materials: { ingot: 1, feather: 1 }, task: { from: 15, sure: 65 }, plain: true },
  mortar: { ...TINKERING, materials: { ingot: 3 }, task: { from: 20, sure: 70 } },
  saw: { ...TINKERING, materials: { ingot: 4 }, task: { from: 20, sure: 70 } },
  lockpick: { ...TINKERING, materials: { ingot: 1 }, task: { from: 25, sure: 75 }, plain: true },
  pickaxe: { ...TINKERING, materials: { ingot: 4, log: 2 }, task: { from: 30, sure: 80 } },
  axe: { ...TINKERING, materials: { ingot: 6, log: 2 }, task: { from: 30, sure: 80 } },
  hammer: { ...TINKERING, materials: { ingot: 4 }, task: { from: 40, sure: 90 } },
  arrow: { ...CARPENTRY, materials: { log: 1, feather: 2 }, task: { from: 0, sure: 50 }, makes: 20, plain: true },
  staff: { ...CARPENTRY, materials: { log: 6 }, task: { from: 10, sure: 60 } },
  bow: { ...CARPENTRY, materials: { log: 7 }, task: { from: 30, sure: 80 } },
  crossbow: { ...CARPENTRY, materials: { log: 7, ingot: 2 }, task: { from: 60, sure: 100 } },
  woodenshield: { ...CARPENTRY, materials: { log: 9 }, task: { from: 20, sure: 70 } },
  fishingrod: { ...CARPENTRY, materials: { log: 3, cloth: 1 }, task: { from: 10, sure: 60 }, plain: true },
  crate: { ...CARPENTRY, materials: { log: 8 }, task: { from: 10, sure: 60 }, plain: true },
  chair: { ...CARPENTRY, materials: { log: 6 }, task: { from: 20, sure: 70 }, plain: true },
  table: { ...CARPENTRY, materials: { log: 10 }, task: { from: 35, sure: 85 }, plain: true },
  chest: { ...CARPENTRY, materials: { log: 20 }, task: { from: 74, sure: 100 }, plain: true },
  cloth: { ...SEWING, station: 'loom', materials: { wool: 1 }, task: { from: 0, sure: 50 }, makes: 2 },
  bandage: { ...SEWING, materials: { cloth: 1 }, task: { from: 0, sure: 50 }, makes: 4 },
  bag: { ...SEWING, materials: { cloth: 6 }, task: { from: 10, sure: 60 } },
  leathercap: { ...SEWING, materials: { hide: 2 }, task: { from: 5, sure: 55 } },
  leathergloves: { ...SEWING, materials: { hide: 3 }, task: { from: 15, sure: 65 } },
  leathergorget: { ...SEWING, materials: { hide: 4 }, task: { from: 20, sure: 70 } },
  leathersleeves: { ...SEWING, materials: { hide: 4 }, task: { from: 25, sure: 75 } },
  leatherleggings: { ...SEWING, materials: { hide: 10 }, task: { from: 30, sure: 80 } },
  leathertunic: { ...SEWING, materials: { hide: 12 }, task: { from: 35, sure: 85 } },
  studdedgorget: { ...SEWING, materials: { hide: 6 }, task: { from: 55, sure: 100 } },
  studdedgloves: { ...SEWING, materials: { hide: 8 }, task: { from: 60, sure: 100 } },
  studdedsleeves: { ...SEWING, materials: { hide: 10 }, task: { from: 65, sure: 100 } },
  studdedleggings: { ...SEWING, materials: { hide: 12 }, task: { from: 70, sure: 100 } },
  studdedtunic: { ...SEWING, materials: { hide: 14 }, task: { from: 75, sure: 100 } },
  curepotion: { ...ALCHEMY, materials: { garlic: 2, bottle: 1 }, task: { from: 0, sure: 50 } },
  healingpotion: { ...ALCHEMY, materials: { ginseng: 3, bottle: 1 }, task: { from: 15, sure: 65 } },
  manapotion: { ...ALCHEMY, materials: { mandrake: 3, bottle: 1 }, task: { from: 40, sure: 90 } },
  poisonpotion: { ...ALCHEMY, materials: { nightshade: 4, bottle: 1 }, task: { from: 50, sure: 100 } },
} as const satisfies Partial<Record<ItemKind, Recipe>>;
export type Craftable = keyof typeof RECIPES;

/** The skills for which contracts can be written: those of all recipes but potions, which nobody repairs. */
export const CRAFTS = [...new Set(Object.values(RECIPES).map(({ skill }) => skill))].filter((skill) => skill !== 'alchemy');
export type Craft = (typeof CRAFTS)[number];
/** What writing a repair contract takes: so much of the skill, in tenths, and cloth. */
export const CONTRACT = { from: 500, cloth: 1 };

export const CRAFT_MS = 2_000;
/** The share of successes that is exceptional at a skill of 100. It rises evenly from none where the task becomes possible. */
const MOST_EXCEPTIONAL = 0.3;

export function recipeOf(kind: Craftable): Recipe {
  return RECIPES[kind];
}

/** From where it becomes possible, a recipe is certain so many points later, but at 100 at the latest. */
const LEARNING = 50;

/** What a recipe takes with a material, which can make it harder but never easier. */
export function taskOf(kind: Craftable, material?: Material): Task {
  const { task } = recipeOf(kind);
  const from = Math.max(task.from, rankOf(material));
  return from === task.from ? task : { from, sure: Math.min(100, from + LEARNING) };
}

export function materialsOf(kind: Craftable): [ItemKind, number][] {
  return Object.entries(recipeOf(kind).materials) as [ItemKind, number][];
}

/** What can be chosen instead of the plain material. */
export function choicesFor(kind: Craftable): Material[] {
  return recipeOf(kind).plain ? [] : materialsFor(materialsOf(kind)[0]![0]);
}

export function makesOf(kind: Craftable): number {
  return recipeOf(kind).makes ?? 1;
}

/** Something that work takes out of the backpack. */
export interface Need {
  kind: ItemKind;
  amount: number;
  /** Of exactly this one or, where missing, the plain one; or of whatever is at hand, the plainest first. */
  material?: Material | 'any';
}

/** What making something of a material takes: only the first ingredient is of that material. */
export function needsOf(kind: Craftable, material?: Material): Need[] {
  return materialsOf(kind).map(([of, amount], i) => ({ kind: of, amount, material: i ? 'any' : material }));
}

/** Those among some stacks that meet a need, in the order in which they are used. */
export function meeting<T extends Pick<ItemView, 'kind' | 'material'>>(need: Need, stacks: readonly T[]): T[] {
  return stacks.filter(({ kind, material }) => kind === need.kind && (need.material === 'any' || material === need.material))
    .sort((a, b) => rankOf(a.material) - rankOf(b.material));
}

/** What a failure costs of an amount of material. */
export function lossOf(amount: number): number {
  return Math.ceil(amount / 2);
}

/** The chances of one attempt, with a skill given in tenths. An exceptional result is a success too; what cannot wear out is never exceptional. */
export function craftChances(skill: number, kind: Craftable, material?: Material): { success: number; exceptional: number } {
  const task = taskOf(kind, material);
  const success = successChance(skill, task);
  const share = !kindOf({ kind }).durability ? 0 : MOST_EXCEPTIONAL * Math.max(0, skill / 10 - task.from) / (100 - task.from);
  return { success, exceptional: success * share };
}

/** The share of an ordinary new item's durability that a repair takes off the maximum. A failed one takes twice as much. */
const REPAIR_LOSS = 0.2;

export function isCraftable(kind: ItemKind): kind is Craftable {
  return Object.hasOwn(RECIPES, kind);
}

/** What repairing takes: some of the main material, whether it works or not, and part of the maximum for good. The chance is as for making one. */
export function repairCost(kind: Craftable): { material: ItemKind; amount: number; loss: number } {
  const [material, amount] = materialsOf(kind)[0]!;
  return {
    material, amount: Math.ceil(amount / 4),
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

/** What recycling gives back: half of the main material, however worn the thing is. Null for what cannot be recycled or would give nothing. */
export function recycled({ kind, material }: Pick<ItemView, 'kind' | 'material'>): Pick<ItemView, 'kind' | 'amount' | 'material'> | null {
  const { durability, furniture } = kindOf({ kind });
  if (!isCraftable(kind) || (!durability && !furniture)) return null;
  const [main, used] = materialsOf(kind)[0]!;
  const amount = Math.floor(used / 2);
  return amount > 0 ? { kind: main, amount, material } : null;
}
