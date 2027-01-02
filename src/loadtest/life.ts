import { pieceOf } from '../shared/armour.ts';
import { RECIPES, choicesFor, isCraftable, meeting, needsOf, recycled, repairCost, taskOf, whyNotRepair, type Craftable, type Need } from '../shared/crafting.ts';
import { DIG_MS as UNEARTH_MS, DRAW_MS, isTreasureMap } from '../shared/charts.ts';
import { FISH, LINE_REACH, canCast } from '../shared/fishing.ts';
import { canWorkOn, type Workplace } from '../shared/gathering.ts';
import { ACCESS, BANK_BOX, kindOf, type ItemKind, type ItemView } from '../shared/items.ts';
import { isLawless } from '../shared/lawless.ts';
import { MATERIALS, rankOf, type Material } from '../shared/materials.ts';
import { kindOfMonster, type MonsterKind } from '../shared/monsters.ts';
import { CHEST_PICK_MS } from '../shared/locks.ts';
import { DOSES, DRINK_MS, POTIONS, isPotion, takesPoison, type Potion } from '../shared/potions.ts';
import { DEEDS, areaOf, type HouseView, type Site, type VendorView } from '../shared/houses.ts';
import type { ClientMessage, ServerMessage } from '../shared/protocol.ts';
import { SHIELDS, WEAPONS, knownMove } from '../shared/combat.ts';
import { MOVES, MOVE_MANA } from '../shared/moves.ts';
import { wornSet } from '../shared/sets.ts';
import { LOTS, SELLS, SHOP_REACH, offerFor, type Ware } from '../shared/shop.ts';
import { HERBS, SPELL_RANGE, SPELLS, isForPeople, isHerb, type Spell } from '../shared/spells.ts';
import { LESSON_MOST, noSkills, type Skill } from '../shared/skills.ts';
import { TRY_MS } from '../shared/stealth.ts';
import type { Point } from '../shared/tiles.ts';
import { contains, sightOf, tilesIn, type WorldMap } from '../shared/world-map.ts';
import { canReach, distance, distancesTo, hasLine, type Terrain } from '../shared/world.ts';
import type { GuildWork } from './guildsman.ts';
import type { Talk } from './talk.ts';

/** How far from home a bot looks for a rock or tree of its own. */
const DIG_RANGE = 12;
const TOWN_EVERY_MS = 180_000;
/** An attempt at gathering takes 2 seconds, so this allows for two or three. */
const DIG_MS = 5_500;
const BANK_ERRANDS = 8;
const TRADE_MS = 8_000;
/** With less time left after a notice, a renter stays to the end and pays its rent, which the test with kills must see. */
const MOVES_OUT_MS = 3_600_000;
/** Longest wait for an answer that should come after one attempt. */
const WORK_MS = 3_000;
/** How far from home a worker goes to fish, how likely it does so each time it could, how long it stays, and how long it takes to notice a bite. */
const FISH_RANGE = 20;
const FISH_CHANCE = 0.3;
const FISH_MS = 30_000;
const NOTICE_MS = [300, 2_000] as const;
const TOOLS = ['pickaxe', 'axe', 'hammer', 'tinkertools', 'saw', 'sewingkit', 'mortar', 'fishingrod'] as const satisfies Ware[];
/** What fighters keep for themselves. */
const GEAR: ItemKind[] = ['buckler', 'woodenshield', 'shield', 'heater', 'bow', 'bandage', 'arrow', 'spellbook', ...HERBS, ...Object.keys(POTIONS) as Potion[], 'poisonpotion'];
/** What an alchemist keeps so much of. */
const BREWING: [Ware, number][] = [['bottle', 10], ...HERBS.map((herb): [Ware, number] => [herb, 15])];
/** What fighters fight with. Each has a favourite, which it looks for on the ground. */
export const ARMS = Object.keys(WEAPONS) as ItemKind[];
export const MELEE = ARMS.filter((kind) => WEAPONS[kind]!.range === 1);
export const RANGED = ARMS.filter((kind) => !MELEE.includes(kind));
/** How far a fighter goes for a monster or a corpse. */
const HUNT_RANGE = 10;
const CRAFTS = ['dagger', 'mace', 'sword', 'waraxe', 'warhammer', 'rapier', 'katana', 'spear', 'buckler', 'shield', 'heater', 'ringgloves', 'ringsleeves', 'ringleggings', 'ringtunic', 'chaincoif', 'chainleggings', 'chaintunic', 'tinkertools', 'sewingkit', 'saw', 'lockpick', 'practicelock', 'pen', 'pickaxe', 'axe', 'arrow', 'staff', 'bow', 'crossbow', 'woodenshield',
  'cloth', 'bandage', 'bag', 'leathercap', 'leathergloves', 'leathergorget', 'leathersleeves', 'leatherleggings', 'leathertunic', 'studdedgorget', 'studdedgloves', 'studdedsleeves', 'studdedleggings', 'studdedtunic', 'curepotion', 'healingpotion', 'manapotion', 'poisonpotion'] as const satisfies Craftable[];

/** Only animals have these. */
const SPOILS: ItemKind[] = ['hide', 'wool', 'feather'];

/** How often each thing was really done, by all bots together. */
export type Tally = Record<
  'taken' | 'dropped' | 'stowed' | 'banked' | 'withdrawn' | 'gathered' | 'smelted' | 'crafted' | 'tinkered' | 'carved' | 'arrowsMade' | 'sewn' | 'repaired' | 'recycled' | 'bought' | 'sold' | 'traded'
  | 'taught' | 'skinned' | 'foundBetter' | 'workedBetter' | 'dressed' | 'blocked' | 'parryingRose' | 'struck' | 'shot' | 'killed' | 'looted' | 'healed' | 'died' | 'returned' | 'recovered' | 'deerKilled' | 'toldOfHungryWolves'
  | 'spellsHit' | 'spellsHealed' | 'spellsLost' | 'herbsPicked'
  | 'brewed' | 'drunk' | 'coated' | 'poisoned' | 'cured' | 'foesPoisoned'
  | 'locksPicked' | 'lockpicksBroken'
  | 'fishCaught' | 'fishLost'
  | 'mapsDrawn' | 'mapsRead' | 'chestsDugUp' | 'treasuresOpened'
  | 'struckInSet' | 'magicWorn' | 'goldenStruck' | 'drakeStruck' | 'breathsDrawn'
  | 'hid' | 'foundHidden' | 'trailsFollowed'
  | 'wavesBeaten' | 'championsRisen' | 'championsFallen' | 'spoilsShared'
  | 'peopleStruck' | 'peopleKilled' | 'crimes' | 'reported' | 'robbed' | 'starmetalDug' | 'broughtBackByHermit', number
> & { /** Blows and shots with each weapon. */ foughtWith: Record<string, number>; moves: Record<string, number>; refused: Record<string, number>; tradesEnded: Record<string, number> };

export function newTally(): Tally {
  return {
    taken: 0, dropped: 0, stowed: 0, banked: 0, withdrawn: 0, gathered: 0, smelted: 0, crafted: 0, tinkered: 0, carved: 0, arrowsMade: 0, sewn: 0, repaired: 0, recycled: 0, bought: 0, sold: 0, traded: 0, taught: 0, skinned: 0, foundBetter: 0, workedBetter: 0, dressed: 0, blocked: 0, parryingRose: 0,
    struck: 0, shot: 0, killed: 0, looted: 0, healed: 0, died: 0, returned: 0, recovered: 0, deerKilled: 0, toldOfHungryWolves: 0,
    spellsHit: 0, spellsHealed: 0, spellsLost: 0, herbsPicked: 0,
    brewed: 0, drunk: 0, coated: 0, poisoned: 0, cured: 0, foesPoisoned: 0,
    locksPicked: 0, lockpicksBroken: 0,
    fishCaught: 0, fishLost: 0,
    mapsDrawn: 0, mapsRead: 0, chestsDugUp: 0, treasuresOpened: 0,
    struckInSet: 0, magicWorn: 0, goldenStruck: 0, drakeStruck: 0, breathsDrawn: 0,
    hid: 0, foundHidden: 0, trailsFollowed: 0,
    wavesBeaten: 0, championsRisen: 0, championsFallen: 0, spoilsShared: 0,
    peopleStruck: 0, peopleKilled: 0, crimes: 0, reported: 0, robbed: 0, starmetalDug: 0, broughtBackByHermit: 0,
    foughtWith: Object.fromEntries(Object.keys(WEAPONS).map((kind) => [kind, 0])), moves: Object.fromEntries(Object.keys(MOVES).map((move) => [move, 0])), refused: {}, tradesEnded: {},
  };
}

