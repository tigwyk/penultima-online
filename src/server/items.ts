import { ITEM_KINDS, kindOf, type ItemKind, type ItemView, type Place, type Slot } from '../shared/items.ts';
import type { Point } from '../shared/tiles.ts';

/** How long an item lies on the ground before it vanishes, with everything in it. */
export const GROUND_MS = 60 * 60_000;

/** An item as it is saved: worn when it has a slot, else in a backpack, in a bag or on the ground. */
export interface ItemRecord {
  id: number;
  kind: ItemKind;
  amount: number;
  owner: number | null;
  bag: number | null;
  slot: Slot | null;
  x: number;
  y: number;
  z: number;
  /** World time at which it vanishes from the ground. */
  expires: number | null;
}

export interface Item extends ItemView {
  expires: number | null;
}

/** Everything directly in a bag, or carried and worn by a character. */
interface Contents {
  items: Set<Item>;
  /** Including what is in bags inside. */
  weight: number;
}

/** Told of every change: `from` is null for a new item and `to` for one that no longer exists. */
type Listener = (item: Item, from: Place | null, to: Place | null) => void;

const NOTHING: ReadonlySet<Item> = new Set();

/**
 * All items in the world. `put` and `remove` are the only code that changes where an item is,
 * so none can be in two places or in none. Whether a player may do it is not decided here.
 */
export class Items {
  private readonly byId = new Map<number, Item>();
  private readonly byTile = new Map<number, Set<Item>>();
  private readonly byOwner = new Map<number, Contents>();
  private readonly byBag = new Map<number, Contents>();
  /** Those on the ground, the first to vanish first. All get the same time, so new ones go last. */
  private readonly aging = new Set<Item>();
  /** Those that differ from what `takeChanges` last returned, including removed ones. */
  private readonly changed = new Set<number>();
  private readonly listener: Listener;
  private lastId = 0;

  constructor(records: ItemRecord[], listener: Listener) {
    this.listener = listener;
    for (const record of records.toSorted((a, b) => (a.expires ?? 0) - (b.expires ?? 0))) {
      const { id, kind, amount, expires } = record;
      if (!Object.hasOwn(ITEM_KINDS, kind)) throw new Error(`Item ${id} is of unknown kind "${kind}"`);
      const item = { id, kind, amount, place: placeOf(record), expires };
      this.byId.set(id, item);
      this.index(item);
      this.lastId = Math.max(this.lastId, id);
    }
    for (const id of this.byBag.keys()) {
      const bag = this.byId.get(id);
      if (!bag || !kindOf(bag).bag) throw new Error(`Items are inside ${id}, which is not a bag`);
    }
  }

  get(id: number): Item | undefined {
    return this.byId.get(id);
  }

  at(tile: Point): ReadonlySet<Item> {
    return this.byTile.get(tileKey(tile)) ?? NOTHING;
  }

  /** What a character wears and what is directly in its backpack. */
  ownedBy(owner: number): ReadonlySet<Item> {
    return this.byOwner.get(owner)?.items ?? NOTHING;
  }

  inBag(bag: number): ReadonlySet<Item> {
    return this.byBag.get(bag)?.items ?? NOTHING;
  }

  /** The weight of everything a character wears and carries. */
  weightOn(owner: number): number {
    return this.byOwner.get(owner)?.weight ?? 0;
  }

  /** The place of the outermost bag around an item, or of the item itself. */
  outermost(item: Item): Exclude<Place, { in: 'bag' }> {
    let { place } = item;
    while (place.in === 'bag') ({ place } = this.byId.get(place.bag)!);
    return place;
  }

  /** A bag and the bags around it, from the inside out. */
  around(bag: Item): Item[] {
    const bags = [bag];
    for (let { place } = bag; place.in === 'bag'; ({ place } = bags.at(-1)!)) {
      bags.push(this.byId.get(place.bag)!);
    }
    return bags;
  }

  /** How many bags deep an item goes: 0 for a plain item, 1 for a bag without bags in it. */
  nesting(item: Item): number {
    if (!kindOf(item).bag) return 0;
    let deepest = 0;
    for (const inside of this.inBag(item.id)) deepest = Math.max(deepest, this.nesting(inside));
    return 1 + deepest;
  }

  create(kind: ItemKind, amount: number, place: Place, time: number): void {
    const item: Item = { id: ++this.lastId, kind, amount, place, expires: null };
    this.byId.set(item.id, item);
    this.arrive(item, null, place, time);
  }

  /** Moves some or all of an item; a part becomes an item of its own. */
  move(item: Item, amount: number, to: Place, time: number): void {
    if (amount === item.amount) {
      this.put(item, to, time);
      return;
    }
    this.shrink(item, amount);
    this.create(item.kind, amount, to, time);
  }

