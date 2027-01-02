import { WALK_MS } from './world.ts';

interface Breath { least: number; most: number; range: number; everyMs: number; drawMs: number }

interface KindOfMonster {
  /** As it reads in a sentence. */
  name: string;
  health: number;
  /** In tenths of a point, like the skills of a character: how well it hits and how hard it is to hit. */
  skill: number;
  tactics: number;
  strength: number;
  dexterity: number;
  /** Damage of one blow, before its strength and tactics are added. */
  least: number;
  most: number;
  /** The share of the damage that never reaches it. */
  armour: number;
  /** Silver is made against these. */
  undead: boolean;
  /** What it is when neither undead nor an animal. No weapon is made against these. */
  kin?: 'human' | 'demon';
  /** Whether it attacks whom it sees, only whom it was struck by, or nobody, running away instead. */
  nature: 'hunts' | 'defends' | 'flees';
  /** Others of its pack close by join in when it goes after someone. */
  pack?: 'wolves' | 'bandits' | 'imps';
  /** The chance that a blow of it that hurts also poisons. */
  poisons?: number;
  /** Poison does nothing to it. */
  immune?: boolean;
  /** No blow stuns it. */
  steadfast?: boolean;
  /** How many tiles away it strikes, with fire. Without it, only from the next one. */
  range?: number;
  /** It breathes fire at one person this often, whom everyone can see it draw breath at for `drawMs` first. */
  breath?: Breath;
  /** From its death until another takes its place, when that is longer than for the others. */
  refillMs?: number;
  /** For one step while it hunts or flees. */
  strideMs: number;
}

const HARMLESS = { tactics: 0, strength: 0, least: 0, most: 0, armour: 0, undead: false, nature: 'flees' } as const;

/** Everything that lives in spawn areas: the monsters, then the animals, which are fought in the same way. */
export const MONSTERS = {
  skeleton: {
    name: 'a skeleton', health: 50, skill: 400, tactics: 200, strength: 30, dexterity: 30, least: 3, most: 8, armour: 0, undead: true,
    nature: 'hunts', strideMs: WALK_MS,
  },
  alchemist: {
    name: 'a skeleton alchemist', health: 70, skill: 500, tactics: 300, strength: 35, dexterity: 30, least: 3, most: 8, armour: 0, undead: true,
    nature: 'hunts', poisons: 0.3, immune: true, strideMs: WALK_MS,
  },
  knight: {
    name: 'a skeleton knight', health: 120, skill: 750, tactics: 600, strength: 80, dexterity: 40, least: 6, most: 13, armour: 0.25, undead: true,
    nature: 'hunts', strideMs: WALK_MS,
  },
  lich: {
    name: 'the lich', health: 300, skill: 1_000, tactics: 0, strength: 0, dexterity: 0, least: 34, most: 42, armour: 0.25, undead: true,
    nature: 'hunts', immune: true, steadfast: true, range: 8, refillMs: 30 * 60_000, strideMs: WALK_MS,
  },
  king: {
    name: 'the Withered King', health: 1_500, skill: 1_000, tactics: 0, strength: 0, dexterity: 50, least: 10, most: 18, armour: 0.25, undead: true,
    nature: 'hunts', immune: true, steadfast: true, strideMs: 300,
  },
  bandit: {
    name: 'a bandit', health: 45, skill: 450, tactics: 300, strength: 40, dexterity: 30, least: 4, most: 10, armour: 0, undead: false, kin: 'human',
    nature: 'hunts', pack: 'bandits', strideMs: 300,
  },
  cutthroat: {
    name: 'a cutthroat', health: 35, skill: 550, tactics: 400, strength: 30, dexterity: 70, least: 4, most: 9, armour: 0, undead: false, kin: 'human',
    nature: 'hunts', pack: 'bandits', strideMs: 300,
  },
  chief: {
    name: 'the bandit chief', health: 120, skill: 750, tactics: 600, strength: 85, dexterity: 30, least: 7, most: 14, armour: 0.2, undead: false, kin: 'human',
    nature: 'hunts', pack: 'bandits', refillMs: 15 * 60_000, strideMs: 300,
  },
  imp: {
    name: 'an imp', health: 30, skill: 500, tactics: 300, strength: 30, dexterity: 70, least: 3, most: 7, armour: 0, undead: false, kin: 'demon',
    nature: 'hunts', pack: 'imps', strideMs: 300,
  },
  demonspawn: {
    name: 'a demon spawn', health: 80, skill: 700, tactics: 500, strength: 70, dexterity: 45, least: 6, most: 12, armour: 0.05, undead: false, kin: 'demon',
    nature: 'hunts', strideMs: 300,
  },
  winged: {
    name: 'a winged demon', health: 120, skill: 750, tactics: 600, strength: 85, dexterity: 50, least: 9, most: 15, armour: 0, undead: false, kin: 'demon',
    nature: 'hunts', strideMs: 300,
  },
  demonlord: {
    name: 'the demon lord', health: 220, skill: 900, tactics: 700, strength: 90, dexterity: 40, least: 10, most: 18, armour: 0.3, undead: false, kin: 'demon',
    nature: 'hunts', steadfast: true, refillMs: 30 * 60_000, strideMs: 300,
  },
  chicken: { name: 'a chicken', health: 5, skill: 0, dexterity: 30, strideMs: 300, ...HARMLESS },
  sheep: { name: 'a sheep', health: 20, skill: 0, dexterity: 20, strideMs: 300, ...HARMLESS },
  cow: { name: 'a cow', health: 40, skill: 0, dexterity: 20, strideMs: 300, ...HARMLESS },
  deer: { name: 'a deer', health: 25, skill: 200, dexterity: 60, strideMs: 200, ...HARMLESS },
  boar: {
    name: 'a boar', health: 40, skill: 300, tactics: 200, strength: 30, dexterity: 30, least: 2, most: 6, armour: 0, undead: false,
    nature: 'defends', strideMs: 300,
  },
  dog: {
    name: 'a shepherd dog', health: 35, skill: 300, tactics: 300, strength: 30, dexterity: 50, least: 2, most: 5, armour: 0, undead: false,
    nature: 'defends', strideMs: 300,
  },
  wolf: {
    name: 'a wolf', health: 35, skill: 400, tactics: 400, strength: 50, dexterity: 60, least: 2, most: 6, armour: 0, undead: false,
    nature: 'hunts', pack: 'wolves', strideMs: 300,
  },
  bear: {
    name: 'a bear', health: 110, skill: 600, tactics: 500, strength: 90, dexterity: 35, least: 6, most: 12, armour: 0, undead: false,
    nature: 'hunts', strideMs: 500,
  },
  drake: {
    name: 'the drake', health: 250, skill: 850, tactics: 700, strength: 90, dexterity: 40, least: 11, most: 17, armour: 0.25, undead: false,
    nature: 'hunts', steadfast: true, breath: { least: 24, most: 32, range: 8, everyMs: 10_000, drawMs: 1_000 }, refillMs: 30 * 60_000, strideMs: 500,
  },
} as const satisfies Record<string, KindOfMonster>;
export type MonsterKind = keyof typeof MONSTERS;

