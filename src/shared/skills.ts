export const ATTRIBUTES = { strength: 'Strength', dexterity: 'Dexterity', intelligence: 'Intelligence' } as const;
export type Attribute = keyof typeof ATTRIBUTES;

/** Every skill, with the attribute that rises by using it. */
export const SKILLS = {
  swordsmanship: { name: 'Swordsmanship', raises: 'strength' },
  archery: { name: 'Archery', raises: 'dexterity' },
  tactics: { name: 'Tactics', raises: 'dexterity' },
  healing: { name: 'Healing', raises: 'dexterity' },
  mining: { name: 'Mining', raises: 'strength' },
  lumberjacking: { name: 'Lumberjacking', raises: 'strength' },
  blacksmithing: { name: 'Blacksmithing', raises: 'strength' },
} as const satisfies Record<string, { name: string; raises: Attribute }>;
export type Skill = keyof typeof SKILLS;

/** What a character is good at. Skills are in tenths of a point, so that sums stay exact; attributes in points. */
export interface Sheet {
  skills: Record<Skill, number>;
  attributes: Record<Attribute, number>;
}

/** In tenths, like the skills. */
export const MAX_SKILL = 1_000;
export const SKILL_CAP = 7_000;
export const MAX_ATTRIBUTE = 100;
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

/** The chance to succeed with a skill given in tenths. */
export function successChance(skill: number, { from, sure }: Task): number {
  const points = skill / 10;
  if (points < from) return 0;
  return points >= sure ? 1 : LEAST_CHANCE + (1 - LEAST_CHANCE) * (points - from) / (sure - from);
}

/**
 * Uses a skill once. Decides whether that succeeds, and raises the skill and its attribute in the
 * sheet when something was learned. Tasks that cannot succeed or cannot fail teach nothing.
 */
export function attempt(
  { skills, attributes }: Sheet, skill: Skill, task: Task, random: () => number,
): { success: boolean; risen: (Skill | Attribute)[] } {
  const chance = successChance(skills[skill], task);
  const success = random() < chance;
  return { success, risen: chance === 0 || chance === 1 ? [] : learn({ skills, attributes }, skill, random) };
}

/** What using a skill once raises in the sheet, whatever came of it. */
export function learn({ skills, attributes }: Sheet, skill: Skill, random: () => number): (Skill | Attribute)[] {
  const risen: (Skill | Attribute)[] = [];
  const skillGain = Math.max(LEAST_SKILL_GAIN, SKILL_GAIN * (1 - skills[skill] / MAX_SKILL));
  if (skills[skill] < MAX_SKILL && total(skills) < SKILL_CAP && random() < skillGain) {
    skills[skill]++;
    risen.push(skill);
  }
  const attribute = SKILLS[skill].raises;
  const attributeGain = ATTRIBUTE_GAIN * (1 - attributes[attribute] / MAX_ATTRIBUTE);
  if (total(attributes) < ATTRIBUTE_CAP && random() < attributeGain) {
    attributes[attribute]++;
    risen.push(attribute);
  }
  return risen;
}

export function maxHealth({ strength }: Sheet['attributes']): number {
  return 50 + Math.floor(strength / 2);
}

export function maxStamina({ dexterity }: Sheet['attributes']): number {
  return dexterity;
}

function total(values: Record<string, number>): number {
  return Object.values(values).reduce((sum, value) => sum + value, 0);
}
