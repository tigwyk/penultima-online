import { RECIPES, isCraftable, materialsOf, repairCost, whyNotRepair, type Craftable } from '../shared/crafting.ts';
import { canWorkOn } from '../shared/gathering.ts';
import type { ItemKind, ItemView } from '../shared/items.ts';
import type { ClientMessage, ServerMessage } from '../shared/protocol.ts';
import { WEAPONS } from '../shared/combat.ts';
import { LOTS, SELLS, SHOP_REACH, offerFor, type Ware } from '../shared/shop.ts';
import type { Point } from '../shared/tiles.ts';
import { sightOf, type WorldMap } from '../shared/world-map.ts';
import { canReach, distance, distancesTo, hasLine, type Terrain } from '../shared/world.ts';

/** How far from home a bot looks for a rock or tree of its own. */
const DIG_RANGE = 12;
const TOWN_EVERY_MS = 180_000;
/** An attempt at gathering takes 2 seconds, so this allows for two or three. */
const DIG_MS = 5_500;
const TRADE_MS = 8_000;
/** Longest wait for an answer that should come after one attempt. */
const WORK_MS = 3_000;
const TOOLS: ItemKind[] = ['pickaxe', 'axe'];
/** What fighters keep for themselves. */
const GEAR: ItemKind[] = ['sword', 'shield', 'bow', 'armour', 'bandage', 'arrow'];
const WEARS = { worker: [], warrior: ['sword', 'shield', 'armour'], archer: ['bow', 'armour'] } as const satisfies Record<string, ItemKind[]>;
/** How far a fighter goes for a monster or a corpse. */
const HUNT_RANGE = 10;
/** A little less than a bow can do, because the target moves. */
const SHOOT_RANGE = WEAPONS.bow!.range - 1;
const CRAFTS = ['pickaxe', 'axe', 'sword'] as const satisfies Craftable[];

/** How often each thing was really done, by all bots together. */
export type Tally = Record<
  'taken' | 'dropped' | 'stowed' | 'gathered' | 'smelted' | 'crafted' | 'repaired' | 'bought' | 'sold' | 'traded'
  | 'struck' | 'shot' | 'killed' | 'looted' | 'healed' | 'died' | 'returned' | 'recovered', number
> & { refused: Record<string, number>; tradesEnded: Record<string, number> };

export function newTally(): Tally {
  return {
    taken: 0, dropped: 0, stowed: 0, gathered: 0, smelted: 0, crafted: 0, repaired: 0, bought: 0, sold: 0, traded: 0,
    struck: 0, shot: 0, killed: 0, looted: 0, healed: 0, died: 0, returned: 0, recovered: 0,
    refused: {}, tradesEnded: {},
  };
}

/** What a bot is given to live by, besides its home. */
export interface Work {
  town: Town;
  tally: Tally;
  /** Fighters hunt around their home. Workers, which is the default, only strike back. */
  role?: 'worker' | 'warrior' | 'archer';
  /** With a partner, it does nothing but exchange suits of armour, over and over. */
  partner?: { name: string; asks: boolean };
  /** Where it begins, as if it had just come there. */
  start?: 'home' | 'smithy' | 'shop';
}

export interface Place {
  tile: Point;
  /** Steps left from every tile, by `y * size + x`. */
  route: Int32Array;
}

const places = new Map<number, Place>();

/** The way to a tile, worked out once for all bots. There is only one map. */
export function placeAt(map: WorldMap, tile: Point): Place {
  const key = tile.y * map.size + tile.x;
  let place = places.get(key);
  if (!place) places.set(key, place = { tile, route: distancesTo(map, map.size, tile) });
  return place;
}

/** Where bots work and shop. The same for all. */
export interface Town {
  smithy: Place;
  forge: Point;
  anvil: Point;
  shop: Place;
  healer: Place;
}

