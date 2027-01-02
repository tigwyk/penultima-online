import type { SuitKind } from './armour.ts';
import { DRAWN, type Cover } from './charts.ts';
import type { Looks } from './looks.ts';
import { propertiesOf, type Material } from './materials.ts';
import { added, propertyLines, type Properties } from './properties.ts';
import { SKILLS, type Skill } from './skills.ts';
import type { MonsterKind } from './monsters.ts';
import type { Direction, Point, Position } from './tiles.ts';

/** Where things are worn or held. */
export const SLOTS = {
  right: 'Right hand', left: 'Left hand', head: 'Head', neck: 'Neck', chest: 'Chest', arms: 'Arms', hands: 'Hands', legs: 'Legs',
} as const;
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
  /** A piece of armour of this kind. */
  suit?: SuitKind;
  /** Can hold other items. */
  bag?: boolean;
  /** How many items fit in, counting what is inside bags. It holds things only while it is fixed in a house, and cannot be moved before it is empty. */
  holds?: number;
  /** The picture on the floor, without the side it faces. While such a thing is fixed, nobody can walk over it. */
  furniture?: string;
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
  hammer: { one: 'smith\'s hammer', many: 'smith\'s hammers', weight: 800, durability: 150 },
  tinkertools: { one: 'set of tinker\'s tools', many: 'sets of tinker\'s tools', weight: 200, durability: 150 },
  saw: { one: 'saw', many: 'saws', weight: 200, durability: 150 },
  sewingkit: { one: 'sewing kit', many: 'sewing kits', weight: 200, durability: 150 },
  mortar: { one: 'mortar and pestle', many: 'mortars and pestles', weight: 300, durability: 150 },
  lockpick: { one: 'lockpick', many: 'lockpicks', weight: 10, stacks: true },
  practicelock: { one: 'practice lock', many: 'practice locks', weight: 100, durability: 150 },
  pen: { one: 'pen', many: 'pens', weight: 10, durability: 150 },
  paper: { one: 'sheet of paper', many: 'sheets of paper', weight: 1, stacks: true },
  map: { one: 'map', many: 'maps', weight: 10 },
  fadedmap: { one: 'faded map', many: 'faded maps', weight: 10 },
  ancientmap: { one: 'ancient map', many: 'ancient maps', weight: 10 },
  fishingrod: { one: 'fishing rod', many: 'fishing rods', weight: 300, durability: 150 },
  perch: { one: 'perch', many: 'perch', weight: 100, stacks: true },
  trout: { one: 'trout', many: 'trout', weight: 100, stacks: true },
  salmon: { one: 'salmon', many: 'salmon', weight: 100, stacks: true },
  sturgeon: { one: 'sturgeon', many: 'sturgeon', weight: 100, stacks: true },
  ingot: { one: 'iron ingot', many: 'iron ingots', weight: 100, stacks: true },
  arrow: { one: 'arrow', many: 'arrows', weight: 10, stacks: true },
  hide: { one: 'hide', many: 'hides', weight: 100, stacks: true },
  wool: { one: 'pile of wool', many: 'piles of wool', weight: 100, stacks: true },
  cloth: { one: 'piece of cloth', many: 'pieces of cloth', weight: 50, stacks: true },
  feather: { one: 'feather', many: 'feathers', weight: 2, stacks: true },
  bandage: { one: 'bandage', many: 'bandages', weight: 10, stacks: true },
  spellbook: { one: 'spellbook', many: 'spellbooks', weight: 300 },
  garlic: { one: 'clove of garlic', many: 'cloves of garlic', weight: 10, stacks: true },
  ginseng: { one: 'ginseng root', many: 'ginseng roots', weight: 10, stacks: true },
  nightshade: { one: 'sprig of nightshade', many: 'sprigs of nightshade', weight: 10, stacks: true },
  mandrake: { one: 'mandrake root', many: 'mandrake roots', weight: 10, stacks: true },
  bottle: { one: 'empty bottle', many: 'empty bottles', weight: 20, stacks: true },
  curepotion: { one: 'potion of cure', many: 'potions of cure', weight: 50, stacks: true },
  healingpotion: { one: 'potion of healing', many: 'potions of healing', weight: 50, stacks: true },
  manapotion: { one: 'potion of mana', many: 'potions of mana', weight: 50, stacks: true },
  poisonpotion: { one: 'potion of poison', many: 'potions of poison', weight: 50, stacks: true },
  sword: { one: 'sword', many: 'swords', weight: 600, durability: 150, slot: 'right' },
  dagger: { one: 'dagger', many: 'daggers', weight: 100, durability: 150, slot: 'right' },
  rapier: { one: 'rapier', many: 'rapiers', weight: 300, durability: 150, slot: 'right' },
  spear: { one: 'spear', many: 'spears', weight: 700, durability: 150, slot: 'right', bothHands: true },
  katana: { one: 'katana', many: 'katanas', weight: 500, durability: 150, slot: 'right' },
  waraxe: { one: 'war axe', many: 'war axes', weight: 800, durability: 150, slot: 'right', bothHands: true },
  mace: { one: 'mace', many: 'maces', weight: 900, durability: 150, slot: 'right' },
  warhammer: { one: 'war hammer', many: 'war hammers', weight: 1000, durability: 150, slot: 'right', bothHands: true },
  buckler: { one: 'buckler', many: 'bucklers', weight: 500, durability: 150, slot: 'left' },
  shield: { one: 'shield', many: 'shields', weight: 800, durability: 150, slot: 'left' },
  heater: { one: 'heater shield', many: 'heater shields', weight: 1000, durability: 150, slot: 'left' },
  bow: { one: 'bow', many: 'bows', weight: 600, durability: 150, slot: 'right', bothHands: true },
  crossbow: { one: 'crossbow', many: 'crossbows', weight: 700, durability: 150, slot: 'right', bothHands: true },
  staff: { one: 'staff', many: 'staves', weight: 400, durability: 150, slot: 'right', bothHands: true },
  woodenshield: { one: 'wooden shield', many: 'wooden shields', weight: 500, durability: 150, slot: 'left' },
  leathercap: { one: 'leather cap', many: 'leather caps', weight: 140, durability: 200, slot: 'head', suit: 'leather' },
  leathergloves: { one: 'pair of leather gloves', many: 'pairs of leather gloves', weight: 80, durability: 200, slot: 'hands', suit: 'leather' },
  leathergorget: { one: 'leather gorget', many: 'leather gorgets', weight: 70, durability: 200, slot: 'neck', suit: 'leather' },
  leathersleeves: { one: 'pair of leather sleeves', many: 'pairs of leather sleeves', weight: 140, durability: 200, slot: 'arms', suit: 'leather' },
  leatherleggings: { one: 'pair of leather leggings', many: 'pairs of leather leggings', weight: 220, durability: 200, slot: 'legs', suit: 'leather' },
  leathertunic: { one: 'leather tunic', many: 'leather tunics', weight: 350, durability: 200, slot: 'chest', suit: 'leather' },
  studdedgloves: { one: 'pair of studded leather gloves', many: 'pairs of studded leather gloves', weight: 130, durability: 200, slot: 'hands', suit: 'studded' },
  studdedgorget: { one: 'studded leather gorget', many: 'studded leather gorgets', weight: 114, durability: 200, slot: 'neck', suit: 'studded' },
  studdedsleeves: { one: 'pair of studded leather sleeves', many: 'pairs of studded leather sleeves', weight: 228, durability: 200, slot: 'arms', suit: 'studded' },
  studdedleggings: { one: 'pair of studded leather leggings', many: 'pairs of studded leather leggings', weight: 358, durability: 200, slot: 'legs', suit: 'studded' },
  studdedtunic: { one: 'studded leather tunic', many: 'studded leather tunics', weight: 570, durability: 200, slot: 'chest', suit: 'studded' },
  ringgloves: { one: 'pair of ringmail gloves', many: 'pairs of ringmail gloves', weight: 250, durability: 200, slot: 'hands', suit: 'ringmail' },
  ringsleeves: { one: 'pair of ringmail sleeves', many: 'pairs of ringmail sleeves', weight: 440, durability: 200, slot: 'arms', suit: 'ringmail' },
  ringleggings: { one: 'pair of ringmail leggings', many: 'pairs of ringmail leggings', weight: 700, durability: 200, slot: 'legs', suit: 'ringmail' },
  ringtunic: { one: 'ringmail tunic', many: 'ringmail tunics', weight: 1110, durability: 200, slot: 'chest', suit: 'ringmail' },
  chaincoif: { one: 'chainmail coif', many: 'chainmail coifs', weight: 590, durability: 200, slot: 'head', suit: 'chainmail' },
  chainleggings: { one: 'pair of chainmail leggings', many: 'pairs of chainmail leggings', weight: 930, durability: 200, slot: 'legs', suit: 'chainmail' },
  chaintunic: { one: 'chainmail tunic', many: 'chainmail tunics', weight: 1480, durability: 200, slot: 'chest', suit: 'chainmail' },
  plategorget: { one: 'plate gorget', many: 'plate gorgets', weight: 280, durability: 200, slot: 'neck', suit: 'plate' },
  plategloves: { one: 'pair of plate gloves', many: 'pairs of plate gloves', weight: 320, durability: 200, slot: 'hands', suit: 'plate' },
  platehelm: { one: 'plate helm', many: 'plate helms', weight: 560, durability: 200, slot: 'head', suit: 'plate' },
  platesleeves: { one: 'pair of plate sleeves', many: 'pairs of plate sleeves', weight: 560, durability: 200, slot: 'arms', suit: 'plate' },
  plateleggings: { one: 'pair of plate leggings', many: 'pairs of plate leggings', weight: 880, durability: 200, slot: 'legs', suit: 'plate' },
  platetunic: { one: 'plate tunic', many: 'plate tunics', weight: 1400, durability: 200, slot: 'chest', suit: 'plate' },
  smalldeed: { one: 'deed for a small house', many: 'deeds for small houses', weight: 10 },
  mediumdeed: { one: 'deed for a medium house', many: 'deeds for medium houses', weight: 10 },
  contract: { one: 'repair contract', many: 'repair contracts', weight: 10 },
  order: { one: 'order', many: 'orders', weight: 10 },
  crate: { one: 'crate', many: 'crates', weight: 1600, bag: true, holds: 40, furniture: 'Misc B1' },
  chair: { one: 'chair', many: 'chairs', weight: 1200, furniture: 'Misc B27' },
  table: { one: 'table', many: 'tables', weight: 2000, furniture: 'Misc B28' },
  chest: { one: 'chest', many: 'chests', weight: 4000, bag: true, holds: 80, furniture: 'Chest A1' },
  kingsarmour: { one: 'withered king’s armour', many: 'withered kings’ armours', weight: 1500, furniture: 'Object D5' },
  treasurechest: { one: 'locked chest', many: 'locked chests', weight: 0, fixed: true, furniture: 'Chest A1' },
  corpse: { one: 'corpse', many: 'corpses', weight: 0, bag: true, fixed: true },
} as const satisfies Record<string, KindOfItem>;
export type ItemKind = keyof typeof ITEM_KINDS;

