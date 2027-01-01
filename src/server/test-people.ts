import { ITEM_SIZE, type ItemKind } from '../shared/items.ts';
import { maxHealth, maxMana, noLocks, noSkills } from '../shared/skills.ts';
import type { CharacterRecord, World } from './simulation.ts';
import { looksFrom } from '../shared/looks.ts';

const KIT: [ItemKind, number][] = [
  ['gold', 100], ['ore', 50], ['log', 20], ['pickaxe', 1],
  ['bag', 1], ['bag', 1], ['sword', 1], ['shield', 1], ['bow', 1], ['chaintunic', 1],
];

export function character(id: number, name: string): CharacterRecord {
  const attributes = { strength: 50, dexterity: 10, intelligence: 10 };
  return {
    id, name, account: null, tint: 5, looks: looksFrom(5), x: 128, y: 128, z: 0, direction: 2, template: 'smith', skills: noSkills(),
    attributes, locks: noLocks(), health: maxHealth(attributes), mana: maxMana(attributes), murders: 0, fades: 0, orders: 0,
  };
}

/** Characters for tests who carry one of everything, 193 of 215 stones. Items are numbered from `firstItem`. */
export function people(names: string[], firstItem = 1): Omit<World, 'time'> {
  return {
    resources: [],
    characters: names.map((name, i) => character(i + 1, name)),
    items: names.flatMap((_, person) => KIT.map(([kind, amount], i) => ({
      id: firstItem + person * KIT.length + i, kind, amount, owner: person + 1, bag: null, slot: null,
      x: (i % 8) * ITEM_SIZE, y: Math.floor(i / 8) * ITEM_SIZE, z: 0, expires: null, maker: null, durability: null, maximum: null, material: null, corpse: null, banked: false, fixed: null,
    }))),
  };
}