export function findTown(map: WorldMap): Town {
  const tiles = Array.from({ length: map.size ** 2 }, (_, i) => ({ x: i % map.size, y: Math.floor(i / map.size) }));
  const forge = tiles.find((tile) => map.workplaceAt(tile) === 'forge')!;
  const anvil = tiles.find((tile) => map.workplaceAt(tile) === 'anvil')!;
  const open = tiles.filter((tile) => map.isOpen(tile));
  return {
    forge, anvil,
    smithy: placeAt(map, open.find((tile) => canWorkOn(map, tile, forge) && canWorkOn(map, tile, anvil))!),
    shop: placeAt(map, open.find((tile) => canReach(map, tile, map.shopkeeper!, SHOP_REACH))!),
    healer: placeAt(map, open.find((tile) => canReach(map, tile, map.healer!, SHOP_REACH))!),
  };
}

/** What a bot does besides walking and talking. It knows only what the server tells its player. */
export class Life {
  /** Set while it goes somewhere in particular. */
  goal: Place | null = null;
  /** Set when it should forget where it was going. */
  urgent = false;
  everReturned = false;
  /** Where to run without a planned route, to a monster or corpse close by. */
  chase: Point | null = null;
  readonly role: NonNullable<Work['role']>;
  private health = 1;
  private maximum = 1;
  private healing = false;
  /** Where its belongings lie. */
  private remains: Point | null = null;
  private triesLeft = 0;
  private readonly foes = new Map<number, Point>();
  private target: number | null = null;
  private lastTarget = 0;
  /** The monster that struck it last, and for how long it minds. */
  private striker = 0;
  private angry = 0;
  /** Corpses it has looked into. */
  private readonly searched = new Set<number>();
  private readonly sight: Terrain;
  private at: NonNullable<Work['start']>;
  private id = 0;
  private readonly items = new Map<number, ItemView>();
  private load = { weight: 0, limit: 1 };
  private wait = Math.random() * 2_000;
  /** How long it still stands where it is. */
  private still = 0;
  private untilTown = Math.random() * TOWN_EVERY_MS;
  /** The move that the server has yet to answer. */
  private asked: 'taken' | 'dropped' | 'stowed' | null = null;
  private digging = false;
  /** On its way to its rock or tree. */
  private toDig = false;
  private trade: Extract<ServerMessage, { type: 'trade' }> | null = null;
  private tradeLeft = 0;
  private offered = false;
  private partnerId = 0;
  private dig: { place: Place; target: Point; tool: ItemKind } | null = null;
  private readonly map: WorldMap;
  private readonly town: Town;
  private readonly home: Place;
  private readonly tally: Tally;
  private readonly send: (message: ClientMessage) => void;
  private readonly partner: Work['partner'];

  constructor(
    { map, name, town, home, tally, send, partner, role = 'worker', start = 'home' }: Work & {
      map: WorldMap; name: string; home: Point; send: (message: ClientMessage) => void;
    },
  ) {
    this.map = map;
    this.town = town;
    this.home = placeAt(map, home);
    this.tally = tally;
    this.send = send;
    this.partner = partner;
    this.at = start;
    this.role = role;
    this.sight = sightOf(map);
    if (!partner && role === 'worker') this.dig = this.findDig(name);
  }

  get standing(): boolean {
    return this.partner !== undefined || this.trade !== null || this.still > 0 || this.at !== 'home';
  }

  /** Lets time pass while the bot is not on its way somewhere. */
  update(delta: number, tile: Point, neighbours: ReadonlyMap<number, Point>): void {
    this.wait -= delta;
    this.still -= delta;
    this.tradeLeft -= delta;
    this.untilTown -= delta;
    this.angry -= delta;
    if (this.wait > 0) return;
    this.chase = null;
    if (this.health === 0) this.seekLife(tile);
    else if (this.trade) this.bargain(this.trade);
    else if (this.partner) {
      this.wait = 200;
      if (this.partner.asks && neighbours.has(this.partnerId)) this.send({ type: 'trade', id: this.partnerId });
    } else if (this.remains) this.recover(tile, this.remains);
    else if (this.dress() || this.fight(tile) || this.loot(tile) || this.heal(tile, neighbours)) this.still = this.chase ? 0 : 500;
    else if (Math.random() < 0.2 && this.askSomeone(tile, neighbours)) this.pause(500, 1_000);
    else if (this.at === 'home') this.liveAtHome(tile);
    else if (this.at === 'smithy') {
      if (!this.smith()) this.travel('shop', this.town.shop);
    } else if (!this.shop()) {
      this.at = 'home';
      this.goal = this.home;
      this.untilTown = TOWN_EVERY_MS;
    }
  }