export function kindOf({ kind }: { kind: ItemKind }): KindOfItem {
  return ITEM_KINDS[kind];
}

/** How much longer an exceptional item lasts. */
export const EXCEPTIONAL_DURABILITY = 1.5;

export function newDurability(kind: ItemKind, exceptional: boolean, material?: Material, properties?: Properties): number | undefined {
  const { durability } = kindOf({ kind });
  return durability && Math.round(durability * ((exceptional ? EXCEPTIONAL_DURABILITY : 1) + (propertiesOf(material).durability ?? 0) + added('durability', properties)));
}

export const MAX_STACK = 60_000;
/** How many items, counting a stack as one, fit in a backpack or bag. */
export const MAX_ITEMS = 125;
/** How many fit in a bank box, also counting what is inside its bags. */
export const BANK_ITEMS = 60;
/** What a bank box is called where bags are opened and closed. No item has this id. */
export const BANK_BOX = 0;
/** How many bags can be inside each other. */
export const MAX_NESTING = 5;
/** The inside of a backpack or bag, in pixels. Items are squares of `ITEM_SIZE`. */
export const ITEM_SIZE = 32;
export const PACK_SIZE = { width: 256, height: 160 };

/** What a character can carry and still walk, in hundredths of a stone. */
export function carryLimit(strength: number): number {
  return 4_000 + 350 * strength;
}

