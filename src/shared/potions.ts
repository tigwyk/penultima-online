import type { ItemKind } from './items.ts';

/** What poison takes: so much health each time, so often. Being poisoned again starts the count anew. */
export const POISON = { damage: 2, everyMs: 3_000, times: 10 };

interface KindOfPotion {
  /** What drinking it gives back, at least and at most. */
  health?: readonly [number, number];
  mana?: number;
  cures?: boolean;
}

/** What can be drunk. */
export const POTIONS = {
  curepotion: { cures: true },
  healingpotion: { health: [14, 20] },
  manapotion: { mana: 10 },
} as const satisfies Partial<Record<ItemKind, KindOfPotion>>;
export type Potion = keyof typeof POTIONS;

/** From one drink to the next, of whatever kind. */
export const DRINK_MS = 20_000;
/** How many hits the poison on a blade lasts for. */
export const DOSES = 5;

export function isPotion(kind: ItemKind): kind is Potion {
  return Object.hasOwn(POTIONS, kind);
}

export function kindOfPotion(kind: Potion): KindOfPotion {
  return POTIONS[kind];
}

/** Whether poison stays on a weapon. */
export function takesPoison(kind: ItemKind): boolean {
  return kind === 'dagger' || kind === 'rapier';
}

/** What healing of any kind gives back to someone, who may be poisoned. */
export function healthFor(amount: number, poisoned: boolean): number {
  return poisoned ? Math.ceil(amount / 2) : amount;
}

/** What a player should know before using a potion, or null for anything else. */
export function potionDetails(kind: ItemKind): string | null {
  if (kind === 'poisonpotion') return `Double-click it, then a dagger or rapier: its next ${DOSES} hits poison`;
  if (!isPotion(kind)) return null;
  const { health, mana, cures } = kindOfPotion(kind);
  return cures ? 'Ends poison' : health ? `Gives back ${health[0]} to ${health[1]} health` : `Gives back ${mana} mana`;
}