  receive(message: ServerMessage): void {
    const { tally } = this;
    switch (message.type) {
      case 'welcome':
        this.id = message.id;
        this.items.clear();
        this.trade = this.asked = null;
        this.digging = this.toDig = false;
        this.still = 0;
        this.health = this.maximum = 1;
        this.healing = false;
        this.remains = this.chase = this.target = null;
        this.foes.clear();
        break;
      case 'health':
        if (message.id === this.id) ({ health: this.health, maximum: this.maximum } = message);
        break;
      case 'target':
        this.target = message.id;
        if (message.id) this.lastTarget = message.id;
        break;
      case 'swing':
        if (message.id === this.id) tally[message.shot ? 'shot' : 'struck']++;
        if (message.target !== this.id) break;
        this.striker = message.id;
        this.angry = 5_000;
        break;
      case 'step':
        if (message.id < 0) this.foes.set(message.id, message);
        break;
      case 'leave':
        if (message.died && message.id === this.lastTarget) tally.killed++;
        this.foes.delete(message.id);
        break;
      case 'ghost':
        if (message.id !== this.id) break;
        tally[message.ghost ? 'died' : 'returned']++;
        this.everReturned ||= !message.ghost;
        this.urgent = true;
        this.wait = this.still = 0;
        break;
      case 'remains':
        if (this.remains && !message.at && message.left === 0 && this.triesLeft < 5) tally.recovered++;
        this.remains = message.at;
        this.triesLeft = 5;
        break;
      case 'offerLife':
        this.urgent = true;
        this.wait = this.still = message.name ? 11_000 : 0;
        if (message.name) this.send({ type: 'answer', yes: true });
        break;
      case 'healed':
        if (message.id === this.id && message.amount > 0) tally.healed++;
        if (message.id === this.id) this.healing = false;
        break;
      case 'healing':
        if (message.id === this.id) this.healing = true;
        break;
      case 'healingEnded':
        this.healing = false;
        break;
      case 'opened':
        if (this.items.get(message.id)?.corpse?.of !== 'person') tally.looted++;
        break;
      case 'enter':
        if (message.monster) this.foes.set(message.id, message);
        if (message.name === this.partner?.name) this.partnerId = message.id;
        break;
      case 'items':
        for (const item of message.items) {
          if (this.digging && item.place.in === 'pack' && (item.kind === 'ore' || item.kind === 'log')) tally.gathered++;
          this.items.set(item.id, item);
        }
        break;
      case 'gone':
        for (const id of message.ids) this.items.delete(id);
        break;
      case 'load':
        this.load = message;
        if (this.asked) tally[this.asked]++;
        this.asked = null;
        break;
      case 'refused':
        tally.refused[message.reason] = (tally.refused[message.reason] ?? 0) + 1;
        this.asked = null;
        break;
      case 'rest':
        if (message.id !== this.id) break;
        this.digging = false;
        this.still = Math.min(this.still, 0);
        this.wait = Math.min(this.wait, 200);
        break;
      case 'made':
        if (message.result !== 'failed') tally[message.kind === 'ingot' ? 'smelted' : 'crafted']++;
        break;
      case 'repaired':
        tally.repaired++;
        break;
      case 'bought':
      case 'sold':
        tally[message.type]++;
        break;
      case 'trade':
        if (this.trade?.state !== message.state) {
          this.tradeLeft = TRADE_MS;
          this.offered = false;
        }
        this.trade = message;
        this.digging = false;
        this.pause(100, 600);
        break;
      case 'tradeEnded':
        this.trade = null;
        tally.tradesEnded[message.reason] = (tally.tradesEnded[message.reason] ?? 0) + 0.5; // both are told
        if (message.reason === 'done') tally.traded += 0.5;
        this.pause(100, 1_000);
        break;
    }
  }

