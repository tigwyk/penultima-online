import { kindOf, type ItemKind, type Slot } from './items.ts';

/** Of a whole suit's protection, the share of the piece in each place, in hundredths. Blows land by the same shares. */
export const PLACES = { chest: 35, legs: 22, arms: 14, head: 14, hands: 8, neck: 7 } as const satisfies Partial<Record<Slot, number>>;

interface Suit {
  name: string;
  /** What six pieces would keep off together, also where some of them do not exist. */
  protection: number;
  /** What it takes to put on a piece. */
  strength: number;
  /** What six pieces would take from the Dexterity that sets the pace of blows. */
  dexterity: number;
  /** Nobody can meditate in it. */
  metal: boolean;
}

/** What armour comes as, the lightest first. */
export const SUITS = {
  leather: { name: 'Leather', protection: 0.14, strength: 0, dexterity: 0, metal: false },
  studded: { name: 'Studded leather', protection: 0.18, strength: 25, dexterity: 0, metal: false },
  ringmail: { name: 'Ringmail', protection: 0.21, strength: 40, dexterity: 3, metal: true },
  chainmail: { name: 'Chainmail', protection: 0.25, strength: 50, dexterity: 5, metal: true },
  plate: { name: 'Plate', protection: 0.3, strength: 60, dexterity: 8, metal: true },
} as const satisfies Record<string, Suit>;
export type SuitKind = keyof typeof SUITS;

/** The suit that a piece belongs to and its share of it, or null for anything that is not a piece of armour. */
export function pieceOf(kind: ItemKind): (Suit & { share: number }) | null {
  const { suit, slot } = kindOf({ kind });
  return suit ? { ...SUITS[suit], share: PLACES[slot as keyof typeof PLACES] / 100 } : null;
}

/** How much Dexterity some things cost while they are worn. */
export function dexterityCost(worn: readonly { kind: ItemKind }[]): number {
  return worn.reduce((sum, { kind }) => {
    const piece = pieceOf(kind);
    return sum + (piece ? piece.dexterity * piece.share : 0);
  }, 0);
}

/** Where a blow lands. `roll` is random, from 0 up to 1. */
export function placeStruck(roll: number): Slot {
  let left = roll * 100;
  for (const [place, share] of Object.entries(PLACES)) if ((left -= share) < 0) return place as Slot;
  return 'neck';
}
