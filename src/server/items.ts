import type { Chart } from '../shared/charts.ts';
import { ITEM_KINDS, kindOf, newDurability, type Access, type Corpse, type ItemKind, type ItemView, type Order, type Place, type Repairs, type Slot } from '../shared/items.ts';
import { isMaterial, type Material } from '../shared/materials.ts';
import { isProperty, type Properties } from '../shared/properties.ts';
import type { Point } from '../shared/tiles.ts';

/** How long an item lies on the ground before it vanishes, with everything in it. */
export const GROUND_MS = 60 * 60_000;
/** The same for corpses. */
export const CORPSE_MS = { monster: 5 * 60_000, person: 15 * 60_000 };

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
  /** World time at which it vanishes from the ground; null there too while it is fixed. */
  expires: number | null;
  maker: string | null;
  durability: number | null;
  maximum: number | null;
  /** Null or missing when it is plain. */
  material?: Material | null;
  /** Only for magic items. */
  properties?: Properties | null;
  corpse?: CorpseRecord | null;
  /** Whether it is directly in the bank box of its owner. */
  banked?: boolean;
  /** Set while it is fixed on the ground in a house. */
  fixed?: Access | null;
  vendor?: number | null;
  /** Only for what a vendor sells. */
  price?: number | null;
  /** Whether the price is that of one piece. */
  each?: boolean;
  turned?: number;
  doses?: number;
  /** Only for contracts. */
  repairs?: Repairs | null;
  /** Only for orders. */
  wants?: Order | null;
  /** Only for maps that show something. */
  chart?: Chart | null;
}

export interface CorpseRecord extends Corpse {
  /** World time from which it is no longer only for its owner; null when it always is. */
  until: number | null;
}

export interface Item extends Omit<ItemView, 'chart'> {
  /** All of it, of which others are told little. */
  chart?: Chart;
  expires: number | null;
  corpse?: CorpseRecord;
  /** It grew where it lies and nobody has touched it: it neither vanishes nor is saved. */
  wild?: true;
}

/** What sets a new item apart from others of its kind. */
export type Make = Pick<Item, 'maker' | 'material' | 'properties' | 'repairs' | 'wants' | 'chart'>;

/** Why gold came to be or ceased to exist, and who did it, if anyone. */
export interface Cause {
  who: number | null;
  reason: 'start' | 'purchase' | 'sale' | 'vanished' | 'loot' | 'deleted' | 'lesson' | 'upkeep' | 'fee' | 'rent' | 'guild' | 'order' | 'admin';
}

/** Gold that came to be, or ceased to exist when the amount is negative. */
export interface GoldRecord extends Cause {
  /** World time. */
  time: number;
  amount: number;
}