/** Those that are now and then golden, in the Lawless Lands. */
export const GILDED = ['skeleton', 'knight', 'wolf', 'bear'] as const satisfies MonsterKind[];
/** How often one that lives there is. */
export const GOLDEN_CHANCE = 0.05;
/** How much more of everything they are than their kind, but never faster. */
const GOLDEN = { health: 3, damage: 1.5, skill: 1.25 };
/** From how many tiles away they notice someone, and how long it takes them to get back a point of health. */
export const GOLDEN_NOTICE = 8;
export const GOLDEN_HEAL_MS = 1_000;

/** What a monster is like, also when it is a golden one. */
export function kindOfMonster(kind: MonsterKind, golden = false): KindOfMonster {
  const usual: KindOfMonster = MONSTERS[kind];
  if (!golden) return usual;
  return {
    ...usual, name: usual.name.replace(/^a /, 'a golden '), health: usual.health * GOLDEN.health, skill: Math.min(1_000, usual.skill * GOLDEN.skill),
    least: Math.round(usual.least * GOLDEN.damage), most: Math.round(usual.most * GOLDEN.damage),
  };
}

/** What a weapon can be made against that this is one of. */
export function slainAs(kind: MonsterKind): 'undead' | 'animals' | null {
  const { undead, kin }: KindOfMonster = MONSTERS[kind];
  return undead ? 'undead' : kin ? null : 'animals';
}

export function isMonsterKind(kind: string): kind is MonsterKind {
  return Object.hasOwn(MONSTERS, kind);
}

/** How long one step takes it. Only what is faster than a walking character runs. */
export function strideOf(kind: MonsterKind, run: boolean): number {
  const { strideMs } = MONSTERS[kind];
  return run ? strideMs : Math.max(WALK_MS, strideMs);
}
