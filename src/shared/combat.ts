import { pieceOf } from './armour.ts';
import { kindOf, type ItemKind } from './items.ts';
import { propertiesOf, type Material } from './materials.ts';
import { MOVES, MOVE_SKILL, effectOf, type Move } from './moves.ts';
import { added, type Properties } from './properties.ts';
import { MAX_SKILL, SKILLS, type Sheet, type Skill, type Task } from './skills.ts';

export interface Weapon {
  /** None for fists, which nobody learns to use. */
  skill: Skill | null;
  /** Damage before strength and tactics are added. */
  least: number;
  most: number;
  /** In tiles, counting a diagonal as one. */
  range: number;
  /** From one blow to the next with no Dexterity. Halves on the way to 100. */
  seconds: number;
  /** The share of the target's armour that it ignores. */
  pierces?: number;
  /** Another skill that adds to the damage, evenly up to this share at 100. */
  helped?: { by: Skill; most: number };
  /** What it can do besides ordinary blows. */
  move?: Move;
}

export const FISTS: Weapon = { skill: null, least: 1, most: 3, range: 1, seconds: 3 };
/** Whatever else is held in the right hand counts as nothing. */
export const WEAPONS: Partial<Record<ItemKind, Weapon>> = {
  dagger: { skill: 'fencing', move: 'doublestrike', least: 4, most: 7, range: 1, seconds: 2 },
  rapier: { skill: 'fencing', move: 'doublestrike', least: 5, most: 8, range: 1, seconds: 2.25 },
  spear: { skill: 'fencing', move: 'stunningblow', least: 6, most: 12, range: 1, seconds: 2.75 },
  katana: { skill: 'swordsmanship', move: 'doublestrike', least: 5, most: 9, range: 1, seconds: 2.5 },
  sword: { skill: 'swordsmanship', move: 'rend', least: 5, most: 12, range: 1, seconds: 3 },
  waraxe: { skill: 'swordsmanship', move: 'rend', least: 7, most: 15, range: 1, seconds: 3.5, helped: { by: 'lumberjacking', most: 0.2 } },
  mace: { skill: 'macefighting', move: 'crushingblow', least: 5, most: 10, range: 1, seconds: 2.75, pierces: 0.5 },
  warhammer: { skill: 'macefighting', move: 'crushingblow', least: 8, most: 16, range: 1, seconds: 3.75, pierces: 0.5 },
  staff: { skill: 'macefighting', move: 'stunningblow', least: 5, most: 9, range: 1, seconds: 2.25, pierces: 0.5 },
  bow: { skill: 'archery', move: 'aimedshot', least: 5, most: 10, range: 10, seconds: 3 },
  crossbow: { skill: 'archery', move: 'aimedshot', least: 7, most: 13, range: 8, seconds: 4 },
};

/** The special move of what is held, if someone is good enough with it. */
export function knownMove(kind: ItemKind, skills: Sheet['skills']): Move | null {
  const { skill, move } = WEAPONS[kind] ?? FISTS;
  return skill && move && skills[skill] >= MOVE_SKILL ? move : null;
}

/** What a player should know about a weapon before choosing it, in lines, or null for anything else. */
export function weaponDetails(kind: ItemKind): string | null {
  const weapon = WEAPONS[kind];
  if (!weapon) return null;
  const { skill, least, most, range, seconds, pierces, helped, move } = weapon;
  return [
    `${SKILLS[skill!].name}, ${least} to ${most} damage`,
    `A ${range > 1 ? 'shot' : 'blow'} every ${seconds} seconds, or half that at 100 Dexterity`,
    range > 1 && `Shoots up to ${range} tiles far`,
    kindOf({ kind }).bothHands && 'Needs both hands',
    pierces && `Ignores ${pierces * 100}% of armour`,
    helped && `Up to ${helped.most * 100}% more damage from ${SKILLS[helped.by].name}`,
    move && `${MOVES[move].name}, from ${MOVE_SKILL / 10} ${SKILLS[skill!].name}: ${effectOf(move)}`,
  ].filter(Boolean).join('\n');
}

/** The share of the blows and shots that would hit which a shield stops completely, with no Parrying and with all of it. */
export const SHIELDS: Partial<Record<ItemKind, { least: number; most: number }>> = {
  buckler: { least: 0.1, most: 0.25 },
  woodenshield: { least: 0.1, most: 0.25 },
  shield: { least: 0.1, most: 0.28 },
  heater: { least: 0.1, most: 0.3 },
};

/** What an exceptional weapon adds to its damage, and exceptional armour to its own protection. */
export const EXCEPTIONAL = { damage: 0.15, protection: 0.1 };

/** Only exceptional things name their maker. */
export type Made = { kind: ItemKind; maker?: string | null; material?: Material; properties?: Properties };