/** Who may use a bag that is fixed in a house, where `friends` includes the owner. */
export const ACCESS = ['owner', 'friends', 'everyone'] as const;
export type Access = (typeof ACCESS)[number];

/** Every item is in exactly one of these. Inside a container, x and y are the item's top left corner. */
export type Place =
  | ({ in: 'ground' } & Position)
  /** The backpack of a character. */
  | ({ in: 'pack'; owner: number } & Point)
  /** The bank box of a character. */
  | ({ in: 'bank'; owner: number } & Point)
  | ({ in: 'bag'; bag: number } & Point)
  /** With a vendor, for this price, whole or for each piece. Without a price it is the vendor's gold. */
  | { in: 'vendor'; vendor: number; price: number | null; each: boolean }
  | { in: 'worn'; owner: number; slot: Slot };

/** What someone wears and holds, as far as others can see it. */
export type Worn = Pick<ItemView, 'kind' | 'material'>[];

/** Who a corpse was, as seen by all, and who may look inside. */
export interface Corpse {
  of: MonsterKind | 'person';
  /** Of a golden creature. */
  golden?: true;
  name: string;
  /** Missing for monsters, and for people who died before there were any. */
  looks?: Looks;
  /** What it wore at death, also when that has been taken. Missing for monsters, and for people who died before it was kept. */
  worn?: Worn;
  direction: Direction;
  /** The character for whom it is, alone or at first, and that character's name. */
  owner: number;
  heir: string;
  /** To take from it is a crime. */
  innocent?: true;
  /** Except for the fighters of these guilds, by their ids, whose enemy it was. */
  foes?: number[];
}