  private pause(least: number, most: number): void {
    this.wait = least + Math.random() * (most - least);
  }

  private travel(to: 'smithy' | 'shop', goal: Place): void {
    this.at = to;
    this.goal = goal;
    this.pause(200, 1_000);
  }

  private get pack(): ItemView[] {
    return [...this.items.values()].filter(({ place }) => place.in === 'pack');
  }

  /** All but one of each tool, which it needs. */
  private get goods(): ItemView[] {
    if (this.role !== 'worker') return this.pack.filter(({ kind }) => !GEAR.includes(kind));
    const kept = new Set<ItemKind>();
    return this.pack.filter(({ kind }) => !TOOLS.includes(kind) || kept.size === kept.add(kind).size);
  }

  private seekLife(tile: Point): void {
    this.wait = 500;
    if (canReach(this.map, tile, this.map.healer!, SHOP_REACH)) this.send({ type: 'healer' });
    else this.goal = this.town.healer;
    this.at = 'home';
  }

  /** Back for what it lost, but not before it is a little stronger. */
  private recover(tile: Point, remains: Point): void {
    this.at = 'home';
    this.wait = this.still = 500;
    if (this.health < this.maximum * 0.6 && canReach(this.map, tile, this.map.healer!, SHOP_REACH)) return;
    const corpse = [...this.items.values()].find(({ corpse: who, place }) => who?.of === 'person' && who.owner === this.id
      && place.in === 'ground' && place.x === remains.x && place.y === remains.y);
    if (corpse && canReach(this.map, tile, remains)) {
      this.send({ type: 'open', id: corpse.id });
      this.send({ type: 'takeAll', id: corpse.id });
      if (--this.triesLeft === 0) this.remains = null;
    } else this.goal = { tile: remains, route: distancesTo(this.map, this.map.size, remains) };
    this.untilTown = Math.max(this.untilTown, 30_000);
  }

  private dress(): boolean {
    const worn = new Set([...this.items.values()].filter(({ place }) => place.in === 'worn').map(({ kind }) => kind));
    const wanted: readonly ItemKind[] = WEARS[this.role];
    const item = this.pack.find(({ kind }) => wanted.includes(kind) && !worn.has(kind));
    if (item) this.send({ type: 'move', id: item.id, amount: 1, to: { in: 'worn' } });
    this.wait = 300;
    return item !== undefined;
  }

  private fight(tile: Point): boolean {
    const hunts = this.role !== 'worker' && this.at === 'home';
    const near = ([id, at]: [number, Point]) => (id === this.striker && this.angry > 0)
      || (hunts && distance(tile, at) <= HUNT_RANGE && hasLine(this.sight, tile, at));
    const [foe] = [...this.foes].filter(near).sort((a, b) => distance(tile, a[1]) - distance(tile, b[1]));
    if (!foe) return false;
    const [id, at] = foe;
    if (this.target !== id) this.send({ type: 'attack', id });
    this.bindUp();
    if (this.role === 'archer' ? distance(tile, at) > SHOOT_RANGE || !hasLine(this.sight, tile, at) : distance(tile, at) > 1) this.chase = at;
    return true;
  }

  private loot(tile: Point): boolean {
    if (this.role === 'worker') return false;
    for (const { id, corpse, place } of this.items.values()) {
      if (!corpse || corpse.of === 'person' || corpse.owner !== this.id || place.in !== 'ground') continue;
      if (this.searched.has(id) || distance(tile, place) > HUNT_RANGE) continue;
      if (canReach(this.map, tile, place)) {
        this.searched.add(id);
        this.send({ type: 'open', id });
        this.send({ type: 'takeAll', id });
      } else this.chase = place;
      return true;
    }
    return false;
  }

  /** Itself, or now and then whoever is close, who may be well. */
  private heal(tile: Point, neighbours: ReadonlyMap<number, Point>): boolean {
    if (this.role === 'worker') return false;
    if (this.healing || this.bindUp()) return true;
    const near = Math.random() < 0.05 && pick([...neighbours].filter(([, other]) => canReach(this.map, tile, other)));
    if (near && this.pack.some(({ kind }) => kind === 'bandage')) this.send({ type: 'bandage', id: near[0] });
    return Boolean(near);
  }