/** Everything directly in a bag or bank box, or carried and worn by a character. */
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
  /** What is in bank boxes, apart from the rest, so that it weighs nothing and does not go into a corpse. */
  private readonly byBank = new Map<number, Contents>();
  private readonly byBag = new Map<number, Contents>();
  private readonly byVendor = new Map<number, Contents>();
  /** Those on the ground that are not fixed, by how long they may lie there, the first to vanish first. New ones go last. */
  private readonly aging = new Map<number, Set<Item>>();
  /** Those that differ from what `takeChanges` last returned, including removed ones. */
  private readonly changed = new Set<number>();
  /** Since the last call of `takeChanges`. */
  private gold: GoldRecord[] = [];
  private readonly listener: Listener;
  private lastId = 0;

  constructor(records: ItemRecord[], listener: Listener) {
    this.listener = listener;
    for (const record of records.toSorted((a, b) => (a.expires ?? 0) - (b.expires ?? 0))) {
      const { id, kind, amount, expires, maker, durability, maximum, material, properties, corpse, fixed, turned, repairs, wants, doses, chart } = record;
      if (!Object.hasOwn(ITEM_KINDS, kind)) throw new Error(`Item ${id} is of unknown kind "${kind}"`);
      if (material && !isMaterial(material)) throw new Error(`Item ${id} is of unknown material "${material}"`);
      const unknown = Object.keys(properties ?? {}).find((property) => !isProperty(property));
      if (unknown) throw new Error(`Item ${id} has the unknown property "${unknown}"`);
      const item: Item = {
        id, kind, amount, place: placeOf(record), expires,
        ...quality(kind, { maker: maker ?? undefined, material: material ?? undefined, properties: properties ?? undefined, repairs: repairs ?? undefined, wants: wants ?? undefined, chart: chart ?? undefined }),
        ...(durability !== null && { durability, maximum: maximum! }),
        ...(corpse && { corpse }),
        ...(fixed && { fixed }),
        ...(turned && { turned }),
        ...(doses && { doses }),
      };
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

  /** What is directly in the bank box of a character. */
  inBank(owner: number): ReadonlySet<Item> {
    return this.byBank.get(owner)?.items ?? NOTHING;
  }

  inBag(bag: number): ReadonlySet<Item> {
    return this.byBag.get(bag)?.items ?? NOTHING;
  }

  /** The goods and gold of a vendor. */
  withVendor(vendor: number): ReadonlySet<Item> {
    return this.byVendor.get(vendor)?.items ?? NOTHING;
  }

  /** The ids of all vendors that have something. */
  get vendors(): Iterable<number> {
    return this.byVendor.keys();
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

  /** The corpse that an item is or lies in, however deep. */
  corpseAround(item: Item): Item | undefined {
    return this.around(item).find(({ corpse }) => corpse);
  }

  /** The latest corpse of a character that still has something in it. */
  remainsOf(character: number): Item | undefined {
    return [...this.aging.get(CORPSE_MS.person) ?? []]
      .findLast(({ id, corpse }) => corpse!.owner === character && this.inBag(id).size > 0);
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

  /** How many items these are, with all that is inside their bags. */
  count(items: Iterable<Item>): number {
    let count = 0;
    for (const item of items) count += 1 + this.count(this.inBag(item.id));
    return count;
  }

  /** Only gold needs a cause, here and below. */
  create(kind: ItemKind, amount: number, place: Place, time: number, make: Make = {}, cause?: Cause): Item {
    this.logGold(kind, amount, time, cause);
    return this.add(kind, amount, place, time, make);
  }

  /** An empty one, on the ground. */
  createCorpse(corpse: CorpseRecord, place: Place, time: number): Item {
    return this.add('corpse', 1, place, time, {}, corpse);
  }

  /** Something that grows on the ground. */
  sprout(kind: ItemKind, amount: number, place: Place, time: number): Item {
    return this.add(kind, amount, place, time, {}, undefined, true);
  }

  /** Without counting it as new, because it may be split off from something. */
  private add(kind: ItemKind, amount: number, place: Place, time: number, make: Make, corpse?: CorpseRecord, wild = false): Item {
    const item: Item = {
      id: ++this.lastId, kind, amount, place, expires: null, ...quality(kind, make), ...(corpse && { corpse }), ...(wild && { wild }),
    };
    this.byId.set(item.id, item);
    this.arrive(item, null, place, time);
    return item;
  }

  /** Moves some or all of an item; a part becomes an item of its own. */
  move(item: Item, amount: number, to: Place, time: number): void {
    if (amount === item.amount) {
      this.put(item, to, time);
      return;
    }
    this.shrink(item, amount);
    this.add(item.kind, amount, to, time, item);
  }

  /** Moves some or all of a stack onto another that `stacksWith` it. */
  merge(item: Item, amount: number, target: Item, time: number): void {
    if (amount === item.amount) this.remove(item);
    else this.shrink(item, amount);
    this.enlarge(target, amount, time);
  }

  /** Uses up some or all of an item. */
  take(item: Item, amount: number, time: number, cause?: Cause): void {
    this.logGold(item.kind, -amount, time, cause);
    if (amount === item.amount) this.remove(item);
    else this.shrink(item, amount);
  }

  /** Adds new ones to a stack. */
  grow(stack: Item, amount: number, time: number, cause?: Cause): void {
    this.logGold(stack.kind, amount, time, cause);
    this.enlarge(stack, amount, time);
  }

  private enlarge(stack: Item, amount: number, time: number): void {
    this.resize(stack, amount);
    this.put(stack, stack.place, time);
  }

  /** Changes how worn an item is. It is destroyed when nothing is left of either number. */
  setDurability(item: Item, durability: number, maximum: number): void {
    if (durability <= 0 || maximum <= 0) {
      this.remove(item);
      return;
    }
    item.durability = Math.min(durability, maximum);
    item.maximum = maximum;
    this.changed.add(item.id);
    this.listener(item, item.place, item.place);
  }

  /** Fixes an item where it lies, or releases it, which gives it the time of one just put there. */
  fix(item: Item, access: Access | null, time: number): void {
    this.unindex(item);
    if (access) item.fixed = access;
    else delete item.fixed;
    this.arrive(item, item.place, item.place, time);
  }

  /** Sets how many hits the poison on a blade lasts for. */
  setDoses(item: Item, doses: number): void {
    if (doses > 0) item.doses = doses;
    else delete item.doses;
    this.changed.add(item.id);
    this.listener(item, item.place, item.place);
  }

  /** Changes what a map shows. */
  setChart(item: Item, chart: Chart): void {
    item.chart = chart;
    this.changed.add(item.id);
    this.listener(item, item.place, item.place);
  }

  /** Counts what was handed in for an order. */
  setFilled(item: Item, filled: number): void {
    item.wants = { ...item.wants!, filled };
    this.changed.add(item.id);
    this.listener(item, item.place, item.place);
  }

  /** Turns an item by a quarter. */
  turn(item: Item): void {
    item.turned = ((item.turned ?? 0) + 1) % 4;
    this.changed.add(item.id);
    this.listener(item, item.place, item.place);
  }

  removeExpired(time: number): void {
    for (const sameLifetime of this.aging.values()) {
      for (const item of sameLifetime) {
        if (item.expires! > time) break;
        this.destroy(item, time, { who: null, reason: 'vanished' });
      }
    }
  }

  /** Destroys what a character has, and its corpses with what is left in them. */
  removeAllOf(character: number, time: number): void {
    const corpses = [...this.aging.get(CORPSE_MS.person) ?? []].filter(({ corpse }) => corpse!.owner === character);
    for (const item of [...this.ownedBy(character), ...this.inBank(character), ...corpses]) this.destroy(item, time, { who: character, reason: 'deleted' });
  }

  /** Replaces a name wherever items show it. */
  rename(from: string, to: string): void {
    for (const item of this.byId.values()) {
      const { corpse } = item;
      if (item.maker !== from && corpse?.name !== from && corpse?.heir !== from) continue;
      if (item.maker === from) item.maker = to;
      if (corpse?.of === 'person' && corpse.name === from) corpse.name = to;
      if (corpse?.heir === from) corpse.heir = to;
      this.changed.add(item.id);
      this.listener(item, item.place, item.place);
    }
  }

  /** Destroys an item and everything in it. */
  private destroy(item: Item, time: number, cause: Cause): void {
    const log = (each: Item) => {
      this.logGold(each.kind, -each.amount, time, cause);
      for (const inside of this.inBag(each.id)) log(inside);
    };
    log(item);
    this.remove(item);
  }

  /** Every creation and destruction of gold comes through here. Moving it, or splitting a pile, is neither. */
  private logGold(kind: ItemKind, amount: number, time: number, cause?: Cause): void {
    if (kind !== 'gold') return;
    if (!cause) throw new Error('Gold cannot come or go without a cause');
    this.gold.push({ ...cause, time, amount });
  }

  /** What changed since the last call, as it is now, and the ids of what no longer exists. */
  takeChanges(): { items: ItemRecord[]; removed: number[]; gold: GoldRecord[] } {
    const items: ItemRecord[] = [];
    const removed: number[] = [];
    for (const id of this.changed) {
      const item = this.byId.get(id);
      if (item?.wild) continue;
      if (item) items.push(record(item));
      else removed.push(id);
    }
    this.changed.clear();
    const { gold } = this;
    this.gold = [];
    return { items, removed, gold };
  }

  private put(item: Item, to: Place, time: number): void {
    const from = item.place;
    this.unindex(item);
    this.arrive(item, from, to, time);
  }

  private arrive(item: Item, from: Place | null, to: Place, time: number): void {
    item.place = to;
    if (from) delete item.wild;
    item.expires = to.in === 'ground' && ages(item) ? time + lifetimeOf(item) : null;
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
      if (!ages(item)) return;
      const lifetime = lifetimeOf(item);
      const aging = this.aging.get(lifetime);
      if (aging) aging.add(item);
      else this.aging.set(lifetime, new Set([item]));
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
      if (ages(item)) this.aging.get(lifetimeOf(item))!.delete(item);
      return;
    }
    this.addWeight(place, -this.weigh(item));
    const [index, key] = this.contentsOf(place);
    const { items } = index.get(key)!;
    items.delete(item);
    if (items.size === 0) index.delete(key);
  }

  private contentsOf(place: Exclude<Place, { in: 'ground' }>): [Map<number, Contents>, number] {
    if (place.in === 'bag') return [this.byBag, place.bag];
    if (place.in === 'vendor') return [this.byVendor, place.vendor];
    return [place.in === 'bank' ? this.byBank : this.byOwner, place.owner];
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

/** Whether an item on the ground vanishes some day. */
function ages({ fixed, wild }: Item): boolean {
  return !fixed && !wild;
}

function lifetimeOf({ corpse }: Item): number {
  return !corpse ? GROUND_MS : corpse.of === 'person' ? CORPSE_MS.person : CORPSE_MS.monster;
}

function tileKey({ x, y }: Point): number {
  return y * 2 ** 20 + x;
}

function placeOf({ owner, bag, slot, x, y, z, banked, vendor, price, each }: ItemRecord): Place {
  if (bag !== null) return { in: 'bag', bag, x, y };
  if (vendor) return { in: 'vendor', vendor, price: price ?? null, each: each ?? false };
  if (owner === null) return { in: 'ground', x, y, z };
  if (banked) return { in: 'bank', owner, x, y };
  return slot === null ? { in: 'pack', owner, x, y } : { in: 'worn', owner, slot };
}

/** What an item is like when it is new. */
function quality(kind: ItemKind, { maker, material, properties, repairs, wants, chart }: Make): Pick<Item, keyof Make | 'durability' | 'maximum'> {
  const durability = newDurability(kind, maker !== undefined, material, properties);
  return { ...(maker && { maker }), ...(material && { material }), ...(properties && { properties }), ...(repairs && { repairs }), ...(wants && { wants }), ...(chart && { chart }), ...(durability && { durability, maximum: durability }) };
}

function record({ id, kind, amount, place, expires, maker, material, properties, durability, maximum, corpse, fixed, turned, repairs, wants, doses, chart }: Item): ItemRecord {
  return {
    id, kind, amount, expires, maker: maker ?? null, material: material ?? null, properties: properties ?? null,
    durability: durability ?? null, maximum: maximum ?? null, corpse: corpse ?? null,
    owner: null, bag: null, slot: null, x: 0, y: 0, z: 0, banked: place.in === 'bank', fixed: fixed ?? null, vendor: null, price: null, each: false, turned: turned ?? 0, repairs: repairs ?? null, wants: wants ?? null, doses: doses ?? 0, chart: chart ?? null,
    ...withoutKind(place),
  };
}

function withoutKind({ in: _, ...place }: Place): Omit<Place, 'in'> {
  return place;
}