  /** Moves some or all of a stack onto another of the same kind. */
  merge(item: Item, amount: number, target: Item, time: number): void {
    if (amount === item.amount) this.remove(item);
    else this.shrink(item, amount);
    this.grow(target, amount, time);
  }

  /** Adds new ones to a stack. */
  grow(stack: Item, amount: number, time: number): void {
    this.resize(stack, amount);
    this.put(stack, stack.place, time);
  }

  removeExpired(time: number): void {
    for (const item of this.aging) {
      if (item.expires! > time) return;
      this.remove(item);
    }
  }

  /** What changed since the last call, as it is now, and the ids of what no longer exists. */
  takeChanges(): { items: ItemRecord[]; removed: number[] } {
    const items: ItemRecord[] = [];
    const removed: number[] = [];
    for (const id of this.changed) {
      const item = this.byId.get(id);
      if (item) items.push(record(item));
      else removed.push(id);
    }
    this.changed.clear();
    return { items, removed };
  }

  private put(item: Item, to: Place, time: number): void {
    const from = item.place;
    this.unindex(item);
    this.arrive(item, from, to, time);
  }

  private arrive(item: Item, from: Place | null, to: Place, time: number): void {
    item.place = to;
    item.expires = to.in === 'ground' ? time + GROUND_MS : null;
    this.index(item);
    this.changed.add(item.id);
    this.listener(item, from, to);
  }

  private remove(item: Item): void {
    for (const inside of this.inBag(item.id)) this.remove(inside);
    this.unindex(item);
    this.byId.delete(item.id);
    this.changed.add(item.id);
    this.listener(item, item.place, null);
  }

  private shrink(item: Item, by: number): void {
    this.resize(item, -by);
    this.changed.add(item.id);
    this.listener(item, item.place, item.place);
  }

  private resize(item: Item, by: number): void {
    item.amount += by;
    this.addWeight(item.place, by * kindOf(item).weight);
  }

  private index(item: Item): void {
    const { place } = item;
    if (place.in === 'ground') {
      const key = tileKey(place);
      const there = this.byTile.get(key);
      if (there) there.add(item);
      else this.byTile.set(key, new Set([item]));
      this.aging.add(item);
      return;
    }
    const [index, key] = this.contentsOf(place);
    let contents = index.get(key);
    if (!contents) index.set(key, contents = { items: new Set(), weight: 0 });
    contents.items.add(item);
    this.addWeight(place, this.weigh(item));
  }

  private unindex(item: Item): void {
    const { place } = item;
    if (place.in === 'ground') {
      const key = tileKey(place);
      const there = this.byTile.get(key)!;
      there.delete(item);
      if (there.size === 0) this.byTile.delete(key);
      this.aging.delete(item);
      return;
    }
    this.addWeight(place, -this.weigh(item));
    const [index, key] = this.contentsOf(place);
    const { items } = index.get(key)!;
    items.delete(item);
    if (items.size === 0) index.delete(key);
  }

  private contentsOf(place: Exclude<Place, { in: 'ground' }>): [Map<number, Contents>, number] {
    return place.in === 'bag' ? [this.byBag, place.bag] : [this.byOwner, place.owner];
  }

  private weigh(item: Item): number {
    return item.amount * kindOf(item).weight + (this.byBag.get(item.id)?.weight ?? 0);
  }

  /** Adds to the weight of every container around a place. */
  private addWeight(place: Place, weight: number): void {
    for (let at: Place | undefined = place; at && at.in !== 'ground';) {
      const [index, key] = this.contentsOf(at);
      index.get(key)!.weight += weight;
      // While loading, a bag may come after what is in it; it brings the weight along then.
      at = at.in === 'bag' ? this.byId.get(at.bag)?.place : undefined;
    }
  }
}

function tileKey({ x, y }: Point): number {
  return y * 2 ** 20 + x;
}

function placeOf({ owner, bag, slot, x, y, z }: ItemRecord): Place {
  if (bag !== null) return { in: 'bag', bag, x, y };
  if (owner === null) return { in: 'ground', x, y, z };
  return slot === null ? { in: 'pack', owner, x, y } : { in: 'worn', owner, slot };
}

function record({ id, kind, amount, place, expires }: Item): ItemRecord {
  return {
    id, kind, amount, expires,
    owner: null, bag: null, slot: null, x: 0, y: 0, z: 0,
    ...withoutKind(place),
  };
}

function withoutKind({ in: _, ...place }: Place): Omit<Place, 'in'> {
  return place;
}