  private bindUp(): boolean {
    if (this.healing || this.health > this.maximum * 0.7 || !this.pack.some(({ kind }) => kind === 'bandage')) return false;
    this.send({ type: 'bandage', id: this.id });
    return true;
  }

  private liveAtHome(tile: Point): void {
    if (this.toDig) {
      this.toDig = false;
      this.gather(tile);
      return;
    }
    this.pause(500, 2_500);
    const heavy = this.load.weight > this.load.limit / 2;
    if (this.role !== 'worker') {
      if (this.untilTown <= 0 || heavy) this.travel('shop', this.town.shop);
      else if (Math.random() < 0.3) this.take(tile);
      return;
    }
    if (this.untilTown <= 0 || heavy) {
      this.travel('smithy', this.town.smithy);
      return;
    }
    const item = pick(this.goods);
    const choice = Math.random();
    if (choice < 0.35) this.take(tile);
    else if (choice < 0.6) {
      if (item) this.move(item, { in: 'ground', x: tile.x, y: tile.y }, 'dropped');
    } else if (choice < 0.7) {
      const bag = pick(this.pack.filter(({ kind }) => kind === 'bag'));
      if (bag && item && bag !== item) this.move(item, { in: 'bag', id: bag.id, at: null }, 'stowed');
    } else this.gather(tile);
  }

  private take(tile: Point): void {
    const near = [...this.items.values()].filter(({ corpse, place }) => !corpse && place.in === 'ground' && canReach(this.map, tile, place));
    const item = pick(near);
    if (item) this.move(item, { in: 'pack', at: null }, 'taken');
  }

  private move(item: ItemView, to: Extract<ClientMessage, { type: 'move' }>['to'], what: NonNullable<Life['asked']>): void {
    this.asked = what;
    this.send({ type: 'move', id: item.id, amount: someOf(item), to });
  }

  private gather(tile: Point): void {
    if (!this.dig) return;
    const { place, target, tool } = this.dig;
    const item = this.pack.find(({ kind }) => kind === tool);
    if (!item) return;
    if (tile.x !== place.tile.x || tile.y !== place.tile.y) {
      this.goal = place;
      this.toDig = true;
      this.wait = 0;
      this.still = 100; // or it would take a step away on arriving
      return;
    }
    this.send({ type: 'use', id: item.id, ...target });
    this.digging = true;
    this.wait = this.still = DIG_MS;
  }

  private smith(): boolean {
    this.wait = WORK_MS;
    const have = (kind: ItemKind) => this.pack.filter((item) => item.kind === kind).reduce((sum, { amount }) => sum + amount, 0);
    const ore = this.pack.find(({ kind, amount }) => kind === 'ore' && amount >= 2);
    if (ore) {
      this.send({ type: 'use', id: ore.id, ...this.town.forge });
      this.wait = 20_000; // all of it, until the server says that nothing is left
      return true;
    }
    const worn = this.pack.find((item) => whyNotRepair(item) === null && isCraftable(item.kind)
      && have('ingot') >= repairCost(item.kind).ingots);
    const craft = pick(CRAFTS.filter((kind) => RECIPES[kind].task.from <= 20
      && materialsOf(kind).every(([material, amount]) => have(material) >= amount)));
    if (worn) this.send({ type: 'repair', id: worn.id, ...this.town.anvil });
    else if (craft) this.send({ type: 'craft', kind: craft, ...this.town.anvil });
    return Boolean(worn || craft);
  }

  private shop(): boolean {
    this.pause(300, 800);
    const gold = this.pack.find(({ kind }) => kind === 'gold')?.amount ?? 0;
    if (this.role !== 'worker' && this.supply(gold)) return true;
    const missing = this.role === 'worker' && TOOLS.find((tool) => !this.pack.some(({ kind }) => kind === tool)) as Ware | undefined | false;
    if (missing && gold >= SELLS[missing]) {
      this.send({ type: 'buy', kind: missing, amount: 1 });
      return true;
    }
    const item = pick(this.goods.filter((good) => offerFor(good) !== null));
    if (item) {
      this.send({ type: 'sell', id: item.id, amount: item.amount });
      return true;
    }
    if (this.role !== 'worker') return false;
    const bags = this.pack.filter(({ kind }) => kind === 'bag').length;
    if (gold >= SELLS.bag && bags < 3) this.send({ type: 'buy', kind: 'bag', amount: 1 });
    else if (gold >= 10) this.send({ type: 'buy', kind: 'arrow', amount: 5 });
    return false;
  }