/** What a weapon adds to its damage by being well made, of a good material or magic, and by another skill that helps with it. `foe` is what it may be made against. */
export function damageBonus({ kind, maker, material, properties }: Made, foe: 'undead' | 'animals' | null, skills?: Sheet['skills']): number {
  const better = propertiesOf(material);
  const helped = WEAPONS[kind]?.helped;
  return (maker ? EXCEPTIONAL.damage : 0) + (better.damage ?? 0) + (foe === 'undead' ? better.undead ?? 0 : 0)
    + added('damage', properties) + (foe ? added(foe, properties) : 0)
    + (helped && skills ? helped.most * skills[helped.by] / MAX_SKILL : 0);
}

/** The share of the damage that a worn thing keeps off. They add up. */
export function protectionOf({ kind, maker, material, properties }: Made): number {
  const piece = pieceOf(kind);
  return piece ? piece.protection * piece.share * (1 + (maker ? EXCEPTIONAL.protection : 0) + (propertiesOf(material).protection ?? 0) + added('protection', properties)) : 0;
}

/** The chance that a shield stops a blow that would hit, with Parrying in tenths of a point. An exceptional one only lasts longer. */
export function blockChance({ kind, material, properties }: Made, parrying: number): number {
  const shield = SHIELDS[kind];
  return shield ? (shield.least + (shield.most - shield.least) * parrying / MAX_SKILL) * (1 + (propertiesOf(material).protection ?? 0) + added('protection', properties)) : 0;
}

/** A share as players read it, to a tenth of a percent. */
export function percentOf(share: number): string {
  return `${Number((share * 100).toFixed(1))}%`;
}

/** What a player should know before choosing a weapon, a shield or a piece of armour, in lines, or null for anything else. */
export function gearDetails(made: Made): string | null {
  if (SHIELDS[made.kind]) {
    const [least, most] = [0, MAX_SKILL].map((parrying) => percentOf(blockChance(made, parrying)));
    return `Blocks ${least} of blows and arrows completely,\nor up to ${most} at 100 Parrying`;
  }
  const protection = protectionOf(made);
  if (!protection) {
    const weapon = weaponDetails(made.kind);
    return weapon && made.maker ? `${weapon}\nExceptional: does ${percentOf(EXCEPTIONAL.damage)} more damage` : weapon;
  }
  const piece = pieceOf(made.kind);
  return [
    `Keeps off ${percentOf(protection)} of the damage`,
    piece?.strength && `Needs ${piece.strength} Strength`,
    piece?.dexterity && `Slows blows like ${Number((piece.dexterity * piece.share).toFixed(1))} less Dexterity`,
  ].filter(Boolean).join('\n');
}

const LEAST_HIT_CHANCE = 0.05;
/** The most that strength adds to the damage, and the most that tactics adds. */
const MOST_ADDED = 0.5;
/** Something this much weaker, in tenths of a point, teaches nothing. */
const TOO_WEAK = 300;

/** From one swing or shot to the next. A good material or magic can make a weapon faster. */
export function swingMs({ seconds }: Pick<Weapon, 'seconds'>, dexterity: number, material?: Material, properties?: Properties): number {
  return seconds * (1 - (propertiesOf(material).speed ?? 0)) * (1 - added('speed', properties)) * 1_000 * (1 - Math.min(1, dexterity / 100) / 2);
}

/** The chance to hit, from the weapon skills of both sides in tenths of a point, and the weapon's own properties. */
export function hitChance(own: number, other: number, properties?: Properties): number {
  const chance = (own / 10 + 50) / (2 * (other / 10 + 50)) * (1 + added('accuracy', properties));
  return Math.min(1 - LEAST_HIT_CHANCE, Math.max(LEAST_HIT_CHANCE, chance));
}

/** What a blow that hits does. `bonus` is what the weapon itself adds. `roll` is random, from 0 up to 1. */
export function damageOf(
  { least, most, pierces = 0 }: Pick<Weapon, 'least' | 'most' | 'pierces'>,
  { strength, tactics, bonus = 0 }: { strength: number; tactics: number; bonus?: number },
  armour: number, roll: number,
): number {
  const base = least + Math.floor(roll * (most - least + 1));
  const added = MOST_ADDED * (Math.min(1, strength / 100) + tactics / 1_000);
  return Math.max(1, Math.round(base * (1 + added) * (1 + bonus) * (1 - armour * (1 - pierces))));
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
/** Whether a bandage that works also ends poison. */
export const CURE_TASK: Task = { from: 60, sure: 100 };
export const RESURRECT_TASK: Task = { from: 80, sure: 100 };

/** The health a bandage that works gives back, for a skill in tenths of a point. `roll` is random, from 0 up to 1. */
export function healed(skill: number, roll: number): number {
  const points = skill / 10;
  return 5 + Math.floor(points / 5) + Math.floor(roll * (6 + points / 4));
}

/** The share of all health with which a character returns to life. */
export const RETURN_HEALTH = { healer: 0.5, bandage: 0.1 };
