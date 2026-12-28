import { kindOf, type ItemKind, type ItemView } from './items.ts';

/** What the shopkeeper sells, in gold for one lot, which is one unless `LOTS` says more. The supply never ends. */
export const SELLS = {
  pickaxe: 50, axe: 70, bow: 60, arrow: 1, bandage: 2, bag: 20,
} as const satisfies Partial<Record<ItemKind, number>>;
export type Ware = keyof typeof SELLS;

/** How many the price in `SELLS` is for. An archer shoots hundreds of arrows an hour. */
export const LOTS: Partial<Record<Ware, number>> = { arrow: 5 };

/** What the shopkeeper pays for one, new and ordinary. Far below what the same would cost here, or gold could be made from nothing. */
const BUYS: Partial<Record<ItemKind, number>> = {
  ore: 1, log: 1, ingot: 3, pickaxe: 15, axe: 22, sword: 33, shield: 40, armour: 85,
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

/** What the shopkeeper pays for one of an item: less for a worn one, more for one that lasts longer. Null when it does not want it. */
export function offerFor({ kind, durability }: Pick<ItemView, 'kind' | 'durability'>): number | null {
  const price = BUYS[kind];
  if (price === undefined) return null;
  return durability === undefined ? price : Math.max(1, Math.floor(price * durability / kindOf({ kind }).durability!));
}