/** What a bot is given to live by, besides its home. */
export interface Work {
  town: Town;
  tally: Tally;
  /** Fighters hunt around their home. Workers, which is the default, only strike back. */
  role?: 'worker' | 'warrior' | 'archer' | 'mage';
  /** What a fighter likes best. */
  favourite?: ItemKind;
  /** With a partner, it does nothing but exchange plate tunics, over and over. */
  partner?: { name: string; asks: boolean; /** Instead of tunics, a house against all the gold that the other has. */ sells?: boolean };
  /** With a site, it does nothing but build a house there and take it down, over and over, as long as it has deeds. */
  site?: Site;
  /** In a house of its own or of a friend, it does nothing but put helms and gold into the bag there, take them out, and fix and release what lies there. The owner also sells them at the vendor there, and the friend buys them. */
  keeper?: Kept;
  /** How many times slower than usual keepers and builders are, who otherwise do far more in a second than any player. */
  slower?: number;
  /** It does nothing but write repair contracts and repair worn swords with them at the anvil. */
  mender?: boolean;
  /** At the shopkeeper, it does nothing but take daggers out of its bag and hand them in for its orders. */
  filler?: boolean;
  /** At a camp close to treasure: one reads maps, digs and fights the guardians, and the other draws maps and opens what was dug up. */
  seeker?: 'digs' | 'opens';
  /** It lives in the Lawless Lands, never leaves, and attacks and robs whoever comes close to its home. */
  robber?: boolean;
  /** It fights at the altar or the drake and never leaves. */
  slayer?: boolean;
  /** It works on rocks only. In between it hides, and looks for others who do. */
  miner?: boolean;
  /** With a house that will collapse, it waits for that and then takes what it can from there. */
  looter?: { site: Site; taken: number };
  /** Whether it also writes to others alone, mutes and reports them, and may be kicked. */
  talk?: { bots: number; talk: Talk };
  /** What it does in guilds. */
  guild?: GuildWork;
  /** Where it begins, as if it had just come there. */
  start?: 'home' | 'smithy' | 'shop' | 'bank';
}

export const newKept = (): Kept => ({ fixed: 0, released: 0, putIn: 0, takenOut: 0, paid: 0, stocked: 0, unstocked: 0, bought: 0, collected: 0, rented: 0, noticed: 0, rentCollected: 0, turned: 0, furnished: 0 });

/** What all keepers together did. */
export interface Kept {
  fixed: number;
  released: number;
  putIn: number;
  takenOut: number;
  /** Weeks of upkeep. */
  paid: number;
  /** Given to a vendor and taken back. */
  stocked: number;
  unstocked: number;
  bought: number;
  /** How many times gold was. */
  collected: number;
  rented: number;
  noticed: number;
  rentCollected: number;
  turned: number;
  furnished: number;
}

export interface Place {
  tile: Point;
  /** Steps left from every tile, by `y * size + x`. */
  route: Int32Array;
}

const places = new WeakMap<WorldMap, Map<number, Place>>();

/** The way to a tile, worked out once for all bots. */
export function placeAt(map: WorldMap, tile: Point): Place {
  const key = tile.y * map.size + tile.x;
  let known = places.get(map);
  if (!known) places.set(map, known = new Map());
  let place = known.get(key);
  if (!place) known.set(key, place = { tile, route: distancesTo(map, map.size, tile) });
  return place;
}

/** Where bots work and shop. The same for all. */
export interface Town {
  smithy: Place;
  workshop: Place;
  forge: Point;
  /** Where each thing the bots craft is made and repaired. */
  stations: Map<Workplace, Point>;
  shop: Place;
  bank: Place;
  healer: Place;
  hermit: Place;
}