/** What a repair contract is for: a craft, and how well its writer knew it, in tenths of a point. It never changes. */
export interface Repairs {
  skill: Skill;
  level: number;
}

/** What a bulk order asks for, and how far it is filled. */
export interface Order {
  kind: ItemKind;
  amount: number;
  exceptional?: true;
  /** Exactly this one. Where missing, any will do. */
  material?: Material;
  filled: number;
  /** Gold, once it is filled. */
  pays: number;
}

export interface ItemView {
  id: number;
  kind: ItemKind;
  amount: number;
  place: Place;
  /** Missing on what is of iron, plain wood and the like, and on what is of no material in particular. */
  material?: Material;
  /** Only on magic items. */
  properties?: Properties;
  /** The name on an exceptional item, and of who wrote a contract. Any other has none. */
  maker?: string;
  /** What is left, and what a repair would restore. Only for what can wear out. */
  durability?: number;
  maximum?: number;
  /** Only for corpses. */
  corpse?: Corpse;
  /** Only while it is fixed on the ground in a house: nobody can take it, and it does not vanish. */
  fixed?: Access;
  /** How many quarter turns a piece of furniture was given, from 1 to 3. Missing when none. */
  turned?: number;
  /** Only for repair contracts. */
  repairs?: Repairs;
  /** Only for orders. */
  wants?: Order;
  /** How many hits the poison on a blade still lasts for. Missing when there is none. */
  doses?: number;
  /** Only for maps, and missing on one that nobody has read yet. The rest is only for whoever carries it and looks. */
  chart?: Cover;
}

/** Where a player wants an item. A container without a spot means wherever there is room in it. */
export type Destination =
  | ({ in: 'ground' } & Point)
  | { in: 'pack' | 'bank'; at: Point | null }
  | { in: 'bag'; id: number; at: Point | null }
  /** Added to another stack in a container. */
  | { in: 'stack'; id: number }
  /** In the slot that belongs to this kind of item. */
  | { in: 'worn' };

/** Whether two items can become one stack, as far as their size allows. */
export function stacksWith(one: Pick<ItemView, 'kind' | 'material'>, other: Pick<ItemView, 'kind' | 'material'>): boolean {
  return kindOf(one).stacks === true && one.kind === other.kind && one.material === other.material;
}

/** Puts the material where it belongs in a name: "lump of copper ore", "pair of copper plate gloves", "copper sword". */
function madeOf(name: string, material?: Material): string {
  if (!material) return name;
  const word = propertiesOf(material).name!;
  return name.includes('iron ') ? name.replace('iron ', `${word} `) : name.replace(/^(\w+ of )?/, `$1${word} `);
}

