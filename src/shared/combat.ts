import type { ItemKind } from './items.ts';
import type { Skill, Task } from './skills.ts';

export interface Weapon {
  /** None for fists, which nobody learns to use. */
  skill: Skill | null;
  /** Damage before strength and tactics are added. */
  least: number;
  most: number;
  /** In tiles, counting a diagonal as one. */
  range: number;
}

export const FISTS: Weapon = { skill: null, least: 1, most: 3, range: 1 };
/** Whatever else is held in the right hand counts as nothing. */
export const WEAPONS: Partial<Record<ItemKind, Weapon>> = {
  sword: { skill: 'swordsmanship', least: 5, most: 12, range: 1 },
  bow: { skill: 'archery', least: 5, most: 10, range: 10 },
};

/** The share of the damage that each worn thing keeps off. They add up. */
export const PROTECTION: Partial<Record<ItemKind, number>> = { armour: 0.3, shield: 0.15 };

const SLOWEST_SWING_MS = 3_000;
const FASTEST_SWING_MS = 1_500;
const LEAST_HIT_CHANCE = 0.05;
/** The most that strength adds to the damage, and the most that tactics adds. */
const MOST_ADDED = 0.5;
/** Something this much weaker, in tenths of a point, teaches nothing. */
const TOO_WEAK = 300;

/** From one swing or shot to the next. */
export function swingMs(dexterity: number): number {
  return SLOWEST_SWING_MS - (SLOWEST_SWING_MS - FASTEST_SWING_MS) * Math.min(1, dexterity / 100);
}

/** The chance to hit, from the weapon skills of both sides in tenths of a point. */
export function hitChance(own: number, other: number): number {
  const chance = (own / 10 + 50) / (2 * (other / 10 + 50));
  return Math.min(1 - LEAST_HIT_CHANCE, Math.max(LEAST_HIT_CHANCE, chance));
}

/** What a blow that hits does. `roll` is random, from 0 up to 1. */
export function damageOf(
  { least, most }: Pick<Weapon, 'least' | 'most'>, { strength, tactics }: { strength: number; tactics: number },
  armour: number, roll: number,
): number {
  const base = least + Math.floor(roll * (most - least + 1));
  const added = MOST_ADDED * (Math.min(1, strength / 100) + tactics / 1_000);
  return Math.max(1, Math.round(base * (1 + added) * (1 - armour)));
}

export function teaches(own: number, other: number): boolean {
  return other >= own - TOO_WEAK;
}

/** How long a shooter must have stood still. */
export const STEADY_MS = 500;

/** A point of health returns this often. */
export const REGAIN_MS = 5_000;

/** How long a bandage takes: on oneself, on another, and to bring a ghost back. */
export const BANDAGE_MS = { self: 5_000, other: 4_000, ghost: 10_000 };
export const HEAL_TASK: Task = { from: 0, sure: 100 };
export const RESURRECT_TASK: Task = { from: 80, sure: 100 };

/** The health a bandage that works gives back, for a skill in tenths of a point. `roll` is random, from 0 up to 1. */
export function healed(skill: number, roll: number): number {
  const points = skill / 10;
  return 5 + Math.floor(points / 5) + Math.floor(roll * (6 + points / 4));
}

/** The share of all health with which a character returns to life. */
export const RETURN_HEALTH = { healer: 0.5, bandage: 0.1 };
