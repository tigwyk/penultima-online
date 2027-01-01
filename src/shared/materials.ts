import type { Source } from './gathering.ts';
import type { ItemKind } from './items.ts';

interface KindOfMaterial {
  /** As it reads before the name of an item. */
  name: string;
  /** What it takes to gather and to work it, in points of the skill in question. */
  skill: number;
  /** What it comes as before something is made of it. */
  raw: readonly ItemKind[];
  /** Where it is found, and in what share of those resource areas. Missing on what comes from animals. `lawless` is only in the Lawless Lands. */
  found?: { in: Source; share: number; lawless?: true };
  /** The shares by which it makes things better: how long all last, what weapons do, and what armour and shields keep off. */
  durability?: number;
  damage?: number;
  /** The share of the time between blows that it saves. */
  speed?: number;
  /** Only to the undead, on top of the rest. */
  undead?: number;
  protection?: number;
}

/** What things can be made of besides iron, plain wood and the like, which have no name here. The plainest first. */
export const MATERIALS = {
  copper: { name: 'copper', skill: 50, raw: ['ore', 'ingot'], found: { in: 'rock', share: 0.2 }, durability: 0.5 },
  silver: { name: 'silver', skill: 65, raw: ['ore', 'ingot'], found: { in: 'rock', share: 0.1 }, undead: 0.5 },
  steelstone: { name: 'steelstone', skill: 80, raw: ['ore', 'ingot'], found: { in: 'rock', share: 0.05 }, damage: 0.1, protection: 0.1 },
  starmetal: { name: 'starmetal', skill: 95, raw: ['ore', 'ingot'], found: { in: 'rock', share: 0.1, lawless: true }, durability: 0.25, damage: 0.15, protection: 0.15 },
  oak: { name: 'oak', skill: 50, raw: ['log'], found: { in: 'tree', share: 0.2 }, durability: 0.5 },
  ash: { name: 'ash', skill: 70, raw: ['log'], found: { in: 'tree', share: 0.1 }, speed: 0.05 },
  yew: { name: 'yew', skill: 85, raw: ['log'], found: { in: 'tree', share: 0.05 }, damage: 0.1 },
  thick: { name: 'thick', skill: 60, raw: ['hide'], protection: 0.1 },
  scaled: { name: 'scaled', skill: 90, raw: ['hide'], durability: 0.5, protection: 0.15 },
} as const satisfies Record<string, KindOfMaterial>;
export type Material = keyof typeof MATERIALS;

/** How much of what is taken from an area that holds something better is that. */
export const BETTER_SHARE = 0.5;

export function isMaterial(name: unknown): name is Material {
  return typeof name === 'string' && Object.hasOwn(MATERIALS, name);
}

/** How the plain material of each raw thing is called where it is one of several to choose from. */
export const PLAIN: Partial<Record<ItemKind, string>> = { ingot: 'iron', log: 'plain', hide: 'plain' };

/** The properties of a material, of which a plain one has none. */
export function propertiesOf(material?: Material | null): Partial<KindOfMaterial> {
  return material ? MATERIALS[material] : {};
}

/** Orders materials from the plainest to the rarest. */
export function rankOf(material?: Material | null): number {
  return propertiesOf(material).skill ?? 0;
}

/** What can be chosen instead of the plain one for something made of this. */
export function materialsFor(raw: ItemKind): Material[] {
  return (Object.keys(MATERIALS) as Material[]).filter((material) => propertiesOf(material).raw!.includes(raw));
}

/** What a resource area holds besides the plain material, if anything. `roll` is random, from 0 up to 1. */
export function drawMaterial(source: Source, roll: number, lawless = false): Material | null {
  let left = 1 - roll;
  for (const material of Object.keys(MATERIALS) as Material[]) {
    const { found } = propertiesOf(material);
    if (found?.in === source && (lawless || !found.lawless) && (left -= found.share) <= 0) return material;
  }
  return null;
}
