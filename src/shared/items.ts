import type { MonsterKind } from './monsters.ts';
import type { Direction, Point, Position } from './tiles.ts';

/** Where things are worn or held. */
export const SLOTS = { right: 'Right hand', left: 'Left hand', body: 'Body' } as const;
export type Slot = keyof typeof SLOTS;

interface KindOfItem {
  one: string;
  many: string;
  /** Of one, in hundredths of a stone, so that sums stay exact. */
  weight: number;
  stacks?: boolean;
  slot?: Slot;
  /** Held in the right hand, and keeps the left one busy too. */
  bothHands?: boolean;
  /** Can hold other items. */
  bag?: boolean;
  /** Stays where it is, and nobody can put anything into it. */
  fixed?: boolean;
  /** How much use an ordinary new one can take. Things without it never wear out. */
  durability?: number;
}

/** Everything that can be carried. */
export const ITEM_KINDS = {
  gold: { one: 'gold coin', many: 'gold coins', weight: 2, stacks: true },
  ore: { one: 'lump of iron ore', many: 'lumps of iron ore', weight: 200, stacks: true },
  log: { one: 'log', many: 'logs', weight: 200, stacks: true },
  pickaxe: { one: 'pickaxe', many: 'pickaxes', weight: 1000, durability: 150 },
  bag: { one: 'bag', many: 'bags', weight: 300, bag: true },
  axe: { one: 'axe', many: 'axes', weight: 800, durability: 150 },
  ingot: { one: 'iron ingot', many: 'iron ingots', weight: 100, stacks: true },
  arrow: { one: 'arrow', many: 'arrows', weight: 10, stacks: true },
  bandage: { one: 'bandage', many: 'bandages', weight: 10, stacks: true },
  sword: { one: 'sword', many: 'swords', weight: 600, durability: 150, slot: 'right' },
  shield: { one: 'shield', many: 'shields', weight: 800, durability: 150, slot: 'left' },
  bow: { one: 'bow', many: 'bows', weight: 600, durability: 150, slot: 'right', bothHands: true },
  armour: { one: 'suit of armour', many: 'suits of armour', weight: 2500, durability: 200, slot: 'body' },
  corpse: { one: 'corpse', many: 'corpses', weight: 0, bag: true, fixed: true },
} as const satisfies Record<string, KindOfItem>;
export type ItemKind = keyof typeof ITEM_KINDS;

export function kindOf({ kind }: { kind: ItemKind }): KindOfItem {
  return ITEM_KINDS[kind];
}

/** How much longer an exceptional item lasts. */
const EXCEPTIONAL_DURABILITY = 1.5;

export function newDurability(kind: ItemKind, exceptional: boolean): number | undefined {
  const { durability } = kindOf({ kind });
  return durability && Math.round(durability * (exceptional ? EXCEPTIONAL_DURABILITY : 1));
}

export const MAX_STACK = 60_000;
/** How many items, counting a stack as one, fit in a backpack or bag. */
export const MAX_ITEMS = 125;
/** How many bags can be inside each other. */
export const MAX_NESTING = 5;
/** The inside of a backpack or bag, in pixels. Items are squares of `ITEM_SIZE`. */
export const ITEM_SIZE = 32;
export const PACK_SIZE = { width: 256, height: 160 };

/** What a character can carry and still walk, in hundredths of a stone. */
export function carryLimit(strength: number): number {
  return 4_000 + 350 * strength;
}

/** Every item is in exactly one of these. Inside a container, x and y are the item's top left corner. */
export type Place =
  | ({ in: 'ground' } & Position)
  /** The backpack of a character. */
  | ({ in: 'pack'; owner: number } & Point)
  | ({ in: 'bag'; bag: number } & Point)
  | { in: 'worn'; owner: number; slot: Slot };

/** Who a corpse was, as seen by all, and who may look inside. */
export interface Corpse {
  of: MonsterKind | 'person';
  name: string;
  /** Hue in degrees. */
  tint: number;
  direction: Direction;
  /** The character for whom it is, alone or at first, and that character's name. */
  owner: number;
  heir: string;
}

export interface ItemView {
  id: number;
  kind: ItemKind;
  amount: number;
  place: Place;
  /** The name on an exceptional item. Any other has none. */
  maker?: string;
  /** What is left, and what a repair would restore. Only for what can wear out. */
  durability?: number;
  maximum?: number;
  /** Only for corpses. */
  corpse?: Corpse;
}

/** Where a player wants an item. A container without a spot means wherever there is room in it. */
export type Destination =
  | ({ in: 'ground' } & Point)
  | { in: 'pack'; at: Point | null }
  | { in: 'bag'; id: number; at: Point | null }
  /** Added to another stack in a container. */
  | { in: 'stack'; id: number }
  /** In the slot that belongs to this kind of item. */
  | { in: 'worn' };

export function itemLabel({ kind, amount, maker }: Pick<ItemView, 'kind' | 'amount' | 'maker'>): string {
  const { one, many } = ITEM_KINDS[kind];
  if (maker) return `exceptional ${one}, made by ${maker}`;
  return amount === 1 ? one : `${amount.toLocaleString('en')} ${many}`;
}

/** An item, or part of a stack, that is offered in a trade. */
export interface Offer extends Omit<ItemView, 'place'> {
  /** All that a bag holds, added up. Only for bags. */
  inside?: { kind: ItemKind; amount: number }[];
}

/** The label and how worn it is. */
export function itemDetails(item: Omit<ItemView, 'place'>): string {
  const { durability, maximum, corpse } = item;
  if (corpse) return `corpse of ${corpse.name}${corpse.of === 'person' ? '' : `, killed by ${corpse.heir}`}`;
  return itemLabel(item) + (durability === undefined ? '' : `, durability ${durability} of ${maximum}`);
}
