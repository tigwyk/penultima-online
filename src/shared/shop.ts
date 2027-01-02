import { newDurability, type ItemKind, type ItemView } from './items.ts';

/** What the shopkeeper sells, in gold for one lot, which is one unless `LOTS` says more. The supply never ends. */
export const SELLS = {
  pickaxe: 30, axe: 44, hammer: 30, tinkertools: 20, saw: 30, sewingkit: 20, mortar: 20, lockpick: 8, practicelock: 25, pen: 20, paper: 5, fishingrod: 20, bottle: 2, dagger: 25, mace: 45, bow: 60, arrow: 1, bandage: 2, bag: 20,
  spellbook: 40, garlic: 2, ginseng: 2, nightshade: 2, mandrake: 2,
  smalldeed: 2_000, mediumdeed: 5_000,
} as const satisfies Partial<Record<ItemKind, number>>;
export type Ware = keyof typeof SELLS;

/** How many the price in `SELLS` is for. An archer shoots hundreds of arrows an hour, and a mage uses as many herbs. */
export const LOTS: Partial<Record<Ware, number>> = { paper: 10, arrow: 5, garlic: 5, ginseng: 5, nightshade: 5, mandrake: 5 };

/** What the shopkeeper pays for one, new and ordinary. Far below what the same would cost here, or gold could be made from nothing. */
const BUYS: Partial<Record<ItemKind, number>> = {
  perch: 3, trout: 5, salmon: 8, sturgeon: 15, fishingrod: 7,
  ore: 1, log: 1, ingot: 3, hide: 2, wool: 1, cloth: 1, spellbook: 15, pickaxe: 15, axe: 22, hammer: 14, tinkertools: 7, saw: 14, sewingkit: 7, mortar: 10, buckler: 27, shield: 40, heater: 60,
  dagger: 10, rapier: 27, spear: 42, katana: 27, sword: 33, waraxe: 46, mace: 20, warhammer: 53,
  staff: 7, woodenshield: 10, bow: 8, crossbow: 15,
  leathercap: 5, leathergloves: 7, leathergorget: 9, leathersleeves: 9, leatherleggings: 22, leathertunic: 27,
  studdedgorget: 13, studdedgloves: 18, studdedsleeves: 22, studdedleggings: 26, studdedtunic: 31,
  ringgloves: 33, ringsleeves: 46, ringleggings: 53, ringtunic: 60, chaincoif: 33, chainleggings: 60, chaintunic: 66,
  plategorget: 33, plategloves: 40, platehelm: 50, platesleeves: 60, plateleggings: 66, platetunic: 85,
};

/** How many steps away a customer can be. */
export const SHOP_REACH = 3;

export function isWare(kind: string): kind is Ware {
  return Object.hasOwn(SELLS, kind);
}

/** What a customer pays. Part of a lot costs as much as a whole one, so nothing is ever free. */
export function priceOf(kind: Ware, amount: number): number {
  return Math.ceil(amount / (LOTS[kind] ?? 1)) * SELLS[kind];
}

/**
 * What the shopkeeper pays for one of an item: less for a worn one, more for one that lasts longer because it is well made. A better
 * material or magic fetches nothing more: its buyers are players. Null when it does not want it.
 */
export function offerFor({ kind, durability, maximum = 0, material, properties }: Pick<ItemView, 'kind' | 'durability' | 'maximum' | 'material' | 'properties'>): number | null {
  const price = BUYS[kind];
  if (price === undefined) return null;
  if (durability === undefined) return price;
  const usual = newDurability(kind, false, material, properties)!;
  // A sturdy tool, which lasts far longer than anything that players make, counts as an ordinary one.
  return Math.max(1, Math.floor(price * (maximum > 2 * usual ? Math.min(1, durability / usual) : durability / usual)));
}
