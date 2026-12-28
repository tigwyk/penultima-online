export const ATTRIBUTES = { strength: 'Strength', dexterity: 'Dexterity', intelligence: 'Intelligence' } as const;
export type Attribute = keyof typeof ATTRIBUTES;

/** Every skill, with the attribute that rises by using it. */
export const SKILLS = {
  swordsmanship: { name: 'Swordsmanship', raises: 'strength' },
  fencing: { name: 'Fencing', raises: 'dexterity' },
  macefighting: { name: 'Mace Fighting', raises: 'strength' },
  archery: { name: 'Archery', raises: 'dexterity' },
  parrying: { name: 'Parrying', raises: 'dexterity' },
  tactics: { name: 'Tactics', raises: 'dexterity' },
  healing: { name: 'Healing', raises: 'dexterity' },
  mining: { name: 'Mining', raises: 'strength' },
  lumberjacking: { name: 'Lumberjacking', raises: 'strength' },
  blacksmithing: { name: 'Blacksmithing', raises: 'strength' },
  tinkering: { name: 'Tinkering', raises: 'dexterity' },
  carpentry: { name: 'Carpentry', raises: 'strength' },
  tailoring: { name: 'Tailoring', raises: 'dexterity' },
} as const satisfies Record<string, { name: string; raises: Attribute }>;
export type Skill = keyof typeof SKILLS;

/** What a player lets a skill or attribute do. */
export const LOCKS = ['rise', 'fall', 'stay'] as const;
export type Lock = (typeof LOCKS)[number];

/** What a character is good at. Skills are in tenths of a point, so that sums stay exact; attributes in points. */
export interface Sheet {
  skills: Record<Skill, number>;
  attributes: Record<Attribute, number>;
  locks: Record<Skill | Attribute, Lock>;
}

/** In tenths, like the skills. */
export const MAX_SKILL = 1_000;
export const SKILL_CAP = 7_000;
export const MAX_ATTRIBUTE = 100;
/** What a new character has at least, and below which nothing falls. */
export const LEAST_ATTRIBUTE = 10;
export const ATTRIBUTE_CAP = 225;

/** Something to try, in points of skill: where it becomes possible, and where it cannot fail any more. */
export interface Task {
  from: number;
  sure: number;
}

/** The chance at the skill where a task becomes possible. */
const LEAST_CHANCE = 0.2;
/** The chance that an attempt raises a skill of 0. It falls evenly as the skill climbs. */
const SKILL_GAIN = 0.5;
/** Keeps the last few points within reach. */
const LEAST_SKILL_GAIN = 0.01;
/** The same for an attribute, which rises by a whole point. */
const ATTRIBUTE_GAIN = 0.05;

export function noSkills(): Sheet['skills'] {
  return Object.fromEntries(Object.keys(SKILLS).map((skill) => [skill, 0])) as Sheet['skills'];
}

/** Everything rises until its player says otherwise. */
export function noLocks(): Sheet['locks'] {
  return Object.fromEntries(Object.keys({ ...SKILLS, ...ATTRIBUTES }).map((what) => [what, 'rise'])) as Sheet['locks'];
}

/** The chance to succeed with a skill given in tenths. */
export function successChance(skill: number, { from, sure }: Task): number {
  const points = skill / 10;
  if (points < from) return 0;
  return points >= sure ? 1 : LEAST_CHANCE + (1 - LEAST_CHANCE) * (points - from) / (sure - from);
}

/**
 * Uses a skill once. Decides whether that succeeds, and changes the sheet when something was learned.
 * Tasks that cannot succeed or cannot fail teach nothing.
 */
export function attempt(
  sheet: Sheet, skill: Skill, task: Task, random: () => number,
): { success: boolean; learned: (Skill | Attribute)[] } {
  const chance = successChance(sheet.skills[skill], task);
  const success = random() < chance;
  return { success, learned: chance === 0 || chance === 1 ? [] : learn(sheet, skill, random) };
}

/** Lets a skill and its attribute rise by using the skill once, whatever came of it. Returns all that changed. */
export function learn({ skills, attributes, locks }: Sheet, skill: Skill, random: () => number): (Skill | Attribute)[] {
  const skillGain = Math.max(LEAST_SKILL_GAIN, SKILL_GAIN * (1 - skills[skill] / MAX_SKILL));
  const attribute = SKILLS[skill].raises;
  const attributeGain = ATTRIBUTE_GAIN * (1 - attributes[attribute] / MAX_ATTRIBUTE);
  return [
    ...raise(skills, locks, skill, { least: 0, most: MAX_SKILL, cap: SKILL_CAP }, () => random() < skillGain),
    ...raise(attributes, locks, attribute, { least: LEAST_ATTRIBUTE, most: MAX_ATTRIBUTE, cap: ATTRIBUTE_CAP }, () => random() < attributeGain),
  ];
}

/**
 * Raises one value by 1 if that is possible and `lucky`. At the cap it is taken from the highest one
 * that is set to fall and can. Returns what changed.
 */
export function raise<K extends string>(
  values: Record<K, number>, locks: Record<K, Lock>, what: K,
  { least, most, cap }: { least: number; most: number; cap: number }, lucky: () => boolean,
): K[] {
  if (locks[what] !== 'rise' || values[what] >= most) return [];
  let falling: K | undefined;
  if (total(values) >= cap) {
    [falling] = (Object.keys(values) as K[]).filter((one) => locks[one] === 'fall' && values[one] > least)
      .sort((a, b) => values[b] - values[a]);
    if (falling === undefined) return [];
  }
  if (!lucky()) return [];
  values[what]++;
  if (falling === undefined) return [what];
  values[falling]--;
  return [what, falling];
}

export function maxHealth({ strength }: Sheet['attributes']): number {
  return 50 + Math.floor(strength / 2);
}

export function maxStamina({ dexterity }: Sheet['attributes']): number {
  return dexterity;
}

export function total(values: Record<string, number>): number {
  return Object.values(values).reduce((sum, value) => sum + value, 0);
}
