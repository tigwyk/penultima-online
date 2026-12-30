import { SUITS } from './armour.ts';
import { damageOf } from './combat.ts';
import { ITEM_KINDS, kindOf, type ItemKind } from './items.ts';
import { POISON } from './potions.ts';
import type { Task } from './skills.ts';
import type { Rect } from './world-map.ts';

/** What spells and potions use up. They grow wild. */
export const HERBS = ['garlic', 'ginseng', 'nightshade', 'mandrake'] as const satisfies ItemKind[];
export type Herb = (typeof HERBS)[number];

/** Where herbs of one kind grow, never more plants than its limit. */
export interface HerbArea extends Rect {
  herb: Herb;
  limit: number;
}
/** What one plant gives. */
export const PLANT = { least: 2, most: 4 };
/** From when one is picked until another grows in the same area. */
export const REGROW_MS = 4 * 60_000;

interface KindOfSpell {
  name: string;
  mana: number;
  /** One of each. */
  herbs: readonly Herb[];
  /** How long it takes. */
  ms: number;
  task: Task;
  /** For people. `each` is added for each 10 points of Magery. */
  heals?: { least: number; most: number; each: number };
  /** For monsters, before Intelligence and Magery are added. */
  harms?: {
    least: number;
    most: number;
    /** Never misses. */
    sure?: boolean;
    /** The share that is left at the end of its range, for one that is weaker from afar. */
    fades?: number;
  };
  /** Ends the poison of someone. */
  cures?: boolean;
  /** Poisons a monster. */
  poisons?: boolean;
}

/** Everything in a spellbook. The keys from 1 on follow this order, so new ones come last. */
export const SPELLS = {
  heal: { name: 'Heal', mana: 4, herbs: ['garlic'], ms: 1_250, task: { from: 0, sure: 40 }, heals: { least: 4, most: 8, each: 1 } },
  firedart: { name: 'Fire Dart', mana: 4, herbs: ['nightshade'], ms: 1_250, task: { from: 0, sure: 40 }, harms: { least: 3, most: 6 } },
  chill: { name: 'Chill', mana: 6, herbs: ['ginseng', 'nightshade'], ms: 1_500, task: { from: 10, sure: 60 }, harms: { least: 9, most: 15, fades: 1 / 3 } },
  fireball: { name: 'Fireball', mana: 9, herbs: ['nightshade', 'mandrake'], ms: 1_750, task: { from: 20, sure: 70 }, harms: { least: 9, most: 15 } },
  greaterheal: { name: 'Greater Heal', mana: 11, herbs: ['garlic', 'ginseng'], ms: 2_250, task: { from: 30, sure: 100 }, heals: { least: 14, most: 22, each: 2 } },
  lightning: { name: 'Lightning', mana: 11, herbs: ['ginseng', 'mandrake'], ms: 2_250, task: { from: 40, sure: 100 }, harms: { least: 14, most: 22, sure: true } },
  cure: { name: 'Cure', mana: 6, herbs: ['garlic', 'ginseng'], ms: 1_500, task: { from: 10, sure: 60 }, cures: true },
  poison: { name: 'Poison', mana: 9, herbs: ['nightshade'], ms: 1_750, task: { from: 20, sure: 70 }, poisons: true },
} as const satisfies Record<string, KindOfSpell>;
export type Spell = keyof typeof SPELLS;

/** In tiles, counting a diagonal as one. */
export const SPELL_RANGE = 10;

export function kindOfSpell(spell: Spell): KindOfSpell {
  return SPELLS[spell];
}

/** Whether a spell is cast on people. All others are cast at monsters. */
export function isForPeople(spell: Spell): boolean {
  const { heals, cures } = kindOfSpell(spell);
  return Boolean(heals || cures);
}

export function isSpell(spell: unknown): spell is Spell {
  return typeof spell === 'string' && Object.hasOwn(SPELLS, spell);
}

export function isHerb(kind: string): kind is Herb {
  return (HERBS as readonly string[]).includes(kind);
}

/** The health a healing spell gives back, with Magery in tenths of a point. `roll` is random, from 0 up to 1. */
export function healingOf(spell: Spell, magery: number, roll: number): number {
  const { least, most, each } = kindOfSpell(spell).heals!;
  return least + Math.floor(roll * (most - least + 1)) + each * Math.floor(magery / 100);
}

/** What a spell that hits does to someone so many tiles away. Intelligence and Magery count like Strength and Tactics behind a blow. */
export function damageOfSpell(spell: Spell, { intelligence, magery }: { intelligence: number; magery: number }, armour: number, away: number, roll: number): number {
  const { fades = 1, ...harms } = kindOfSpell(spell).harms!;
  const left = 1 - (1 - fades) * Math.min(1, Math.max(0, away - 1) / (SPELL_RANGE - 1));
  return Math.max(1, Math.round(left * damageOf(harms, { strength: intelligence, tactics: magery }, armour, roll)));
}

/** Whether someone wears a piece of metal armour, in which nobody can meditate. */
export function wearsMetal(worn: readonly { kind: ItemKind }[]): boolean {
  return worn.some((item) => {
    const { suit } = kindOf(item);
    return suit !== undefined && SUITS[suit].metal;
  });
}

/** From one point of mana that returns to the next, with Meditation in tenths of a point. */
export function manaMs({ meditation, intelligence }: { meditation: number; intelligence: number }, metal: boolean): number {
  return 1_000 / ((3 * (metal ? 0 : meditation / 10) + intelligence) / 400 + 0.2);
}

/** What a player should know before casting a spell, in one line. */
export function spellDetails(spell: Spell): string {
  const { harms, heals, cures, poisons } = kindOfSpell(spell);
  if (cures) return 'Ends poison';
  if (poisons) return `Poisons: ${POISON.damage} damage every ${POISON.everyMs / 1_000} seconds, ${POISON.times} times`;
  if (heals) return `Gives back ${heals.least} to ${heals.most} health, and ${heals.each} more for each 10 Magery`;
  const { least, most, sure, fades } = harms!;
  return `${least} to ${most} damage${sure ? ', and never misses' : ''}${fades ? ' up close, far less from afar' : ''}`;
}

/** What a spell uses up, in words. */
export function herbsOf(spell: Spell): string {
  return SPELLS[spell].herbs.map((herb) => ITEM_KINDS[herb].one).join(', ');
}
