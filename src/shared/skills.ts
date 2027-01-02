export const ATTRIBUTES = { strength: 'Strength', dexterity: 'Dexterity', intelligence: 'Intelligence' } as const;
export type Attribute = keyof typeof ATTRIBUTES;

/** Every skill, with what its title calls someone and the attribute that rises by using it. */
export const SKILLS = {
  swordsmanship: { name: 'Swordsmanship', title: 'Swordfighter', raises: 'strength' },
  fencing: { name: 'Fencing', title: 'Fencer', raises: 'dexterity' },
  macefighting: { name: 'Mace Fighting', title: 'Mace Fighter', raises: 'strength' },
  archery: { name: 'Archery', title: 'Archer', raises: 'dexterity' },
  parrying: { name: 'Parrying', title: 'Shieldbearer', raises: 'dexterity' },
  tactics: { name: 'Tactics', title: 'Tactician', raises: 'dexterity' },
  healing: { name: 'Healing', title: 'Healer', raises: 'dexterity' },
  magery: { name: 'Magery', title: 'Mage', raises: 'intelligence' },
  meditation: { name: 'Meditation', title: 'Mystic', raises: 'intelligence' },
  mining: { name: 'Mining', title: 'Miner', raises: 'strength' },
  lumberjacking: { name: 'Lumberjacking', title: 'Lumberjack', raises: 'strength' },
  fishing: { name: 'Fishing', title: 'Fisher', raises: 'dexterity' },
  blacksmithing: { name: 'Blacksmithing', title: 'Smith', raises: 'strength' },
  tinkering: { name: 'Tinkering', title: 'Tinker', raises: 'dexterity' },
  carpentry: { name: 'Carpentry', title: 'Carpenter', raises: 'strength' },
  tailoring: { name: 'Tailoring', title: 'Tailor', raises: 'dexterity' },
  alchemy: { name: 'Alchemy', title: 'Alchemist', raises: 'intelligence' },
  lockpicking: { name: 'Lockpicking', title: 'Locksmith', raises: 'dexterity' },
  cartography: { name: 'Cartography', title: 'Cartographer', raises: 'intelligence' },
  hiding: { name: 'Hiding', title: 'Rogue', raises: 'dexterity' },
  tracking: { name: 'Tracking', title: 'Tracker', raises: 'intelligence' },
} as const satisfies Record<string, { name: string; title: string; raises: Attribute }>;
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

/** How far the shopkeeper teaches a skill, in tenths. A lesson costs 1 gold for each. */
export const LESSON_MOST = 300;
/** From how many points a skill gives which title, the highest first. */
const RANKS = [[100, 'Grandmaster'], [90, 'Master'], [80, 'Adept'], [70, 'Expert'], [60, 'Journeyman'], [50, 'Apprentice']] as const;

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

/**
 * What the skills are after a lesson that raises one to so many tenths, as if it had risen by use. Or why there is none:
 * the shopkeeper has nothing to teach there, it is not set to rise, or nothing gives way at the cap.
 */
export function lesson({ skills, locks }: Pick<Sheet, 'skills' | 'locks'>, skill: Skill, to: number): Sheet['skills'] | 'untaught' | 'unwilling' | 'capped' {
  if (to > LESSON_MOST || to <= skills[skill]) return 'untaught';
  if (locks[skill] !== 'rise') return 'unwilling';
  const after = { ...skills };
  while (after[skill] < to) {
    if (raise(after, locks, skill, { least: 0, most: MAX_SKILL, cap: SKILL_CAP }, () => true).length === 0) return 'capped';
  }
  return after;
}

/** What the highest skill makes someone, such as "Master Tailor", if it is high enough. At a tie, the one listed first counts. */
export function titleOf(skills: Sheet['skills']): string | null {
  const [best] = (Object.keys(SKILLS) as Skill[]).sort((a, b) => skills[b] - skills[a]);
  const rank = RANKS.find(([from]) => skills[best!] >= from * 10);
  return rank ? `${rank[1]} ${SKILLS[best!].title}` : null;
}

export function maxHealth({ strength }: Sheet['attributes']): number {
  return 50 + Math.floor(strength / 2);
}

export function maxStamina({ dexterity }: Sheet['attributes']): number {
  return dexterity;
}

export function maxMana({ intelligence }: Sheet['attributes']): number {
  return intelligence;
}

export function total(values: Record<string, number>): number {
  return Object.values(values).reduce((sum, value) => sum + value, 0);
}
