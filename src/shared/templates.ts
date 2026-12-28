import type { ItemKind } from './items.ts';
import type { Sheet, Skill } from './skills.ts';

interface StartingTemplate {
  name: string;
  /** In points. All other skills start at 0. */
  skills: Partial<Record<Skill, number>>;
  attributes: Sheet['attributes'];
  gear: readonly (readonly [ItemKind, number])[];
  /** Suggestions for a newcomer. Only name what already works. */
  tasks: readonly string[];
}

/** What a new character can start as. It has no effect later. */
export const TEMPLATES = {
  warrior: {
    name: 'Warrior',
    skills: { swordsmanship: 50, tactics: 40, healing: 30 },
    attributes: { strength: 45, dexterity: 25, intelligence: 10 },
    gear: [['gold', 100], ['sword', 1], ['shield', 1], ['bandage', 50]],
    tasks: [
      'Hold your sword and shield: double-click each.',
      'Fight a skeleton, 50 steps down and left of the square: double-click it. Leave the knights alone for now.',
      'Loot the corpse: double-click it.',
    ],
  },
  archer: {
    name: 'Archer',
    skills: { archery: 50, tactics: 40, healing: 30 },
    attributes: { strength: 30, dexterity: 40, intelligence: 10 },
    gear: [['gold', 100], ['bow', 1], ['arrow', 50], ['bandage', 50]],
    tasks: [
      'Hold your bow: double-click it. It needs both hands.',
      'Shoot a skeleton, 50 steps down and left of the square: double-click it, then stand still. Leave the knights alone for now.',
      'Loot the corpse: double-click it.',
    ],
  },
  smith: {
    name: 'Smith',
    skills: { blacksmithing: 50, mining: 50, lumberjacking: 30 },
    attributes: { strength: 50, dexterity: 20, intelligence: 10 },
    gear: [['gold', 100], ['pickaxe', 1], ['axe', 1], ['ingot', 8]],
    tasks: [
      'Mine, straight up from the square: double-click the pickaxe, then a rock.',
      'Chop a tree with your axe.',
      'Smelt in the smithy, up and left: double-click the ore, then the forge.',
      'Make or repair a pickaxe: double-click the anvil.',
    ],
  },
} as const satisfies Record<string, StartingTemplate>;
export type Template = keyof typeof TEMPLATES;

/** Suggested to everyone, after the tasks of their template. */
export const COMMON_TASKS = [
  'Bandage your wounds: press H. The shopkeeper sells more bandages.',
  'If you die, click the healer, right of the square. Then fetch your belongings from your corpse.',
  'Greet someone: press Enter and type.',
  'Shop to the right of the square: click the shopkeeper.',
  'Log off inside the inn: only there do you vanish at once.',
];

export function templateOf(template: Template): StartingTemplate {
  return TEMPLATES[template];
}

/** What a player decides about a new character, besides its name. */
export interface Choice {
  /** Hue in degrees. */
  tint: number;
  template: Template;
}
