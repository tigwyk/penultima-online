import { kindOf, type ItemKind } from './items.ts';
import type { Looks } from './looks.ts';
import { HERBS } from './spells.ts';
import { ATTRIBUTES, LEAST_ATTRIBUTE, SKILLS, type Sheet, type Skill } from './skills.ts';

/** What a new character is good at, in points. All other skills start at 0. */
export interface Start {
  skills: Partial<Record<Skill, number>>;
  attributes: Sheet['attributes'];
}

/** Ready-made starts. Like one that a player puts together, they have no effect later. */
export const TEMPLATES = {
  warrior: {
    name: 'Warrior',
    skills: { swordsmanship: 50, tactics: 40, healing: 30 },
    attributes: { strength: 45, dexterity: 25, intelligence: 10 },
  },
  archer: {
    name: 'Archer',
    skills: { archery: 50, tactics: 40, healing: 30 },
    attributes: { strength: 30, dexterity: 40, intelligence: 10 },
  },
  mage: {
    name: 'Mage',
    skills: { magery: 50, meditation: 40, healing: 30 },
    attributes: { strength: 25, dexterity: 10, intelligence: 45 },
  },
  smith: {
    name: 'Smith',
    skills: { mining: 50, lumberjacking: 20, blacksmithing: 50 },
    attributes: { strength: 50, dexterity: 20, intelligence: 10 },
  },
} as const satisfies Record<string, Start & { name: string }>;
export type Template = keyof typeof TEMPLATES;

/** What a player may put together. The attributes must use up their points; skills need not. */
export const START_SKILLS = { count: 3, least: 1, most: 50, total: 120 } as const;
export const START_ATTRIBUTES = { least: LEAST_ATTRIBUTE, most: 60, total: 80 } as const;

/** Suggestions for a newcomer, in the order in which they make sense. Only name what already works. */
export const FIRST_STEPS = {
  greet: { what: 'Greet someone', how: 'Press Enter, type and press Enter again.' },
  holdSword: { what: 'Hold your sword and shield', how: 'Double-click each in your backpack.' },
  holdDagger: { what: 'Hold your dagger and shield', how: 'Double-click each in your backpack.' },
  holdMace: { what: 'Hold your mace and shield', how: 'Double-click each in your backpack.' },
  holdBow: { what: 'Hold your bow', how: 'Double-click it in your backpack. It needs both hands.' },
  fight: { what: 'Fight a skeleton', how: 'They are 50 steps down and left of the square. Double-click one. Leave the knights alone for now.' },
  shoot: { what: 'Shoot a skeleton', how: 'They are 50 steps down and left of the square. Double-click one, then stand still. Leave the knights alone for now.' },
  castHeal: { what: 'Heal yourself with a spell', how: 'When you are hurt, press 1. Or double-click your spellbook, choose Heal and click yourself.' },
  castAt: { what: 'Cast a spell at a skeleton', how: 'They are 50 steps down and left of the square. Press 4 for a Fireball at the nearest, then stand still until it flies. Leave the knights alone for now.' },
  loot: { what: 'Loot its corpse', how: 'Double-click the corpse.' },
  herb: { what: 'Pick a herb', how: 'Garlic grows 30 steps up from the square, just outside the town. Double-click a plant when you stand next to it.' },
  mine: { what: 'Mine some ore', how: 'The rocks are straight up from the square. Double-click your pickaxe, then a rock.' },
  chop: { what: 'Chop some wood', how: 'Double-click your axe, then a tree.' },
  fish: { what: 'Catch a fish', how: 'The nearest water is 20 steps left of the square. Look for ripples, double-click your fishing rod, then the ripples. Press F when the float goes under.' },
  smelt: { what: 'Smelt the ore', how: 'The smithy is up and left of the square. Double-click the ore, then the forge.' },
  smith: { what: 'Make or repair a dagger', how: 'Double-click the anvil in the smithy.' },
  tinker: { what: 'Make or repair a tool', how: 'The workshop is across the road from the smithy. Double-click the workbench.' },
  carve: { what: 'Make or repair something of wood', how: 'The workshop is across the road from the smithy. Double-click the workbench.' },
  sew: { what: 'Sew or repair something, such as a leather cap', how: 'Double-click your sewing kit. Hides come from cows, deer, boars and wolves.' },
  weave: { what: 'Weave cloth for bandages', how: 'Sheep graze 20 steps down and left of the square and leave wool. Double-click the loom in the workshop, across the road from the smithy.' },
  brew: { what: 'Brew a potion of cure', how: 'The workshop is across the road from the smithy. Double-click the alchemist\'s table, the one with the bottles.' },
  pick: { what: 'Pick a practice lock', how: 'Double-click your lockpicks, then the practice lock in your backpack.' },
  draw: { what: 'Draw a map of the town', how: 'Double-click your pen. Then double-click the map to look at it.' },
  hide: { what: 'Hide from everyone', how: 'Press Z. If it fails, try again after 10 seconds.' },
  track: { what: 'Find an animal', how: 'Press U and choose one. An arrow then shows the way.' },
  bandage: { what: 'Bandage your wounds', how: 'Press H when you are hurt. The shopkeeper sells more bandages.' },
  shop: { what: 'Visit the shop', how: 'It is to the right of the square. Click the shopkeeper, who also teaches every skill up to 30.' },
  bank: { what: 'Visit the bank', how: 'It is up and right of the square. Click the banker. What you put in your bank box stays yours when you die.' },
} as const satisfies Record<string, { what: string; how: string }>;
export type FirstStep = keyof typeof FIRST_STEPS;