/** The name of one, without saying how good it is. */
export function nameOf({ kind, material }: Pick<ItemView, 'kind' | 'material'>): string {
  return madeOf(ITEM_KINDS[kind].one, material);
}

/** What the material does for a thing, or null when that is nothing. */
export function effectOf({ kind, material }: Pick<ItemView, 'kind' | 'material'>): string | null {
  const { durability, damage, speed, undead, protection } = propertiesOf(material);
  const { slot, durability: wears } = kindOf({ kind });
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  return [
    wears && durability && `lasts ${percent(durability)} longer`,
    slot === 'right' && damage && `does ${percent(damage)} more damage`,
    slot === 'right' && speed && `is ${percent(speed)} faster`,
    slot === 'right' && undead && `does ${percent(undead)} more damage to the undead`,
    slot && slot !== 'right' && protection && `${slot === 'left' ? 'blocks' : 'protects'} ${percent(protection)} more`,
  ].filter(Boolean).join(', ') || null;
}

/** What an order asks for: "15 maces", "10 exceptional copper swords". */
export function askedIn({ kind, amount, exceptional, material }: Order): string {
  return `${amount} ${exceptional ? 'exceptional ' : ''}${madeOf(ITEM_KINDS[kind].many, material)}`;
}

/** What else there is to know about an order. */
export function orderTerms({ exceptional, material, pays }: Order): string[] {
  return [
    `New and without magic, ${exceptional ? 'exceptional' : 'ordinary or better'}, ${material ? `of ${propertiesOf(material).name}` : 'of any material'}`,
    `Pays ${pays.toLocaleString('en')} gold${isHard({ exceptional, material }) ? ' and a sturdy tool, which lasts five times as long' : ''}`,
  ];
}

/** Whether an order asks for more than ordinary work, so that a sturdy tool comes with the gold. */
export const isHard = ({ exceptional, material }: Pick<Order, 'exceptional' | 'material'>) => exceptional === true || material !== undefined;

export function itemLabel({ kind, amount, maker, material, properties, repairs, wants, chart }: Pick<ItemView, 'kind' | 'amount' | 'maker' | 'material' | 'properties' | 'repairs' | 'wants' | 'chart'>): string {
  if (wants) return `order for ${askedIn(wants)}, ${wants.filled} handed in`;
  if (chart?.of) return `${Object.values(DRAWN).find(({ size }) => size === chart.size)!.name} of ${chart.of}`;
  if (chart) return `${ITEM_KINDS[kind].one}, read`;
  if (repairs) return `repair contract for ${SKILLS[repairs.skill].name} ${(repairs.level / 10).toFixed(1)}, by ${maker}`;
  const one = nameOf({ kind, material });
  const many = madeOf(ITEM_KINDS[kind].many, material);
  if (properties) return one.replace(/^(\w+ of )?/, '$1magic ');
  if (maker) return `exceptional ${one}, made by ${maker}`;
  return amount === 1 ? one : `${amount.toLocaleString('en')} ${many}`;
}

/** The label with the number also where it is one: "1 hide". */
export function countLabel(item: Pick<ItemView, 'kind' | 'amount' | 'material'>): string {
  return (item.amount === 1 ? '1 ' : '') + itemLabel(item);
}

/** An item, or part of a stack, that is offered in a trade. */
export interface Offer extends Omit<ItemView, 'place'> {
  /** All that a bag holds, added up. Only for bags. */
  inside?: Pick<ItemView, 'kind' | 'amount' | 'material' | 'properties'>[];
}

/** The label, how worn it is and what its material and properties do, the latter in lines of their own where lines show. */
export function itemDetails(item: Omit<ItemView, 'place'>): string {
  const { durability, maximum, corpse, doses } = item;
  if (corpse) return `corpse of ${corpse.name}${corpse.of === 'person' ? '' : `, killed by ${corpse.heir}`}`;
  if (item.wants) return [itemLabel(item), ...orderTerms(item.wants)].join(',\n');
  const effect = effectOf(item);
  return itemLabel(item) + (durability === undefined ? '' : `, durability ${durability} of ${maximum}`) + (effect ? `, ${effect}` : '')
    + propertyLines(item.properties).map((line) => `,\n${line}`).join('')
    + (doses ? `, poisoned for ${doses} more ${doses === 1 ? 'hit' : 'hits'}` : '');
}
