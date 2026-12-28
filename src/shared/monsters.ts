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
}

/** Everything that lives in spawn areas. */
export const MONSTERS = {
  skeleton: {
    name: 'a skeleton', health: 50, skill: 400, tactics: 200, strength: 30, dexterity: 30, least: 3, most: 8, armour: 0,
  },
  knight: {
    name: 'a skeleton knight', health: 120, skill: 750, tactics: 600, strength: 80, dexterity: 40, least: 6, most: 13, armour: 0.25,
  },
} as const satisfies Record<string, KindOfMonster>;
export type MonsterKind = keyof typeof MONSTERS;

export function isMonsterKind(kind: string): kind is MonsterKind {
  return Object.hasOwn(MONSTERS, kind);
}