/** What a new character with a skill gets for it, and what it should try first. */
const BY_SKILL: Record<Skill, { gear: readonly (readonly [ItemKind, number])[]; steps: readonly FirstStep[] }> = {
  swordsmanship: {
    gear: [['sword', 1], ['shield', 1]],
    steps: ['holdSword', 'fight', 'loot'],
  },
  fencing: {
    gear: [['dagger', 1], ['shield', 1]],
    steps: ['holdDagger', 'fight', 'loot'],
  },
  macefighting: {
    gear: [['mace', 1], ['shield', 1]],
    steps: ['holdMace', 'fight', 'loot'],
  },
  archery: {
    gear: [['bow', 1], ['arrow', 50]],
    steps: ['holdBow', 'shoot', 'loot'],
  },
  parrying: { gear: [['shield', 1]], steps: [] },
  tactics: { gear: [], steps: [] },
  healing: { gear: [['bandage', 50]], steps: [] },
  magery: {
    gear: [['spellbook', 1], ...HERBS.map((herb) => [herb, 20] as const)],
    steps: ['castHeal', 'castAt', 'loot', 'herb'],
  },
  meditation: { gear: [], steps: [] },
  mining: { gear: [['pickaxe', 1]], steps: ['mine'] },
  lumberjacking: { gear: [['axe', 1]], steps: ['chop'] },
  fishing: { gear: [['fishingrod', 1]], steps: ['fish'] },
  blacksmithing: {
    gear: [['hammer', 1], ['ingot', 8]],
    steps: ['smelt', 'smith'],
  },
  tinkering: {
    gear: [['tinkertools', 1], ['ingot', 8]],
    steps: ['tinker'],
  },
  carpentry: {
    // The feathers are for arrows, for those who begin with too little skill for anything else.
    gear: [['saw', 1], ['log', 12], ['feather', 6]],
    steps: ['carve'],
  },
  tailoring: {
    // The cloth is for those who begin with too little skill to work hides.
    gear: [['sewingkit', 1], ['hide', 12], ['cloth', 3]],
    steps: ['sew', 'weave'],
  },
  alchemy: {
    gear: [['mortar', 1], ['bottle', 10], ['garlic', 20], ['ginseng', 20]],
    steps: ['brew'],
  },
  lockpicking: { gear: [['lockpick', 20], ['practicelock', 1]], steps: ['pick'] },
  cartography: { gear: [['pen', 1], ['paper', 20]], steps: ['draw'] },
  hiding: { gear: [], steps: ['hide'] },
  tracking: { gear: [], steps: ['track'] },
};

const STEPS_FOR_ALL: readonly FirstStep[] = ['greet', 'bandage', 'shop', 'bank'];

/** What a new character with these skills has. Two of them do not give it two shields. */
export function gearOf(skills: Start['skills']): (readonly [ItemKind, number])[] {
  const gear = (Object.keys(skills) as Skill[]).flatMap((skill) => BY_SKILL[skill].gear);
  return [['gold', 100], ...gear.filter(([kind], i) => kindOf({ kind }).stacks || gear.findIndex(([other]) => other === kind) === i)];
}

/** What to suggest to a character: something for each of its best skills, and what suits everyone. */
export function firstStepsFor(skills: Sheet['skills']): FirstStep[] {
  const best = (Object.keys(SKILLS) as Skill[]).filter((skill) => skills[skill] > 0)
    .sort((a, b) => skills[b] - skills[a]).slice(0, START_SKILLS.count);
  const chosen = [...STEPS_FOR_ALL, ...best.flatMap((skill) => BY_SKILL[skill].steps)];
  return (Object.keys(FIRST_STEPS) as FirstStep[]).filter((step) => chosen.includes(step));
}

/** How a new character starts. */
export type StartChoice = { template: Template } | { template: 'custom' } & Start;

/** What a player decides about a character, besides its name. One that has started before only needs looks. */
export type Choice = { looks: Looks } & (StartChoice | { template?: undefined });

export function startOf(choice: StartChoice): Start {
  return choice.template === 'custom' ? choice : TEMPLATES[choice.template];
}

/** Whether a player may start like this. Neither the names nor the numbers can be trusted. */
export function isAllowedStart(start: { skills: object; attributes: object }): start is Start {
  const { count, least, most, total } = START_SKILLS;
  const skills = Object.values(start.skills);
  const attributes = Object.values(start.attributes);
  const within = (values: unknown[], from: number, to: number) => values.every((value) => Number.isInteger(value) && Number(value) >= from && Number(value) <= to);
  return Object.keys(start.skills).every((skill) => Object.hasOwn(SKILLS, skill)) && skills.length >= 1 && skills.length <= count
    && within(skills, least, most) && sum(skills) <= total
    && attributes.length === Object.keys(ATTRIBUTES).length && Object.keys(start.attributes).every((attribute) => Object.hasOwn(ATTRIBUTES, attribute))
    && within(attributes, START_ATTRIBUTES.least, START_ATTRIBUTES.most) && sum(attributes) === START_ATTRIBUTES.total;
}

/**
 * Makes room for the value that was just changed, by taking from the largest of the others. With
 * `exact`, points that became free go to the smallest. What the others cannot balance, the changed one must.
 */
export function rebalance(
  values: number[], changed: number, { least, most, total, exact }: { least: number; most: number; total: number; exact: boolean },
): number[] {
  const result = [...values];
  const others = result.map((_, i) => i).filter((i) => i !== changed);
  while (sum(result) > total) {
    const [from] = others.filter((i) => result[i]! > least).sort((a, b) => result[b]! - result[a]!);
    result[from ?? changed]!--;
  }
  while (exact && sum(result) < total) {
    const [to] = others.filter((i) => result[i]! < most).sort((a, b) => result[a]! - result[b]!);
    result[to ?? changed]!++;
  }
  return result;
}

export function sum(values: readonly number[]): number {
  return values.reduce((all, value) => all + value, 0);
}