export function findTown(map: WorldMap): Town {
  const tiles = Array.from({ length: map.size ** 2 }, (_, i) => ({ x: i % map.size, y: Math.floor(i / map.size) }));
  const forge = tiles.find((tile) => map.workplaceAt(tile) === 'forge')!;
  const anvil = tiles.find((tile) => map.workplaceAt(tile) === 'anvil')!;
  const bench = tiles.find((tile) => map.workplaceAt(tile) === 'workbench')!;
  const loom = tiles.find((tile) => map.workplaceAt(tile) === 'loom')!;
  const table = tiles.find((tile) => map.workplaceAt(tile) === 'alchemytable')!;
  const open = tiles.filter((tile) => map.isOpen(tile));
  return {
    forge, stations: new Map([['anvil', anvil], ['workbench', bench], ['loom', loom], ['alchemytable', table]]),
    workshop: placeAt(map, open.find((tile) => canWorkOn(map, tile, bench) && canWorkOn(map, tile, loom) && canWorkOn(map, tile, table))!),
    smithy: placeAt(map, open.find((tile) => canWorkOn(map, tile, forge) && canWorkOn(map, tile, anvil))!),
    shop: placeAt(map, open.find((tile) => canReach(map, tile, map.shopkeeper!, SHOP_REACH))!),
    bank: placeAt(map, open.find((tile) => canReach(map, tile, map.banker!, SHOP_REACH))!),
    healer: placeAt(map, open.find((tile) => canReach(map, tile, map.healer!, SHOP_REACH))!),
    hermit: placeAt(map, open.find((tile) => canReach(map, tile, map.hermit!, SHOP_REACH))!),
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
  private mana = 0;
  private readied = false;
  /** When it can ready the next special move. */
  private restsUntil = 0;
  private poisoned = false;
  /** Until it can drink again. */
  private thirst = 0;
  /** Where its belongings lie. */
  private remains: Point | null = null;
  private triesLeft = 0;
  private readonly foes = new Map<number, Point & { monster?: MonsterKind; golden?: true }>();
  private target: number | null = null;
  private lastTarget = 0;
  /** Whoever struck it last, and for how long it minds. */
  private striker = 0;
  private angry = 0;
  /** Corpses it has looked into. */
  private readonly searched = new Set<number>();
  private readonly sight: Terrain;
  private at: NonNullable<Work['start']> | 'workshop';
  private id = 0;
  private readonly items = new Map<number, ItemView>();
  private load = { weight: 0, limit: 1 };
  private untilDrop = 0;
  private wait = Math.random() * 2_000;
  /** How long it still stands where it is. */
  private still = 0;
  private untilTown = Math.random() * TOWN_EVERY_MS;
  /** The move that the server has yet to answer. */
  private asked: 'taken' | 'dropped' | 'stowed' | 'banked' | 'withdrawn' | null = null;
  /** How many more things it does at the bank. */
  private errands = BANK_ERRANDS;
  private digging = false;
  private spots: Point[] = [];
  /** The spot it is on its way to. */
  private toFish: Point | null = null;
  /** On its way to its rock or tree. */
  private toDig = false;
  private skills = noSkills();
  private strength = 0;
  private trade: Extract<ServerMessage, { type: 'trade' }> | null = null;
  private tradeLeft = 0;
  private offered = false;
  private partnerId = 0;
  private dig: { place: Place; target: Point; tool: ItemKind } | null = null;
  /** Rocks and trees that have nothing left, by `y * size + x`. */
  private readonly empty = new Set<number>();
  private readonly map: WorldMap;
  private readonly town: Town;
  private readonly home: Place;
  private readonly tally: Tally;
  private readonly send: (message: ClientMessage) => void;
  private readonly partner: Work['partner'];
  private readonly site: Work['site'];
  private readonly keeper: Work['keeper'];
  private readonly looter: Work['looter'];
  private readonly mender: boolean;
  private readonly filler: boolean;
  private readonly robber: boolean;
  private readonly slayer: boolean;
  /** Until a miner hides again. */
  private untilHiding = 0;
  private readonly miner: boolean;
  private wave = 0;
  /** Everyone in view who is dead. */
  private readonly ghosts = new Set<number>();
  /** Everyone in view except monsters. */
  private people: ReadonlyMap<number, Point> = new Map();
  /** Whether it was in the Lawless Lands when it last looked. */
  private inSouth = false;
  /** Those in view who are at war with it. */
  private readonly enemies = new Set<number>();
  private readonly seeker: Work['seeker'];
  /** Where its maps lead, by their ids, as far as it has looked at them. */
  private readonly crosses = new Map<number, Point>();
  private readonly slower: number;
  private hasFallen = false;
  /** Its own house or that of its friend. */
  private lodging: number | null = null;
  /** The id of the one it has. */
  private house: number | null = null;
  private lodge: HouseView | null = null;
  /** The ids of the vendors whose goods it sees. */
  private readonly watched = new Set<number>();
  private collecting = false;
  readonly favourite: ItemKind;

  constructor(
    { map, name, town, home, tally, send, partner, site, keeper, looter, seeker, mender = false, filler = false, robber = false, slayer = false, miner = false, slower = 1, role = 'worker', favourite = 'sword', start = 'home' }: Work & {
      map: WorldMap; name: string; home: Point; send: (message: ClientMessage) => void;
    },
  ) {
    this.map = map;
    this.town = town;
    this.home = placeAt(map, home);
    this.tally = tally;
    this.send = send;
    this.partner = partner;
    this.site = site;
    this.keeper = keeper;
    this.looter = looter;
    this.mender = mender;
    this.filler = filler;
    this.robber = robber;
    this.slayer = slayer;
    this.miner = miner;
    this.seeker = seeker;
    this.slower = slower;
    this.at = start;
    this.role = role;
    this.favourite = favourite;
    this.sight = sightOf(map);
    if (!partner && !site && !keeper && !looter && !seeker && !mender && !filler && role === 'worker') this.dig = this.findDig(name);
  }

  /** Whether furniture is in the way there. */
  isFurnished(tile: Point): boolean {
    for (const item of this.items.values()) if (item.fixed && kindOf(item).furniture && item.place.in === 'ground' && item.place.x === tile.x && item.place.y === tile.y) return true;
    return false;
  }

  get isOverloaded(): boolean {
    return this.load.weight > this.load.limit;
  }

  /** Drops something now and then, until it can walk. */
  unload(delta: number, tile: Point): void {
    this.untilDrop -= delta;
    const item = pick(this.pack);
    if (this.untilDrop > 0 || !item) return;
    this.untilDrop = 500;
    this.move(item, { in: 'ground', x: tile.x, y: tile.y }, 'dropped');
  }

  get standing(): boolean {
    return this.partner !== undefined || this.site !== undefined || this.keeper !== undefined || this.looter !== undefined || this.seeker !== undefined || this.mender || this.filler || this.trade !== null || this.still > 0 || this.at !== 'home';
  }

  /** Lets time pass while the bot is not on its way somewhere. */
  update(delta: number, tile: Point, neighbours: ReadonlyMap<number, Point>): void {
    this.wait -= delta;
    this.still -= delta;
    this.tradeLeft -= delta;
    this.untilTown -= delta;
    this.angry -= delta;
    this.untilHiding -= delta;
    this.thirst -= delta;
    if (this.wait > 0) return;
    this.chase = null;
    this.people = neighbours;
    this.inSouth = isLawless(this.map, tile);
    if (this.health === 0) this.seekLife(tile);
    else if (this.site) {
      this.pause(20 * this.slower, 400 * this.slower);
      const { x, y, design, door } = this.site;
      const deed = this.pack.find(({ kind }) => kind in DEEDS);
      if (this.house) this.send({ type: 'demolish' });
      else if (deed) this.send({ type: 'build', id: deed.id, x, y, design, door });
    } else if (this.keeper) this.keep(tile);
    else if (this.looter) this.grab(tile, this.looter);
    else if (this.mender) {
      this.pause(100, 300);
      const contract = this.pack.find(({ kind }) => kind === 'contract');
      const worn = this.pack.find((item) => item.kind === 'sword' && whyNotRepair(item) === null);
      if (!contract || Math.random() < 0.1) this.send({ type: 'write', skill: 'blacksmithing' });
      else if (worn) this.send({ type: 'repair', id: worn.id, contract: contract.id, ...this.stationOf('sword') });
      this.wait += contract ? WORK_MS - 700 : 0;
    }
    else if (this.filler) {
      this.pause(200, 600);
      const order = this.pack.find(({ kind }) => kind === 'order');
      const bag = this.pack.find(({ kind }) => kind === 'bag');
      const stored = [...this.items.values()].find(({ kind, place }) => kind === 'dagger' && place.in === 'bag');
      if (order && this.pack.some(({ kind }) => kind === 'dagger')) this.send({ type: 'handIn', id: order.id, better: false });
      else if (order && stored) this.move(stored, { in: 'pack', at: null }, 'taken');
      else if (order && bag) this.send({ type: 'open', id: bag.id });
    }
    else if (this.trade) this.bargain(this.trade);
    else if (this.partner) {
      this.wait = 200;
      if (this.partner.asks && neighbours.has(this.partnerId)) this.send({ type: 'trade', id: this.partnerId });
    } else if (this.remains) this.recover(tile, this.remains);
    else if (this.seeker) this.seek(tile);
    else if ((this.robber || this.slayer) && distance(tile, this.home.tile) > 2 * HUNT_RANGE) this.goal = this.home;
    else if (this.dress() || this.drink() || (this.robber && this.loot(tile)) || this.fight(tile) || this.loot(tile) || this.fetch(tile) || this.heal(tile, neighbours)) this.still = this.chase ? 0 : Math.max(this.still, 500);
    else if (Math.random() < 0.2 && this.askSomeone(tile, neighbours)) this.pause(500, 1_000);
    else if (this.at === 'home') this.liveAtHome(tile);
    else if (this.at === 'smithy') {
      if (!this.smelt() && !this.craft('anvil')) this.travel('workshop', this.town.workshop);
    } else if (this.at === 'workshop') {
      if (!this.craft('workbench') && !this.craft('loom') && !this.craft('alchemytable') && !this.practise()) this.travel('shop', this.town.shop);
    } else if (this.at === 'shop') {
      if (!this.shop()) this.travel('bank', this.town.bank);
    } else if (!this.bank()) {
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
        this.house = null;
        this.empty.clear();
        this.watched.clear();
        this.collecting = false;
        this.trade = this.asked = null;
        this.digging = this.toDig = false;
        this.still = 0;
        this.health = this.maximum = 1;
        this.healing = this.poisoned = false;
        this.remains = this.chase = this.target = null;
        this.foes.clear();
        this.ghosts.clear();
        this.enemies.clear();
        break;
      case 'houses':
        if (message.houses.some(({ id, yours }) => id === this.house && !yours)) this.house = null; // sold
        this.house = message.houses.find(({ yours }) => yours)?.id ?? this.house;
        this.lodging = message.houses.find(({ yours, friend }) => yours || friend)?.id ?? this.lodging;
        for (const house of message.houses.filter(({ yours, friend }) => yours || friend)) {
          if (this.keeper && this.lodge) {
            const count = (one: HouseView, test: (vendor: VendorView) => unknown) => one.vendors?.filter(test).length ?? 0;
            const isMine = ({ yours, rental }: VendorView) => yours && rental;
            const isEnding = ({ rental }: VendorView) => house.yours && rental && rental.ends !== null;
            if (count(house, isMine) > count(this.lodge, isMine)) this.keeper.rented++;
            if (count(house, isEnding) > count(this.lodge, isEnding)) this.keeper.noticed++;
            if ((house.letting?.earned ?? 0) < (this.lodge.letting?.earned ?? 0)) this.keeper.rentCollected++;
          }
          this.lodge = house;
        }
        break;
      case 'houseGone':
        if (message.id === this.house) this.house = null;
        if (message.collapsed) this.hasFallen = true;
        break;
      case 'health':
        if (message.id === this.id) ({ health: this.health, maximum: this.maximum } = message);
        break;
      case 'sheet':
        this.skills = message.skills;
        this.strength = message.attributes.strength;
        break;
      case 'learned':
        if (message.what === 'parrying') tally.parryingRose++;
        if (message.what in this.skills) this.skills[message.what as Skill] = message.value;
        break;
      case 'target':
        this.target = message.id;
        if (message.id) this.lastTarget = message.id;
        break;
      case 'swing':
        if (message.id === this.id) {
          tally[message.shot ? 'shot' : 'struck']++;
          const held = this.worn.find(({ kind }) => WEAPONS[kind]);
          if (held) tally.foughtWith[held.kind]!++;
          if (wornSet(this.worn)) tally.struckInSet++;
          if (message.move) tally.moves[message.move]!++;
          if (this.foes.get(message.target)?.golden) tally.goldenStruck++;
          if (this.foes.get(message.target)?.monster === 'drake') tally.drakeStruck++;
        }
        if (message.id === this.id && message.target > 0) tally.peopleStruck++;
        if (message.target !== this.id) break;
        if (message.blocked) tally.blocked++;
        this.striker = message.id;
        this.angry = 5_000;
        break;
      case 'step':
        if (message.id < 0) this.foes.set(message.id, { ...this.foes.get(message.id), x: message.x, y: message.y });
        break;
      case 'leave':
        if (message.died && message.id === this.lastTarget) {
          tally.killed++;
          if (this.foes.get(message.id)?.monster === 'deer') tally.deerKilled++;
        }
        this.foes.delete(message.id);
        this.enemies.delete(message.id);
        break;
      case 'enemy':
        if (message.enemy) this.enemies.add(message.id);
        else this.enemies.delete(message.id);
        break;
      case 'wolves':
        if (message.are === 'hungry') tally.toldOfHungryWolves++;
        break;
      case 'ghost':
        if (message.ghost) this.ghosts.add(message.id);
        else this.ghosts.delete(message.id);
        if (message.ghost && message.id === this.lastTarget) tally.peopleKilled++;
        if (message.id !== this.id) break;
        tally[message.ghost ? 'died' : 'returned']++;
        if (!message.ghost && this.inSouth) tally.broughtBackByHermit++;
        if (message.ghost) this.poisoned = false;
        this.everReturned ||= !message.ghost;
        this.urgent = true;
        this.wait = this.still = 0;
        break;
      case 'crime':
        if (message.id === this.id && message.crime === 'criminal') tally.crimes++;
        break;
      case 'murdered':
        for (const { id } of message.by) this.send({ type: 'accuse', id, yes: true });
        tally.reported += message.by.length;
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
      case 'breath':
        if (message.target === this.id) tally.breathsDrawn++;
        break;
      case 'altar': {
        const wave = message.state?.wave ?? 0;
        if (this.slayer && this.wave > 0 && wave > this.wave) tally.wavesBeaten++;
        this.wave = wave;
        break;
      }
      case 'hidden':
        if (message.steps !== null && message.steps === message.most) tally.hid++;
        break;
      case 'searched':
        tally.foundHidden += message.found;
        break;
      case 'tracks':
        if (message.near[0]) this.send({ type: 'follow', id: message.near[0].id });
        break;
      case 'trail':
        if ('over' in message) tally.trailsFollowed++;
        break;
      case 'champion':
        if (this.slayer) tally[message.is === 'risen' ? 'championsRisen' : 'championsFallen']++;
        break;
      case 'spoils':
        if (message.id === this.id) tally.spoilsShared++;
        break;
      case 'poisoned':
        if (message.id === this.id) {
          this.poisoned = message.poisoned;
          if (message.poisoned) tally.poisoned++;
        } else if (message.poisoned && message.id === this.lastTarget) tally.foesPoisoned++;
        break;
      case 'drank':
        if (message.id !== this.id) break;
        this.thirst = DRINK_MS;
        tally.drunk++;
        if (message.kind === 'curepotion') tally.cured++;
        break;
      case 'coated':
        if (message.doses === DOSES) tally.coated++;
        break;
      case 'mana':
        this.mana = message.mana;
        break;
      case 'ready':
        this.readied = message.on;
        this.restsUntil = performance.now() + message.rest;
        break;
      case 'spell':
        if (message.id !== this.id) break;
        if (message.result === 'works') tally[isForPeople(message.spell) ? 'spellsHealed' : 'spellsHit']++;
        if (message.result === 'works' && message.spell === 'cure') tally.cured++;
        this.wait = this.still = 0;
        break;
      case 'castingEnded':
        if (message.reason && message.id === this.id) tally.spellsLost++;
        if (message.id === this.id) this.wait = this.still = 0;
        break;
      case 'healed':
        if (message.id === this.id && message.amount > 0) tally.healed++;
        if (message.id === this.id && message.cured) tally.cured++;
        if (message.id === this.id) this.healing = false;
        break;
      case 'healing':
        if (message.id === this.id) this.healing = true;
        break;
      case 'healingEnded':
        this.healing = false;
        break;
      case 'opened':
        if (message.id < 0) this.watched.add(-message.id);
        else if (message.id !== BANK_BOX) {
          const corpse = this.items.get(message.id)?.corpse;
          if (corpse?.of !== 'person') tally.looted++;
          else if (corpse.owner !== this.id && message.items.length > 0) tally.robbed++;
        }
        for (const item of message.id === BANK_BOX || this.keeper || this.looter || this.filler ? message.items : []) this.items.set(item.id, item);
        break;
      case 'closed':
        for (const vendor of message.ids.filter((id) => id < 0)) {
          this.watched.delete(-vendor);
          for (const { id, place } of [...this.items.values()]) if (place.in === 'vendor' && place.vendor === -vendor) this.items.delete(id);
        }
        if (this.keeper || this.looter || this.filler) for (const { id, place } of [...this.items.values()]) if (place.in === 'bag' && message.ids.includes(place.bag)) this.items.delete(id);
        // The server says no more about what is in the bank box.
        if (message.ids.includes(BANK_BOX)) for (const { id, place } of [...this.items.values()]) if (place.in === 'bank') this.items.delete(id);
        break;
      case 'spots':
        this.spots = message.spots;
        break;
      case 'bite':
        if (message.id === this.id) setTimeout(() => this.send({ type: 'pull' }), NOTICE_MS[0] + Math.random() * (NOTICE_MS[1] - NOTICE_MS[0]));
        break;
      case 'haul':
        if (message.what) tally[message.what in FISH ? 'fishCaught' : 'fishLost']++;
        break;
      case 'enter':
        if (message.monster) this.foes.set(message.id, message);
        if (message.ghost) this.ghosts.add(message.id);
        else this.ghosts.delete(message.id);
        if (message.name === this.partner?.name) this.partnerId = message.id;
        break;
      case 'items':
        for (const item of message.items) {
          if (item.kind === 'treasurechest') this.wait = Math.min(this.wait, 200);
          if (this.looter && item.place.in === 'pack' && !['pack', 'worn'].includes(this.items.get(item.id)?.place.in ?? 'pack')) this.looter.taken++;
          if (this.keeper) this.count(this.keeper, this.items.get(item.id), item);
          if (this.digging && item.place.in === 'pack' && item.kind === 'ore' && item.material === 'starmetal') tally.starmetalDug++;
          if (this.digging && item.place.in === 'pack' && (item.kind === 'ore' || item.kind === 'log')) tally[item.material ? 'foundBetter' : 'gathered']++;
          if (item.place.in === 'worn' && pieceOf(item.kind) && this.items.get(item.id)?.place.in === 'pack') tally.dressed++;
          if (item.place.in === 'worn' && item.properties && this.items.get(item.id)?.place.in === 'pack') tally.magicWorn++;
          if (item.place.in === 'pack' && SPOILS.includes(item.kind) && !['pack', 'bank'].includes(this.items.get(item.id)?.place.in ?? '')) tally.skinned++;
          if (item.place.in === 'pack' && isHerb(item.kind) && this.at === 'home') {
            // Most join a stack that it has, which then grows.
            const before = this.items.get(item.id);
            if (before && (before.place.in === 'ground' || before.amount < item.amount)) tally.herbsPicked++;
          }
          this.items.set(item.id, item);
        }
        break;
      case 'gone':
        for (const id of message.ids) this.items.delete(id);
        break;
      case 'load':
        this.load = message;
        if (this.collecting && this.keeper) this.keeper.collected++;
        this.collecting = false;
        if (this.asked) tally[this.asked]++;
        this.asked = null;
        break;
      case 'refused':
        tally.refused[message.reason] = (tally.refused[message.reason] ?? 0) + 1;
        this.asked = null;
        this.collecting = false;
        break;
      case 'broken':
        for (const tile of message.tiles) this.empty.add(this.keyOf(tile));
        break;
      case 'breaks':
        this.empty.add(this.keyOf(message));
        break;
      case 'mends':
        this.empty.delete(this.keyOf(message));
        break;
      case 'rest':
        if (message.id !== this.id) break;
        this.digging = false;
        this.still = Math.min(this.still, 0);
        this.wait = Math.min(this.wait, 200);
        break;
      case 'made':
        if (message.material && message.kind !== 'ingot') tally.workedBetter++; // or tried to: at first that mostly fails
        if (message.result === 'failed') break;
        tally[message.kind === 'ingot' ? 'smelted' : message.kind === 'arrow' ? 'arrowsMade'
          : ({ tinkering: 'tinkered', carpentry: 'carved', tailoring: 'sewn', blacksmithing: 'crafted', alchemy: 'brewed' } as const)[RECIPES[message.kind as Craftable].skill]]++;
        break;
      case 'picked':
        if (message.success) tally.locksPicked++;
        else if (message.left !== undefined) tally.lockpicksBroken++;
        break;
      case 'charted':
        if (message.success) tally[message.how === 'drawn' ? 'mapsDrawn' : 'mapsRead']++;
        break;
      case 'chart':
        if (message.chart.cross) this.crosses.set(message.id, message.chart.cross);
        this.wait = Math.min(this.wait, 200);
        break;
      case 'dug':
        if (message.result === 'chest') tally.chestsDugUp++;
        break;
      case 'chest':
        if (this.seeker === 'digs') tally.treasuresOpened++;
        this.wait = Math.min(this.wait, 200);
        break;
      case 'repaired':
        tally.repaired++;
        break;
      case 'recycled':
        tally.recycled++;
        break;
      case 'paid':
        if (this.keeper) this.keeper.paid += message.weeks;
        break;
      case 'taught':
      case 'bought':
      case 'sold':
        if (this.keeper) this.keeper.bought++;
        else tally[message.type]++;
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

  /** Runs to what lies nearest, opens it if it is a bag, and takes one thing after the other. */
  private grab(tile: Point, { site }: NonNullable<Work['looter']>): void {
    this.pause(100, 200);
    if (!this.hasFallen) return;
    const all = [...this.items.values()];
    const inside = all.find(({ place }) => place.in === 'bag');
    if (inside) {
      this.send({ type: 'move', id: inside.id, amount: inside.amount, to: { in: 'pack', at: null } });
      if (Math.random() < 0.2) this.items.delete(inside.id); // someone was faster, or it is not at hand any more
      return;
    }
    const lying = all.flatMap((item) => (item.place.in === 'ground' && contains(areaOf(site), item.place) ? [{ ...item, place: item.place }] : []))
      .sort((a, b) => distance(tile, a.place) - distance(tile, b.place))[0];
    if (!lying) return;
    if (!canReach(this.map, tile, lying.place)) this.chase = lying.place;
    else if (lying.kind === 'bag' && Math.random() < 0.8) this.send({ type: 'open', id: lying.id });
    else this.send({ type: 'move', id: lying.id, amount: lying.amount, to: { in: 'pack', at: null } });
  }

  private count(kept: Kept, before: ItemView | undefined, now: ItemView): void {
    if (!before) return;
    if (before.place.in === 'pack' && now.place.in === 'bag') kept.putIn++;
    if (before.place.in === 'bag' && now.place.in === 'pack') kept.takenOut++;
    if (before.place.in === 'pack' && now.place.in === 'vendor' && now.kind !== 'gold') kept.stocked++;
    if (this.lodge?.vendors?.some(({ id, yours }) => yours && before.place.in === 'vendor' && before.place.vendor === id) && now.place.in === 'pack' && now.kind !== 'gold') kept.unstocked++;
    if (this.house && !before.fixed && now.fixed) kept.fixed++;
    if (this.house && !before.fixed && now.fixed && kindOf(now).furniture) kept.furnished++;
    if (this.house && (before.turned ?? 0) !== (now.turned ?? 0)) kept.turned++;
    if (this.house && before.fixed && !now.fixed) kept.released++;
  }

  private keep(tile: Point): void {
    this.pause(20 * this.slower, 100 * this.slower);
    const pick = <T>(from: readonly T[]) => from[Math.floor(Math.random() * from.length)];
    const all = [...this.items.values()];
    const floor = all.filter(({ place }) => place.in === 'ground' && canReach(this.map, tile, place));
    const bag = pick(floor.filter((item) => kindOf(item).bag && !item.corpse));
    const inside = pick(all.filter(({ place }) => place.in === 'bag'));
    const own = pick(this.pack);
    const lying = pick(floor);
    const some = ({ amount }: ItemView) => 1 + Math.floor(Math.random() * amount);
    const chance = Math.random();
    if (Math.random() < 0.01 && this.lodging) this.send({ type: 'upkeep', id: this.lodging, weeks: 1 });
    const { offer, letting, vendors = [] } = this.lodge ?? {};
    const mine = vendors.find(({ yours }) => yours);
    if (this.lodge && offer && !mine && Math.random() < 0.1) return this.send({ type: 'rent', id: this.lodge.id, rent: offer.rent });
    if (letting?.spots === 0 && Math.random() < 0.1) return this.send({ type: 'let', spots: 1, rent: 1 + Math.floor(Math.random() * 20) });
    if (letting?.earned && Math.random() < 0.05) return this.send({ type: 'collectRent' });
    const tenant = letting && vendors.find(({ rental }) => rental?.ends === null);
    if (tenant && Math.random() < 0.03) return this.send({ type: 'notice', id: tenant.id });
    const vendor = pick(vendors);
    if (vendor && Math.random() < 0.5) return this.deal(vendor);
    if (!bag) return;
    if (chance < 0.15) this.send({ type: 'open', id: bag.id });
    else if (chance < 0.4 && own) this.send({ type: 'move', id: own.id, amount: some(own), to: { in: 'bag', id: bag.id, at: null } });
    else if (chance < 0.65 && inside) this.send({ type: 'move', id: inside.id, amount: some(inside), to: { in: 'pack', at: null } });
    else if (chance < 0.72 && own) {
      const at = { x: tile.x + pick([-1, 0, 1])!, y: tile.y + pick([-1, 0, 1])! };
      this.send({ type: 'move', id: own.id, amount: some(own), to: { in: 'ground', ...(this.lodge && contains(areaOf(this.lodge), at) ? at : { x: tile.x, y: tile.y }) } });
    }
    else if (chance < 0.8 && lying && lying !== bag) this.send({ type: 'move', id: lying.id, amount: lying.amount, to: { in: 'pack', at: null } });
    else if (this.house && lying && !lying.fixed && kindOf(lying).furniture && Math.random() < 0.5) this.send({ type: 'turn', id: lying.id });
    else if (this.house && lying) this.send({ type: 'fix', id: lying.id, access: lying.fixed && Math.random() < 0.5 ? null : pick(ACCESS)! });
  }

  /** Sells and collects at its own vendor, and buys from another, at whatever price it saw last. */
  private deal({ id, yours, rental }: VendorView): void {
    if (!this.watched.has(id)) return this.send({ type: 'open', id: -id });
    const pick = <T>(from: T[]) => from[Math.floor(Math.random() * from.length)];
    const there = [...this.items.values()].filter(({ place }) => place.in === 'vendor' && place.vendor === id);
    const ware = pick(there.filter(({ kind }) => kind !== 'gold'));
    if (!yours) {
      if (ware?.place.in === 'vendor' && ware.place.price !== null) this.send({ type: 'purchase', item: ware.id, amount: ware.amount, price: ware.place.price, each: ware.place.each });
      return;
    }
    const till = there.find(({ kind }) => kind === 'gold');
    const own = pick([...this.pack.filter(({ kind }) => kind !== 'gold'), ...(ware ? [ware] : [])]);
    const chance = Math.random();
    if (rental && rental.ends !== null && rental.ends > MOVES_OUT_MS) { // so that the spot is let again
      if (ware) this.send({ type: 'unstock', item: ware.id, amount: ware.amount });
      else if (till) this.send({ type: 'collectGold', id, amount: till.amount });
      else this.send({ type: 'dismiss', id });
    } else if (chance < 0.55 && own) this.send({ type: 'stock', id, item: own.id, amount: own.amount, price: 1 + Math.floor(Math.random() * 20), each: Math.random() < 0.5 });
    else if (chance < 0.7 && ware) this.send({ type: 'unstock', item: ware.id, amount: ware.amount });
    else if (chance < 0.8) this.send({ type: 'leaveGold', id, amount: 1 + Math.floor(Math.random() * 30) });
    else if (chance < 0.95 && till) {
      this.collecting = true;
      this.send({ type: 'collectGold', id, amount: 1 + Math.floor(Math.random() * till.amount) });
    } else if (rental && there.length === 0) this.send({ type: 'dismiss', id });
    else if (chance > 0.98) {
      this.watched.delete(id);
      this.send({ type: 'close', id: -id });
    }
  }

  private pause(least: number, most: number): void {
    this.wait = least + Math.random() * (most - least);
  }

  private travel(to: 'smithy' | 'workshop' | 'shop' | 'bank', goal: Place): void {
    this.at = to;
    this.goal = goal;
    this.pause(200, 1_000);
  }

  private get pack(): ItemView[] {
    return [...this.items.values()].filter(({ place }) => place.in === 'pack');
  }

  private get worn(): ItemView[] {
    return [...this.items.values()].filter(({ place }) => place.in === 'worn');
  }

  /** All but one of each tool, which it needs, and the better metals, which it collects. */
  private get goods(): ItemView[] {
    if (this.role !== 'worker') return this.pack.filter((item) => (item.properties ? !this.isWonder(item) : !GEAR.includes(item.kind) && item.kind !== this.favourite && !this.isNew(item.kind)));
    const kept = new Set<ItemKind>();
    const brews = this.skills.alchemy >= 300;
    return this.pack.filter(({ kind, material }) => !(brews && BREWING.some(([one]) => one === kind)) && kind !== 'lockpick' && kind !== 'practicelock' && !(material && !isCraftable(kind)) && (!(TOOLS as readonly ItemKind[]).includes(kind) || kept.size === kept.add(kind).size));
  }

  private isByHelper(tile: Point): boolean {
    return [this.map.healer!, this.map.hermit!].some((one) => canReach(this.map, tile, one, SHOP_REACH));
  }

  private seekLife(tile: Point): void {
    this.wait = 500;
    if (this.isByHelper(tile)) this.send({ type: 'healer' });
    else this.goal = this.inSouth ? this.town.hermit : this.town.healer;
    this.at = 'home';
  }

  /** Back for what it lost, but not before it is a little stronger. */
  private recover(tile: Point, remains: Point): void {
    this.at = 'home';
    this.wait = this.still = 500;
    if (this.health < this.maximum * 0.6 && this.isByHelper(tile)) return;
    const corpse = [...this.items.values()].find(({ corpse: who, place }) => who?.of === 'person' && who.owner === this.id
      && place.in === 'ground' && place.x === remains.x && place.y === remains.y);
    if (corpse && canReach(this.map, tile, remains)) {
      this.send({ type: 'open', id: corpse.id });
      this.send({ type: 'takeAll', id: corpse.id });
      if (--this.triesLeft === 0) this.remains = null;
    } else this.goal = { tile: remains, route: distancesTo(this.map, this.map.size, remains) };
    this.untilTown = Math.max(this.untilTown, 30_000);
  }

  /** Drinks what helps, and puts poison on its blade. */
  private drink(): boolean {
    this.wait = 300;
    const wanted: Potion | null = this.poisoned ? 'curepotion' : this.health < this.maximum * 0.7 ? 'healingpotion' : this.role === 'mage' && this.mana < 10 ? 'manapotion' : null;
    const potion = this.thirst <= 0 && this.pack.find(({ kind }) => kind === wanted);
    if (potion) this.send({ type: 'drink', id: potion.id });
    const blade = this.role !== 'worker' && this.worn.find(({ kind, doses }) => takesPoison(kind) && !doses);
    const poison = blade && this.pack.find(({ kind }) => kind === 'poisonpotion');
    if (poison) this.send({ type: 'envenom', id: poison.id, weapon: blade.id });
    return Boolean(potion || poison);
  }

  private dress(): boolean {
    this.wait = 300;
    if (this.role === 'worker') return false;
    const { worn, pack } = this;
    const wonder = pack.find((item) => this.isWonder(item));
    if (wonder) {
      const old = worn.find((item) => kindOf(item).slot === kindOf(wonder).slot);
      if (old) this.send({ type: 'move', id: old.id, amount: 1, to: { in: 'pack', at: null } });
      this.send({ type: 'move', id: wonder.id, amount: 1, to: { in: 'worn' } });
      return true;
    }
    const held = worn.find(({ kind }) => WEAPONS[kind]);
    const better = pack.find(({ kind }) => kind === this.favourite) ?? (held ? undefined : pack.find(({ kind }) => WEAPONS[kind]));
    if (better && held?.kind !== this.favourite) {
      if (held) this.send({ type: 'move', id: held.id, amount: 1, to: { in: 'pack', at: null } });
      this.send({ type: 'move', id: better.id, amount: 1, to: { in: 'worn' } });
      return true;
    }
    const free = !(held && kindOf(held).bothHands) && !worn.some(({ kind }) => SHIELDS[kind]);
    const item = pack.find(({ kind }) => (SHIELDS[kind] && free) || this.isNew(kind));
    if (item) this.send({ type: 'move', id: item.id, amount: 1, to: { in: 'worn' } });
    return item !== undefined;
  }

  /** Whether it is a magic item that it would wear instead of a plain one. A set stays whole. */
  private isWonder({ kind, properties }: ItemView): boolean {
    if (!properties || (WEAPONS[kind] ? kind !== this.favourite : this.role === 'mage' || (pieceOf(kind)?.strength ?? Infinity) > this.strength || wornSet(this.worn))) return false;
    return !this.worn.some((other) => kindOf(other).slot === kindOf({ kind }).slot && other.properties);
  }

  /** Whether it is armour that it could put on where it wears none. Mages want none, because metal keeps their mana from returning. */
  private isNew(kind: ItemKind): boolean {
    if (this.role === 'mage') return false;
    const piece = pieceOf(kind);
    return piece !== null && piece.strength <= this.strength && !this.worn.some((other) => kindOf(other).slot === kindOf({ kind }).slot);
  }

  /** Its favourite weapon, when it has none, or armour, when it sees that close by. */
  private fetch(tile: Point): boolean {
    if (this.role === 'worker' || this.at !== 'home') return false;
    const armed = [...this.worn, ...this.pack].some(({ kind }) => kind === this.favourite);
    for (const { id, kind, amount, place, fixed } of this.items.values()) {
      if (fixed) continue; // in somebody's house
      const herb = (this.role === 'mage' && isHerb(kind)) || isPotion(kind) || kind === 'poisonpotion';
      if (!herb && !this.isNew(kind) && (armed || kind !== this.favourite)) continue;
      if (place.in !== 'ground' || distance(tile, place) > HUNT_RANGE || !hasLine(this.sight, tile, place)) continue;
      if (canReach(this.map, tile, place)) this.send({ type: 'move', id, amount: herb ? amount : 1, to: { in: 'pack', at: null } });
      else this.chase = place;
      return true;
    }
    return false;
  }

  private fight(tile: Point): boolean {
    const hunts = this.role !== 'worker' && this.at === 'home';
    // A robber follows nobody far, or it would come to the border, which no criminal crosses.
    const near = ([id, at]: [number, Point]) => (id === this.striker && this.angry > 0 && !this.robber)
      || (hunts && distance(tile, at) <= HUNT_RANGE && this.isInReach(at) && hasLine(this.sight, tile, at));
    const { town } = this.map;
    const atWar = !(town && contains(town, tile));
    const people = [...this.people].filter(([id, at]) => !this.ghosts.has(id) && ((atWar && this.enemies.has(id) && !(town && contains(town, at)))
      || ((this.robber || id === this.striker) && isLawless(this.map, at) && this.inSouth && (this.robber || this.angry > 0))));
    const [foe] = [...this.foes, ...people].filter(near).sort((a, b) => distance(tile, a[1]) - distance(tile, b[1]));
    if (!foe) return false;
    const [id, at] = foe;
    const monster = this.foes.get(id)?.monster;
    const spell = pick((['lightning', 'fireball', 'chill', 'firedart', 'poison'] as const).filter((one) => this.canCast(one) && !(one === 'poison' && monster && kindOfMonster(monster).immune)));
    if (spell && distance(tile, at) <= SPELL_RANGE && hasLine(this.sight, tile, at)) return this.cast(spell, id);
    if (this.target !== id) this.send({ type: 'attack', id });
    if (!this.readied && this.mana >= MOVE_MANA && performance.now() >= this.restsUntil && this.worn.some(({ kind }) => knownMove(kind, this.skills))) {
      this.readied = true;
      this.send({ type: 'ready', on: true });
    }
    this.bindUp();
    const range = Math.max(1, ...this.worn.map(({ kind }) => WEAPONS[kind]?.range ?? 1));
    // A little closer than a shot can go, because the target moves.
    if (range > 1 ? distance(tile, at) >= range || !hasLine(this.sight, tile, at) : distance(tile, at) > 1) this.chase = at;
    return true;
  }

  /** Whether it goes there for something. */
  private isInReach(at: Point): boolean {
    return !(this.robber || this.slayer) || distance(at, this.home.tile) <= 1.5 * HUNT_RANGE;
  }

  private loot(tile: Point): boolean {
    if (this.role === 'worker') return false;
    for (const { id, corpse, place } of this.items.values()) {
      if (!corpse || place.in !== 'ground' || (corpse.of === 'person' ? !this.robber || corpse.owner === this.id : corpse.owner !== this.id) || !this.isInReach(place)) continue;
      if (this.searched.has(id) || distance(tile, place) > HUNT_RANGE || (this.robber && !hasLine(this.sight, tile, place))) continue;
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
    if (this.poisoned && this.canCast('cure')) return this.cast('cure', this.id);
    if (this.health < this.maximum && !this.healing && this.canCast('heal')) return this.cast('heal', this.id);
    if (this.healing || this.bindUp()) return true;
    const near = Math.random() < 0.05 && pick([...neighbours].filter(([, other]) => canReach(this.map, tile, other)));
    if (near && this.canCast('heal')) return this.cast('heal', near[0]);
    if (near && this.pack.some(({ kind }) => kind === 'bandage')) this.send({ type: 'bandage', id: near[0] });
    return Boolean(near);
  }

  private canCast(spell: Spell): boolean {
    const { mana, herbs, task } = SPELLS[spell];
    return this.role === 'mage' && this.mana >= mana && this.skills.magery >= task.from * 10
      && [...herbs, 'spellbook'].every((wanted) => this.pack.some(({ kind }) => kind === wanted));
  }

  /** Stands still until the server says how it went. */
  private cast(spell: Spell, id: number): true {
    this.send({ type: 'cast', spell, id });
    this.wait = this.still = SPELLS[spell].ms + 500;
    return true;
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
    if (this.toFish && this.fish(tile)) return;
    this.pause(500, 2_500);
    const heavy = this.load.weight > this.load.limit / 2;
    if (this.role !== 'worker') {
      if (!this.robber && !this.slayer && (this.untilTown <= 0 || heavy)) this.travel('shop', this.town.shop);
      else if (Math.random() < 0.3) this.take(tile);
      return;
    }
    if (this.untilTown <= 0 || heavy) {
      this.travel('smithy', this.town.smithy);
      return;
    }
    if (!this.miner && this.fish(tile)) return;
    const item = pick(this.goods);
    if (this.miner && this.untilHiding <= 0) {
      this.untilHiding = TRY_MS + Math.random() * 6_000;
      for (const type of ['track', 'search', 'hide'] as const) this.send({ type });
      this.wait = this.still = 3_000;
      return;
    }
    // A good rock is worked until it is empty.
    const choice = this.pack.some(({ kind, material }) => kind === 'ore' && material) ? 1 : Math.random();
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

  /** At a spot that it sees close to home, for a while. */
  private fish(tile: Point): boolean {
    const { toFish, map, home } = this;
    this.toFish = null;
    const rod = this.pack.find(({ kind }) => kind === 'fishingrod');
    if (!rod || (!toFish && Math.random() > FISH_CHANCE)) return false;
    const spot = this.spots.find((one) => canCast(this.sight, tile, one));
    if (spot) {
      this.send({ type: 'use', id: rod.id, x: spot.x, y: spot.y });
      this.wait = this.still = FISH_MS;
      return true;
    }
    if (toFish) return false; // it moved meanwhile
    for (const one of this.spots) {
      const shore = tilesIn({ x: one.x - LINE_REACH, y: one.y - LINE_REACH, width: 2 * LINE_REACH + 1, height: 2 * LINE_REACH + 1 })
        .find((at) => { const steps = home.route[at.y * map.size + at.x]!; return steps >= 0 && steps <= FISH_RANGE && map.isOpen(at) && canCast(this.sight, at, one); });
      if (!shore) continue;
      this.goal = placeAt(map, shore);
      this.toFish = one;
      this.wait = 0;
      this.still = 100; // or it would take a step away on arriving
      return true;
    }
    return false;
  }

  private gather(tile: Point): void {
    if (!this.dig) return;
    if (this.empty.has(this.keyOf(this.dig.target))) this.dig = this.findDig('', this.dig.target) ?? this.dig;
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

  private smelt(): boolean {
    const ore = this.pack.find(({ kind, amount, material }) => kind === 'ore' && amount >= 2 && this.skills.mining >= rankOf(material) * 10);
    if (ore) {
      this.send({ type: 'use', id: ore.id, ...this.town.forge });
      this.wait = 20_000; // all of it, until the server says that nothing is left
    }
    return ore !== undefined;
  }

  private craft(station: Workplace): boolean {
    this.wait = WORK_MS;
    const has = (need: Need) => meeting(need, this.pack).reduce((sum, { amount }) => sum + amount, 0) >= need.amount;
    const here = (kind: Craftable, material?: Material) => [station, station === 'loom' ? null : station].includes(RECIPES[kind].station) && has({ kind: RECIPES[kind].tool, amount: 1, material: 'any' })
      && this.skills[RECIPES[kind].skill] >= taskOf(kind, material).from * 10;
    const worn = this.pack.find((item) => whyNotRepair(item) === null && isCraftable(item.kind)
      && here(item.kind, item.material) && item.kind !== RECIPES[item.kind].tool
      && has({ kind: repairCost(item.kind).material, amount: repairCost(item.kind).amount, material: item.material }));
    const craft = pick([undefined, ...Object.keys(MATERIALS) as Material[]].flatMap((material) => CRAFTS
      .filter((kind) => (!material || choicesFor(kind).includes(material)) && here(kind, material) && needsOf(kind, material).every(has)).map((kind) => ({ kind, material }))));
    // No bows, as in the shop. Needs no skill, so it is only done now and then.
    const old = Math.random() < 0.1 ? this.goods.find((item) => item.kind !== 'bow' && recycled(item) && item.kind !== RECIPES[item.kind as Craftable].tool
      && [station, station === 'loom' ? null : station].includes(RECIPES[item.kind as Craftable].station) && has({ kind: RECIPES[item.kind as Craftable].tool, amount: 1, material: 'any' })) : undefined;
    if (worn) this.send({ type: 'repair', id: worn.id, ...this.stationOf(worn.kind as Craftable) });
    else if (old) this.send({ type: 'recycle', id: old.id, ...this.stationOf(old.kind as Craftable) });
    else if (craft) this.send({ type: 'craft', ...craft, ...this.stationOf(craft.kind) });
    return Boolean(worn || old || craft);
  }

  /** Now and then a few attempts at a practice lock, for those who made what it takes. */
  private practise(): boolean {
    const pick = this.pack.find(({ kind }) => kind === 'lockpick');
    const lock = this.pack.find(({ kind }) => kind === 'practicelock');
    if (!pick || !lock || Math.random() < 0.5) return false;
    this.wait = 3 * WORK_MS;
    this.send({ type: 'pick', id: pick.id, lock: lock.id });
    return true;
  }

  private seek(tile: Point): void {
    this.pause(100, 300);
    if (distance(tile, this.home.tile) > 2 * HUNT_RANGE) {
      this.goal = this.home;
      return;
    }
    if (this.dress() || this.fight(tile)) return;
    if (this.health < this.maximum && this.bindUp()) return;
    const chest = [...this.items.values()].find(({ kind }) => kind === 'treasurechest');
    const at = chest?.place.in === 'ground' ? chest.place : null;
    if (this.seeker === 'opens') {
      const lockpick = this.pack.find(({ kind }) => kind === 'lockpick');
      const pen = this.pack.find(({ kind }) => kind === 'pen');
      const maps = this.pack.filter(({ kind }) => kind === 'map');
      // Over an old one now and then, or it could soon carry no more.
      const sheet = maps.length > 5 ? pick(maps) : this.pack.find(({ kind }) => kind === 'paper');
      if (chest && at && !canReach(this.map, tile, at)) this.chase = at;
      else if (chest && lockpick) {
        this.send({ type: 'pick', id: lockpick.id, lock: chest.id });
        this.wait = CHEST_PICK_MS + 500;
      } else if (pen && sheet) {
        this.send({ type: 'draw', id: pen.id, on: sheet.id, size: Math.random() < 0.5 ? 'local' : 'region' });
        this.wait = DRAW_MS + 500;
      }
      return;
    }
    const maps = this.pack.filter(({ kind }) => isTreasureMap(kind));
    const cross = maps.map(({ id }) => this.crosses.get(id)).find((one) => one && distance(one, this.home.tile) <= HUNT_RANGE);
    const unseen = maps.find(({ chart }) => !chart && (cross || Math.random() < 0.2)) ?? pick(maps.filter(({ id }) => !this.crosses.has(id)));
    const pickaxe = this.pack.find(({ kind }) => kind === 'pickaxe');
    if (chest) return;
    // Mostly it digs first where it can, and does not look through all its maps again after every restart.
    if (unseen && (!cross || Math.random() < 0.05)) {
      this.send({ type: 'look', id: unseen.id });
      this.wait = unseen.chart ? 1_000 : 5 * DRAW_MS;
    } else if (cross && !canReach(this.map, tile, cross)) this.chase = cross;
    else if (cross && pickaxe) {
      this.send({ type: 'use', id: pickaxe.id, ...cross });
      this.wait = UNEARTH_MS + 300;
    }
  }

  private stationOf(kind: Craftable): Point {
    return this.town.stations.get(RECIPES[kind].station ?? 'loom')!;
  }

  private shop(): boolean {
    this.pause(300, 800);
    const gold = this.pack.find(({ kind }) => kind === 'gold')?.amount ?? 0;
    if ((this.role !== 'worker' || this.skills.alchemy >= 300) && this.supply(gold)) return true;
    const missing = this.role === 'worker' && TOOLS.find((tool) => !this.pack.some(({ kind }) => kind === tool));
    if (missing && gold >= SELLS[missing]) {
      this.send({ type: 'buy', kind: missing, amount: 1 });
      return true;
    }
    // No bows and no steelstone, by which the test with kills sees that nothing gets lost.
    const item = pick(this.goods.filter((good) => good.kind !== 'bow' && good.material !== 'steelstone' && offerFor(good) !== null));
    if (item) {
      this.send({ type: 'sell', id: item.id, amount: item.amount });
      return true;
    }
    if (this.role !== 'worker') return false;
    const skill = pick(Object.keys(this.skills) as Skill[])!;
    if (gold >= 10 && this.skills[skill] < LESSON_MOST) this.send({ type: 'learn', skill, to: Math.min(LESSON_MOST, this.skills[skill] + 10) });
    const bags = this.pack.filter(({ kind }) => kind === 'bag').length;
    if (gold >= SELLS.bag && bags < 3) this.send({ type: 'buy', kind: 'bag', amount: 1 });
    else if (gold >= 10) this.send({ type: 'buy', kind: 'arrow', amount: 5 });
    return false;
  }

  /** Opens its bank box, puts things in and takes others out, and closes it. */
  private bank(): boolean {
    this.pause(300, 800);
    if (this.errands === BANK_ERRANDS) this.send({ type: 'open', id: BANK_BOX });
    else if (this.errands === 0) {
      this.send({ type: 'close', id: BANK_BOX });
      this.errands = BANK_ERRANDS;
      return false;
    } else {
      const inside = pick([...this.items.values()].filter(({ place }) => place.in === 'bank'));
      const item = pick(this.goods);
      if (inside && Math.random() < 0.5) this.move(inside, { in: 'pack', at: null }, 'withdrawn');
      else if (item) this.move(item, { in: 'bank', at: null }, 'banked');
    }
    this.errands--;
    return true;
  }

  private supply(gold: number): boolean {
    const have = (wanted: ItemKind) => [...this.items.values()]
      .filter(({ kind, place }) => kind === wanted && place.in !== 'ground' && place.in !== 'bag').reduce((sum, { amount }) => sum + amount, 0);
    const wanted: [Ware, number][] = this.role === 'worker' ? BREWING : [['bandage', 20], ...(this.role === 'archer' ? [['bow', 1], ['arrow', 40]] as [Ware, number][] : this.role === 'mage' ? [['spellbook', 1], ...HERBS.map((herb) => [herb, 20])] as [Ware, number][] : [])];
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

  private bargain({ id, state, version, yours, theirs }: NonNullable<Life['trade']>): void {
    this.pause(200, 900);
    const stranger = this.partner && id !== this.partnerId;
    if (this.tradeLeft <= 0 || stranger || (state === 'asked' && !this.partner && Math.random() < 0.1)) this.send({ type: 'cancel' });
    else if (state === 'asked') this.send({ type: 'trade', id });
    else if (state === 'open' && !this.offered) {
      this.offered = true;
      if (this.partner?.sells && this.house) return this.send({ type: 'offerHouse', on: true });
      const item = this.partner?.sells ? this.pack.find(({ kind }) => kind === 'gold') : this.partner ? this.pack.find(({ kind }) => kind === 'platetunic') : pick(this.goods);
      if (item) this.send({ type: 'offer', id: item.id, amount: this.partner?.sells ? item.amount : someOf(item) });
    } else if (state === 'open' && !yours.accepted) {
      if (this.partner?.sells && (yours.house ? theirs.offers : theirs.house ? yours.offers : []).length === 0) return;
      if (!this.partner && Math.random() < 0.15) this.offered = false; // on second thoughts
      this.send({ type: 'accept', version });
    }
  }

  private keyOf({ x, y }: Point): number {
    return y * this.map.size + x;
  }

  /**
   * A rock or tree close to home, always the same for the same name, and a tile from which to work on it.
   * With one that is empty, the nearest of the same kind that is not, as a player would go on.
   */
  private findDig(name: string, emptied?: Point): Life['dig'] {
    const { home, map } = this;
    const near = (range: number, { x, y }: Point) => Array.from({ length: (2 * range + 1) ** 2 }, (_, i) => ({
      x: x - range + (i % (2 * range + 1)), y: y - range + Math.floor(i / (2 * range + 1)),
    })).filter((tile) => tile.x >= 0 && tile.y >= 0 && tile.x < map.size && tile.y < map.size);
    const kinds: (Workplace | null)[] = emptied ? [map.workplaceAt(emptied)] : this.miner ? ['rock'] : ['rock', 'tree'];
    const targets = near(DIG_RANGE, home.tile).filter((tile) => kinds.includes(map.workplaceAt(tile)) && !this.empty.has(this.keyOf(tile)));
    if (emptied) targets.sort((a, b) => distance(a, emptied) - distance(b, emptied));
    const first = emptied ? 0 : [...name].reduce((n, letter) => n * 31 + letter.charCodeAt(0), 7) % targets.length;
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