  private supply(gold: number): boolean {
    const have = (wanted: ItemKind) => [...this.items.values()]
      .filter(({ kind, place }) => kind === wanted && place.in !== 'ground' && place.in !== 'bag').reduce((sum, { amount }) => sum + amount, 0);
    const wanted: [Ware, number][] = [['bandage', 20], ...(this.role === 'archer' ? [['bow', 1], ['arrow', 40]] as [Ware, number][] : [])];
    for (const [kind, enough] of wanted) {
      const amount = Math.min(enough - have(kind), Math.floor(gold / SELLS[kind]) * (LOTS[kind] ?? 1));
      if (amount <= 0) continue;
      this.send({ type: 'buy', kind, amount });
      return true;
    }
    return false;
  }

  private askSomeone(tile: Point, neighbours: ReadonlyMap<number, Point>): boolean {
    const near = pick([...neighbours].filter(([, other]) => canReach(this.map, tile, other)));
    if (near) this.send({ type: 'trade', id: near[0] });
    return near !== undefined;
  }

  private bargain({ id, state, version, yours }: NonNullable<Life['trade']>): void {
    this.pause(200, 900);
    const stranger = this.partner && id !== this.partnerId;
    if (this.tradeLeft <= 0 || stranger || (state === 'asked' && !this.partner && Math.random() < 0.1)) this.send({ type: 'cancel' });
    else if (state === 'asked') this.send({ type: 'trade', id });
    else if (state === 'open' && !this.offered) {
      this.offered = true;
      const item = this.partner ? this.pack.find(({ kind }) => kind === 'armour') : pick(this.goods);
      if (item) this.send({ type: 'offer', id: item.id, amount: someOf(item) });
    } else if (state === 'open' && !yours.accepted) {
      if (!this.partner && Math.random() < 0.15) this.offered = false; // on second thoughts
      this.send({ type: 'accept', version });
    }
  }

  /** A rock or tree close to home, always the same for the same name, and a tile from which to work on it. */
  private findDig(name: string): Life['dig'] {
    const { home, map } = this;
    const near = (range: number, { x, y }: Point) => Array.from({ length: (2 * range + 1) ** 2 }, (_, i) => ({
      x: x - range + (i % (2 * range + 1)), y: y - range + Math.floor(i / (2 * range + 1)),
    })).filter((tile) => tile.x >= 0 && tile.y >= 0 && tile.x < map.size && tile.y < map.size);
    const targets = near(DIG_RANGE, home.tile).filter((tile) => ['rock', 'tree'].includes(map.workplaceAt(tile) ?? ''));
    const first = [...name].reduce((n, letter) => n * 31 + letter.charCodeAt(0), 7) % targets.length;
    for (const target of [...targets.slice(first), ...targets.slice(0, first)]) {
      const tile = near(1, target).find((side) => {
        const steps = home.route[side.y * map.size + side.x]!;
        return steps >= 0 && steps <= 2 * DIG_RANGE && canWorkOn(map, side, target);
      });
      if (tile) {
        const tool = map.workplaceAt(target) === 'rock' ? 'pickaxe' : 'axe';
        return { place: placeAt(map, tile), target, tool };
      }
    }
    return null;
  }
}

/** All of a small thing, or a handful of a stack: enough of anything would keep a bot from walking. */
function someOf({ amount }: ItemView): number {
  return Math.random() < 0.5 && amount <= 10 ? amount : 1 + Math.floor(Math.random() * Math.min(amount, 10));
}

function pick<T>(from: readonly T[]): T | undefined {
  return from[Math.floor(Math.random() * from.length)];
}
