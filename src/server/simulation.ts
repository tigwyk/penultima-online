import { isDeepStrictEqual } from 'node:util';
import { DIG_MS, DIG_REACH, DRAWN, DRAW_MS, NEAR_DIGGER, TREASURES, TREASURE_MS, isTreasureMap, type DrawnSize, type TreasureMap } from '../shared/charts.ts';
import { dexterityCost, pieceOf, placeStruck } from '../shared/armour.ts';
import {
  BANDAGE_MS, FISTS, CURE_TASK, HEAL_TASK, REGAIN_MS, RESURRECT_TASK, RETURN_HEALTH, STEADY_MS, WEAPONS,
  SHIELDS, blockChance, damageBonus, damageOf, healed, hitChance, knownMove, protectionOf, swingMs, teaches, type Weapon,
} from '../shared/combat.ts';
import {
  CONTRACT, CRAFT_MS, craftChances, isCraftable, lossOf, makesOf, meeting, needsOf, recipeOf, recycled, repairCost, taskOf, whyNotRepair, type Craft, type Craftable, type Need,
} from '../shared/crafting.ts';
import { BITE_MS, CAST_MS, FISHING, LESSONS, PULL_MS, canCast, drawCatch, type Haul } from '../shared/fishing.ts';
import { GATHER_MS, canWorkOn, useOf, type Source } from '../shared/gathering.ts';
import {
  BANK_BOX, BANK_ITEMS, ITEM_SIZE, MAX_ITEMS, MAX_NESTING, MAX_STACK, PACK_SIZE, carryLimit, isHard, kindOf, stacksWith,
  type Destination, type ItemKind, type ItemView, type Offer, type Place, type Repairs, type Worn,
} from '../shared/items.ts';
import { AID_MS, GUILD_COST, INVITATION_MS, type GuildCommand, type GuildView, type InvitationView } from '../shared/guilds.ts';
import { CHEST_LOCKS, CHEST_PICK_MS, PRACTICE, PRACTICE_BREAKS } from '../shared/locks.ts';
import { ALTAR_SIGHT, SPOILS, shareOut, type AltarState } from '../shared/altar.ts';
import { CRIME_MS, FADE_MS, MURDERS, MURDER_MS, isLawless, type Crime } from '../shared/lawless.ts';
import { looksFrom, randomLooks, type Looks } from '../shared/looks.ts';
import { BETTER_SHARE, rankOf, type Material } from '../shared/materials.ts';
import { MONSTERS, kindOfMonster, slainAs, strideOf } from '../shared/monsters.ts';
import { MOVE_MANA, MOVE_REST_MS, REND, damageOfMove, kindOfMove, type Move } from '../shared/moves.ts';
import { DOSES, DRINK_MS, POISON, healthFor, isPotion, kindOfPotion, takesPoison } from '../shared/potions.ts';
import { ORDER_EVERY_MS, ORDER_FROM, STURDY, afterOrder, drawOrder, fits, ordersReady } from '../shared/orders.ts';
import { isReservedName, type ClientMessage, type Denial, type HealingEnd, type Hindrance, type HouseOffer, type Refusal, type ServerMessage, type TradeEnd, type TradeSide } from '../shared/protocol.ts';
import { attempt, learn, lesson, maxHealth, maxMana, noLocks, noSkills, successChance, titleOf, type Attribute, type Lock, type Sheet, type Skill, type Task } from '../shared/skills.ts';
import { addedBy } from '../shared/properties.ts';
import { kindOfSet, wornSet } from '../shared/sets.ts';
import { SPELL_RANGE, damageOfSpell, healingOf, isForPeople, kindOfSpell, manaMs, wearsMetal, type Spell } from '../shared/spells.ts';
import { SHOP_REACH, offerFor, priceOf, type Ware } from '../shared/shop.ts';
import { gearOf, startOf, type Choice, type StartChoice } from '../shared/templates.ts';
import { directionToward, tileToScreen, type Direction, type Point, type Position } from '../shared/tiles.ts';
import {
  DAY_MS, DEEDS, FEE, FIXED_ITEMS, HOUSE_NEEDS, Land, MAX_FRIENDS, NEGLECT_MS, NOTICE_MS, UPKEEP, VENDORS, VENDOR_ITEMS, VENDOR_STAYS_MS, WEEK_MS, areaOf, costOf, doorstepOf, isAtHouse, isOpenTo, landFor, leavesWay, mayUse, ringOf, weeksToPay, whyNotBuild, yardOf,
  type House, type HouseView, type Sale, type Vendor, type VendorView,
} from '../shared/houses.ts';
import { contains, sightOf, tilesIn, type Ground, type Rect, type SpawnArea } from '../shared/world-map.ts';
import { ALERT_MS, CALM_MS, HIDE_TASK, MOST_TRACKS, STEP_BACK_MS, TRAIL_MS, TRY_MS, findChance, searchRange, stepsUnseen, trackRange } from '../shared/stealth.ts';
import { VIEW_RANGE, WALK_MS, canReach, canStep, distance, hasLine, neighbour, stepDuration, type Terrain } from '../shared/world.ts';
import type { ChatLine } from './accounts.ts';
import { Guilds, type GuildRecord, type WarRecord } from './guilds.ts';
import { Herbs } from './herbs.ts';
import { Altar } from './altar.ts';
import { Items, type Cause, type GoldRecord, type Item, type ItemRecord, type Make } from './items.ts';
import { LEASH, Monsters, beyond, chestLoot, lootOf, magicFind, refillOf, treasureLoot, type Loot, type Monster } from './monsters.ts';
import { FishingSpots, type Spot } from './fishing-spots.ts';
import { Resources, stateOf, type ResourceRecord } from './resources.ts';
import { SpatialGrid } from './spatial-grid.ts';
import { TreasureLand, isFree } from './treasure-land.ts';

export const TICK_MS = 100;
/** How late a step may arrive without slowing its walker down; absorbs network jitter. */
const LATENESS_MS = 200;
const MAX_QUEUED_STEPS = 5;
/** Of everything other than steps. */
const MAX_QUEUED_ACTIONS = 10;
/** How far speech carries, counting a diagonal as one tile. */
const HEARING_RANGE = 15;
/** Characters may say a few things in a row, and then one thing in each of these periods. */
const SPEECH_MS = 2_000;
const SPEECH_BURST = 4;
/** Below this share of what an ordinary new item has, its owner is warned. */
const NEARLY_WORN = 0.1;
/** How many things one side of a trade can offer. */
const MAX_OFFERS = 20;
/** Between asking for one trade and the next, so that nobody is pestered. */
const ASK_MS = 3_000;
/** Between looks at whether an offered house is still as it was shown. */
const LOOK_OVER_MS = 1_000;
/** How long a character stays in the world after its player disconnects away from an inn. */
export const LINGER_MS = 120_000;
/** After striking or being struck, a character lingers in the inn too. */
export const FIGHT_MS = 30_000;
/** For how long after a start no neglected house collapses. */
export const COLLAPSE_GRACE_MS = 10 * 60_000;
/** On one account. */
export const MAX_CHARACTERS = 2;
/** For how long only one character may open the corpse of a monster. */
export const CLAIM_MS = 120_000;
/** How long a ghost can think about an offer to bring it back. */
const ANSWER_MS = 30_000;
/** How long something that was smashed lies in pieces. */
export const WRECK_MS = 10 * 60_000;
/** How long a chest that was opened stays empty. shortcut: not saved, so a restart fills them all; save it if restarts become frequent. */
export const CHEST_MS = 30 * 60_000;
/** How long a character is not warned of hungry wolves again. */
const WARNING_MS = 10 * 60_000;
/** What the living hear when a ghost speaks. */
const GHOSTLY = 'OooOoo';

/** What others see of a character. */
interface CharacterView extends Position {
  id: number;
  name: string;
  looks: Looks;
  direction: Direction;
}

/** What is remembered of a character while the server is not running. */
export interface CharacterRecord extends Omit<CharacterView, 'looks'>, Sheet {
  /** Null for characters older than looks, until their player returns and chooses some. */
  looks: Looks | null;
  /** The colour, a hue in degrees, of a character older than looks. 0 for any other. */
  tint: number;
  /** Null for characters older than templates, until their player returns and chooses one. */
  template: StartChoice['template'] | null;
  /** 0 for a ghost. */
  health: number;
  mana: number;
  /** How many murders are remembered, and how many milliseconds it must still play until one fewer is. */
  murders?: number;
  fades?: number;
  /** The world time from which its bulk orders are counted. */
  orders?: number;
  /** Null for characters older than accounts, whom nobody can enter. */
  account: number | null;
}

/** A house as it is saved. */
export interface HouseRecord extends House {
  /** Whose characters own it. */
  account: number | null;
  /** The ids of characters. */
  friends?: number[];
  /** World time until which its upkeep is paid. */
  paid: number;
  vendors?: VendorRecord[];
  /** The names of vendors that left while no character of its owner was in the world. */
  departed?: string[];
  /** How many spots for vendors others can rent, taken or not, and for how much a day. */
  spots?: number;
  rent?: number;
  /** Gold from renters that waits for its owner. It is out of the world until then, as the gold log says. */
  earned?: number;
  /** Rented vendors that left while their renter was not in the world. */
  farewells?: { renter: number; name: string; notice: boolean }[];
}

/** A vendor as it is saved, with its house. Its goods and gold are items. */
export interface VendorRecord extends Vendor {
  /** World time until which its fee is paid. */
  paid: number;
  /** Since its owner last looked. */
  sales: Sale[];
  /** The id of the character who rents its spot. Missing for those of the owner of the house. */
  renter?: number;
  /** What the spot costs a day, as agreed. */
  rent?: number;
  /** World time until which it may stay after a notice. */
  ends?: number;
}

/** The whole world, as loaded when the server starts. */
export interface World {
  /** Milliseconds during which the world has been running. */
  time: number;
  characters: CharacterRecord[];
  items: ItemRecord[];
  /** Rocks, trees and herds that are not full, or were not for a while, and what resource areas hold. */
  resources: ResourceRecord[];
  houses?: HouseRecord[];
  guilds?: GuildRecord[];
  wars?: WarRecord[];
  /** The highest id that any character ever had, because deleted ones may live on in logs. */
  lastCharacter?: number;
}

/** What differs from the last snapshot. */
export interface Changes extends World {
  removedItems: number[];
  removedCharacters?: number[];
  removedHouses?: number[];
  removedGuilds?: number[];
  removedWars?: number[];
  /** Happened since the last snapshot. */
  gold: GoldRecord[];
}

/** Something that takes time at a tile. */
type Job = { target: Point } & (
  | { type: 'use' | 'recycle'; item: number }
  /** Itself, or with the contract of this id. */
  | { type: 'repair'; item: number; contract?: number }
  | { type: 'craft'; kind: Craftable; material?: Material }
  /** With a lockpick: on this practice lock, where one stands, or else on the chest at the tile. */
  | { type: 'pick'; item: number; lock?: number }
  /** With a lockpick: on this chest that someone dug up. */
  | { type: 'pick'; item: number; treasure: number }
  /** With a pen, on this paper or map. With `again`, over and over. */
  | { type: 'draw'; item: number; on: number; size: DrawnSize; again: boolean }
  /** Reading a map, or digging with a pickaxe. */
  | { type: 'read' | 'dig'; item: number }
  /** With a fishing rod, at the spot on that tile. */
  | { type: 'fish'; item: number }
);

/** Where the line of someone who fishes is, as everyone in view may know. */
const spotOf = ({ type, target: { x, y } }: Job): { spot?: Point } => (type === 'fish' ? { spot: { x, y } } : {});

const isChestJob = (job: Job): boolean => job.type === 'pick' && ('treasure' in job || job.lock === undefined);

/** How long one attempt takes. */
function attemptMs(job: Job): number {
  if (job.type === 'pick') return isChestJob(job) ? CHEST_PICK_MS : GATHER_MS;
  if (job.type === 'dig') return DIG_MS;
  return job.type === 'draw' || job.type === 'read' ? DRAW_MS : job.type === 'use' ? GATHER_MS : CRAFT_MS;
}

/** What someone dug up. Never saved: after a restart, the map leads to it again. */
interface Treasure extends Point {
  /** The ids of the map, which is used up when the chest is opened, and of whoever dug. */
  map: number;
  digger: number;
  kind: TreasureMap;
  /** When it and its guardians are gone. */
  until: number;
  guardians: Monster[];
}

type VendorCommand = ClientMessage & { type: 'hire' | 'let' | 'rent' | 'notice' | 'collectRent' | 'dress' | 'dismiss' | 'stock' | 'unstock' | 'leaveGold' | 'collectGold' | 'purchase' };
type TradeCommand = ClientMessage & { type: 'trade' | 'offer' | 'offerHouse' | 'accept' | 'cancel' };

/**
 * A trade between two characters. What is offered stays in its owner's backpack, where it is locked,
 * so there is nothing about a trade to save. An offered house is not locked: any change to it makes both accept again.
 */
interface Trade {
  /** The one who asked first. */
  sides: [Side, Side];
  /** Whether the other has said yes. */
  open: boolean;
  /** New after each change to the offers, and never the same in two trades. */
  version: number;
}

interface Side {
  character: Character;
  /** How many of each item, by its id. */
  offers: Map<number, number>;
  /** The house it offers, as both were last shown it, and all that must not have changed since. */
  house: { view: HouseOffer; seal: string } | null;
  accepted: boolean;
}

type Command =
  | TradeCommand
  | VendorCommand
  | { type: 'step'; direction: Direction; run: boolean }
  | { type: 'move'; id: number; amount: number; to: Destination }
  | { type: 'open'; id: number }
  | { type: 'close'; id: number }
  | { type: 'work'; job: Job }
  | { type: 'buy'; kind: Ware; amount: number }
  | { type: 'sell'; id: number; amount: number }
  | { type: 'learn'; skill: Skill; to: number }
  | (ClientMessage & { type: 'attack' | 'ready' | 'takeAll' | 'bandage' | 'cast' | 'drink' | 'envenom' | 'pick' | 'draw' | 'look' | 'answer' | 'healer' | 'pull' | 'forester' | 'agree' | 'accuse' | 'hide' | 'search' | 'track' | 'follow' | 'build' | 'house' | 'evict' | 'upkeep' | 'fix' | 'turn' | 'write' | 'askOrder' | 'handIn' | 'demolish' | 'smash' })
  | { type: 'stop' };

/** What a ghost can still do, besides walking and talking. */
const GHOST_COMMANDS: Command['type'][] = ['close', 'cancel', 'answer', 'healer', 'forester', 'agree', 'accuse', 'stop'];

/** What nobody else notices. All other commands give away whoever is hidden. */
const QUIET_COMMANDS: Command['type'][] = ['step', 'pull', 'close', 'ready', 'agree', 'accuse', 'look', 'hide', 'search', 'track', 'follow', 'stop'];

/** A bandage being put on someone. */
interface Healing {
  patient: Character;
  /** Whether the patient was a ghost when it began. */
  ghost: boolean;
  /** When it is done, or null while a ghost has not answered. */
  due: number | null;
  /** When the ghost has thought long enough. */
  until: number;
}

/** A spell being cast, and when it is done. */
interface Casting {
  spell: Spell;
  target: Fighter;
  due: number;
}

/** Poison at work in someone. */
interface Poisoning {
  /** How often it will still take health, and when next. */
  left: number;
  due: number;
  /** For whom the harm counts. Null when a monster did it. */
  by: Character | null;
}

/** What someone still loses to a Rend, for whom that counts, and how often and when next. */
interface Tear {
  who: Fighter;
  by: Character;
  damage: number;
  left: number;
  due: number;
}

/** What one character lately did to another. */
interface Assault {
  /** From when on another blow begins a new one. */
  until: number;
  /** Whether the other was innocent. That stays as it was at first, so that no fight becomes a crime while it goes on. */
  crime: boolean;
  woundedAt: number;
}

/** A backpack, bank box or bag, as the first part of a place inside it. */
type Container = { in: 'pack' | 'bank'; owner: number } | { in: 'bag'; bag: number };

export interface Character extends Sheet {
  readonly id: number;
  name: string;
  readonly account: number | null;
  /** The accounts it does not hear. */
  muted: Set<number>;
  looks: Looks | null;
  tint: number;
  template: StartChoice['template'] | null;
  /** As `titleOf` has it, and as others were told. */
  title: string | null;
  tile: Position;
  direction: Direction;
  /** Steps planned before the latest correction carry an older epoch and are ignored. */
  epoch: number;
  /** Carried out in the order given, so a player can walk to something and pick it up. */
  queue: Command[];
  busyUntil: number;
  /** Speaking uses up time ahead; how far this may run ahead of the clock is limited. */
  speechUntil: number;
  /** When a lingering character vanishes; null while a player controls it. */
  lingerUntil: number | null;
  /** The bags whose contents the player is told about, vendors by their ids below 0, and `BANK_BOX` while its own is open. */
  open: Set<number>;
  /** What it is doing; the next attempt succeeds or fails at `due`. */
  work: { job: Job; due: number; tool?: Worn[number]; /** Whether there is a fish at the line, until `due`. */ bites?: boolean } | null;
  /** The fishing spots its player was told of. */
  spots: Set<Spot>;
  /** Characters this one has been told about, and who has been told about this one: the same, seen from the other side. */
  known: Set<Character>;
  seenBy: Set<Character>;
  /** While nobody else sees it: how many steps it can still walk so, and when the next one comes back. Never saved. */
  hidden: { steps: number; at: number } | null;
  /** When it can next hide, search and track. */
  hideAt: number;
  searchAt: number;
  trackAt: number;
  /** Until then it cannot begin a spell, since it was hidden just before. For blows that is in `swingAt`. */
  alertUntil: number;
  /** What it last found tracks of, and which of them it follows. */
  tracks: Set<Fighter>;
  trail: { who: Fighter; until: number; told: string } | null;
  /** The same for monsters. */
  monsters: Set<Monster>;
  /** 0 for a ghost. */
  health: number;
  /** When the next point of health returns. */
  regainAt: number;
  mana: number;
  /** When the next point of mana returns. */
  manaAt: number;
  /** What the things it wears add to its most health and mana. */
  added: { health: number; mana: number };
  /** Whom it fights. */
  target: Fighter | null;
  /** The earliest moment of its next swing or shot, whatever happens until then. */
  swingAt: number;
  /** When it last swung or shot, from which a slower weapon taken up since counts its own time. */
  swungAt: number;
  /** The weapon in hand whose special move its next hit is to be. */
  readied: number | null;
  /** When it can ready the next move. */
  moveAt: number;
  /** Until then it neither strikes, by `swingAt`, nor casts. */
  stunnedUntil: number;
  /** Whether its player knows what may happen in the Lawless Lands. */
  agreed: boolean;
  /** What its player last read about the altar, if it is near. */
  altar: AltarState | null;
  /** Until when it is a criminal. */
  criminalUntil: number;
  murders: number;
  /** Milliseconds of play until one murder is forgotten, if there is any. */
  fades: number;
  orders: number;
  /** Who attacked it, without having been attacked by it before. */
  assaults: Map<Character, Assault>;
  /** The sign of its guild, as others were told. */
  sign: string | null;
  /** Who in view is its enemy in a war, as its player was told. */
  foes: Set<Character>;
  /** When enemies in a war last wounded it, by their ids. */
  wounds: Map<number, number>;
  /** Until then only fighters of its own guild can heal it in the Heartland. */
  aidUntil: number;
  /** The guilds that ask it to join, by their ids: who asked, and until what time of the world. Never saved. */
  invitations: Map<number, { by: number; until: number }>;
  /** Whom it can still report for its last death. */
  suspects: Character[];
  /** When it last struck or was struck. */
  foughtAt: number;
  /** Whether its player knows that there are no arrows. */
  toldNoArrows: boolean;
  /** Where its player knows of something better than it can take, with what that is. */
  toldBetter: Set<string>;
  healing: Healing | null;
  casting: Casting | null;
  /** Who is putting a bandage on it. */
  healer: Character | null;
  /** At most one, also while nobody has answered. */
  trade: Trade | null;
  /** When it may ask for the next one. */
  askAfter: number;
  /** When it can drink the next potion. */
  drinkAt: number;
  /** The wolves in whose hunting ground it is while they are hungry. */
  prey: SpawnArea | null;
  /** When it was last warned of them. */
  warnedAt: number;
}

/** Whatever can strike and be struck. */
type Fighter = Character | Monster;

/** How well something fights at this moment. */
interface Stance {
  weapon: Weapon;
  /** What it holds, if that is a thing that wears out. */
  item: Item | null;
  /** In tenths of a point. */
  skill: number;
  tactics: number;
  strength: number;
  dexterity: number;
  /** What the weapon itself adds to the damage. */
  bonus?: number;
  /** The share of the damage kept off. */
  armour: number;
  /** The share of the time between blows that a set saves. */
  haste?: number;
}

export interface Outgoing {
  to: number;
  message: ServerMessage;
}

/**
 * The rules of the world. It has no network, database or clock of its own:
 * commands go in, `tick` is told the time, and messages come out.
 */
export class Simulation {
  private readonly present = new Map<number, Character>();
  /** Everyone who has ever joined, by lower-case name. */
  private readonly roster = new Map<string, Character>();
  /** The same by id. */
  private readonly people = new Map<number, Character>();
  private readonly guilds: Guilds;
  /** Who is poisoned. Never saved. */
  private readonly poisoned = new Map<Fighter, Poisoning>();
  /** Never saved either. */
  private tears: Tear[] = [];
  /** Those who differ from what `takeChanges` last returned. */
  private readonly changed = new Set<Character>();
  /** The ids of those who put something on or lost it since the last tick. */
  private readonly redressed = new Set<number>();
  private readonly removed: number[] = [];
  private lines: ChatLine[] = [];
  private lastCharacter: number;
  /** Set shortly before a restart, when no new trade may begin. */
  closing = false;
  private readonly grid = new SpatialGrid<Character>(VIEW_RANGE);
  private now = 0;
  private outbox: Outgoing[] = [];
  private readonly random: () => number;
  private readonly map: Land<Ground, HouseRecord>;
  private lastHouse = 0;
  private lastVendor = 0;
  /** The ids of houses that were built, changed or taken down since the last call of `takeChanges`. */
  private readonly rebuilt = new Set<number>();
  private readonly items: Items;
  private readonly resources: Resources;
  private readonly herbs: Herbs;
  private readonly spots: FishingSpots;
  /** Rocks and trees that are empty and things that were smashed, by `placeOf`, and until when. */
  private readonly broken = new Map<string, Point & { until: number }>();
  private readonly monsters: Monsters;
  private readonly altar: Altar | null;
  /** By the id of the chest, also after that was opened, until the guardians leave. */
  private readonly treasures = new Map<number, Treasure>();
  /** Without the houses. */
  private readonly ground: Ground;
  private readonly sight: Terrain;
  /** Who has each bag open, or each vendor, by its id below 0: the same as every `Character.open`, seen from the other side. */
  private readonly watching = new Map<number, Set<Character>>();
  /** Add to the clock given to `tick` to get world time. */
  private timeOffset: number;
  private ticked = false;
  /** When the first tick was. */
  private startedAt = 0;
  private readonly graceMs: number;
  private lastTradeVersion = 0;
  private lookOverAt = 0;

  constructor({ random, map, characters = [], items = [], resources = [], houses = [], guilds = [], wars = [], time = 0, lastCharacter = 0, graceMs = COLLAPSE_GRACE_MS }: {
    random: () => number; map: Ground; graceMs?: number;
  } & Partial<World>) {
    this.timeOffset = time;
    this.graceMs = graceMs;
    this.items = new Items(items, (item, from, to) => this.announce(item, from, to));
    this.resources = new Resources(resources, random);
    this.random = random;
    this.map = new Land(map);
    this.ground = map;
    for (const { x, y, source, until } of this.resources.emptied(this.time)) {
      if (map.workplaceAt({ x, y }) === source) this.markBroken({ x, y }, until);
    }
    // One that waited for these to be gone still does.
    for (const { owner, bag, vendor, x, y } of items) {
      if (owner === null && bag === null && !vendor && map.workplaceAt({ x, y }) === 'rock' && !this.broken.has(placeOf({ x, y }))) this.markBroken({ x, y }, this.time);
    }
    for (const house of houses) {
      if (!this.map.isClear(ringOf(house))) throw new Error(`The map has something where the house "${house.name}" of ${house.builder} stands, at (${house.x}, ${house.y})`);
      this.map.put(house);
      this.lastHouse = Math.max(this.lastHouse, house.id);
      for (const { id } of house.vendors ?? []) this.lastVendor = Math.max(this.lastVendor, id);
    }
    for (const id of this.items.vendors) if (!this.vendor(id)) throw new Error(`Items are with vendor ${id}, who does not exist`);
    this.sight = sightOf(this.map);
    this.herbs = new Herbs(map.herbAreas, this.items, (tile) => map.isOpen(tile) && !this.map.houseAt(tile), random);
    this.spots = new FishingSpots(map, random);
    for (const { x, y, z, skills, attributes, locks, ...rest } of characters) {
      this.enrol({
        murders: 0, fades: 0, orders: 0, ...rest, skills: { ...skills }, attributes: { ...attributes }, locks: { ...locks }, tile: { x, y, z }, ...atRest(),
      });
    }
    this.lastCharacter = characters.reduce((highest, { id }) => Math.max(highest, id), lastCharacter);
    const world = this;
    this.guilds = new Guilds({
      get time() { return world.time; },
      nameOf: (id) => this.people.get(id)?.name ?? 'Someone',
      tell: (ids, news, about) => {
        for (const id of ids) {
          const character = this.present.get(id);
          if (character) this.send(character, { type: 'guildNews', news, ...about });
        }
      },
      announce: (winner, loser, how) => {
        for (const character of this.present.values()) this.send(character, { type: 'warOver', winner: winner.name, loser: loser.name, how });
      },
    }, guilds, wars, (id) => this.people.has(id));
    this.monsters = new Monsters({
      map: this.map, random,
      get now() { return world.now; },
      isDue: (time) => this.isDue(time),
      near: (tile) => this.grid.near(tile),
      appear: (monster) => { this.updateWitnesses(monster); },
      vanish: (monster, died) => {
        for (const character of [...monster.known]) this.lose(character, monster, died);
      },
      step: (monster, direction, hurried) => this.stepMonster(monster, direction, hurried),
      tellHealth: (monster) => this.tellHealth(monster),
    });
    this.altar = map.altar && new Altar(map.altar, this.monsters, random);
  }

  private enrol(character: Character): void {
    this.roster.set(character.name.toLowerCase(), character);
    this.people.set(character.id, character);
  }

  private get land(): TreasureLand {
    return TreasureLand.of(this.ground);
  }

  /** Puts up a house at once and returns its id, or null when something or someone is in the way. */
  putUp(plan: Omit<HouseRecord, 'id'>): number | null {
    const yard = yardOf(plan);
    if (!this.map.hasRoom(plan) || [...this.present.values()].some(({ tile }) => contains(yard, tile))) return null;
    const house = { ...plan, id: ++this.lastHouse };
    this.setHouse(house);
    this.monsters.remap(areaOf(house));
    return house.id;
  }

  /** Puts a house on the land or changes the one there, and tells everyone. */
  private setHouse(house: HouseRecord): void {
    this.map.put(house);
    this.rebuilt.add(house.id);
    for (const character of this.present.values()) this.send(character, { type: 'houses', houses: [this.viewHouse(house, character)] });
  }

  /** A house falls because nobody paid for it, or because its owner is no more. */
  collapse(id: number): void {
    this.tearDown(id, true);
  }

  /** At most one in each tick, and none right after a start, when nobody could have come back to pay. */
  private collapseNeglected(): void {
    if (this.now < this.startedAt + this.graceMs) return;
    for (const { id, paid } of this.map.houses.values()) {
      if (this.time < paid + NEGLECT_MS) continue;
      this.collapse(id);
      return;
    }
  }

  /** Makes a house vanish. Who was in it stays where it is, and what was in it lies there for an hour, for anyone. */
  tearDown(id: number, collapsed = false): void {
    const house = this.map.remove(id);
    if (!house) return;
    this.rebuilt.add(id);
    for (const item of this.lyingIn(house)) if (!item.corpse) this.items.fix(item, null, this.time);
    for (const vendor of house.vendors ?? []) this.unload(vendor);
    for (let left = house.earned ?? 0; left > 0; left -= MAX_STACK) {
      this.items.create('gold', Math.min(left, MAX_STACK), { in: 'ground', ...doorstepOf(house), z: 0 }, this.time, {}, { who: null, reason: 'rent' });
    }
    this.monsters.remap(areaOf(house));
    for (const character of this.present.values()) this.send(character, { type: 'houseGone', id, ...(collapsed && { collapsed }) });
  }

  /** The house of an account, which has one at most. */
  houseOf(account: number | null): HouseRecord | null {
    return [...this.map.houses.values()].find((house) => house.account === account) ?? null;
  }

  /** For admins: gives a house another name. */
  renameHouse(id: number, name: string): void {
    this.setHouse({ ...this.map.houses.get(id)!, name });
  }

  /** The house of a deed goes up while deed and materials go, or this returns why neither happens. */
  private build(character: Character, { id, x, y, design, door }: Command & { type: 'build' }): Refusal | null {
    const deed = this.items.get(id);
    if (deed?.place.in !== 'pack' || deed.place.owner !== character.id || !(deed.kind in DEEDS)) return 'gone';
    if (this.isLocked(character, deed)) return 'locked';
    if (this.houseOf(character.account)) return 'housed';
    const size = DEEDS[deed.kind as keyof typeof DEEDS];
    const needs = HOUSE_NEEDS[size];
    if (needs.some((need) => this.stacksFor(character, need).reduce((sum, { amount }) => sum + amount, 0) < need.amount)) return 'materials';
    const site = { x, y, size, design, door };
    const people = [...this.present.values()].map(({ tile }) => tile);
    const obstacle = whyNotBuild(this.map, site, character.tile, people, (tile) => this.items.at(tile).size > 0);
    if (obstacle) return obstacle;
    for (const need of needs) this.spend(character, need);
    this.items.take(deed, 1, this.time);
    this.putUp({ ...site, name: `House of ${character.name}`, builder: character.name, account: character.account, open: false, paid: this.time + WEEK_MS });
    this.sendLoad(character);
    return null;
  }

  /** The house of a character who stands at its door or in it, or why it cannot do anything with it. */
  private houseAtHand(character: Character): HouseRecord | Refusal {
    const house = this.houseOf(character.account);
    return !house ? 'homeless' : isAtHouse(house, character.tile) ? house : 'far';
  }

  private changeHouse(character: Character, { name, open, befriend, unfriend }: Command & { type: 'house' }): Refusal | null {
    const house = this.houseAtHand(character);
    if (typeof house === 'string') return house;
    if (open === false && isRented(house)) return 'rented';
    const friends = new Set(house.friends);
    for (const other of [befriend, unfriend]) {
      if (other === undefined) continue;
      const friend = this.find(other);
      if (!friend) {
        this.send(character, { type: 'unknown', name: other });
        return null;
      }
      if (other === befriend) friends.add(friend.id);
      else friends.delete(friend.id);
    }
    if (friends.size > MAX_FRIENDS) return 'friendsFull';
    this.setHouse({ ...house, ...(name !== undefined && { name }), ...(open !== undefined && { open }), ...(open === false && { spots: 0 }), friends: [...friends] });
    this.shutOut();
    return null;
  }

  /** Puts out whoever is in a house where it may not be, and closes the bags that someone may no longer use. */
  private shutOut(): void {
    if (this.map.houses.size === 0) return;
    for (const character of this.present.values()) {
      const house = this.map.houseAt(character.tile);
      if (house && !this.mayEnter(house, character)) this.putOut(character, doorstepOf(house));
      else if (character.open.size > 0) this.closeLost(character);
    }
  }

  private evict(character: Character, { id }: Command & { type: 'evict' }): Refusal | null {
    const house = this.houseAtHand(character);
    if (typeof house === 'string') return house;
    const guest = this.present.get(id);
    if (!guest || this.map.houseAt(guest.tile) !== house || guest.account === character.account) return 'gone';
    this.putOut(guest, doorstepOf(house));
    return null;
  }

  /** Gold and time change together, or this returns why neither does. Anyone may pay for any house. */
  private payUpkeep(character: Character, { id, weeks }: Command & { type: 'upkeep' }): Refusal | null {
    const house = this.map.houses.get(id);
    if (!house) return 'gone';
    if (!isAtHouse(house, character.tile)) return 'far';
    if (weeks > weeksToPay(house.paid - this.time)) return 'paidAhead';
    const gold = weeks * UPKEEP[house.size];
    if (this.stacksOf(character, 'gold').reduce((sum, stack) => sum + stack.amount, 0) < gold) return 'poor';
    this.spend(character, { kind: 'gold', amount: gold }, { who: character.id, reason: 'upkeep' });
    this.setHouse({ ...house, paid: house.paid + weeks * WEEK_MS });
    this.send(character, { type: 'paid', weeks, gold });
    this.sendLoad(character);
    return null;
  }

  /** Fixes something in its owner's house, changes who may use it, or releases it. */
  private fix(character: Character, { id, access }: Command & { type: 'fix' }): Refusal | null {
    const item = this.items.get(id);
    if (!item) return 'gone';
    const reason = this.whyNotTouch(character, item);
    if (reason) return reason;
    const house = item.place.in === 'ground' ? this.map.houseAt(item.place) : null;
    if (!house || !this.standing(house, character).yours) return 'outside';
    if (kindOf(item).fixed) return 'fixed';
    if (!access && this.isLaden(item)) return 'laden';
    if (access && !item.fixed && kindOf(item).furniture) {
      const obstacle = this.whyNotFurnish(house, item.place as Point);
      if (obstacle) return obstacle;
    }
    if (access && !item.fixed && this.items.count(this.fixedIn(house)) + this.items.count([item]) > FIXED_ITEMS[house.size]) return 'houseFull';
    if (access !== (item.fixed ?? null)) this.items.fix(item, access, this.time);
    this.shutOut();
    return null;
  }

  /** Why a piece of furniture cannot be fixed on a tile of a house. */
  private whyNotFurnish(house: HouseRecord, { x, y }: Point): Refusal | null {
    const isHere = (tile: Point) => tile.x === x && tile.y === y;
    if ([...this.present.values()].some(({ tile }) => isHere(tile))) return 'standing';
    if (this.isFurnished({ x, y }) || house.vendors?.some(isHere)) return 'furnished';
    return leavesWay(this.map, house, (tile) => this.isFurnished(tile), { x, y }) ? null : 'blocking';
  }

  private isFurnished(tile: Point): boolean {
    for (const item of this.items.at(tile)) if (item.fixed && kindOf(item).furniture) return true;
    return false;
  }

  private turn(character: Character, id: number): Refusal | null {
    const item = this.items.get(id);
    if (!item || !kindOf(item).furniture) return 'gone';
    const reason = this.whyNotTouch(character, item);
    if (reason) return reason;
    if (item.fixed) return 'secured';
    const house = item.place.in === 'ground' ? this.map.houseAt(item.place) : null;
    if (!house || !this.standing(house, character).yours) return 'outside';
    this.items.turn(item);
    return null;
  }

  /** Whether an item is a crate or the like with something in it. */
  private isLaden(item: Item): boolean {
    return kindOf(item).holds !== undefined && this.items.inBag(item.id).size > 0;
  }

  /** What is fixed in a house, without what is inside that. */
  private fixedIn(house: HouseRecord): Item[] {
    return this.lyingIn(house).filter(({ fixed }) => fixed);
  }

  private lyingIn(house: HouseRecord): Item[] {
    return tilesIn(areaOf(house)).flatMap((tile) => [...this.items.at(tile)]);
  }

  /** What a house is to someone. */
  private standing({ account, friends = [] }: HouseRecord, character: Character): Pick<HouseView, 'yours' | 'friend'> {
    return { yours: account === character.account, friend: friends.includes(character.id) };
  }

  private mayEnter(house: HouseRecord, character: Character): boolean {
    if (isCriminal(character, this.now)) return false;
    const standing = this.standing(house, character);
    if (house.open || standing.yours || standing.friend) return true; // which spares looking for its corpse
    return isOpenTo({ ...house, ...standing }, (this.items.remainsOf(character.id)?.place ?? null) as Point | null);
  }

  /** Whether an item is not in, or is itself, a fixed one that is not for this character. */
  private mayUse(character: Character, item: Item): boolean {
    const { fixed, place } = this.items.around(item).at(-1)!;
    const house = fixed && place.in === 'ground' && this.map.houseAt(place);
    return !fixed || !house || mayUse(fixed, this.standing(house, character));
  }

  /** Says whose it is and who its friends are only to its owner. */
  private viewHouse(house: HouseRecord, character: Character): HouseView {
    const { account: _, friends = [], paid, vendors = [], departed: __, farewells: ___, spots = 0, rent = 0, earned = 0, ...view } = house;
    const free = spots - vendors.filter(({ renter }) => renter).length;
    const standing = this.standing(house, character);
    return {
      ...view, left: paid - this.time, ...standing, ...(vendors.length > 0 && { vendors: vendors.map((vendor) => this.viewVendor(house, vendor, character)) }),
      ...(free > 0 && { offer: { free, rent } }), ...(standing.yours && { letting: { spots, rent, earned } }),
      ...(standing.yours && { friends: friends.flatMap((id) => [...this.roster.values()].find((one) => one.id === id)?.name ?? []) }),
    };
  }

  private viewVendor(house: HouseRecord, { paid: _, sales: __, renter, rent = 0, ends, ...vendor }: VendorRecord, character: Character): VendorView {
    const yours = this.owns(character, house, renter);
    const name = renter && (yours || this.standing(house, character).yours) && [...this.roster.values()].find(({ id }) => id === renter)?.name;
    return { ...vendor, yours, ...(name && { rental: { renter: name, rent, ends: ends === undefined ? null : ends - this.time } }) };
  }

  /** Whether a vendor in a house is someone's: that of its renter or, without one, of the owner of the house. */
  private owns(character: Character, house: HouseRecord, renter: number | undefined): boolean {
    return renter ? renter === character.id : this.standing(house, character).yours;
  }

  private demolish(character: Character): Refusal | null {
    const house = this.houseAtHand(character);
    if (typeof house === 'string') return house;
    if (isRented(house)) return 'rented';
    if (house.vendors?.length) return 'vendors';
    this.tearDown(house.id);
    for (const { kind, amount } of HOUSE_NEEDS[house.size]) this.give(character, kind, amount / 2);
    return null;
  }

  private vendor(id: number): { house: HouseRecord; vendor: VendorRecord } | null {
    for (const house of this.map.houses.values()) {
      const vendor = house.vendors?.find((one) => one.id === id);
      if (vendor) return { house, vendor };
    }
    return null;
  }

  /** Changes a vendor. Only what others can see of it is worth telling everyone. */
  private setVendor(id: number, change: Partial<VendorRecord>, isSeen: boolean): void {
    const { house } = this.vendor(id)!;
    const changed = { ...house, vendors: house.vendors!.map((one) => (one.id === id ? { ...one, ...change } : one)) };
    if (isSeen) this.setHouse(changed);
    else {
      this.map.put(changed);
      this.rebuilt.add(house.id);
    }
    this.tellLedger(id);
  }

  /** Tells the owner of a vendor, while it is open, what nobody else may know. */
  private tellLedger(id: number): void {
    const { house, vendor } = this.vendor(id)!;
    for (const viewer of this.watching.get(-id) ?? []) {
      if (this.owns(viewer, house, vendor.renter)) this.send(viewer, { type: 'ledger', id, left: vendor.paid - this.time, sales: vendor.sales });
    }
  }

  /** All commands to vendors. Returns why nothing happened. */
  private deal(character: Character, command: VendorCommand): Refusal | null {
    if (command.type === 'hire') return this.hire(character);
    if (command.type === 'purchase') return this.buyFrom(character, command);
    if (command.type === 'let') return this.letSpots(character, command);
    if (command.type === 'rent') return this.rentSpot(character, command);
    if (command.type === 'notice') return this.giveNotice(character, command.id);
    if (command.type === 'collectRent') return this.collectRent(character);
    const item = 'item' in command ? this.items.get(command.item) : undefined;
    const id = command.type === 'unstock' ? (item?.place.in === 'vendor' ? item.place.vendor : 0) : command.id;
    const found = this.vendor(id);
    if (!found) return 'gone';
    if (!character.open.has(-id)) return 'far';
    if (!this.owns(character, found.house, found.vendor.renter)) return 'forbidden';
    switch (command.type) {
      case 'dress':
        this.setVendor(id, { name: command.name, looks: command.looks }, true);
        return null;
      case 'dismiss':
        if (this.items.withVendor(id).size > 0) return 'stocked';
        this.discharge(id);
        return null;
      case 'stock':
        return this.stock(character, id, item, command);
      case 'unstock':
        if (command.amount > item!.amount) return 'gone';
        if (!this.hasRoom(character, item!, command.amount, 0)) return 'full';
        this.pocket(character, item!, command.amount);
        return null;
      case 'leaveGold': {
        const purse = this.stacksOf(character, 'gold');
        if (sumOf(purse) < command.amount) return 'poor';
        this.payInto(id, purse, command.amount);
        this.sendLoad(character);
        return null;
      }
      case 'collectGold': {
        let left = command.amount;
        for (const stack of this.tillOf(id)) {
          const amount = Math.min(left, stack.amount);
          if (amount === 0) break;
          if (!this.hasRoom(character, stack, amount, 0)) return 'full';
          this.pocket(character, stack, amount);
          left -= amount;
        }
        this.sendLoad(character); // also when there was none
        return null;
      }
    }
  }

  /** The gold of a vendor. */
  private tillOf(vendor: number): Item[] {
    return [...this.items.withVendor(vendor)].filter(({ kind }) => kind === 'gold');
  }

  private hire(character: Character): Refusal | null {
    const house = this.map.houseAt(character.tile);
    if (!house || !this.standing(house, character).yours) return 'outside';
    const { vendors = [], spots = 0 } = house;
    const rented = vendors.filter(({ renter }) => renter).length;
    if (vendors.length - rented + Math.max(rented, spots) >= VENDORS[house.size]) return 'vendorsFull';
    return this.place(character, house);
  }

  /** Puts a new vendor where a character stands in a house. Its first day costs no fee. */
  private place(character: Character, house: HouseRecord, rental: Pick<VendorRecord, 'renter' | 'rent'> = {}): Refusal | null {
    const { vendors = [] } = house;
    const { x, y } = character.tile;
    if (vendors.some((other) => other.x === x && other.y === y)) return 'occupied';
    this.setHouse({
      ...house,
      vendors: [...vendors, { id: ++this.lastVendor, name: 'Vendor', looks: randomLooks(this.random), direction: character.direction, x, y, idle: false, paid: this.time + DAY_MS, sales: [], ...rental }],
    });
    return null;
  }

  private letSpots(character: Character, { spots, rent }: VendorCommand & { type: 'let' }): Refusal | null {
    const house = this.houseAtHand(character);
    if (typeof house === 'string') return house;
    if (spots > 0 && !house.open) return 'private';
    if (spots + (house.vendors ?? []).filter(({ renter }) => !renter).length > VENDORS[house.size]) return 'vendorsFull';
    this.setHouse({ ...house, spots, rent });
    return null;
  }

  /** The first day is paid from the backpack, all others from the gold of the vendor. */
  private rentSpot(character: Character, { id, rent }: VendorCommand & { type: 'rent' }): Refusal | null {
    const house = this.map.houses.get(id);
    if (!house) return 'gone';
    if (this.standing(house, character).yours) return 'ownSpot';
    if (this.map.houseAt(character.tile) !== house) return 'indoors';
    if ([...this.map.houses.values()].some(({ vendors = [] }) => vendors.some(({ renter }) => renter === character.id))) return 'oneSpot';
    if ((house.spots ?? 0) <= (house.vendors ?? []).filter(({ renter }) => renter).length) return 'noSpot';
    if (rent !== house.rent) return 'newRent';
    if (sumOf(this.stacksOf(character, 'gold')) < rent) return 'poor';
    const reason = this.place(character, { ...house, earned: (house.earned ?? 0) + rent }, { renter: character.id, rent });
    if (reason) return reason;
    this.spend(character, { kind: 'gold', amount: rent }, { who: character.id, reason: 'rent' });
    this.sendLoad(character);
    return null;
  }

  /** The spot is not offered again when the renter has gone. */
  private giveNotice(character: Character, id: number): Refusal | null {
    const house = this.houseAtHand(character);
    if (typeof house === 'string') return house;
    const vendor = house.vendors?.find((one) => one.id === id);
    if (!vendor?.renter) return 'gone';
    if (vendor.ends !== undefined) return null;
    this.setHouse({ ...house, spots: Math.max(0, (house.spots ?? 0) - 1), vendors: house.vendors!.map((one) => (one === vendor ? { ...one, ends: this.time + NOTICE_MS } : one)) });
    return null;
  }

  private collectRent(character: Character): Refusal | null {
    const house = this.houseAtHand(character);
    if (typeof house === 'string') return house;
    const gold = Math.min(house.earned ?? 0, MAX_STACK);
    if (gold === 0) return null;
    if (!this.hasRoom(character, { kind: 'gold' }, gold, 0)) return 'full';
    this.give(character, 'gold', gold, {}, { who: character.id, reason: 'rent' });
    this.setHouse({ ...house, earned: house.earned! - gold });
    this.sendLoad(character);
    return null;
  }

  /** Takes something new for sale, or changes the price of what is there. */
  private stock(character: Character, id: number, item: Item | undefined, { amount, price, each }: VendorCommand & { type: 'stock' }): Refusal | null {
    const isThere = item?.place.in === 'vendor' && item.place.vendor === id;
    if (!item || amount > item.amount || !(isThere || (this.carries(character, item) && this.sees(character, item.place)))) return 'gone';
    if (item.kind === 'gold') return 'unwanted';
    if (item.place.in === 'worn') return 'takeoff';
    if (this.isLocked(character, item)) return 'locked';
    if (this.items.inBag(item.id).size > 0) return 'filled';
    const goods = [...this.items.withVendor(id)].filter(({ kind }) => kind !== 'gold');
    const alike = each ? goods.filter(({ place }) => place.in === 'vendor' && place.each && place.price === price) : [];
    const joins = alike.some((other) => other !== item && hasRoomFor(other, item, amount));
    if (!joins && goods.length >= VENDOR_ITEMS && (!isThere || isPart(item, amount))) return 'vendorFull';
    this.settle(item, amount, { in: 'vendor', vendor: id, price, each }, alike);
    this.closeLost(character); // the bag, if it was one
    this.sendLoad(character);
    return null;
  }

  /** Gold and goods change hands together, for the price the buyer saw, or this returns why neither does. */
  private buyFrom(character: Character, { item: id, amount, price, each }: VendorCommand & { type: 'purchase' }): Refusal | null {
    const item = this.items.get(id);
    if (item?.place.in !== 'vendor' || item.place.price === null) return 'sold';
    const { place } = item;
    if (!character.open.has(-place.vendor)) return 'far';
    const { vendor } = this.vendor(place.vendor)!;
    if (vendor.idle) return 'idle';
    if (place.price !== price || place.each !== each || (!each && amount !== item.amount)) return 'repriced';
    if (amount > item.amount) return 'sold';
    const gold = costOf({ price, each }, amount);
    const reason = this.whyNotPay(character, gold, item, amount);
    if (reason) return reason;
    const { kind, material } = item;
    this.payInto(vendor.id, this.stacksOf(character, 'gold'), gold);
    this.pocket(character, item, amount);
    this.send(character, { type: 'bought', kind, material, amount, gold });
    const before = vendor.sales.find((sale) => sale.kind === kind && sale.material === material);
    const sale = { kind, ...(material && { material }), amount: amount + (before?.amount ?? 0), gold: gold + (before?.gold ?? 0) };
    this.setVendor(vendor.id, { sales: [...vendor.sales.filter((other) => other !== before), sale] }, false);
    return null;
  }

  /** Moves gold from a backpack, which must hold enough, to a vendor. */
  private payInto(vendor: number, purse: Item[], amount: number): void {
    let left = amount;
    for (const stack of purse) {
      const part = Math.min(left, stack.amount);
      if (part > 0) this.settle(stack, part, { in: 'vendor', vendor, price: null, each: false }, this.tillOf(vendor));
      left -= part;
    }
  }

  /** Moves some or all of an item into a backpack that has room for it. */
  private pocket(character: Character, item: Item, amount: number): void {
    const pack: Container = { in: 'pack', owner: character.id };
    this.settle(item, amount, this.spotIn(pack), this.contentsOf(pack));
    this.sendLoad(character);
  }

  /** Moves some or all of an item to a place, or onto one of these stacks there if it has room. */
  private settle(item: Item, amount: number, to: Place, stacks: Item[]): void {
    const stack = stacks.find((other) => other !== item && hasRoomFor(other, item, amount));
    if (stack) this.items.merge(item, amount, stack, this.time);
    else this.items.move(item, amount, to, this.time);
  }

  /** Takes the fee, and the rent for the owner of the house, of every day that has begun, as far as the gold goes. Whoever cannot pay does not sell, and leaves in the end. */
  private takeFees(): void {
    for (const { vendors = [] } of [...this.map.houses.values()]) {
      for (const { id, idle, ...vendor } of vendors) {
        const { rent = 0, ends = Infinity } = vendor;
        if (vendor.paid > this.time && ends > this.time) continue;
        let { paid } = vendor;
        let earned = 0;
        while (paid <= this.time && paid < ends && sumOf(this.tillOf(id)) >= FEE + rent) {
          this.payOut(id, FEE, 'fee');
          this.payOut(id, rent, 'rent');
          earned += rent;
          paid += DAY_MS;
        }
        if (earned > 0) {
          const { house } = this.vendor(id)!;
          this.setHouse({ ...house, earned: (house.earned ?? 0) + earned });
        }
        const isIdle = paid <= this.time;
        if (this.time >= ends) this.moveOut(id, true);
        else if (this.time >= paid + VENDOR_STAYS_MS) this.moveOut(id, false);
        else if (paid !== vendor.paid || isIdle !== idle) this.setVendor(id, { paid, idle: isIdle }, isIdle !== idle);
      }
    }
  }

  private payOut(vendor: number, amount: number, reason: 'fee' | 'rent'): void {
    let left = amount;
    for (const stack of this.tillOf(vendor)) {
      const part = Math.min(left, stack.amount);
      if (part > 0) this.items.take(stack, part, this.time, { who: null, reason });
      left -= part;
    }
  }

  /** What a vendor had lies where it stood for an hour. Whose it was is told, now or on the next arrival. */
  private moveOut(id: number, notice: boolean): void {
    const { house, vendor } = this.vendor(id)!;
    this.unload(vendor);
    this.discharge(id);
    const { renter, name } = vendor;
    const owners = [...this.present.values()].filter((one) => one.lingerUntil === null && this.owns(one, house, renter));
    for (const owner of owners) this.send(owner, { type: 'vendorsLeft', names: [name], ...(notice && { notice }) });
    if (owners.length > 0) return;
    const left = this.map.houses.get(house.id)!;
    this.map.put({ ...left, ...(renter ? { farewells: [...left.farewells ?? [], { renter, name, notice }] } : { departed: [...left.departed ?? [], name] }) });
  }

  /** Makes a vendor vanish who has nothing. */
  private discharge(id: number): void {
    this.closeForAll(-id);
    const { house } = this.vendor(id)!;
    this.setHouse({ ...house, vendors: house.vendors!.filter((one) => one.id !== id) });
  }

  private unload({ id, x, y }: VendorRecord): void {
    this.closeForAll(-id);
    for (const item of [...this.items.withVendor(id)]) this.items.move(item, item.amount, { in: 'ground', x, y, z: 0 }, this.time);
  }

  private tellDeparted(character: Character): void {
    for (const house of [...this.map.houses.values()]) {
      const mine = house.farewells?.filter(({ renter }) => renter === character.id) ?? [];
      if (mine.length === 0) continue;
      for (const { name, notice } of mine) this.send(character, { type: 'vendorsLeft', names: [name], ...(notice && { notice }) });
      this.map.put({ ...house, farewells: house.farewells!.filter(({ renter }) => renter !== character.id) });
      this.rebuilt.add(house.id);
    }
    const house = character.account === null ? null : this.houseOf(character.account);
    if (!house?.departed?.length) return;
    this.send(character, { type: 'vendorsLeft', names: house.departed });
    this.map.put({ ...house, departed: [] });
    this.rebuilt.add(house.id);
  }

  /** Moves someone from inside a house to its doorstep. */
  private putOut(character: Character, doorstep: Point): void {
    this.jump(character, doorstep);
    this.send(character, { type: 'putOut' });
  }

  /** Moves someone at once. Everyone who sees it is shown the jump, not a walk through what is between. */
  private jump(character: Character, to: Point): void {
    const before = new Set(this.itemsInView(character.tile));
    this.grid.remove(character);
    character.tile = { ...to, z: character.tile.z };
    this.grid.add(character);
    this.changed.add(character);
    for (const other of this.updateKnown(character)) {
      this.send(other, { type: 'leave', id: character.id });
      this.show(other, character);
    }
    const now = this.itemsInView(character.tile);
    const appeared = now.filter((item) => !before.delete(item));
    if (appeared.length > 0) this.send(character, { type: 'items', items: appeared.map(viewItem) });
    if (before.size > 0) this.send(character, { type: 'gone', ids: [...before].map(({ id }) => id) });
    this.closeLost(character);
    this.endFarTrade(character);
    this.correct(character);
  }

  /** The land on which this character walks. */
  private wayOf(character: Character): Terrain {
    return landFor(this.map, (house) => this.mayEnter(house, character), (tile) => this.isFurnished(tile));
  }

  /** The land as this character finds it, with the doors of private houses closed, to reach things there also across furniture. */
  private landOf(character: Character): Terrain {
    return landFor(this.map, (house) => this.mayEnter(house, character));
  }

  /** The id of a character who is in the world, or null. */
  idOf(name: string): number | null {
    const character = this.roster.get(name.toLowerCase());
    return character && this.present.has(character.id) ? character.id : null;
  }

  /** The characters of an account. */
  charactersOf(account: number): { id: number; name: string; present: boolean; /** Until it vanishes. */ seconds: number | null }[] {
    return [...this.roster.values()].filter((character) => character.account === account)
      .map(({ id, name, lingerUntil }) => ({
        id, name, present: this.present.has(id),
        seconds: lingerUntil === null || !this.present.has(id) ? null : Math.max(0, Math.ceil((lingerUntil - this.now) / 1_000)),
      }));
  }

  /** A character by its name, whether it is in the world or not. */
  find(name: string): Pick<Character, 'id' | 'name' | 'account'> | null {
    return this.roster.get(name.toLowerCase()) ?? null;
  }

  /** Why an account cannot enter the world as this character, or make it if nobody has the name. */
  whyNotEnter(account: number, name: string): { reason: Denial; name?: string; seconds?: number } | null {
    const character = this.find(name);
    if (character && character.account !== account) return { reason: 'taken' };
    const own = this.charactersOf(account);
    const playing = own.find(({ id, present }) => present && id !== character?.id);
    if (playing) return { reason: 'playing', name: playing.name, ...(playing.seconds !== null && { seconds: playing.seconds }) };
    if (character) return null;
    return isReservedName(name) ? { reason: 'reserved' } : own.length >= MAX_CHARACTERS ? { reason: 'full' } : null;
  }

  /** Makes a character and all it has disappear for ever, out of the world if it is there. */
  remove(id: number): void {
    const character = [...this.roster.values()].find((other) => other.id === id);
    if (!character) return;
    if (this.present.has(id)) {
      this.interrupt(character);
      this.vanish(character);
    }
    this.guilds.forget(id);
    this.items.removeAllOf(id, this.time);
    for (const house of [...this.map.houses.values()]) if (house.friends?.includes(id)) this.setHouse({ ...house, friends: house.friends.filter((friend) => friend !== id) });
    for (const vendor of [...this.map.houses.values()].flatMap(({ vendors = [] }) => vendors.filter(({ renter }) => renter === id))) {
      this.unload(vendor);
      this.discharge(vendor.id);
    }
    this.roster.delete(character.name.toLowerCase());
    this.people.delete(id);
    this.changed.delete(character);
    this.removed.push(id);
  }

  /** Gives a character another name, which must be free. */
  rename(id: number, name: string): void {
    const character = [...this.roster.values()].find((other) => other.id === id)!;
    this.roster.delete(character.name.toLowerCase());
    this.items.rename(character.name, name);
    const builder = character.name;
    character.name = name;
    this.roster.set(name.toLowerCase(), character);
    for (const house of [...this.map.houses.values()]) {
      if (house.builder === builder || house.friends?.includes(id) || house.vendors?.some(({ renter }) => renter === id)) this.setHouse({ ...house, builder: house.builder === builder ? name : house.builder });
    }
    this.changed.add(character);
    for (const other of character.seenBy) {
      this.send(other, { type: 'leave', id });
      this.show(other, character);
    }
    this.guilds.refresh(id);
  }

  /** Everyone in the world. `seconds` is how long one stays whose player is gone. */
  everyone(): { id: number; name: string; account: number | null; x: number; y: number; seconds: number | null }[] {
    return [...this.present.values()].map(({ id, name, account, tile, lingerUntil }) => ({
      id, name, account, x: tile.x, y: tile.y, seconds: lingerUntil === null ? null : Math.ceil((lingerUntil - this.now) / 1_000),
    }));
  }

  /** What a player must still choose for a character, with its present looks, or null when `choice` says enough. */
  undecided(name: string, choice?: Choice): { looks: Looks | null; start: boolean } | null {
    const character = this.roster.get(name.toLowerCase());
    const start = !character?.template;
    if (start ? choice?.template : choice || character.looks) return null;
    return { looks: character ? looksOf(character) : null, start };
  }

  /**
   * Gives a player control of a character and returns its id. One that is still in the world,
   * lingering or played from elsewhere, carries on from where it is. The choice is needed for one
   * that is `undecided` and does nothing for any other, so nobody can start twice. Whether the
   * account may do this is for `whyNotEnter` to say.
   */
  join(name: string, choice?: Choice, account: number | null = null, muted: Iterable<number> = []): number {
    const key = name.toLowerCase();
    let character = this.roster.get(key);
    if (this.undecided(name, choice)) throw new Error(`${name} still needs a choice`);
    if (!character) {
      character = {
        id: ++this.lastCharacter, name, account, looks: null, tint: 0, template: null, skills: noSkills(),
        attributes: { strength: 0, dexterity: 0, intelligence: 0 }, locks: noLocks(),
        tile: this.spawnTile(), direction: 2, health: 0, mana: 0, murders: 0, fades: 0, orders: this.time - ORDER_EVERY_MS, ...atRest(),
      };
      this.enrol(character);
    }
    if (choice && !character.looks) {
      character.looks = choice.looks;
      this.changed.add(character);
    }
    if (!character.template) this.begin(character, choice as StartChoice);
    character.title = titleOf(character.skills);
    character.epoch = 0;
    character.muted = new Set(muted);
    character.agreed = false;
    character.altar = character.trail = null;
    this.interrupt(character);
    character.lingerUntil = null;
    character.sign = this.guilds.of(character.id)?.sign ?? null;
    this.guilds.see(character.id);
    if (this.present.has(character.id)) {
      // Messages still waiting were meant for the connection this one replaces.
      this.outbox = this.outbox.filter(({ to }) => to !== character.id);
      this.send(character, { type: 'welcome', ...describe(character), worn: this.wornOn(character) });
      for (const other of character.known) this.show(character, other);
      for (const monster of character.monsters) this.send(character, this.arrival(monster));
      this.introduce(character);
      return character.id;
    }
    if (!this.map.isOpen(character.tile)) { // a rock returned or the map was edited since the last visit
      character.tile = this.besideRock(character.tile) ?? this.spawnTile();
      this.changed.add(character);
    }
    const house = this.map.houseAt(character.tile);
    if (house && (!this.mayEnter(house, character) || this.isFurnished(character.tile))) { // it was built, closed or furnished since the last visit
      character.tile = { ...doorstepOf(house), z: 0 };
      this.changed.add(character);
    }
    character.regainAt = this.now + REGAIN_MS;
    character.manaAt = this.now + this.manaPace(character);
    this.present.set(character.id, character);
    this.grid.add(character);
    this.send(character, { type: 'welcome', ...describe(character), worn: this.wornOn(character) });
    this.refit(character);
    this.updateKnown(character);
    this.introduce(character);
    return character.id;
  }

  private begin(character: Character, choice: StartChoice): void {
    const { skills, attributes } = startOf(choice);
    character.template = choice.template;
    character.attributes = { ...attributes };
    for (const [skill, points] of Object.entries(skills)) character.skills[skill as Skill] = points * 10;
    character.health = maxHealth(attributes);
    character.mana = maxMana(attributes);
    this.changed.add(character);
    for (const [kind, amount] of gearOf(skills)) {
      this.items.create(kind, amount, this.spotIn({ in: 'pack', owner: character.id }), this.time, {}, { who: character.id, reason: 'start' });
    }
  }

  /** The player is gone. A ghost vanishes at once, and so does a character in the inn, or in its own house or that of a friend, unless it was just fighting. */
  disconnect(id: number): void {
    const character = this.present.get(id);
    if (!character) return;
    this.interrupt(character);
    const house = this.map.houseAt(character.tile);
    const { yours, friend } = house ? this.standing(house, character) : {};
    const safe = (yours || friend || this.map.buildingAt(character.tile)?.name === 'inn') && this.now >= character.foughtAt + FIGHT_MS;
    if (safe || character.health === 0) this.vanish(character);
    else character.lingerUntil = this.now + LINGER_MS;
    this.guilds.see(id);
  }

  /** Ends everything a character is doing or was about to do. */
  private interrupt(character: Character, trade: TradeEnd = 'left', healing: HealingEnd = 'left'): void {
    character.queue = [];
    this.rest(character);
    this.setTarget(character, null);
    this.unready(character);
    this.endHealing(character, healing);
    this.endTrade(character, trade);
    this.closeAll(character);
  }

  private vanish(character: Character): void {
    const { id } = character;
    if (character.healer) this.endHealing(character.healer, 'left');
    this.poisoned.delete(character);
    for (const [who, { by }] of this.poisoned) if (by === character) this.cure(who);
    this.tears = this.tears.filter(({ by, who }) => by !== character && who !== character);
    this.leaveAlone(character);
    this.present.delete(id);
    this.grid.remove(character);
    for (const other of character.seenBy) {
      other.known.delete(character);
      other.foes.delete(character);
      this.send(other, { type: 'leave', id });
    }
    for (const other of character.known) other.seenBy.delete(character);
    character.known.clear();
    character.foes.clear();
    character.seenBy.clear();
    character.hidden = character.trail = null;
    character.tracks.clear();
    for (const monster of character.monsters) monster.known.delete(character);
    character.monsters.clear();
    character.prey = null;
  }

  /** Queues a step; it happens on a tick once the previous step has finished. */
  step(id: number, direction: Direction, run: boolean, epoch: number): void {
    const character = this.present.get(id);
    if (!character || epoch !== character.epoch) return;
    const steps = character.queue.filter(({ type }) => type === 'step').length;
    if (steps >= MAX_QUEUED_STEPS) this.correct(character);
    else character.queue.push({ type: 'step', direction, run });
  }

  /** Queues moving some or all of an item. */
  move(id: number, item: number, amount: number, to: Destination): void {
    this.queueAction(id, { type: 'move', id: item, amount, to });
  }

  /** Queues looking into a bag. */
  open(id: number, bag: number): void {
    this.queueAction(id, { type: 'open', id: bag });
  }

  /** Queues no longer looking into a bag. */
  close(id: number, bag: number): void {
    this.queueAction(id, { type: 'close', id: bag });
  }

  /** Queues working on a tile with an item. */
  use(id: number, item: number, target: Point): void {
    this.queueAction(id, { type: 'work', job: { type: 'use', item, target } });
  }

  /** Queues making something at its station. */
  craft(id: number, kind: Craftable, target: Point, material?: Material): void {
    this.queueAction(id, { type: 'work', job: { type: 'craft', kind, material, target } });
  }

  /** Queues repairing an item at its station, itself or with a contract. */
  repair(id: number, item: number, target: Point, contract?: number): void {
    this.queueAction(id, { type: 'work', job: { type: 'repair', item, target, contract } });
  }

  /** Queues turning an item back into some of its material at its station. */
  recycle(id: number, item: number, target: Point): void {
    this.queueAction(id, { type: 'work', job: { type: 'recycle', item, target } });
  }

  /** For admins: makes something new for a living character, at its feet if the backpack is full. */
  grant(id: number, kind: ItemKind, amount: number): void {
    const character = this.present.get(id);
    if (!character) return;
    if (character.health === 0) return this.refuse(character, 'ghost');
    this.give(character, kind, amount, {}, { who: id, reason: 'admin' });
    this.send(character, { type: 'given', kind, amount });
  }

  /** Queues buying from the shopkeeper. */
  buy(id: number, kind: Ware, amount: number): void {
    this.queueAction(id, { type: 'buy', kind, amount });
  }

  /** Queues selling some or all of an item to the shopkeeper. */
  sell(id: number, item: number, amount: number): void {
    this.queueAction(id, { type: 'sell', id: item, amount });
  }

  /** Queues a lesson with the shopkeeper. */
  learn(id: number, skill: Skill, to: number): void {
    this.queueAction(id, { type: 'learn', skill, to });
  }

  /** Queues asking for a trade, or something in the one under way. */
  trade(id: number, command: TradeCommand): void {
    this.queueAction(id, command);
  }

  /** Queues anything that has to do with fighting, dying, healing, houses and vendors. */
  command(id: number, command: Command & { type: 'attack' | 'ready' | 'takeAll' | 'bandage' | 'cast' | 'drink' | 'envenom' | 'pick' | 'draw' | 'look' | 'answer' | 'healer' | 'pull' | 'forester' | 'agree' | 'accuse' | 'hide' | 'search' | 'track' | 'follow' | 'build' | 'house' | 'evict' | 'upkeep' | 'fix' | 'turn' | 'write' | 'askOrder' | 'handIn' | 'demolish' | 'smash' | VendorCommand['type'] }): void {
    this.queueAction(id, command);
  }

  /** Queues putting down the work and ending a fight. */
  stop(id: number): void {
    this.queueAction(id, { type: 'stop' });
  }

  private queueAction(id: number, action: Command): void {
    const character = this.present.get(id);
    if (!character) return;
    const actions = character.queue.filter(({ type }) => type !== 'step').length;
    if (actions >= MAX_QUEUED_ACTIONS) this.refuse(character, 'busy');
    else character.queue.push(action);
  }

  /** Whether someone has not said too much lately. Saying something then counts. */
  private maySpeak(speaker: Character): boolean {
    const until = Math.max(speaker.speechUntil, this.now) + SPEECH_MS;
    if (until > this.now + SPEECH_BURST * SPEECH_MS) {
      this.send(speaker, { type: 'unheard' });
      return false;
    }
    speaker.speechUntil = until;
    return true;
  }

  /** Sets what may happen to a skill or attribute, at once. */
  setLock(id: number, what: Skill | Attribute, lock: Lock): void {
    const character = this.present.get(id);
    if (!character) return;
    character.locks[what] = lock;
    this.changed.add(character);
    this.send(character, { type: 'lock', what, lock });
  }

  /** Changes whom a character does not hear. */
  mute(id: number, account: number, muted: boolean): void {
    const character = this.present.get(id);
    if (muted) character?.muted.add(account);
    else character?.muted.delete(account);
  }

  /** Says something to one player, wherever that is. Without a name, the text begins with it. Both must be clean and short enough already. */
  tell(id: number, text: string, to?: string): void {
    const speaker = this.present.get(id);
    if (!speaker || !this.maySpeak(speaker)) return;
    let name = to ?? null;
    if (!name) {
      // Names may contain spaces. The longest that is in the world is meant, or else the longest that exists.
      const beginnings = [...text.matchAll(/ |$/g)].map(({ index }) => text.slice(0, index)).filter((words) => this.find(words));
      name = beginnings.findLast((words) => this.isPlayed(words)) ?? beginnings.at(-1) ?? null;
      if (!name) {
        this.send(speaker, { type: 'unknown', name: text.split(' ')[0]!.slice(0, 16) });
        return;
      }
      text = text.slice(name.length).trim();
      if (!text) return;
    }
    const listener = this.roster.get(name.toLowerCase());
    if (!listener || !this.isPlayed(name)) {
      this.send(speaker, { type: 'absent', name: listener?.name ?? name });
      return;
    }
    // Whoever is muted is not told so.
    this.send(speaker, { type: 'told', name: listener.name, text });
    const heard = !hasMuted(listener, speaker);
    if (heard) this.send(listener, { type: 'tell', name: speaker.name, text });
    this.log(speaker, text, listener.name, heard ? [speaker.id, listener.id] : [speaker.id]);
  }

  private isPlayed(name: string): boolean {
    const character = this.roster.get(name.toLowerCase());
    return character !== undefined && this.isPlaying(character.id);
  }

  private isPlaying(id: number): boolean {
    return this.present.get(id)?.lingerUntil === null;
  }

  /** Says something to all of the speaker's guild who are playing. The text must be clean and short enough already. */
  guildSay(id: number, text: string): void {
    const speaker = this.present.get(id);
    if (!speaker) return;
    const guild = this.guilds.of(id);
    if (!guild) return this.refuse(speaker, 'guildless');
    if (!this.maySpeak(speaker)) return;
    const heard = guild.members.flatMap((member) => this.present.get(member.id) ?? []).filter((listener) => listener.lingerUntil === null && !hasMuted(listener, speaker));
    for (const listener of heard) this.send(listener, { type: 'guildSay', name: speaker.name, text });
    this.log(speaker, text, `[${guild.sign}]`, heard.map((listener) => listener.id));
  }

  /** Does at once what a player asks for in the guild window. */
  guild(id: number, command: GuildCommand): void {
    const character = this.present.get(id);
    if (!character) return;
    const reason = this.changeGuild(character, command);
    if (reason) this.refuse(character, reason);
  }

  private changeGuild(character: Character, command: GuildCommand): Refusal | null {
    const { guilds } = this;
    const { id } = character;
    switch (command.do) {
      case 'found': {
        const { name, sign } = command;
        const reason = guilds.whyNotFound(id, name, sign) ?? (sumOf(this.stacksOf(character, 'gold')) < GUILD_COST ? 'poor' : null);
        if (reason) return reason;
        this.spend(character, { kind: 'gold', amount: GUILD_COST }, { who: id, reason: 'guild' });
        this.sendLoad(character);
        guilds.found(id, name, sign);
        return null;
      }
      case 'invite': return this.invite(character, command.name);
      case 'answer': {
        const invitation = character.invitations.get(command.id);
        if (!invitation || invitation.until <= this.time) return 'uninvited';
        if (command.yes) {
          const reason = guilds.join(id, command.id);
          if (reason) return reason;
          character.invitations.clear();
          return null;
        }
        character.invitations.delete(command.id);
        const by = this.present.get(invitation.by);
        if (by) this.send(by, { type: 'guildNews', news: 'declined', name: character.name });
        this.tellGuild(character);
        return null;
      }
      case 'leave': return guilds.leave(id);
      case 'remove': return guilds.remove(id, command.id);
      case 'rank': return guilds.setRank(id, command.id, command.rank);
      case 'disband': return guilds.disband(id);
      case 'fight': return guilds.setFighting(id, command.on);
      case 'challenge': {
        if (this.now < character.askAfter) return 'soon';
        const reason = guilds.challenge(id, command.name);
        if (!reason) character.askAfter = this.now + ASK_MS;
        return reason;
      }
      case 'war': return guilds.answerWar(id, command.id, command.yes);
      case 'peace': return guilds.makePeace(id, command.id);
      case 'giveUp': return guilds.giveUp(id, command.id);
    }
  }

  private invite(character: Character, name: string): Refusal | null {
    const whom = this.roster.get(name.toLowerCase());
    if (!whom || !this.isPlaying(whom.id)) {
      this.send(character, { type: 'absent', name: whom?.name ?? name });
      return null;
    }
    const reason = this.guilds.whyNotInvite(character.id, whom.id) ?? (this.now < character.askAfter ? 'soon' : null);
    if (reason) return reason;
    character.askAfter = this.now + ASK_MS;
    this.send(character, { type: 'guildNews', news: 'invited', name: whom.name });
    if (hasMuted(whom, character)) return null; // the muted are not told
    whom.invitations.set(this.guilds.of(character.id)!.id, { by: character.id, until: this.time + INVITATION_MS });
    this.tellGuild(whom);
    return null;
  }

  /** Those that still hold. */
  private invitationsOf(character: Character): InvitationView[] {
    return [...character.invitations].flatMap(([id, { by, until }]) => {
      const guild = this.guilds.guilds.get(id);
      return !guild || until <= this.time ? [] : [{
        id, name: guild.name, sign: guild.sign, by: this.people.get(by)?.name ?? 'Someone', members: guild.members.length, wars: this.guilds.enemyNames(guild),
      }];
    });
  }

  /** Tells a player how its guild is now. */
  private tellGuild(character: Character, views = new Map<GuildRecord, GuildView>()): void {
    const guild = this.guilds.of(character.id);
    let view = guild && views.get(guild);
    if (guild && !view) {
      view = this.guilds.view(guild, (id) => {
        const { name, skills } = this.people.get(id)!;
        return { name, title: titleOf(skills), playing: this.isPlaying(id) };
      });
      views.set(guild, view);
    }
    this.send(character, { type: 'guild', guild: view ?? null, invitations: guild ? [] : this.invitationsOf(character) });
  }

  /** Tells everyone whom a change in a guild or a war concerns, once for all that happened since the last tick. */
  private tellGuilds(): void {
    const stale = this.guilds.takeStale();
    if (stale.size === 0) return;
    const views = new Map<GuildRecord, GuildView>();
    for (const id of stale) {
      const character = this.present.get(id);
      if (!character) continue;
      this.tellGuild(character, views);
      const sign = this.guilds.of(id)?.sign ?? null;
      if (sign === character.sign) continue;
      character.sign = sign;
      for (const other of character.seenBy) this.send(other, { type: 'sign', id, sign });
    }
    for (const character of this.present.values()) {
      if (character.foes.size === 0 && !this.guilds.isFighter(character.id)) continue;
      for (const other of character.known) {
        const enemy = this.guilds.areEnemies(character.id, other.id);
        if (enemy === character.foes.has(other)) continue;
        if (enemy) character.foes.add(other);
        else character.foes.delete(other);
        this.send(character, { type: 'enemy', id: other.id, enemy });
      }
    }
  }

  /** A guild by its name or sign, for admins. */
  findGuild(name: string): { id: number; name: string; sign: string } | null {
    return this.guilds.find(name) ?? null;
  }

  /** Gives a guild another name and sign, or says why not. */
  renameGuild(id: number, name: string, sign: string): Refusal | null {
    const guild = this.guilds.guilds.get(id);
    if (!guild) return 'gone';
    const reason = this.guilds.whyNotName(name, sign, guild);
    if (!reason) this.guilds.rename(guild, name, sign);
    return reason;
  }

  private log({ id, name, tile: { x, y } }: Character, text: string, receiver: string | null, heard: number[]): void {
    this.lines.push({ speaker: id, name, x, y, receiver, text, heard });
  }

  /** What was said since the last call. */
  takeLines(): ChatLine[] {
    const { lines } = this;
    this.lines = [];
    return lines;
  }

  /** Says something to everyone in hearing range. The text must be clean and short enough already. */
  say(id: number, text: string): void {
    const speaker = this.present.get(id);
    if (!speaker || !this.maySpeak(speaker)) return;
    this.reveal(speaker);
    const understood: number[] = [];
    for (const listener of [speaker, ...speaker.seenBy]) {
      const away = Math.max(
        Math.abs(listener.tile.x - speaker.tile.x), Math.abs(listener.tile.y - speaker.tile.y),
      );
      if (away > HEARING_RANGE || hasMuted(listener, speaker)) continue;
      const heard = speaker.health > 0 || listener.health === 0;
      if (heard) understood.push(listener.id);
      this.send(listener, { type: 'say', id, text: heard ? text : GHOSTLY });
    }
    this.log(speaker, text, null, understood);
  }

  /** A character tries something. Returns whether it succeeds, and tells the player what it learned. */
  useSkill(id: number, skill: Skill, task: Task): boolean {
    const character = this.present.get(id);
    if (!character) return false;
    const { success, learned } = attempt(character, skill, task, this.random);
    this.tellLearned(character, learned);
    return success;
  }

  private tellLearned(character: Character, learned: (Skill | Attribute)[]): void {
    for (const what of learned) {
      this.changed.add(character);
      const value = { ...character.skills, ...character.attributes }[what];
      this.send(character, { type: 'learned', what, value });
      if (what === 'intelligence') this.setMana(character, character.mana); // the most it can have changed
      if (what !== 'strength') continue;
      character.health = Math.min(character.health, mostHealth(character)); // it may have fallen
      this.sendLoad(character);
      this.tellHealth(character);
    }
    const title = titleOf(character.skills);
    if (title === character.title) return;
    character.title = title;
    for (const other of character.seenBy) this.send(other, { type: 'title', id: character.id, title });
    this.guilds.refresh(character.id);
  }

  /** Everything that changed since the last call, as it is now. */
  takeChanges(): Changes {
    const characters = [...this.changed].map(record);
    this.changed.clear();
    const { items, removed, gold } = this.items.takeChanges();
    const houses = [...this.rebuilt].flatMap((id) => this.map.houses.get(id) ?? []);
    const removedHouses = [...this.rebuilt].filter((id) => !this.map.houses.has(id));
    this.rebuilt.clear();
    return {
      houses, removedHouses, ...this.guilds.takeChanges(),
      time: this.time, characters, removedCharacters: this.removed.splice(0), items, removedItems: removed, resources: this.resources.takeChanges(), gold,
    };
  }

  private get time(): number {
    return this.timeOffset + this.now;
  }

  /** Advances the world to `now` and returns everything players must be told. */
  tick(now: number): Outgoing[] {
    if (!this.ticked) this.timeOffset -= now; // the clock may have started long before the world
    if (!this.ticked) this.startedAt = now;
    const passed = this.ticked ? now - this.now : 0;
    this.ticked = true;
    this.now = now;
    this.items.removeExpired(this.time);
    this.restore();
    this.herbs.tick(this.time);
    this.watchSpots();
    for (const character of this.present.values()) {
      if (character.lingerUntil !== null && now >= character.lingerUntil) this.vanish(character);
      else {
        this.act(character, now);
        this.lurk(character);
        this.followTrail(character);
        this.labour(character);
        this.tend(character);
        this.finishSpell(character);
        this.fight(character);
        this.regain(character);
        this.meditate(character);
        this.judge(character, passed);
      }
    }
    this.collapseNeglected();
    this.takeFees();
    this.lookOverOffers();
    this.shutOut();
    this.stirWolves();
    this.buryTreasures();
    this.watchAltar();
    this.monsters.tick();
    for (const monster of this.monsters.present.values()) {
      this.breathe(monster);
      this.fight(monster);
    }
    this.sicken();
    this.tear();
    this.guilds.tick((id) => this.isPlaying(id));
    this.tellGuilds();
    for (const id of this.redressed) {
      const character = this.present.get(id);
      if (!character) continue;
      if (character.readied && !this.wornBy(character).some((item) => item.id === character.readied)) this.unready(character);
      this.refit(character);
      const message: ServerMessage = { type: 'worn', id, worn: this.wornOn(character) };
      for (const other of [character, ...character.seenBy]) this.send(other, message);
    }
    this.redressed.clear();
    const messages = this.outbox;
    this.outbox = [];
    return messages;
  }

  /** Lets rocks and trees that have something again, and what was smashed long enough ago, return. A rock waits until its tile is free. */
  private restore(): void {
    for (const [key, { x, y, until }] of this.broken) {
      if (until > this.time || (this.map.isOpen({ x, y }) && this.isTaken({ x, y }))) continue;
      this.broken.delete(key);
      this.map.setBroken({ x, y }, false);
      for (const character of this.present.values()) this.send(character, { type: 'mends', x, y });
    }
  }

  /** Whether anyone or anything is on a tile. */
  private isTaken(tile: Point): boolean {
    return this.items.at(tile).size > 0
      || [...this.grid.near(tile), ...this.monsters.grid.near(tile)].some((one) => distance(one.tile, tile) === 0);
  }

  private markBroken({ x, y }: Point, until: number): void {
    this.broken.set(placeOf({ x, y }), { x, y, until });
    this.map.setBroken({ x, y }, true);
  }

  private break({ x, y }: Point, until: number, by?: number): void {
    this.markBroken({ x, y }, until);
    for (const character of this.present.values()) this.send(character, { type: 'breaks', x, y, ...(by && { by }) });
  }

  /** One blow is enough, and unlike the rubble of a rock, what is left still blocks the way. */
  private smash(character: Character, target: Point): Refusal | null {
    const kind = this.map.breakableAt(target);
    if (!kind) return 'gone';
    if (kind === 'chest') {
      const reason = this.whyNotOpen(character, target);
      if (this.map.lockAt(target) && (!reason || reason === 'hunted')) return 'padlocked';
      if (!reason) this.openChest(character, target);
      return reason;
    }
    if (this.broken.has(placeOf(target))) return 'gone';
    if (!canWorkOn(this.map, character.tile, target)) return 'far';
    this.handle(character, target, WRECK_MS);
    return null;
  }

  /** Only someone beside it whom nothing hunts can open a chest. */
  private whyNotOpen(character: Character, target: Point): 'empty' | 'far' | 'hunted' | null {
    return this.broken.has(placeOf(target)) ? 'empty' : this.whyNotAtChest(character, target);
  }

  private whyNotAtChest(character: Character, target: Point): 'far' | 'hunted' | null {
    if (!canWorkOn(this.map, character.tile, target) || distance(character.tile, target) > 1) return 'far';
    if ([...this.monsters.present.values()].some((monster) => monster.target === character)) return 'hunted';
    return null;
  }

  /** Gives what is in it to whoever opened it. */
  private openChest(character: Character, target: Point): void {
    this.handle(character, target, CHEST_MS);
    this.interruptPickers(target, 'emptied');
    const contents = chestLoot(this.random, this.map.lockAt(target));
    for (const { kind, amount, material, properties } of contents) this.give(character, kind, amount, { material, properties }, { who: character.id, reason: 'loot' });
    this.send(character, { type: 'chest', contents });
  }

  private interruptPickers(target: Point, reason: Hindrance): void {
    for (const other of this.present.values()) {
      if (other.work && isChestJob(other.work.job) && isDeepStrictEqual(other.work.job.target, target)) this.rest(other, { reason });
    }
  }

  /** Why someone cannot try the lock of a chest that was dug up. */
  private whyNotUnlock(character: Character, id: number): Hindrance | null {
    const treasure = this.treasures.get(id);
    if (!treasure || !this.items.get(id)) return 'opened';
    const reason = this.whyNotAtChest(character, treasure);
    if (reason) return reason;
    if (character.skills.lockpicking < CHEST_LOCKS[TREASURES[treasure.kind].lock].task.from * 10) return 'tooHard';
    const digger = this.present.get(treasure.digger);
    if (!digger || digger.health === 0 || distance(digger.tile, treasure) > NEAR_DIGGER) return 'digger';
    const map = this.items.get(treasure.map);
    return map && this.carries(digger, map) && !this.isLocked(digger, map) ? null : 'mapless';
  }

  /** Gives what is in it to whoever dug it up, and uses up the map in the same moment. */
  private openTreasure(character: Character, id: number): void {
    const { digger: digging, map, kind, x, y } = this.treasures.get(id)!;
    const digger = this.present.get(digging)!;
    this.rest(character);
    this.items.take(this.items.get(id)!, 1, this.time);
    this.items.take(this.items.get(map)!, 1, this.time);
    this.interruptPickers({ x, y }, 'opened');
    const contents = treasureLoot(kind, this.random);
    for (const { kind, amount, material, properties } of contents) this.give(digger, kind, amount, { material, properties }, { who: digger.id, reason: 'loot' });
    this.send(digger, { type: 'chest', contents });
    if (character !== digger) this.send(character, { type: 'chest', contents, to: digger.name });
  }

  /** Lets treasures that lay open long enough go back under the ground, and their guardians with them. */
  private buryTreasures(): void {
    for (const [id, { until, guardians, digger, x, y }] of this.treasures) {
      if (until > this.time) continue;
      this.treasures.delete(id);
      for (const guardian of guardians) this.monsters.dismiss(guardian);
      const chest = this.items.get(id);
      if (!chest) continue;
      this.items.take(chest, 1, this.time);
      this.interruptPickers({ x, y }, 'opened');
      const who = this.present.get(digger);
      if (who) this.send(who, { type: 'dug', result: 'gone' });
    }
  }

  /** Lets the altar go on, and tells everyone near it how it stands. */
  private watchAltar(): void {
    const { altar } = this;
    if (!altar) return;
    if (altar.tick(this.now) === 'risen') for (const character of this.present.values()) this.send(character, { type: 'champion', is: 'risen' });
    const { wave, left } = altar;
    for (const character of this.present.values()) {
      const seen = character.altar;
      const isNear = beyond(altar.area, character.tile) <= ALTAR_SIGHT;
      if (isNear ? seen?.wave === wave && seen?.left === left : !seen) continue;
      character.altar = isNear ? { wave, left } : null;
      this.send(character, { type: 'altar', state: character.altar });
    }
  }

  /** The champion fell. Whoever fought at the altar and still lives there gets a share by the damage done, from the first wave on. */
  private rewardAt(area: Rect, damage: ReadonlyMap<number, number>): void {
    const fighters = [...damage].flatMap(([id, done]) => {
      const who = this.present.get(id);
      return who && who.health > 0 && beyond(area, who.tile) <= LEASH ? [{ who, done }] : [];
    });
    for (const character of this.present.values()) this.send(character, { type: 'champion', is: 'fallen', by: fighters.map(({ who }) => who.name) });
    if (fighters.length === 0) return;
    const weights = fighters.map(({ done }) => done);
    const draw = () => {
      let left = this.random() * weights.reduce((sum, one) => sum + one, 0);
      return Math.max(0, weights.findIndex((weight) => (left -= weight) < 0));
    };
    const [gold, starmetal] = [SPOILS.gold, SPOILS.starmetal].map((total) => shareOut(total, weights)) as [number[], number[]];
    const finds = fighters.map((): Pick<ItemView, 'kind' | 'properties'>[] => []);
    for (const { kind, properties } of magicFind('lich', this.random)) finds[draw()]!.push({ kind, properties });
    finds[draw()]!.push({ kind: 'kingsarmour' });
    for (const [i, { who }] of fighters.entries()) {
      const cause: Cause = { who: who.id, reason: 'loot' };
      this.reveal(who); // everyone reads what it got
      if (gold[i]) this.give(who, 'gold', gold[i], {}, cause);
      if (starmetal[i]) this.give(who, 'ingot', starmetal[i], { material: 'starmetal' }, cause);
      for (const { kind, properties } of finds[i]!) this.give(who, kind, 1, { properties }, cause);
      for (const character of this.present.values()) {
        if (beyond(area, character.tile) <= LEASH) this.send(character, { type: 'spoils', id: who.id, name: who.name, gold: gold[i]!, starmetal: starmetal[i]!, finds: finds[i]! });
      }
    }
  }

  /** Turns to something and leaves it broken or empty for a while. */
  private handle(character: Character, target: Point, ms: number): void {
    this.rest(character);
    const { x, y } = character.tile;
    character.direction = directionToward(tileToScreen({ x: target.x - x, y: target.y - y })) ?? character.direction;
    this.changed.add(character);
    this.break(target, this.time + ms, character.id);
  }

  /** Sends hungry wolves to their hunting ground and calm ones back, and tells the characters whom it concerns. */
  private stirWolves(): void {
    for (const area of this.map.spawnAreas) {
      if (!area.hunting) continue;
      const { ground, deer } = area.hunting;
      const hungry = this.resources.isHungry(deer, this.time);
      const isNew = this.monsters.setHungry(area, hungry);
      if (!hungry && !isNew) continue;
      for (const character of this.present.values()) {
        const inside = contains(ground, character.tile);
        if (isNew && (inside || contains(deer, character.tile))) {
          this.send(character, { type: 'wolves', are: hungry ? 'hungry' : 'calm' });
          if (hungry) character.warnedAt = this.now;
        } else if (inside && character.prey !== area && this.isDue(character.warnedAt + WARNING_MS)) {
          this.send(character, { type: 'wolves', are: 'near' });
          character.warnedAt = this.now;
        }
        if (inside && hungry) character.prey = area;
        else if (character.prey === area) character.prey = null;
      }
    }
  }

  /** Whether a time has come. Half a tick of tolerance, or a tick that fires slightly early would miss it. */
  private isDue(time: number): boolean {
    return time <= this.now + TICK_MS / 2;
  }

  private act(character: Character, now: number): void {
    for (let command = character.queue[0]; command; command = character.queue[0]) {
      if (command.type !== 'step') {
        character.queue.shift();
        if (!this.isQuiet(character, command)) this.reveal(character);
        if (character.health === 0 && !GHOST_COMMANDS.includes(command.type)) this.refuse(character, 'ghost');
        else if (command.type === 'hide') this.hide(character);
        else if (command.type === 'search') this.search(character);
        else if (command.type === 'track') this.track(character);
        else if (command.type === 'follow') this.follow(character, command.id);
        else if (command.type === 'move') this.moveItem(character, command);
        else if (command.type === 'open') this.openBag(character, command.id);
        else if (command.type === 'close') this.closeBag(character, command.id);
        else if (command.type === 'work') this.beginWork(character, command.job);
        else if (command.type === 'pick') {
          const treasure = 'lock' in command ? this.treasures.get(command.lock) : undefined;
          const { x, y } = treasure ?? ('lock' in command ? character.tile : command);
          this.beginWork(character, {
            type: 'pick', item: command.id, target: { x, y }, ...('lock' in command && (treasure ? { treasure: command.lock } : { lock: command.lock })),
          });
        } else if (command.type === 'draw') {
          const { x, y } = character.tile;
          this.beginWork(character, { type: 'draw', item: command.id, on: command.on, size: command.size, again: this.items.get(command.on)?.kind === 'map', target: { x, y } });
        } else if (command.type === 'look') this.look(character, command.id);
        else if (command.type === 'buy' || command.type === 'sell' || command.type === 'learn') {
          const reason = command.type === 'buy' ? this.purchase(character, command)
            : command.type === 'sell' ? this.sale(character, command) : this.study(character, command);
          if (reason) this.refuse(character, reason);
        } else if (command.type === 'build' || command.type === 'house' || command.type === 'evict' || command.type === 'upkeep' || command.type === 'fix' || command.type === 'turn' || command.type === 'write' || command.type === 'askOrder' || command.type === 'handIn' || command.type === 'demolish' || command.type === 'smash') {
          const reason = command.type === 'build' ? this.build(character, command)
            : command.type === 'house' ? this.changeHouse(character, command) : command.type === 'evict' ? this.evict(character, command)
            : command.type === 'upkeep' ? this.payUpkeep(character, command)
            : command.type === 'fix' ? this.fix(character, command) : command.type === 'turn' ? this.turn(character, command.id) : command.type === 'write' ? this.write(character, command.skill)
            : command.type === 'askOrder' ? this.askOrder(character, command.skill) : command.type === 'handIn' ? this.handIn(character, command)
            : command.type === 'smash' ? this.smash(character, command) : this.demolish(character);
          if (reason) this.refuse(character, reason);
        } else if (isForVendor(command)) {
          const reason = this.deal(character, command);
          if (reason) this.refuse(character, reason);
        } else if (command.type === 'trade') this.askTrade(character, command.id);
        else if (command.type === 'offer') this.offer(character, command.id, command.amount);
        else if (command.type === 'offerHouse') this.offerHouse(character, command.on);
        else if (command.type === 'accept') this.accept(character, command.version);
        else if (command.type === 'cancel') {
          const { trade } = character;
          const asked = trade && !trade.open && trade.sides[1].character === character;
          this.endTrade(character, asked ? 'declined' : 'cancelled');
        } else if (command.type === 'attack') this.attack(character, command.id);
        else if (command.type === 'ready') this.makeReady(character, command.on);
        else if (command.type === 'takeAll') this.takeAll(character, command.id);
        else if (command.type === 'bandage') this.bandage(character, command.id);
        else if (command.type === 'cast') this.cast(character, command);
        else if (command.type === 'drink') this.drink(character, command.id);
        else if (command.type === 'envenom') {
          const reason = this.envenom(character, command);
          if (reason) this.refuse(character, reason);
        }
        else if (command.type === 'answer') this.answer(character, command.yes);
        else if (command.type === 'healer') this.askHealer(character);
        else if (command.type === 'pull') this.pull(character);
        else if (command.type === 'forester') this.askForester(character);
        else if (command.type === 'agree') character.agreed = true;
        else if (command.type === 'accuse') this.accuse(character, command);
        else {
          this.rest(character);
          this.setTarget(character, null);
        }
        continue;
      }
      if (!this.isDue(character.busyUntil)) return;
      character.queue.shift();
      const { direction, run } = command;
      if (this.isOverloaded(character) || !canStep(this.wayOf(character), character.tile, direction)) {
        this.correct(character);
        return;
      }
      if (!this.mayCross(character, neighbour(character.tile, direction))) {
        this.correct(character);
        return;
      }
      this.rest(character);
      this.sneak(character, run);
      character.busyUntil = Math.max(character.busyUntil, now - LATENESS_MS) + stepDuration(run);
      const end = this.map.stairsAt(neighbour(character.tile, direction));
      if (end) {
        character.direction = direction;
        // Only the steps after it are planned for the wrong place.
        const meant = character.queue.filter(({ type }) => type !== 'step');
        character.queue = [];
        this.jump(character, end);
        character.queue = meant;
        return;
      }
      this.grid.remove(character);
      const from = character.tile;
      character.tile = { ...neighbour(from, direction), z: from.z };
      character.direction = direction;
      this.changed.add(character);
      this.grid.add(character);
      const stayed = this.updateKnown(character);
      this.shiftItems(character, from);
      this.closeLost(character);
      this.endFarTrade(character);
      const message: ServerMessage = {
        type: 'step', id: character.id, direction, run, ...character.tile,
      };
      for (const other of stayed) this.send(other, message);
    }
  }

  /** Whether nobody would notice someone doing this. */
  private isQuiet(character: Character, command: Command): boolean {
    const bag = command.type === 'open' && this.items.get(command.id);
    return bag ? this.carries(character, bag) : QUIET_COMMANDS.includes(command.type);
  }

  private endFarTrade(character: Character): void {
    if (!character.trade) return;
    const [one, other] = character.trade.sides;
    if (!canReach(this.map, one.character.tile, other.character.tile)) this.endTrade(character, 'far');
  }

  private stepMonster(monster: Monster, direction: Direction, hurried: boolean): void {
    const run = hurried && strideOf(monster.kind, true) < WALK_MS;
    monster.busyUntil = this.now + strideOf(monster.kind, run);
    this.monsters.grid.remove(monster);
    monster.tile = { ...neighbour(monster.tile, direction), z: monster.tile.z };
    monster.direction = direction;
    this.monsters.grid.add(monster);
    const message: ServerMessage = { type: 'step', id: monster.id, direction, run, ...monster.tile };
    for (const other of this.updateWitnesses(monster)) this.send(other, message);
  }

  /** Begins a fight, which goes on by itself. Nothing here or later makes the next swing come earlier. */
  private attack(character: Character, id: number): void {
    const target = this.fighterOf(id);
    const reason = !target || !this.knows(character, target) ? 'gone'
      : isMonster(target) ? null : !this.mayHarm(character, target) ? this.whyPeaceful(character, target) : target.health === 0 ? 'lifeless' : null;
    if (reason) this.refuse(character, reason);
    else if (character.target !== target) {
      this.rest(character);
      this.setTarget(character, target!);
      this.tellHealth(target!);
    }
  }

  private fighterOf(id: number): Fighter | undefined {
    return id > 0 ? this.present.get(id) : this.monsters.get(id);
  }

  private knows(character: Character, other: Fighter): boolean {
    return other === character || (isMonster(other) ? character.monsters.has(other) : character.known.has(other));
  }

  /** Whether one character can harm another: where both stand in the Lawless Lands, or as enemies in a war outside the town and houses. */
  private mayHarm(one: Character, other: Character): boolean {
    if (one === other) return false;
    return (this.isLawless(one) && this.isLawless(other)) || (this.isExposed(one) && this.isExposed(other) && this.guilds.areEnemies(one.id, other.id));
  }

  private whyPeaceful(one: Character, other: Character): Refusal {
    return this.guilds.areEnemies(one.id, other.id) ? 'truce' : 'peaceful';
  }

  private isExposed({ tile }: Character): boolean {
    return !(this.map.town && contains(this.map.town, tile)) && !this.map.houseAt(tile);
  }

  /** Whether someone may not heal another now, since that one fights in a war that is not its own. Or a healer whom nobody may attack would decide every fight. */
  private isOutsider(healer: Character, patient: Character): boolean {
    return healer !== patient && patient.aidUntil > this.now && !this.isLawless(patient)
      && !(this.guilds.isFighter(healer.id) && this.guilds.of(healer.id) === this.guilds.of(patient.id));
  }

  private isLawless({ tile }: Character): boolean {
    return isLawless(this.ground, tile);
  }

  /** Ends every fight against someone who died or left. */
  private leaveAlone(character: Character): void {
    for (const other of character.seenBy) if (other.target === character) this.setTarget(other, null);
  }

  private setTarget(character: Character, target: Fighter | null): void {
    if (character.target === target) return;
    character.target = target;
    character.toldNoArrows = false;
    this.send(character, { type: 'target', id: target?.id ?? null });
  }

  /** Lets the next hit be the special move of the weapon in hand, or takes that back. */
  private makeReady(character: Character, on: boolean): void {
    const weapon = this.wornBy(character).find(({ kind }) => WEAPONS[kind]);
    if (!on) this.unready(character);
    else if (!weapon) this.refuse(character, 'moveless');
    else if (!knownMove(weapon.kind, character.skills)) this.refuse(character, 'untrained');
    else if (!this.isDue(character.moveAt)) this.refuse(character, 'resting', Math.ceil((character.moveAt - this.now) / 1_000));
    else if (character.mana < MOVE_MANA) this.refuse(character, 'mana');
    else {
      character.readied = weapon.id;
      this.tellReady(character);
    }
  }

  private unready(character: Character): void {
    if (character.readied === null) return;
    character.readied = null;
    this.tellReady(character);
  }

  private tellReady(character: Character): void {
    this.send(character, { type: 'ready', on: character.readied !== null, rest: Math.max(0, character.moveAt - this.now) });
  }

  /** Why the move that someone readied cannot be done to this one after all. */
  private whyNoMove(character: Character, move: Move, target: Fighter): Refusal | null {
    if (character.mana < MOVE_MANA) return 'mana';
    return kindOfMove(move).stunMs && isMonster(target) && kindOfMonster(target.kind).steadfast ? 'steadfast' : null;
  }

  /** Takes what a move costs, and does to the other what goes on after its blow. */
  private finishMove(character: Character, move: Move, who: Fighter | null, damage: number): void {
    character.readied = null;
    character.moveAt = this.now + MOVE_REST_MS;
    this.setMana(character, character.mana - MOVE_MANA);
    this.tellReady(character);
    const { rends, stunMs } = kindOfMove(move);
    if (!who || who.health <= 0) return;
    if (rends) this.tears.push({ who, by: character, damage: Math.round(damage * rends), left: REND.times, due: this.now + REND.everyMs });
    if (!stunMs) return;
    who.stunnedUntil = this.now + stunMs;
    if (isMonster(who)) who.busyUntil = Math.max(who.busyUntil, who.stunnedUntil);
    who.swingAt = Math.max(who.swingAt, who.stunnedUntil);
  }

  /** Takes from everyone what they lose to a Rend, which is no blow, like poison. */
  private tear(): void {
    // One that went home is as if nothing had happened to it.
    this.tears = this.tears.filter(({ who, by, left }) => left > 0 && who.health > 0 && (isMonster(who) ? !who.goingHome && who.damage.size > 0 : this.mayHarm(by, who)));
    for (const tear of this.tears) {
      if (tear.who.health <= 0 || !this.isDue(tear.due)) continue; // another may just have killed it
      const damage = Math.min(tear.who.health, Math.ceil(tear.damage / tear.left));
      tear.damage -= damage;
      tear.left--;
      tear.due += REND.everyMs;
      if (damage === 0) continue;
      this.tellWitnesses([tear.who], { type: 'torn', id: tear.who.id, damage });
      this.harm(tear.who, tear.by, damage, false);
    }
  }

  /** Lets a monster that can draw breath, and a moment later burn whom it looked at, unless that one found cover or ran far enough. */
  private breathe(monster: Monster): void {
    const { breath } = kindOfMonster(monster.kind);
    if (!breath || !this.isDue(monster.breathAt)) return;
    const isThere = (who: Character) => !monster.goingHome && who.health > 0 && !who.hidden && monster.known.has(who);
    const reaches = (who: Character) => isThere(who) && this.isInRange(monster, who, breath.range);
    const { burns } = monster;
    if (!burns) {
      // Whoever hurts it from a distance cannot do so in peace.
      const target = [...monster.damage].filter(([who]) => distance(who.tile, monster.tile) > 1 && reaches(who)).sort((a, b) => b[1] - a[1])[0]?.[0] ?? monster.target;
      if (!target || !reaches(target)) return;
      monster.burns = target;
      monster.breathAt = this.now + breath.drawMs;
      monster.busyUntil = Math.max(monster.busyUntil, monster.breathAt);
      monster.swingAt = Math.max(monster.swingAt, monster.breathAt);
      monster.direction = directionToward(tileToScreen({ x: target.tile.x - monster.tile.x, y: target.tile.y - monster.tile.y })) ?? monster.direction;
      this.tellWitnesses([monster, target], { type: 'breath', id: monster.id, direction: monster.direction, target: target.id });
      return;
    }
    monster.burns = null;
    monster.breathAt += breath.everyMs - breath.drawMs;
    monster.since = this.now; // or it would give up on those who only shoot at it
    if (!isThere(burns)) return;
    const damage = reaches(burns) ? Math.min(burns.health, damageOf(breath, this.stanceOf(monster), this.stanceOf(burns).armour, this.random())) : 0;
    burns.foughtAt = this.now;
    this.tellWitnesses([monster, burns], { type: 'swing', id: monster.id, direction: monster.direction, target: burns.id, damage, shot: true, blocked: false });
    if (damage > 0) this.hurt(burns, damage);
  }

  /** Strikes or shoots at the target as soon as that is possible. The same rules hold for monsters. */
  private fight(fighter: Fighter): void {
    const { target } = fighter;
    if (!target || !this.isDue(fighter.swingAt) || target.health === 0 || (!isMonster(fighter) && fighter.casting)) return;
    if (!isMonster(fighter) && !isMonster(target) && !this.mayHarm(fighter, target)) return;
    const stance = this.stanceOf(fighter, target);
    const { weapon } = stance;
    const pace = swingMs(weapon, stance.dexterity, stance.item?.material ?? undefined, stance.item?.properties) * (1 - (stance.haste ?? 0));
    const due = Math.max(fighter.swingAt, fighter.swungAt + pace);
    if (!this.isDue(due)) return;
    const shot = weapon.range > 1;
    if (!this.canStrike(fighter, target, weapon.range)) return;
    if (shot && !isMonster(fighter)) {
      const [arrows] = this.stacksOf(fighter, 'arrow');
      if (!arrows) {
        if (!fighter.toldNoArrows) this.send(fighter, { type: 'noArrows' });
        fighter.toldNoArrows = true;
        return;
      }
      fighter.toldNoArrows = false;
      this.items.take(arrows, 1, this.time);
      this.sendLoad(fighter);
    }
    const other = this.stanceOf(target, fighter);
    // Counted from when it was due, or rounding to ticks would swallow small differences in speed.
    fighter.swungAt = Math.abs(this.now - due) <= TICK_MS / 2 ? due : this.now;
    fighter.swingAt = fighter.swungAt + pace;
    const { x, y } = fighter.tile;
    fighter.direction = directionToward(tileToScreen({ x: target.tile.x - x, y: target.tile.y - y })) ?? fighter.direction;
    for (const one of [fighter, target]) if (!isMonster(one)) one.foughtAt = this.now;

    const asked = !isMonster(fighter) && stance.item && fighter.readied === stance.item.id ? weapon.move : undefined;
    const hindrance = asked ? this.whyNoMove(fighter as Character, asked, target) : null;
    const move = hindrance ? undefined : asked;
    const hit = Boolean(move && kindOfMove(move).sure) || this.random() < hitChance(stance.skill, other.skill, stance.item?.properties);
    const shield = isMonster(target) ? undefined : this.wornBy(target).find(({ kind }) => SHIELDS[kind]);
    const blocked = hit && shield !== undefined && this.random() < blockChance(shield, (target as Character).skills.parrying);
    const blow = () => damageOf(weapon, stance, other.armour, this.random());
    const damage = hit && !blocked ? Math.min(target.health, move ? damageOfMove(move, blow(), blow()) : blow()) : 0;
    const message: ServerMessage = {
      type: 'swing', id: fighter.id, direction: fighter.direction, target: target.id, damage, shot, blocked, ...(hit && move && { move }),
    };
    this.tellWitnesses([fighter, target], message);
    // Nobody learns from fighting other people, or friends would train in safety.
    const instructive = isMonster(fighter) || isMonster(target);
    if (!isMonster(fighter) && !isMonster(target)) this.assail(fighter, target);

    if (!isMonster(fighter)) {
      this.changed.add(fighter);
      if (shot && !hit && this.random() < 0.5) this.drop('arrow', 1, target.tile);
      if (instructive && weapon.skill && teaches(stance.skill, other.skill)) {
        this.tellLearned(fighter, learn(fighter, weapon.skill, this.random));
        this.tellLearned(fighter, learn(fighter, 'tactics', this.random));
      }
      // The blow counts, also when the weapon breaks on it.
      if (stance.item && (hit || shot)) this.wearDown(fighter, stance.item, 1);
    }
    if (instructive && shield && teaches((target as Character).skills.parrying, stance.skill)) this.tellLearned(target as Character, learn(target as Character, 'parrying', this.random));
    // The shield has stopped the blow, also when it breaks on it.
    if (blocked) this.wearDown(target as Character, shield!, 1);
    if (isMonster(fighter)) {
      if (!hit || blocked) return;
      this.hurt(target as Character, damage);
      const { poisons } = kindOfMonster(fighter.kind);
      if (poisons && target.health > 0 && this.random() < poisons) this.poison(target, null);
      return;
    }
    if (hit && !blocked) {
      this.harm(target, fighter, damage);
      this.useDose(fighter, target, stance.item);
    }
    // One that a shield stopped is spent too.
    if (hit && move) this.finishMove(fighter, move, blocked ? null : target, damage);
    if (hit && hindrance) {
      this.unready(fighter);
      this.refuse(fighter, hindrance);
    }
  }

  /** Takes health from whoever a character harms. What is no `blow` interrupts nothing and wears nothing. */
  private harm(who: Fighter, by: Character, damage: number, blow = true): void {
    if (isMonster(who)) this.wound(who, by, damage, blow);
    else if (blow) this.hurt(who, damage, by);
    else this.drain(who, damage, by);
  }

  private drain(character: Character, damage: number, by: Character | null): void {
    const assault = by && character.assaults.get(by);
    if (assault) assault.woundedAt = this.now;
    if (by && this.guilds.areEnemies(by.id, character.id)) {
      character.wounds.set(by.id, this.now);
      character.aidUntil = this.now + AID_MS;
    }
    this.setHealth(character, character.health - damage);
    if (character.health === 0) this.die(character);
  }

  /** Counts a blow or a spell of one character against another, which is a crime when that one is innocent, no enemy in a war, and did not begin. */
  private assail(by: Character, victim: Character): void {
    const war = this.guilds.areEnemies(by.id, victim.id);
    if (war) by.aidUntil = victim.aidUntil = this.now + AID_MS;
    if ((by.assaults.get(victim)?.until ?? 0) > this.now) return;
    const last = victim.assaults.get(by);
    const before = last && last.until > this.now ? last : undefined;
    const crime = !war && !crimeOf(victim, this.now) && (before?.crime ?? true);
    victim.assaults.set(by, { until: this.now + CRIME_MS, crime, woundedAt: before?.woundedAt ?? -Infinity });
    if (crime) this.commit(by);
  }

  private commit(character: Character): void {
    const before = crimeOf(character, this.now);
    character.criminalUntil = this.now + CRIME_MS;
    if (!before) this.tellCrime(character);
  }

  private tellCrime(character: Character): void {
    this.tellWitnesses([character], { type: 'crime', id: character.id, crime: crimeOf(character, this.now) });
  }

  /** Ends what is over of someone's crimes, `passed` milliseconds after the last time, and lets the guards kill murderers. */
  private judge(character: Character, passed: number): void {
    if (character.criminalUntil !== -Infinity && !isCriminal(character, this.now)) {
      character.criminalUntil = -Infinity;
      this.tellCrime(character);
    }
    if (character.murders === 0) return;
    if (character.lingerUntil === null) {
      const minute = Math.ceil(character.fades / 60_000);
      character.fades -= passed;
      if (character.fades <= 0) {
        character.fades = FADE_MS;
        this.setMurders(character, character.murders - 1);
      } else if (Math.ceil(character.fades / 60_000) !== minute) this.changed.add(character); // often enough to save
    }
    if (character.murders < MURDERS || character.health === 0 || !this.map.town || !contains(this.map.town, character.tile)) return;
    this.tellWitnesses([character], { type: 'guards', id: character.id });
    this.setHealth(character, 0);
    this.die(character);
  }

  private setMurders(character: Character, count: number): void {
    const before = crimeOf(character, this.now);
    character.murders = count;
    this.changed.add(character);
    if (!this.present.has(character.id)) return;
    this.send(character, { type: 'murders', count });
    if (crimeOf(character, this.now) !== before) this.tellCrime(character);
  }

  /** Reports one of those who wounded a character before it died, or lets them off. */
  private accuse(character: Character, { id, yes }: Command & { type: 'accuse' }): void {
    const suspect = character.suspects.find((one) => one.id === id);
    character.suspects = character.suspects.filter((one) => one !== suspect);
    // One that was deleted since is not in the roster.
    if (!suspect || !yes || this.roster.get(suspect.name.toLowerCase()) !== suspect) return;
    if (suspect.murders === 0) suspect.fades = FADE_MS;
    this.setMurders(suspect, suspect.murders + 1);
  }

  private tellSuspects(character: Character): void {
    if (character.suspects.length > 0) this.send(character, { type: 'murdered', by: character.suspects.map(({ id, name }) => ({ id, name })) });
  }

  /** Whether someone can step over the border, if that is what it does. If not, its player is told. */
  private mayCross(character: Character, to: Point): boolean {
    const from = this.isLawless(character);
    if (from === isLawless(this.ground, to)) return true;
    if (from && isCriminal(character, this.now)) {
      this.refuse(character, 'criminal', Math.ceil((character.criminalUntil - this.now) / 1_000));
      return false;
    }
    if (from || character.agreed) return true;
    this.send(character, { type: 'border' });
    return false;
  }

  private canStrike(fighter: Fighter, target: Fighter, range: number): boolean {
    if (isMonster(target) && target.goingHome) return false;
    if (range === 1) return this.sharesRoof(fighter, target) && canReach(this.map, fighter.tile, target.tile, 1);
    return this.isDue(fighter.busyUntil + STEADY_MS) && this.isInRange(fighter, target, range);
  }

  /** Whether an arrow or a spell would get there. */
  private isInRange(from: Fighter, to: Fighter, range: number): boolean {
    return this.sharesRoof(from, to) && distance(from.tile, to.tile) <= range && hasLine(this.sight, from.tile, to.tile);
  }

  /** Nothing goes into or out of a house, or a doorway would be the safest place to hunt. */
  private sharesRoof(one: Fighter, other: Fighter): boolean {
    return this.map.houseAt(one.tile) === this.map.houseAt(other.tile);
  }

  /** How well it fights and what it withstands, against a certain other where that matters. */
  private stanceOf(fighter: Fighter, foe?: Fighter): Stance {
    if (isMonster(fighter)) {
      const kind = kindOfMonster(fighter.kind, fighter.golden);
      return { ...kind, weapon: { ...FISTS, least: kind.least, most: kind.most, range: kind.range ?? 1 }, item: null };
    }
    const worn = this.wornBy(fighter);
    const item = worn.find(({ kind }) => WEAPONS[kind]) ?? null;
    const weapon = item ? WEAPONS[item.kind]! : FISTS;
    const { skills, attributes: { strength, dexterity } } = fighter;
    const against = foe !== undefined && isMonster(foe) ? slainAs(foe.kind) : null;
    const set = wornSet(worn);
    const { ward = 0, haste } = set ? kindOfSet(set) : {};
    const armour = worn.reduce((sum, one) => sum + protectionOf(one), 0);
    return {
      weapon, item, strength, dexterity: Math.max(0, dexterity - dexterityCost(worn)), tactics: skills.tactics, skill: weapon.skill ? skills[weapon.skill] : 0,
      bonus: item ? damageBonus(item, against, skills) : 0,
      armour: against === 'undead' ? armour + (1 - armour) * ward : armour, haste,
    };
  }

  /** Counts what the things it wears add to its health and mana, and takes what is then too much. */
  private refit(character: Character): void {
    const worn = this.wornBy(character);
    const added = { health: addedBy(worn, 'health'), mana: addedBy(worn, 'mana') };
    if (isDeepStrictEqual(added, character.added)) return;
    const wasFull = character.mana >= mostMana(character);
    character.added = added;
    this.setHealth(character, character.health);
    this.setMana(character, character.mana);
    if (wasFull) character.manaAt = this.now + this.manaPace(character); // or the first point more would come at once
  }

  private wornBy(character: Character): Item[] {
    return [...this.items.ownedBy(character.id)].filter(({ place }) => place.in === 'worn');
  }

  /** The same as others see it. */
  private wornOn(character: Character): Worn {
    return this.wornBy(character).map(seenOf);
  }

  /** Uses the poison on a blade that hit, if there is any and it can do something. That also counts when the blade broke. */
  private useDose(character: Character, target: Fighter, blade: Item | null): void {
    if (!blade?.doses || target.health <= 0 || (isMonster(target) && kindOfMonster(target.kind).immune) || this.poisoned.has(target)) return;
    if (this.items.get(blade.id)) {
      this.items.setDoses(blade, blade.doses - 1);
      if (!blade.doses) this.send(character, { type: 'coated', kind: blade.kind, doses: 0 });
    }
    this.poison(target, character);
  }

  /** Poisons someone, or renews it. What is already on its way is not put off, or a quick poisoner would do no harm. */
  private poison(who: Fighter, by: Character | null): void {
    const before = this.poisoned.get(who);
    this.poisoned.set(who, { by, left: POISON.times, due: before?.due ?? this.now + POISON.everyMs });
    if (!before) this.tellWitnesses([who], { type: 'poisoned', id: who.id, poisoned: true });
  }

  private cure(who: Fighter): void {
    if (this.poisoned.delete(who)) this.tellWitnesses([who], { type: 'poisoned', id: who.id, poisoned: false });
  }

  /** Lets poison do its harm, which is no blow: it interrupts nothing and wears nothing. */
  private sicken(): void {
    for (const [who, poison] of this.poisoned) {
      // One that went home is as if nothing had happened to it.
      if (isMonster(who) ? who.goingHome || who.damage.size === 0 : poison.by && !this.mayHarm(poison.by, who)) this.cure(who);
      else if (this.isDue(poison.due)) {
        poison.due += POISON.everyMs;
        poison.left--;
        if (isMonster(who)) this.wound(who, poison.by!, Math.min(who.health, POISON.damage), false);
        else this.drain(who, POISON.damage, poison.by);
        if (poison.left === 0) this.cure(who);
      }
    }
  }

  private wound(monster: Monster, by: Character, damage: number, blow = true): void {
    monster.health -= damage;
    this.monsters.wounded(monster, by, damage, blow);
    this.tellHealth(monster);
    if (monster.health > 0) return;
    this.poisoned.delete(monster);
    const heir = this.monsters.heirOf(monster);
    if (monster.kind === 'deer') {
      const { area } = monster.place;
      this.resources.cull(area, this.time);
      this.monsters.remove(monster, refillOf(this.resources.herd(area, this.time)));
    } else this.monsters.remove(monster, kindOfMonster(monster.kind).refillMs);
    const { hunting } = monster.place.area;
    if (hunting && this.resources.isHungry(hunting.deer, this.time)) this.resources.spare(hunting.deer, this.time);
    const corpse = this.items.createCorpse({
      of: monster.kind, name: nameOf(monster), ...(monster.golden && { golden: true }), direction: monster.direction,
      owner: heir.id, heir: heir.name, until: this.time + CLAIM_MS,
    }, { in: 'ground', ...monster.tile }, this.time);
    if (this.altar?.died(monster, this.now) === 'fallen') this.rewardAt(this.altar.area, this.altar.takeDamage());
    if (monster.place.isGuarded) return;
    for (const { kind, amount, left, material, properties } of lootOf(monster.kind, this.random, monster.golden)) {
      const item = this.items.create(
        kind, amount, this.spotIn({ in: 'bag', bag: corpse.id }), this.time, { material, properties }, { who: heir.id, reason: 'loot' },
      );
      if (properties) this.send(heir, { type: 'found', on: monster.kind, ...(monster.golden && { golden: true }), kind, properties });
      if (left) this.items.setDurability(item, left, item.maximum!);
    }
  }

  private hurt(character: Character, damage: number, by: Character | null = null): void {
    const place = placeStruck(this.random());
    const struck = this.wornBy(character).find((item) => kindOf(item).slot === place);
    if (struck) this.wearDown(character, struck, 1);
    this.endHealing(character, 'hurt');
    this.endCasting(character, 'hurt');
    if (character.work && isChestJob(character.work.job)) this.rest(character, { reason: 'hurt' });
    this.drain(character, damage, by);
  }

  private setHealth(character: Character, health: number): void {
    const most = mostHealth(character);
    if (health < character.health) this.reveal(character);
    if (character.health >= most) character.regainAt = this.now + REGAIN_MS;
    character.health = Math.max(0, Math.min(most, health));
    this.changed.add(character);
    this.tellHealth(character);
  }

  private regain(character: Character): void {
    if (character.health === 0 || !this.isDue(character.regainAt)) return;
    character.regainAt = this.now + REGAIN_MS;
    if (this.poisoned.has(character)) return;
    if (character.health < mostHealth(character)) this.setHealth(character, character.health + 1);
  }

  /** How long the next point of mana takes. */
  private manaPace(character: Character): number {
    return manaMs({ meditation: character.skills.meditation, intelligence: character.attributes.intelligence }, wearsMetal(this.wornBy(character)));
  }

  private setMana(character: Character, mana: number): void {
    const maximum = mostMana(character);
    if (character.mana >= maximum) character.manaAt = this.now + this.manaPace(character);
    character.mana = Math.min(maximum, mana);
    this.changed.add(character);
    this.send(character, { type: 'mana', mana: character.mana, maximum });
  }

  /** Each point that returns may raise Meditation. */
  private meditate(character: Character): void {
    if (character.health === 0 || character.mana >= mostMana(character) || !this.isDue(character.manaAt)) return;
    character.manaAt = this.now + this.manaPace(character);
    this.setMana(character, character.mana + 1);
    if (!wearsMetal(this.wornBy(character))) this.tellLearned(character, learn(character, 'meditation', this.random));
  }

  /** Begins a spell. It must still be possible when it is done, and costs nothing before that. */
  private cast(character: Character, { spell, id }: Command & { type: 'cast' }): void {
    const target = this.fighterOf(id);
    const reason = character.casting ? 'casting' : !this.isDue(character.stunnedUntil) ? 'stunned' : this.whyNotCast(character, spell, target);
    if (reason) {
      this.refuse(character, reason);
      return;
    }
    this.rest(character);
    if (!isForPeople(spell) && character.target !== target) {
      this.setTarget(character, target!);
      this.tellHealth(target!);
    }
    character.casting = { spell, target: target!, due: Math.max(this.now, character.busyUntil, character.alertUntil) + kindOfSpell(spell).ms };
    this.tellWitnesses([character], { type: 'casting', id: character.id, spell });
  }

  private whyNotCast(character: Character, spell: Spell, target: Fighter | undefined): Refusal | null {
    const { cures, poisons, mana, herbs, task } = kindOfSpell(spell);
    const forPeople = isForPeople(spell);
    if (!target || !this.knows(character, target)) return 'gone';
    if (isMonster(target)) {
      if (forPeople) return 'inhuman';
    } else if (forPeople ? this.isOutsider(character, target) : !this.mayHarm(character, target)) return forPeople ? 'outsider' : this.whyPeaceful(character, target);
    if (!isMonster(target) && target.health === 0) return 'lifeless';
    if (this.stacksOf(character, 'spellbook').length === 0) return 'spellbook';
    if (character.skills.magery < task.from * 10) return 'unlearned';
    if (character.mana < mana) return 'mana';
    if (herbs.some((herb) => this.stacksOf(character, herb).length === 0)) return 'noHerbs';
    if (forPeople && (cures ? !this.poisoned.has(target) : target.health >= mostHealth(target as Character))) return cures ? 'unpoisoned' : 'healthy';
    if (poisons && isMonster(target) && kindOfMonster(target.kind).immune) return 'immune';
    return (isMonster(target) && target.goingHome) || !this.isInRange(character, target, SPELL_RANGE) ? 'unseen' : null;
  }

  /** Finishes the spell under way, if there is one and it is time. */
  private finishSpell(character: Character): void {
    if (!character.casting || !this.isDue(character.casting.due)) return;
    const { spell, target } = character.casting;
    const reason = this.whyNotCast(character, spell, target);
    if (reason) {
      this.refuse(character, reason);
      this.endCasting(character);
      return;
    }
    character.casting = null;
    const { mana, herbs, task, harms, heals, cures, poisons } = kindOfSpell(spell);
    for (const herb of herbs) this.spend(character, { kind: herb, amount: 1 });
    this.sendLoad(character);
    this.setMana(character, character.mana - mana);
    const { x, y } = character.tile;
    character.direction = directionToward(tileToScreen({ x: target.tile.x - x, y: target.tile.y - y })) ?? character.direction;
    const { magery } = character.skills; // before this spell teaches any
    const { intelligence } = character.attributes;
    const other = this.stanceOf(target);
    // Nobody learns from harming other people.
    const works = isForPeople(spell) || isMonster(target) ? this.useSkill(character.id, 'magery', task) : this.random() < successChance(magery, task);
    const hits = works && (isForPeople(spell) || harms?.sure || this.random() < hitChance(magery, other.skill));
    const amount = !hits || !(harms || heals) ? 0 : harms
      ? Math.min(target.health, damageOfSpell(spell, { intelligence, magery }, other.armour, distance(character.tile, target.tile), this.random()))
      : Math.min(mostHealth(target as Character) - target.health, healthFor(healingOf(spell, magery, this.random()), this.poisoned.has(target)));
    this.tellWitnesses([character, target], {
      type: 'spell', id: character.id, spell, target: target.id, direction: character.direction, result: !works ? 'fails' : hits ? 'works' : 'misses', amount,
    });
    if (!isForPeople(spell)) {
      character.foughtAt = this.now;
      if (works && !isMonster(target)) {
        target.foughtAt = this.now;
        this.assail(character, target);
      }
      if (hits && (harms || isMonster(target))) this.harm(target, character, amount); // poison alone also makes a monster angry
      if (hits && poisons) this.poison(target, character);
    } else if (hits && cures) this.cure(target);
    else if (hits) this.setHealth(target as Character, target.health + amount);
  }

  /** Ends a spell before it is done. */
  private endCasting(character: Character, reason?: 'hurt'): void {
    if (!character.casting) return;
    character.casting = null;
    for (const other of character.seenBy) this.send(other, { type: 'castingEnded', id: character.id });
    this.send(character, { type: 'castingEnded', id: character.id, ...(reason && { reason }) });
  }

  /** Tells these and everyone who sees one of them, each once. */
  private tellWitnesses(who: Fighter[], message: ServerMessage): void {
    const witnesses = new Set(who.flatMap((one) => isMonster(one) ? [...one.known] : [...one.seenBy, one]));
    for (const witness of witnesses) this.send(witness, message);
  }

  /** Tells whoever is told how healthy someone is: a character itself, and those who fight it. */
  private tellHealth(who: Fighter): void {
    const { id, health } = who;
    const maximum = isMonster(who) ? kindOfMonster(who.kind, who.golden).health : mostHealth(who);
    if (!isMonster(who)) this.send(who, { type: 'health', id, health, maximum });
    for (const other of isMonster(who) ? who.known : who.seenBy) if (other.target === who) this.send(other, { type: 'health', id, health, maximum });
  }

  /** Becomes a ghost, and leaves everything it had in a corpse in the same moment. */
  private die(character: Character): void {
    const { id, name, direction, tile } = character;
    const { open } = character;
    if (open.size > 0) this.send(character, { type: 'closed', ids: [...open] });
    this.interrupt(character, 'died');
    this.poisoned.delete(character);
    this.leaveAlone(character);
    if (character.healer) this.endHealing(character.healer, 'left');
    this.tellGhost(character); // before there is a corpse, for whoever sees it fall
    const lawless = this.isLawless(character);
    const innocent = !crimeOf(character, this.now);
    character.suspects = innocent ? [...character.assaults].flatMap(([who, { crime, woundedAt }]) => (crime && woundedAt > this.now - MURDER_MS ? [who] : [])) : [];
    character.assaults.clear();
    const foes = this.guilds.enemiesOf(id);
    this.guilds.fell(id, [...character.wounds].filter(([, at]) => at > this.now - MURDER_MS).map(([by]) => by));
    character.wounds.clear();
    const corpse = this.items.createCorpse({
      of: 'person', name, looks: looksOf(character), worn: this.wornOn(character), direction, owner: id, heir: name,
      until: lawless ? this.time : null, ...(lawless && innocent && { innocent, ...(foes.length > 0 && { foes }) }),
    }, { in: 'ground', ...tile }, this.time,
    );
    const inside = { in: 'bag', bag: corpse.id } as const;
    const worn = this.wornBy(character);
    for (const item of [...this.items.ownedBy(id)]) {
      if (item.place.in === 'pack') this.items.move(item, item.amount, { ...inside, x: item.place.x, y: item.place.y }, this.time);
    }
    for (const item of worn) this.items.move(item, item.amount, this.spotIn(inside), this.time);
    this.sendLoad(character);
    this.tellRemains(character);
    this.tellSuspects(character);
    if (character.lingerUntil !== null) this.vanish(character);
  }

  private tellGhost(character: Character): void {
    const message: ServerMessage = { type: 'ghost', id: character.id, ghost: character.health === 0 };
    for (const other of [character, ...character.seenBy]) this.send(other, message);
  }

  private tellRemains(character: Character): void {
    const corpse = this.items.remainsOf(character.id);
    const { x, y } = (corpse?.place ?? {}) as Point;
    this.send(character, { type: 'remains', at: corpse ? { x, y } : null, left: corpse ? corpse.expires! - this.time : 0 });
  }

  private resurrect(character: Character, share: number): void {
    this.setHealth(character, Math.ceil(mostHealth(character) * share));
    character.regainAt = this.now + REGAIN_MS;
    character.manaAt = this.now + this.manaPace(character);
    this.tellGhost(character);
  }

  private askHealer(character: Character): void {
    const { healer, hermit } = this.map;
    const near = [healer, hermit].find((one) => one && canReach(this.map, character.tile, one, SHOP_REACH));
    if (!near) this.refuse(character, 'far');
    else if (near === healer && character.murders >= MURDERS) this.refuse(character, 'murderer');
    else if (this.poisoned.has(character)) this.cure(character);
    else if (character.health > 0) this.send(character, { type: 'well' });
    else {
      if (character.healer) this.endHealing(character.healer, 'left');
      this.resurrect(character, RETURN_HEALTH.healer);
    }
  }

  private askForester(character: Character): void {
    const { forester, spawnAreas } = this.map;
    if (!forester || !canReach(this.map, character.tile, forester, SHOP_REACH)) this.refuse(character, 'far');
    else {
      this.send(character, {
        type: 'woods',
        woods: spawnAreas.filter(({ monster }) => monster === 'deer').map((area) => ({
          x: area.x + Math.floor(area.width / 2), y: area.y + Math.floor(area.height / 2), herd: stateOf(this.resources.herd(area, this.time)),
          hungry: spawnAreas.some(({ hunting }) => hunting?.deer === area) && this.resources.isHungry(area, this.time),
        })),
      });
    }
  }

  private bandage(character: Character, id: number): void {
    const patient = this.present.get(id);
    const reason = !patient || (patient !== character && !character.known.has(patient)) ? 'gone'
      : !canReach(this.map, character.tile, patient.tile) ? 'far'
      : this.isOutsider(character, patient) ? 'outsider'
      : character.healing ? 'healing'
      : patient.healer ? 'tended'
      : this.stacksOf(character, 'bandage').length === 0 ? 'bandage'
      : patient.health === 0 ? (character.skills.healing < RESURRECT_TASK.from * 10 ? 'unskilled' : null)
      : patient.health >= mostHealth(patient) && !(this.poisoned.has(patient) && character.skills.healing >= CURE_TASK.from * 10) ? 'healthy' : null;
    if (reason) {
      this.refuse(character, reason);
      return;
    }
    this.rest(character);
    const ghost = patient!.health === 0;
    character.healing = { patient: patient!, ghost, due: null, until: this.now + ANSWER_MS };
    patient!.healer = character;
    if (ghost) this.send(patient!, { type: 'offerLife', name: character.name });
    else this.apply(character, patient === character ? BANDAGE_MS.self : BANDAGE_MS.other);
  }

  /** Whether a ghost comes back to life with the help of whoever asked. */
  private answer(character: Character, yes: boolean): void {
    const { healer } = character;
    if (!healer?.healing || healer.healing.due !== null) return;
    if (!yes) this.endHealing(healer, 'declined');
    else if (this.stacksOf(healer, 'bandage').length === 0) this.endHealing(healer, 'bandage');
    else this.apply(healer, BANDAGE_MS.ghost);
  }

  /** The bandage is used up here, whatever comes of it. */
  private apply(character: Character, duration: number): void {
    const healing = character.healing!;
    this.spend(character, { kind: 'bandage', amount: 1 });
    this.sendLoad(character);
    healing.due = this.now + duration;
    const message: ServerMessage = { type: 'healing', id: character.id, patient: healing.patient.id };
    for (const other of new Set([character, healing.patient, ...character.seenBy])) this.send(other, message);
  }

  /** Goes on with the bandage under way, if there is one. */
  private tend(character: Character): void {
    const { healing } = character;
    if (!healing) return;
    const { patient, ghost, due, until } = healing;
    if (!canReach(this.map, character.tile, patient.tile)) this.endHealing(character, 'far');
    else if (due === null) {
      if (this.isDue(until)) this.endHealing(character, 'silent');
    } else if (this.isDue(due) && this.isOutsider(character, patient)) this.endHealing(character, 'outsider');
    else if (this.isDue(due)) {
      this.endHealing(character);
      const { skills } = character;
      const poisoned = this.poisoned.has(patient);
      const amount = ghost ? Math.ceil(mostHealth(patient) * RETURN_HEALTH.bandage)
        : Math.min(mostHealth(patient) - patient.health, healthFor(healed(skills.healing, this.random()), poisoned));
      const success = this.useSkill(character.id, 'healing', ghost ? RESURRECT_TASK : HEAL_TASK);
      const cured = success && poisoned && this.useSkill(character.id, 'healing', CURE_TASK);
      const message: ServerMessage = { type: 'healed', id: character.id, patient: patient.id, amount: success ? amount : 0, ...(cured && { cured }) };
      for (const other of new Set([character, patient, ...character.seenBy])) this.send(other, message);
      if (!success) return;
      if (ghost) this.resurrect(patient, RETURN_HEALTH.bandage);
      else this.setHealth(patient, patient.health + amount);
      if (cured) this.cure(patient);
    }
  }

  /** Works at once and ends nothing that the character is doing. A potion that would do nothing is kept. */
  private drink(character: Character, id: number): void {
    const potion = this.items.get(id);
    if (!potion || !isPotion(potion.kind) || potion.place.in !== 'pack' || potion.place.owner !== character.id) return this.refuse(character, 'gone');
    if (this.isLocked(character, potion)) return this.refuse(character, 'locked');
    const { kind } = potion;
    const { health, mana, cures } = kindOfPotion(kind);
    const poisoned = this.poisoned.has(character);
    const lacking = health ? mostHealth(character) - character.health : mana ? mostMana(character) - character.mana : 0;
    if (cures ? !poisoned : lacking <= 0) return this.refuse(character, 'useless');
    if (!this.isDue(character.drinkAt)) return this.refuse(character, 'sated', Math.ceil((character.drinkAt - this.now) / 1_000));
    character.drinkAt = this.now + DRINK_MS;
    this.items.take(potion, 1, this.time);
    this.sendLoad(character);
    const gives = health ? healthFor(health[0] + Math.floor(this.random() * (health[1] - health[0] + 1)), poisoned) : mana ?? 0;
    const amount = Math.min(lacking, gives);
    this.tellWitnesses([character], { type: 'drank', id: character.id, kind, amount });
    if (cures) this.cure(character);
    else if (health) this.setHealth(character, character.health + amount);
    else this.setMana(character, character.mana + amount);
  }

  /** Puts a potion of poison on a blade. */
  private envenom(character: Character, { id, weapon }: Command & { type: 'envenom' }): Refusal | null {
    const potion = this.items.get(id);
    const blade = this.items.get(weapon);
    if (!potion || potion.kind !== 'poisonpotion' || potion.place.in !== 'pack' || potion.place.owner !== character.id || !blade || !this.carries(character, blade)) return 'gone';
    if (this.isLocked(character, potion) || this.isLocked(character, blade)) return 'locked';
    if (!takesPoison(blade.kind)) return 'blunt';
    if (blade.doses === DOSES) return 'coated';
    this.items.take(potion, 1, this.time);
    this.items.setDoses(blade, DOSES);
    this.sendLoad(character);
    this.send(character, { type: 'coated', kind: blade.kind, doses: DOSES });
    return null;
  }

  /** Ends what a character does with a bandage. The reason is missing when it was finished. */
  private endHealing(character: Character, reason?: HealingEnd): void {
    const { healing } = character;
    if (!healing) return;
    character.healing = null;
    healing.patient.healer = null;
    if (healing.ghost) this.send(healing.patient, { type: 'offerLife', name: null });
    if (reason) this.send(character, { type: 'healingEnded', reason });
  }

  /** Shows a character a map that it carries, or lets it try to read one that nobody has read yet. */
  private look(character: Character, id: number): void {
    const item = this.items.get(id);
    if (!item || !this.carries(character, item)) return this.refuse(character, 'gone');
    const { x, y } = character.tile;
    if (isTreasureMap(item.kind) && !item.chart) return this.beginWork(character, { type: 'read', item: id, target: { x, y } });
    if (!item.chart) return this.refuse(character, 'gone');
    // Someone may have built a house there.
    const chart = this.land.corrected(item.chart, this.map, this.random);
    if (chart !== item.chart) this.items.setChart(item, chart);
    this.send(character, { type: 'chart', id, kind: item.kind, chart });
  }

  private beginWork(character: Character, asked: Job): void {
    // With a map that shows where treasure lies, a pickaxe is for more than rocks.
    const isDigging = asked.type === 'use' && this.items.get(asked.item)?.kind === 'pickaxe' && this.map.workplaceAt(asked.target) !== 'rock' && this.treasureMaps(character).length > 0;
    const isFishing = asked.type === 'use' && this.items.get(asked.item)?.kind === 'fishingrod';
    const job: Job = isDigging || isFishing ? { type: isDigging ? 'dig' : 'fish', item: asked.item, target: asked.target } : asked;
    // Asking again must neither hurry nor delay the attempt under way.
    if (isDeepStrictEqual(character.work?.job, job)) return;
    this.rest(character);
    const hindrance = this.whyNotWork(character, job);
    if (hindrance) {
      this.send(character, { type: 'rest', id: character.id, ...this.explain(job, hindrance) });
      return;
    }
    this.setTarget(character, null);
    this.endHealing(character, 'left');
    const { target } = job;
    const tool = this.toolOf(character, job);
    character.work = { job, due: Math.max(this.now, character.busyUntil) + (job.type === 'fish' ? this.untilBite() : attemptMs(job)), ...(tool && { tool: seenOf(tool) }) };
    const { x, y } = character.tile;
    character.direction = directionToward(tileToScreen({ x: target.x - x, y: target.y - y })) ?? character.direction; // sewing is done where one stands
    this.changed.add(character);
    this.announceWork(character, {
      type: 'work', id: character.id, direction: character.direction, ...(tool && { tool: character.work.tool }), ...spotOf(job),
    });
  }

  private whyNotWork(character: Character, job: Job): Hindrance | null {
    const { target } = job;
    if (job.type === 'craft') return this.whyNotCraft(character, job.kind, job.material, needsOf(job.kind, job.material), target);
    const item = this.items.get(job.item);
    if (!item || !this.carries(character, item)) return 'tool';
    if (this.isLocked(character, item)) return 'locked';
    if (job.type === 'pick') {
      if (item.kind !== 'lockpick') return 'tool';
      if ('treasure' in job) return this.whyNotUnlock(character, job.treasure);
      if (job.lock === undefined) {
        const kind = this.map.lockAt(target);
        if (!kind) return 'nolock';
        const reason = this.whyNotOpen(character, target);
        return reason === 'empty' ? 'emptied' : reason ?? (character.skills.lockpicking < CHEST_LOCKS[kind].task.from * 10 ? 'tooHard' : null);
      }
      const lock = this.items.get(job.lock);
      if (!lock || !this.carries(character, lock)) return 'tool';
      return this.isLocked(character, lock) ? 'locked' : lock.kind === 'practicelock' ? null : 'nolock';
    }
    if (job.type === 'fish') {
      if (!this.spots.at(target)) return 'nospot';
      return !canCast(this.sight, character.tile, target) ? 'far' : this.isOverloaded(character) ? 'heavy' : null;
    }
    if (job.type === 'draw') return item.kind === 'pen' ? this.whyNotDraw(character, job.on, job.size) : 'tool';
    if (job.type === 'read') return !isTreasureMap(item.kind) || item.chart ? 'target' : character.skills.cartography < TREASURES[item.kind].task.from * 10 ? 'unreadable' : null;
    if (job.type === 'dig') {
      if (!canReach(this.map, character.tile, target)) return 'far';
      const maps = this.treasureMaps(character, target);
      return maps.length > 0 && maps.every((map) => this.isDugUp(map)) ? 'dugUp' : null;
    }
    if (job.type === 'repair') {
      if (!isCraftable(item.kind)) return 'unrepairable';
      const { material, amount } = repairCost(item.kind);
      const contract = job.contract === undefined ? undefined : this.items.get(job.contract);
      if (job.contract !== undefined) {
        if (!contract?.repairs || !this.carries(character, contract)) return 'tool';
        if (this.isLocked(character, contract)) return 'locked';
        if (contract.repairs.skill !== recipeOf(item.kind).skill) return 'craft';
      }
      return whyNotRepair(item) ?? this.whyNotCraft(character, item.kind, item.material, [{ kind: material, amount, material: item.material }], target, item, contract?.repairs);
    }
    if (job.type === 'recycle') {
      if (!recycled(item)) return 'unrecyclable';
      if (item.place.in === 'worn') return 'takeoff';
      const kind = item.kind as Craftable;
      return this.whyNotAt(character, kind, target) ?? (this.toolFor(character, kind, item) ? null : 'needed');
    }
    const use = useOf(item);
    if (!use) return 'tool';
    if (this.map.workplaceAt(target) !== use.at) return 'target';
    if (!canWorkOn(this.map, character.tile, target)) return 'far';
    if (use.at === 'forge') {
      return character.skills[use.skill] < rankOf(item.material) * 10 ? 'skill' : item.amount < use.uses ? 'materials' : null;
    }
    if (this.isOverloaded(character)) return 'heavy';
    // Broken with something left is a rock that waits for its tile to be free.
    return this.resources.has(use.at, target, this.time) && !this.broken.has(placeOf(target)) ? null : 'empty';
  }

  private whyNotCraft(
    character: Character, kind: Craftable, material: Material | undefined, needs: Need[], target: Point, repaired?: Item, by?: Repairs,
  ): Hindrance | null {
    const misplaced = this.whyNotAt(character, kind, target);
    if (misplaced) return misplaced;
    const { from } = taskOf(kind, material);
    // A contract stands for the writer's tool as well as for the skill.
    if (by && by.level < from * 10) return 'beyond';
    if (!by && character.skills[recipeOf(kind).skill] < from * 10) return 'skill';
    if (!by && !this.toolFor(character, kind, repaired)) return 'needed';
    const enough = needs.every((need) =>
      this.stacksFor(character, need).reduce((sum, stack) => sum + stack.amount, 0) >= need.amount);
    return enough ? null : 'materials';
  }

  private whyNotAt(character: Character, kind: Craftable, target: Point): Hindrance | null {
    const { station } = recipeOf(kind);
    if (!station) return null;
    if (this.map.workplaceAt(target) !== station) return 'target';
    return canWorkOn(this.map, character.tile, target) ? null : 'far';
  }

  /** The most worn of the tools that a recipe needs. A tool cannot repair or recycle itself. */
  private toolFor(character: Character, kind: Craftable, worked?: Item): Item | undefined {
    return this.stacksOf(character, recipeOf(kind).tool).filter((tool) => tool !== worked)
      .sort((a, b) => a.durability! - b.durability!)[0];
  }

  /** What someone who can do this job does it with. */
  private toolOf(character: Character, job: Job): Item | undefined {
    if (job.type === 'craft') return this.toolFor(character, job.kind);
    if (job.type === 'pick' || job.type === 'draw' || job.type === 'read') return undefined;
    const item = this.items.get(job.item)!;
    if (job.type === 'dig' || job.type === 'fish') return item;
    if (job.type === 'use') return useOf(item)!.at === 'forge' ? undefined : item;
    if (job.type === 'repair' && job.contract !== undefined) return undefined;
    return this.toolFor(character, item.kind as Craftable, item);
  }

  private explain(job: Job, reason: Hindrance): { reason: Hindrance; tool?: ItemKind } {
    if (reason !== 'needed' || (job.type !== 'craft' && job.type !== 'repair' && job.type !== 'recycle')) return { reason };
    const kind = job.type === 'craft' ? job.kind : this.items.get(job.item)!.kind as Craftable;
    return { reason, tool: recipeOf(kind).tool };
  }

  /** Makes the next attempt of a working character once it is due. */
  private labour(character: Character): void {
    const { work } = character;
    if (!work || !this.isDue(work.due)) return;
    const { job } = work;
    // Since the last attempt, things may have been moved or someone else may have taken the rest.
    const hindrance = this.whyNotWork(character, job);
    if (hindrance) this.rest(character, this.explain(job, hindrance));
    else if (job.type === 'craft') {
      this.make(character, job.kind, job.material);
      this.rest(character);
    } else if (job.type === 'repair') {
      this.mend(character, this.items.get(job.item)!, job.contract === undefined ? undefined : this.items.get(job.contract));
      this.rest(character);
    } else if (job.type === 'recycle') {
      this.takeApart(character, this.items.get(job.item)!);
      this.rest(character);
    } else if (job.type === 'pick') {
      const pick = this.items.get(job.item)!;
      work.due += attemptMs(job);
      if ('treasure' in job) {
        if (this.useSkill(character.id, 'lockpicking', CHEST_LOCKS[TREASURES[this.treasures.get(job.treasure)!.kind].lock].task)) this.openTreasure(character, job.treasure);
        else this.breakPick(character, pick);
      } else if (job.lock === undefined) this.pickChest(character, pick, job.target);
      else this.practise(character, pick, this.items.get(job.lock)!);
      // That the last lockpick or the lock broke, or the chest opened, has been reported already.
      if (character.work && this.whyNotWork(character, job)) this.rest(character);
    } else if (job.type === 'draw') {
      work.due += attemptMs(job);
      this.draw(character, job);
    } else if (job.type === 'read') {
      work.due += attemptMs(job);
      this.read(character, this.items.get(job.item)!);
    } else if (job.type === 'fish') {
      if (work.bites) return this.haul(character, 'late');
      work.bites = true;
      work.due = this.now + PULL_MS;
      this.announceWork(character, { type: 'bite', id: character.id });
    } else if (job.type === 'dig') {
      this.rest(character);
      this.unearth(character, this.items.get(job.item)!, job.target);
    } else {
      work.due += GATHER_MS;
      const { at } = useOf(this.items.get(job.item)!)!;
      this.useOnce(character, this.items.get(job.item)!, job.target);
      // A tool that broke has been reported already.
      if (!this.items.get(job.item)) this.rest(character, at === 'forge' ? { reason: 'materials' } : {});
      else {
        const after = this.whyNotWork(character, job);
        if (after) this.rest(character, this.explain(job, after));
      }
    }
  }

  /** From one cast until a fish bites. */
  private untilBite(): number {
    const [least, most] = BITE_MS;
    return CAST_MS + least + this.random() * (most - least);
  }

  /** Someone pulls in the line, with a fish at it or not. */
  private pull(character: Character): void {
    const { work } = character;
    if (work?.job.type !== 'fish') return;
    const { job } = work;
    const hindrance = this.whyNotWork(character, job);
    if (hindrance) return this.rest(character, { reason: hindrance });
    if (!work.bites) return this.haul(character, 'early');
    const { fishing } = character.skills;
    const success = this.useSkill(character.id, 'fishing', FISHING);
    if (fishing < FISHING.sure * 10) for (let i = 1; i < LESSONS; i++) this.tellLearned(character, learn(character, 'fishing', this.random));
    const what = success ? drawCatch(fishing, this.isLawless(character), this.random) : 'lost';
    if (what !== 'lost') this.spots.at(job.target)!.left--;
    if (what !== 'lost' && what !== 'boot') this.give(character, what, 1);
    this.haul(character, what);
    this.wearDown(character, this.items.get(job.item)!, 1);
    // A rod that broke has been reported already.
    if (!this.items.get(job.item)) this.rest(character);
    else if (this.isOverloaded(character)) this.rest(character, { reason: 'heavy' });
  }

  /** The line comes in and goes out again. */
  private haul(character: Character, what: Haul): void {
    character.work!.bites = false;
    character.work!.due = this.now + this.untilBite();
    this.announceWork(character, { type: 'haul', id: character.id }, { type: 'haul', id: character.id, what });
  }

  /** Lets fishing spots move, and tells everyone which are in view. */
  private watchSpots(): void {
    this.spots.tick(this.now);
    for (const character of this.present.values()) {
      if (character.work?.job.type === 'fish' && !this.spots.at(character.work.job.target)) this.rest(character, { reason: 'empty' });
      const seen = new Set([...this.spots.all].filter((spot) => inView(character.tile, spot)));
      if (seen.size === character.spots.size && [...seen].every((spot) => character.spots.has(spot))) continue;
      character.spots = seen;
      this.send(character, { type: 'spots', spots: [...seen].map(({ x, y }) => ({ x, y })) });
    }
  }

  private whyNotDraw(character: Character, on: number, size: DrawnSize): Hindrance | null {
    const sheet = this.items.get(on);
    if (!sheet || !this.carries(character, sheet)) return 'paper';
    if (this.isLocked(character, sheet)) return 'locked';
    if (sheet.kind !== 'paper' && sheet.kind !== 'map') return 'sheet';
    if (character.skills.cartography < DRAWN[size].task.from * 10) return 'skill';
    return this.land.isUnderground(character.tile) ? 'underground' : null;
  }

  /** One attempt at a map. The paper goes and the map comes in the same moment; a map that is drawn over stays the same thing. */
  private draw(character: Character, job: Job & { type: 'draw' }): void {
    const pen = this.items.get(job.item)!;
    const sheet = this.items.get(job.on)!;
    const success = this.useSkill(character.id, 'cartography', DRAWN[job.size].task);
    const chart = this.land.around(character.tile, DRAWN[job.size].size);
    if (success && sheet.kind === 'map') this.items.setChart(sheet, chart);
    else {
      this.items.take(sheet, 1, this.time);
      if (success) job.on = this.give(character, 'map', 1, { chart }).id;
      else if (!this.items.get(job.on)) job.on = this.stacksOf(character, 'paper')[0]?.id ?? job.on;
      this.sendLoad(character);
    }
    this.send(character, { type: 'charted', how: 'drawn', success });
    this.wearDown(character, pen, 1);
    // A pen that broke has been reported already.
    if ((success && !job.again) || !this.items.get(job.item)) this.rest(character);
    else {
      const after = this.whyNotWork(character, job);
      if (after) this.rest(character, { reason: after });
    }
  }

  /** One attempt at a treasure map. Only now is it decided where it leads. */
  private read(character: Character, map: Item): void {
    const success = this.useSkill(character.id, 'cartography', TREASURES[map.kind as TreasureMap].task);
    if (success) this.items.setChart(map, this.land.hide(this.map, this.random));
    this.send(character, { type: 'charted', how: 'read', success });
    if (!success) return;
    this.rest(character);
    this.look(character, map.id);
  }

  /** The maps a character carries, in bags too, that show treasure, or only treasure that can be dug up from a tile. */
  private treasureMaps(character: Character, from?: Point): Item[] {
    const search = (items: Iterable<Item>): Item[] => [...items].flatMap((item) => [
      ...(isTreasureMap(item.kind) && item.chart?.cross && (!from || distance(item.chart.cross, from) <= DIG_REACH) ? [item] : []),
      ...(kindOf(item).bag ? search(this.items.inBag(item.id)) : []),
    ]);
    return search(this.items.ownedBy(character.id));
  }

  /** Whether what a map leads to is out of the ground at the moment. */
  private isDugUp({ id }: Item): boolean {
    return [...this.treasures.values()].some(({ map }) => map === id);
  }

  /** Digs once at a tile. */
  private unearth(character: Character, pickaxe: Item, target: Point): void {
    this.wearDown(character, pickaxe, 1);
    const map = this.treasureMaps(character, target).find((one) => !this.isDugUp(one) && isFree(this.map, one.chart!.cross!));
    if (!map) return this.send(character, { type: 'dug', result: 'nothing' });
    const { x, y } = map.chart!.cross!;
    const kind = map.kind as TreasureMap;
    const chest = this.items.sprout('treasurechest', 1, { in: 'ground', x, y, z: 0 }, this.time);
    const guardians = this.monsters.guard(TREASURES[kind].guardians, { x, y }, character);
    this.treasures.set(chest.id, { map: map.id, digger: character.id, kind, x, y, until: this.time + TREASURE_MS, guardians });
    this.send(character, { type: 'dug', result: 'chest' });
  }

  /** One attempt at a practice lock, which gives nothing but skill. */
  private practise(character: Character, pick: Item, lock: Item): void {
    const success = this.useSkill(character.id, 'lockpicking', PRACTICE);
    if (!success && this.random() < PRACTICE_BREAKS) this.breakPick(character, pick);
    else this.send(character, { type: 'picked', success });
    this.wearDown(character, lock, 1);
  }

  /** One attempt at a locked chest. */
  private pickChest(character: Character, pick: Item, target: Point): void {
    if (this.useSkill(character.id, 'lockpicking', CHEST_LOCKS[this.map.lockAt(target)!].task)) this.openChest(character, target);
    else this.breakPick(character, pick);
  }

  private breakPick(character: Character, pick: Item): void {
    const left = pick.amount - 1;
    this.items.take(pick, 1, this.time);
    this.sendLoad(character);
    this.send(character, { type: 'picked', success: false, left });
  }

  /** One attempt at getting something out of a rock or tree, or out of the item itself. */
  private useOnce(character: Character, item: Item, target: Point): void {
    const use = useOf(item)!;
    const success = this.useSkill(character.id, use.skill, use.task);
    if (use.at === 'forge') {
      const { material } = item;
      this.items.take(item, success ? use.uses : lossOf(use.uses), this.time);
      this.send(character, { type: 'made', kind: use.gives, material, result: success ? 'ordinary' : 'failed' });
      if (success) this.give(character, use.gives, 1, { material });
      else this.sendLoad(character);
      return;
    }
    if (success) this.give(character, use.gives, 1, { material: this.dig(character, use.at, use.skill, target) });
    this.wearDown(character, item, 1);
  }

  /** Takes a piece out of a rock or tree, which had one left, and returns what it turns out to be of. */
  private dig(character: Character, source: Source, skill: Skill, target: Point): Material | undefined {
    const { area, holds, emptyUntil } = this.resources.take(source, target, this.time, this.isLawless(character))!;
    if (emptyUntil !== null) this.break(target, emptyUntil);
    if (!holds) return undefined;
    if (character.skills[skill] >= rankOf(holds) * 10) return this.random() < BETTER_SHARE ? holds : undefined;
    const find = `${area} ${holds}`;
    if (!character.toldBetter.has(find)) this.send(character, { type: 'better', material: holds, skill });
    character.toldBetter.add(find);
    return undefined;
  }

  /** One attempt at a recipe. The materials go and the result comes in the same moment, so no snapshot falls between. */
  private make(character: Character, kind: Craftable, material?: Material): void {
    const { skill } = recipeOf(kind);
    const tool = this.toolFor(character, kind)!;
    // Before the attempt, which may raise the skill: these are the chances the player saw.
    const { success, exceptional } = craftChances(character.skills[skill], kind, material);
    const made = this.useSkill(character.id, skill, taskOf(kind, material));
    const marked = made && this.random() < exceptional / success;
    for (const need of needsOf(kind, material)) {
      this.spend(character, { ...need, amount: made ? need.amount : lossOf(need.amount) });
    }
    this.send(character, { type: 'made', kind, material, result: !made ? 'failed' : marked ? 'exceptional' : 'ordinary' });
    if (made) this.give(character, kind, makesOf(kind), { maker: marked ? character.name : undefined, material });
    else this.sendLoad(character);
    this.wearDown(character, tool, 1);
  }

  /** Writes down how well a character knows a craft now. Teaches nothing. */
  private write(character: Character, skill: Craft): Refusal | null {
    const level = character.skills[skill];
    if (level < CONTRACT.from) return 'novice';
    const need: Need = { kind: 'cloth', amount: CONTRACT.cloth };
    if (this.stacksFor(character, need).length === 0) return 'cloth';
    this.spend(character, need);
    this.give(character, 'contract', 1, { maker: character.name, repairs: { skill, level } });
    return null;
  }

  /**
   * One attempt at a repair, which costs the same either way but takes more off the maximum when it fails.
   * With a contract it is as if its writer made it, so it teaches nothing and wears no tool, and the contract is used up.
   */
  private mend(character: Character, item: Item, contract?: Item): void {
    const kind = item.kind as Craftable; // or it would have been refused
    const { material, amount, loss } = repairCost(kind);
    const tool = contract ? undefined : this.toolFor(character, kind, item)!;
    const task = taskOf(kind, item.material);
    const success = contract ? this.random() < successChance(contract.repairs!.level, task) : this.useSkill(character.id, recipeOf(kind).skill, task);
    if (contract) this.items.take(contract, 1, this.time);
    this.spend(character, { kind: material, amount, material: item.material });
    this.sendLoad(character);
    this.send(character, { type: 'repaired', kind, success });
    const maximum = item.maximum! - (success ? loss : 2 * loss);
    this.setDurability(character, item, success ? maximum : item.durability!, maximum);
    if (tool) this.wearDown(character, tool, 1);
  }

  /** The item goes and the material comes in the same moment, as in crafting. Teaches nothing. */
  private takeApart(character: Character, item: Item): void {
    const { kind, material } = item;
    const back = recycled(item)!; // or it would have been refused
    const tool = this.toolFor(character, kind as Craftable, item)!;
    this.items.take(item, 1, this.time);
    this.send(character, { type: 'recycled', kind, material });
    this.give(character, back.kind, back.amount, { material });
    this.wearDown(character, tool, 1);
  }

  /** Uses an item up a little. Everything that wears items out comes through here. */
  private wearDown(owner: Character, item: Item, amount: number): void {
    this.setDurability(owner, item, item.durability! - amount, item.maximum!);
  }

  /** Changes how worn an item is, and tells its owner when it breaks or first comes close to that. */
  private setDurability(owner: Character, item: Item, durability: number, maximum: number): void {
    const low = kindOf(item).durability! * NEARLY_WORN;
    const wasLow = item.durability! < low;
    this.items.setDurability(item, durability, maximum);
    const broken = !this.items.get(item.id);
    if (broken) this.sendLoad(owner);
    if (broken || (!wasLow && item.durability! < low)) this.send(owner, { type: 'wear', kind: item.kind, broken });
  }

  /** Takes material from the backpack, which must hold enough. */
  private spend(character: Character, need: Need, cause?: Cause): void {
    let left = need.amount;
    for (const stack of this.stacksFor(character, need)) {
      const taken = Math.min(left, stack.amount);
      if (taken > 0) this.items.take(stack, taken, this.time, cause);
      left -= taken;
    }
  }

  private stacksFor(character: Character, need: Need): Item[] {
    return meeting(need, this.stacksOf(character, need.kind));
  }

  /** Directly in the backpack, where the player always sees them, and free to be used. */
  private stacksOf(character: Character, kind: ItemKind): Item[] {
    return this.contentsOf({ in: 'pack', owner: character.id }).filter((item) => item.kind === kind && !this.isLocked(character, item));
  }

  /** Ends work or a spell under way. */
  private rest(character: Character, why: { reason?: Hindrance; tool?: ItemKind } = {}): void {
    this.endCasting(character);
    if (!character.work) return;
    character.work = null;
    this.announceWork(character, { type: 'rest', id: character.id }, { type: 'rest', id: character.id, ...why });
  }

  private announceWork(
    character: Character, message: ServerMessage & { type: 'work' | 'rest' | 'bite' | 'haul' }, forItself = message,
  ): void {
    this.send(character, forItself);
    for (const other of character.seenBy) this.send(other, message);
  }

  private carries(character: Character, item: Item): boolean {
    const place = this.items.outermost(item);
    return (place.in === 'pack' || place.in === 'worn') && place.owner === character.id;
  }

  /** Puts something new into the backpack, or on the ground at the character's feet when it is full. */
  private give(character: Character, kind: ItemKind, amount: number, make: Make = {}, cause?: Cause): Item {
    const pack: Container = { in: 'pack', owner: character.id };
    const contents = this.contentsOf(pack);
    const stack = contents.find((item) => hasRoomFor(item, { kind, ...make }, amount));
    let given = stack;
    if (stack) this.items.grow(stack, amount, this.time, cause);
    else if (contents.length < MAX_ITEMS) given = this.items.create(kind, amount, this.spotIn(pack), this.time, make, cause);
    else given = this.drop(kind, amount, character.tile, make, cause);
    this.sendLoad(character);
    return given!;
  }

  /** Puts something new on the ground, onto a pile where there is one. */
  private drop(kind: ItemKind, amount: number, tile: Position, make: Make = {}, cause?: Cause): Item {
    const pile = [...this.items.at(tile)].find((item) => !item.fixed && hasRoomFor(item, { kind, ...make }, amount));
    if (!pile) return this.items.create(kind, amount, { in: 'ground', ...tile }, this.time, make, cause);
    this.items.grow(pile, amount, this.time, cause);
    return pile;
  }

  /** Gold and goods change hands together, or this returns why neither does. */
  private purchase(character: Character, { kind, amount }: Command & { type: 'buy' }): Refusal | null {
    if (!this.atShop(character)) return 'far';
    const price = priceOf(kind, amount);
    const reason = this.whyNotPay(character, price, { kind }, amount);
    if (reason) return reason;
    this.spend(character, { kind: 'gold', amount: price }, { who: character.id, reason: 'purchase' });
    this.give(character, kind, amount);
    this.send(character, { type: 'bought', kind, amount, gold: price });
    return null;
  }

  /** Whether someone has the gold for something, and room for it once that gold is gone. */
  private whyNotPay(character: Character, price: number, thing: Pick<ItemView, 'kind' | 'material'>, amount: number): Refusal | null {
    const purse = this.stacksOf(character, 'gold');
    if (sumOf(purse) < price) return 'poor';
    let left = price;
    const emptied = purse.filter((stack) => (left -= stack.amount) >= 0).length;
    return this.hasRoom(character, thing, amount, emptied) ? null : 'full';
  }

  private sale(character: Character, { id, amount }: Command & { type: 'sell' }): Refusal | null {
    if (!this.atShop(character)) return 'far';
    const item = this.items.get(id);
    const inPack = item?.place.in === 'pack' && item.place.owner === character.id;
    if (!inPack || amount > item.amount) return 'gone';
    const offer = offerFor(item);
    if (offer === null) return 'unwanted';
    if (this.isLocked(character, item)) return 'locked';
    const gold = offer * amount;
    if (!this.hasRoom(character, { kind: 'gold' }, gold, isPart(item, amount) ? 0 : 1)) return 'full';
    this.items.take(item, amount, this.time);
    this.give(character, 'gold', gold, {}, { who: character.id, reason: 'sale' });
    this.send(character, { type: 'sold', kind: item.kind, material: item.material, amount, gold });
    return null;
  }

  private askOrder(character: Character, skill: Craft): Refusal | null {
    if (!this.atShop(character)) return 'far';
    if (character.skills[skill] < ORDER_FROM) return 'unready';
    if (ordersReady(character.orders, this.time) === 0) return 'noOrder';
    if (!this.hasRoom(character, { kind: 'order' }, 1, 0)) return 'full';
    character.orders = afterOrder(character.orders, this.time);
    this.changed.add(character);
    this.send(character, { type: 'orders', age: this.time - character.orders });
    this.give(character, 'order', 1, { wants: drawOrder(character.skills, skill, this.random) });
    return null;
  }

  /** Takes what counts for an order out of the backpack. The last of it brings the gold in the same moment, and the order is gone. */
  private handIn(character: Character, { id, better }: Command & { type: 'handIn' }): Refusal | null {
    if (!this.atShop(character)) return 'far';
    const order = this.items.get(id);
    if (!order?.wants || order.place.in !== 'pack' || order.place.owner !== character.id) return 'gone';
    if (this.isLocked(character, order)) return 'locked';
    const { wants } = order;
    const things = this.stacksOf(character, wants.kind).filter((item) => fits(wants, item) === (better ? 'better' : 'exact')).slice(0, wants.amount - wants.filled);
    if (things.length === 0) return 'unasked';
    for (const thing of things) this.items.take(thing, 1, this.time);
    const filled = wants.filled + things.length;
    const news = { type: 'handedIn', kind: wants.kind, amount: things.length, left: wants.amount - filled } as const;
    if (filled < wants.amount) {
      this.items.setFilled(order, filled);
      this.sendLoad(character);
      this.send(character, news);
      return null;
    }
    // At least two things leave the backpack, so there is room for the gold and the tool.
    this.items.take(order, 1, this.time);
    const gold = wants.pays;
    this.give(character, 'gold', gold, {}, { who: character.id, reason: 'order' });
    const tool = isHard(wants) ? recipeOf(wants.kind as Craftable).tool : undefined;
    if (tool) {
      const durability = STURDY * kindOf({ kind: tool }).durability!;
      this.items.setDurability(this.give(character, tool, 1), durability, durability);
    }
    this.send(character, { ...news, gold, ...(tool && { tool }) });
    return null;
  }

  /** The lesson is paid and learned together, or this returns why neither happens. */
  private study(character: Character, { skill, to }: Command & { type: 'learn' }): Refusal | null {
    if (!this.atShop(character)) return 'far';
    const after = lesson(character, skill, to);
    if (typeof after === 'string') return after;
    const price = to - character.skills[skill];
    if (this.stacksOf(character, 'gold').reduce((sum, stack) => sum + stack.amount, 0) < price) return 'poor';
    this.spend(character, { kind: 'gold', amount: price }, { who: character.id, reason: 'lesson' });
    const learned = (Object.keys(after) as Skill[]).filter((one) => after[one] !== character.skills[one]);
    Object.assign(character.skills, after);
    this.tellLearned(character, learned);
    this.send(character, { type: 'taught', skill, gold: price });
    this.sendLoad(character);
    return null;
  }

  private atBank(character: Character): boolean {
    const { banker } = this.map;
    return banker !== null && canReach(this.map, character.tile, banker, SHOP_REACH);
  }

  private atShop(character: Character): boolean {
    const { shopkeeper } = this.map;
    return shopkeeper !== null && canReach(this.map, character.tile, shopkeeper, SHOP_REACH);
  }

  /** Whether `give` would find room in the backpack, once so many items have left it. */
  private hasRoom(character: Character, thing: Pick<ItemView, 'kind' | 'material'>, amount: number, leaving: number): boolean {
    const contents = this.contentsOf({ in: 'pack', owner: character.id });
    return amount <= MAX_STACK && (contents.length - leaving < MAX_ITEMS || contents.some((item) => hasRoomFor(item, thing, amount)));
  }

  /** Asks another character to trade, or says yes to one who asked. */
  private askTrade(character: Character, id: number): void {
    const other = this.present.get(id);
    const { trade } = character;
    if (trade && trade.sides.some((side) => side.character === other) && other !== character) {
      if (trade.open || trade.sides[0].character === character) return;
      if (this.closing) {
        this.refuse(character, 'restarting');
        return;
      }
      trade.open = true;
      this.tellTrade(trade);
      return;
    }
    const reason = this.closing ? 'restarting' : !other || !character.known.has(other) || other.lingerUntil !== null ? 'absent'
      : other.health === 0 ? 'dead'
      : trade || other.trade || hasMuted(other, character) ? 'trading' // the muted are not told
      : !canReach(this.map, character.tile, other.tile) ? 'far'
      : this.now < character.askAfter ? 'soon' : null;
    if (reason) {
      this.refuse(character, reason);
      return;
    }
    character.askAfter = this.now + ASK_MS;
    const side = (who: Character): Side => ({ character: who, offers: new Map(), house: null, accepted: false });
    const asked: Trade = { sides: [side(character), side(other!)], open: false, version: ++this.lastTradeVersion };
    character.trade = other!.trade = asked;
    this.tellTrade(asked);
  }

  /** Changes how many of an item a character offers. Whatever anyone had accepted counts no more. */
  private offer(character: Character, id: number, amount: number): void {
    const { trade } = character;
    if (!trade?.open) {
      this.refuse(character, 'over');
      return;
    }
    const { offers } = sidesOf(trade, character).mine;
    if ((offers.get(id) ?? 0) === amount) return;
    const reason = amount > 0 && this.whyNotOffer(character, offers, id, amount);
    if (reason) {
      this.refuse(character, reason);
      return;
    }
    if (amount > 0) offers.set(id, amount);
    else offers.delete(id);
    this.reopen(trade);
  }

  private whyNotOffer(character: Character, offers: Side['offers'], id: number, amount: number): Refusal | null {
    const item = this.items.get(id);
    if (!item || !this.carries(character, item) || !this.sees(character, item.place) || amount > item.amount) return 'gone';
    if (item.place.in === 'worn') return 'takeoff';
    if (offers.has(id)) return null;
    if (this.isLocked(character, item)) return 'locked';
    return offers.size >= MAX_OFFERS ? 'full' : null;
  }

  private offerHouse(character: Character, on: boolean): void {
    const { trade } = character;
    if (!trade?.open) {
      this.refuse(character, 'over');
      return;
    }
    const { mine, theirs } = sidesOf(trade, character);
    if (on === (mine.house !== null)) return;
    const house = on ? this.houseToOffer(mine, theirs) : null;
    if (typeof house === 'string') {
      this.refuse(character, house);
      return;
    }
    mine.house = house;
    this.reopen(trade);
  }

  /** The house of one side as it is now, or why it cannot change hands. */
  private houseToOffer({ character }: Side, other: Side): NonNullable<Side['house']> | Refusal {
    const house = this.houseAtHand(character);
    if (typeof house === 'string') return house;
    if (!isAtHouse(house, other.character.tile)) return 'apart';
    const { id, name, size, paid, vendors = [], earned = 0 } = house;
    if (vendors.some(({ renter }) => !renter)) return 'vendors';
    const fixed = this.fixedIn(house);
    const view = { id, name, size, inside: this.addUp(fixed), rents: vendors.map(({ rent = 0 }) => rent), earned };
    // Another sword in the place of the first adds up to the same.
    const things = this.itemsWithin(fixed).map((item) => [item.id, item.amount]);
    return { view, seal: JSON.stringify([view, paid, things]) };
  }

  /** Looks at the offered houses again. Whether any had changed, so that both sides must accept anew. */
  private lookOver(trade: Trade): boolean {
    let changed = false;
    for (const side of trade.sides) {
      if (!side.house) continue;
      const { mine, theirs } = sidesOf(trade, side.character);
      const house = this.houseToOffer(mine, theirs);
      if (typeof house !== 'string' && house.seal === side.house.seal) continue;
      if (typeof house === 'string') this.refuse(side.character, house);
      side.house = typeof house === 'string' ? null : house;
      changed = true;
    }
    if (changed) this.reopen(trade);
    return changed;
  }

  private lookOverOffers(): void {
    if (this.now < this.lookOverAt) return;
    this.lookOverAt = this.now + LOOK_OVER_MS;
    for (const { trade } of this.present.values()) if (trade?.open) this.lookOver(trade);
  }

  /** Whether the other side offers a house to someone who has one. Only that player is told. */
  private isHousedAlready(side: Side, other: Side): boolean {
    if (!other.house || !this.houseOf(side.character.account)) return false;
    this.refuse(side.character, 'oneHouse');
    return true;
  }

  /** A house gets another owner, who begins without friends. Agreements with renters go on, but nobody rents from themselves. */
  private handOver(id: number, { account, name }: Character): void {
    const house = this.map.houses.get(id)!;
    const own = new Set([...this.roster.values()].filter((one) => one.account === account).map((one) => one.id));
    const isOwn = ({ renter }: VendorRecord) => renter !== undefined && own.has(renter);
    const { vendors = [], spots = 0 } = house;
    this.setHouse({
      ...house, account, name: `House of ${name}`, friends: [], departed: [],
      // Those under notice are not among the spots any more.
      spots: Math.max(0, spots - vendors.filter((vendor) => isOwn(vendor) && vendor.ends === undefined).length),
      vendors: vendors.map((vendor) => {
        if (!isOwn(vendor)) return vendor;
        const { renter: _, rent: __, ends: ___, ...rest } = vendor;
        return rest;
      }),
    });
    this.shutOut();
  }

  /** Makes both sides look and accept again. */
  private reopen(trade: Trade): void {
    trade.version = ++this.lastTradeVersion;
    for (const side of trade.sides) side.accepted = false;
    this.tellTrade(trade);
  }

  private accept(character: Character, version: number): void {
    const { trade } = character;
    // Given for other offers than these. The player is about to see the present ones.
    if (!trade?.open || trade.version !== version) return;
    if (this.lookOver(trade)) return;
    const { mine, theirs } = sidesOf(trade, character);
    if (this.isHousedAlready(mine, theirs)) return;
    mine.accepted = true;
    if (theirs.accepted) this.exchange(trade);
    else this.tellTrade(trade);
  }

  /** Everything changes hands in this one moment, or nothing does. */
  private exchange(trade: Trade): void {
    const [one, other] = trade.sides;
    if (this.isHousedAlready(one, other) || this.isHousedAlready(other, one)) {
      this.reopen(trade);
      return;
    }
    const arrivals = [this.arrivals(one, other), this.arrivals(other, one)] as const;
    if (!arrivals[0] || !arrivals[1]) {
      this.refuse(one.character, arrivals[0] ? 'crowded' : 'full');
      this.refuse(other.character, arrivals[1] ? 'crowded' : 'full');
      this.reopen(trade);
      return;
    }
    this.endTrade(one.character, 'done');
    for (const [i, { character }] of trade.sides.entries()) {
      for (const { item, amount, stack } of arrivals[i]!) {
        if (stack) this.items.merge(item, amount, stack, this.time);
        else this.items.move(item, amount, this.spotIn({ in: 'pack', owner: character.id }), this.time);
      }
    }
    if (one.house) this.handOver(one.house.view.id, other.character);
    if (other.house) this.handOver(other.house.view.id, one.character);
    for (const { character } of trade.sides) {
      this.closeLost(character);
      this.sendLoad(character);
    }
  }

  /** Where each thing goes that one side gets, once what it gives has left its backpack. Null without room for all. */
  private arrivals(to: Side, from: Side): { item: Item; amount: number; stack?: Item }[] | null {
    const left = new Map(this.contentsOf({ in: 'pack', owner: to.character.id })
      .map((item) => [item, item.amount - (to.offers.get(item.id) ?? 0)] as const)
      .filter(([, amount]) => amount > 0));
    let room = MAX_ITEMS - left.size;
    const arrivals = [];
    for (const [id, amount] of from.offers) {
      const item = this.items.get(id)!;
      const stack = [...left.keys()].find((other) => stacksWith(other, item) && left.get(other)! + amount <= MAX_STACK);
      if (stack) left.set(stack, left.get(stack)! + amount);
      else if (room-- <= 0) return null;
      arrivals.push({ item, amount, stack });
    }
    return arrivals;
  }

  /** Ends the trade a character is in, if any, and so unlocks everything. */
  private endTrade(character: Character, reason: TradeEnd): void {
    const { trade } = character;
    if (!trade) return;
    for (const side of trade.sides) {
      side.character.trade = null;
      this.send(side.character, { type: 'tradeEnded', reason });
    }
  }

  private tellTrade(trade: Trade): void {
    for (const { character } of trade.sides) {
      const { mine, theirs } = sidesOf(trade, character);
      const { id, name } = theirs.character;
      this.send(character, {
        type: 'trade', id, name, version: trade.version,
        state: trade.open ? 'open' : mine === trade.sides[0] ? 'asking' : 'asked',
        yours: this.viewSide(mine), theirs: this.viewSide(theirs),
      });
    }
  }

  private viewSide({ offers, house, accepted }: Side): TradeSide {
    return {
      accepted, ...(house && { house: house.view }),
      offers: [...offers].map(([id, amount]): Offer => {
        const item = this.items.get(id)!;
        const { place: _, ...view } = viewItem(item);
        return { ...view, amount, ...(kindOf(item).bag && { inside: this.addUp(this.items.inBag(item.id)) }) };
      }),
    };
  }

  /** These and all that is in them. */
  private itemsWithin(items: Iterable<Item>): Item[] {
    return [...items].flatMap((item) => [item, ...this.itemsWithin(this.items.inBag(item.id))]);
  }

  private addUp(items: Iterable<Item>): NonNullable<Offer['inside']> {
    const counts = new Map<string, NonNullable<Offer['inside']>[number]>();
    for (const { kind, material, properties, amount } of this.itemsWithin(items)) {
      const key = `${kind} ${material} ${JSON.stringify(properties)}`;
      counts.set(key, { kind, material, properties, amount: (counts.get(key)?.amount ?? 0) + amount });
    }
    return [...counts.values()];
  }

  /** Whether an item is offered in a trade, is in a bag that is, or is a bag around something that is. */
  private isLocked(character: Character, item: Item): boolean {
    const offers = character.trade && sidesOf(character.trade, character).mine.offers;
    if (!offers?.size) return false;
    const around = ({ place }: Item) => (place.in === 'bag' ? this.items.around(this.items.get(place.bag)!) : []);
    return offers.has(item.id) || around(item).some(({ id }) => offers.has(id))
      || [...offers.keys()].some((id) => around(this.items.get(id)!).includes(item));
  }

  private moveItem(character: Character, { id, amount, to }: Command & { type: 'move' }): void {
    const item = this.items.get(id);
    const corpse = item && this.items.corpseAround(item);
    const reason = !item || amount > item.amount ? 'gone'
      : this.whyNotTouch(character, item) ?? this.tryMove(character, item, amount, to);
    if (reason) this.refuse(character, reason);
    else {
      this.sendLoad(character);
      this.rob(character, corpse);
    }
    // Whoever looked into a bag that moved away was near it, and so near whoever moved it.
    if (item && !reason && kindOf(item).bag) {
      for (const other of this.grid.near(character.tile)) this.closeLost(other);
    }
  }

  /** Takes out of a corpse whatever fits into the backpack. */
  private takeAll(character: Character, id: number): void {
    const corpse = this.items.get(id);
    const reason = !corpse?.corpse || !character.open.has(id) ? 'gone' : this.whyNotTouch(character, corpse);
    if (reason) {
      this.refuse(character, reason);
      return;
    }
    const refusals = [...this.items.inBag(id)].map((item) => this.tryMove(character, item, item.amount, { in: 'pack', at: null }));
    if (refusals.includes(null)) this.rob(character, corpse);
    const left = refusals.find((refusal) => refusal !== null);
    if (left) this.refuse(character, left);
    this.sendLoad(character);
    // Bags that were in it may have been open to others.
    for (const other of this.grid.near(character.tile)) this.closeLost(other);
  }

  /** Something was taken out of a corpse, if it was one, which may be a crime. */
  private rob(character: Character, corpse: Item | undefined): void {
    if (!corpse?.corpse!.innocent || corpse.corpse!.owner === character.id) return;
    const isSpoil = this.guilds.isFighter(character.id) && corpse.corpse!.foes?.includes(this.guilds.of(character.id)!.id);
    if (!isSpoil) this.commit(character);
  }

  /** Moves the item if the rules allow it, and otherwise returns why not. */
  private tryMove(character: Character, item: Item, amount: number, to: Destination): Refusal | null {
    if (kindOf(item).fixed) return 'fixed';
    if (item.fixed) return 'secured';
    if (this.isLaden(item)) return 'laden';
    if (this.isLocked(character, item)) return 'locked';
    const { place } = item;
    const fits = (other: Item) => other !== item && !other.fixed && stacksWith(other, item) && !this.isLocked(character, other)
      && other.amount + amount <= MAX_STACK;

    if (to.in === 'ground') {
      if (!this.map.isOpen(to) || !canReach(this.landOf(character), character.tile, to)) return 'far';
      if (place.in === 'ground' && place.x === to.x && place.y === to.y) return null;
      const pile = [...this.items.at(to)].find(fits);
      if (pile) this.items.merge(item, amount, pile, this.time);
      else this.items.move(item, amount, { ...to, z: character.tile.z }, this.time);
      return null;
    }
    if (to.in === 'worn') return this.wear(character, item);
    if (to.in === 'stack') {
      const stack = this.items.get(to.id);
      if (!stack || stack.place.in === 'ground') return 'gone';
      const reason = this.whyNotTouch(character, stack);
      if (reason) return reason;
      if (this.items.corpseAround(stack)) return 'fixed';
      if (this.isLocked(character, stack)) return 'locked';
      if (!fits(stack)) return 'full';
      this.items.merge(item, amount, stack, this.time);
      return null;
    }

    if (to.in === 'bank' && !character.open.has(BANK_BOX)) return 'far';
    let container: Container = { in: to.in === 'bank' ? 'bank' : 'pack', owner: character.id };
    if (to.in === 'bag') {
      const bag = this.items.get(to.id);
      if (!bag || !kindOf(bag).bag) return 'gone';
      const reason = this.whyNotTouch(character, bag);
      if (reason) return reason;
      if (this.items.corpseAround(bag)) return 'fixed';
      if (this.isLocked(character, bag)) return 'locked';
      const around = this.items.around(bag);
      if (around.includes(item)) return 'inside';
      if (around.some((outer) => kindOf(outer).holds && !outer.fixed)) return 'loose';
      if (around.length + this.items.nesting(item) > MAX_NESTING) return 'deep';
      container = { in: 'bag', bag: bag.id };
    }
    const contents = this.contentsOf(container);
    const stack = to.at === null && contents.find(fits);
    if (stack) {
      this.items.merge(item, amount, stack, this.time);
      return null;
    }
    if (this.isBanked(container) && (isPart(item, amount) || !this.isBanked(place))
      && this.items.count(this.items.inBank(character.id)) + (isPart(item, amount) ? 1 : this.items.count([item])) > BANK_ITEMS) return 'bankFull';
    const outer = container.in === 'bag' && this.items.around(this.items.get(container.bag)!).at(-1)!;
    const { holds } = outer ? kindOf(outer) : {};
    if (outer && holds && (isPart(item, amount) || this.items.around(item).at(-1) !== outer)
      && this.items.count(this.items.inBag(outer.id)) + (isPart(item, amount) ? 1 : this.items.count([item])) > holds) return 'crateFull';
    const house = outer && outer.fixed && outer.place.in === 'ground' && this.map.houseAt(outer.place);
    if (house) {
      // What is moved about among the fixed things of a house was counted already.
      const from = this.items.around(item).at(-1)!;
      const isNew = isPart(item, amount) || !from.fixed || from.place.in !== 'ground' || this.map.houseAt(from.place) !== house;
      if (isNew && this.items.count(this.fixedIn(house)) + (isPart(item, amount) ? 1 : this.items.count([item])) > FIXED_ITEMS[house.size]) return 'houseFull';
    }
    if (contents.length >= MAX_ITEMS && (isPart(item, amount) || !contents.includes(item))) return 'full';
    this.items.move(item, amount, to.at ? { ...container, ...to.at } : this.spotIn(container), this.time);
    return null;
  }

  private isBanked(place: Place | Container): boolean {
    return place.in === 'bank' || (place.in === 'bag' && this.items.outermost(this.items.get(place.bag)!).in === 'bank');
  }

  private wear(character: Character, item: Item): Refusal | null {
    const { slot, bothHands } = kindOf(item);
    if (!slot) return 'unwearable';
    if ((pieceOf(item.kind)?.strength ?? 0) > character.attributes.strength) return 'weak';
    let shield: Item | undefined;
    for (const other of this.items.ownedBy(character.id)) {
      if (other.place.in !== 'worn' || other === item) continue;
      const taken = other.place.slot;
      if (bothHands && taken === 'left') shield = other;
      else if (taken === slot || (slot === 'left' && kindOf(other).bothHands)) return 'worn';
    }
    // What needs both hands sends the shield back into the backpack, if there is room.
    const reason = shield && this.tryMove(character, shield, 1, { in: 'pack', at: null });
    if (reason) return reason;
    this.items.move(item, item.amount, { in: 'worn', owner: character.id, slot }, this.time);
    return null;
  }

  /** Why a player cannot take an item or put something into it; null when it can. */
  private whyNotTouch(character: Character, item: Item): Refusal | null {
    // An item the player cannot know about is not confirmed to exist.
    if (!this.sees(character, item.place)) return 'gone';
    if (!this.isAtHand(character, item)) return 'far';
    return this.mayUse(character, item) ? null : 'forbidden';
  }

  /** Whether an item is on the character, in its open bank box or within its reach, also when it is inside bags. */
  private isAtHand(character: Character, item: Item): boolean {
    const place = this.items.outermost(item);
    return this.carries(character, item)
      || (place.in === 'bank' && place.owner === character.id && character.open.has(BANK_BOX))
      || (place.in === 'ground' && canReach(this.landOf(character), character.tile, place));
  }

  private openBag(character: Character, id: number): void {
    if (id === BANK_BOX) {
      if (!this.atBank(character)) {
        this.refuse(character, 'far');
        return;
      }
      character.open.add(id);
      this.send(character, { type: 'opened', id, items: [...this.items.inBank(character.id)].map(viewItem) });
      return;
    }
    if (id < 0) {
      if (!this.vendor(-id)) this.refuse(character, 'gone');
      else if (!this.isAtVendor(character, -id)) this.refuse(character, 'far');
      else {
        this.watch(character, id);
        this.send(character, { type: 'opened', id, items: [...this.items.withVendor(-id)].filter(({ place }) => this.sees(character, place)).map(viewItem) });
        this.tellLedger(-id);
      }
      return;
    }
    const bag = this.items.get(id);
    const reason = bag && kindOf(bag).bag ? this.whyNotTouch(character, bag) : 'gone';
    if (reason) {
      this.refuse(character, reason);
      return;
    }
    const { corpse } = bag!;
    if (corpse && corpse.owner !== character.id && (corpse.until === null || corpse.until > this.time)) {
      if (corpse.until === null) this.refuse(character, 'owned');
      else this.refuse(character, 'claimed', Math.ceil((corpse.until - this.time) / 1_000));
      return;
    }
    this.watch(character, id);
    this.send(character, { type: 'opened', id, items: [...this.items.inBag(id)].map(viewItem) });
  }

  private watch(character: Character, id: number): void {
    character.open.add(id);
    const watchers = this.watching.get(id);
    if (watchers) watchers.add(character);
    else this.watching.set(id, new Set([character]));
  }

  private isAtVendor(character: Character, id: number): boolean {
    const found = this.vendor(id);
    return found !== null && canReach(this.landOf(character), character.tile, found.vendor, SHOP_REACH);
  }

  private closeForAll(id: number): void {
    for (const viewer of this.watching.get(id) ?? []) {
      this.lookAway(viewer, id);
      this.send(viewer, { type: 'closed', ids: [id] });
    }
  }

  /** Always answered, so that a player who opens and closes in quick succession ends up with the truth. */
  private closeBag(character: Character, id: number): void {
    this.lookAway(character, id);
    this.send(character, { type: 'closed', ids: [id] });
    if (id === BANK_BOX) this.closeLost(character); // the bags in it
  }

  /** Closes the bags that are gone, no longer at hand or no longer for this character. */
  private closeLost(character: Character): void {
    if (character.open.has(BANK_BOX) && !this.atBank(character)) {
      this.closeBag(character, BANK_BOX);
      return;
    }
    const lost = [...character.open].filter((id) => {
      if (id === BANK_BOX) return false;
      if (id < 0) return !this.isAtVendor(character, -id);
      const bag = this.items.get(id);
      return !bag || !this.isAtHand(character, bag) || !this.mayUse(character, bag);
    });
    if (lost.length === 0) return;
    for (const id of lost) this.lookAway(character, id);
    this.send(character, { type: 'closed', ids: lost });
  }

  private closeAll(character: Character): void {
    for (const id of character.open) this.lookAway(character, id);
  }

  private lookAway(character: Character, id: number): void {
    const visited = id < 0 && character.open.has(id) && this.vendor(-id);
    character.open.delete(id);
    const watchers = this.watching.get(id);
    watchers?.delete(character);
    if (watchers?.size === 0) this.watching.delete(id);
    // Only now its owner has surely seen them.
    if (visited && visited.vendor.sales.length > 0 && this.owns(character, visited.house, visited.vendor.renter)) this.setVendor(-id, { sales: [] }, false);
  }

  private isOverloaded(character: Character): boolean {
    return this.items.weightOn(character.id) > carryLimit(character.attributes.strength);
  }

  private sendLoad(character: Character): void {
    this.send(character, {
      type: 'load', weight: this.items.weightOn(character.id),
      limit: carryLimit(character.attributes.strength),
    });
  }

  private contentsOf(container: Container): Item[] {
    return container.in === 'bag' ? [...this.items.inBag(container.bag)]
      : container.in === 'bank' ? [...this.items.inBank(container.owner)]
      : [...this.items.ownedBy(container.owner)].filter(({ place }) => place.in === 'pack');
  }

  /** The first spot in a container where nothing lies yet, or the first of all when it is crowded. */
  private spotIn(container: Container): Place {
    const taken = this.contentsOf(container).map(({ place }) => place as Place & Point);
    for (let y = 0; y <= PACK_SIZE.height - ITEM_SIZE; y += ITEM_SIZE) {
      for (let x = 0; x <= PACK_SIZE.width - ITEM_SIZE; x += ITEM_SIZE) {
        if (taken.every((at) => Math.abs(at.x - x) >= ITEM_SIZE || Math.abs(at.y - y) >= ITEM_SIZE)) {
          return { ...container, x, y };
        }
      }
    }
    return { ...container, x: 0, y: 0 };
  }

  private sees(character: Character, place: Place): boolean {
    if (place.in === 'ground') return inView(character.tile, place);
    if (place.in === 'bag') return character.open.has(place.bag);
    if (place.in === 'vendor') {
      if (!character.open.has(-place.vendor)) return false;
      const { house, vendor } = this.vendor(place.vendor)!;
      return place.price !== null || this.owns(character, house, vendor.renter);
    }
    return place.owner === character.id && (place.in !== 'bank' || character.open.has(BANK_BOX));
  }

  private announce(item: Item, from: Place | null, to: Place | null): void {
    const before = this.viewers(from);
    const after = this.viewers(to);
    for (const viewer of after) this.send(viewer, { type: 'items', items: [viewItem(item)] });
    for (const viewer of before) {
      if (!after.has(viewer)) this.send(viewer, { type: 'gone', ids: [item.id] });
    }
    if (from?.in === 'bag') this.checkRemains(from.bag);
    if (from?.in !== to?.in) for (const place of [from, to]) if (place?.in === 'worn') this.redressed.add(place.owner);
    if (to) return;
    if (item.corpse?.of === 'person') this.tellRemainsTo(item.corpse.owner);
    this.closeForAll(item.id);
  }

  /** Its owner is told once a corpse is empty. */
  private checkRemains(bag: number): void {
    const { corpse } = this.items.get(bag) ?? {};
    if (corpse?.of === 'person' && this.items.inBag(bag).size === 0) this.tellRemainsTo(corpse.owner);
  }

  private tellRemainsTo(id: number): void {
    const owner = this.present.get(id);
    if (owner) this.tellRemains(owner);
  }

  private viewers(place: Place | null): Set<Character> {
    if (place?.in === 'ground') return this.grid.near(place);
    if (place?.in === 'bag') return this.watching.get(place.bag) ?? new Set();
    if (place?.in === 'vendor') return new Set([...this.watching.get(-place.vendor) ?? []].filter((viewer) => this.sees(viewer, place)));
    const owner = place && this.present.get(place.owner);
    return new Set(owner && this.sees(owner, place) ? [owner] : []);
  }

  /** Tells a player who just arrived about itself and every item it can see. */
  private introduce(character: Character): void {
    const items = [...this.items.ownedBy(character.id), ...this.itemsInView(character.tile)];
    const { template, skills, attributes, locks } = character;
    character.spots = new Set(); // so that the next tick tells it
    if (this.map.houses.size > 0) this.send(character, { type: 'houses', houses: [...this.map.houses.values()].map((house) => this.viewHouse(house, character)) });
    if (this.broken.size > 0) this.send(character, { type: 'broken', tiles: [...this.broken.values()].map(({ x, y }) => ({ x, y })) });
    this.send(character, { type: 'sheet', template: template!, skills: { ...skills }, attributes: { ...attributes }, locks: { ...locks } });
    this.sendLoad(character);
    this.tellHealth(character);
    if (character.hidden) this.tellHidden(character);
    this.send(character, { type: 'mana', mana: character.mana, maximum: mostMana(character) });
    if (this.poisoned.has(character)) this.send(character, { type: 'poisoned', id: character.id, poisoned: true });
    if (character.moveAt > this.now) this.tellReady(character);
    const crime = crimeOf(character, this.now);
    if (crime) this.send(character, { type: 'crime', id: character.id, crime });
    this.send(character, { type: 'orders', age: this.time - character.orders });
    if (character.murders > 0) this.send(character, { type: 'murders', count: character.murders });
    this.tellSuspects(character);
    if (this.items.remainsOf(character.id)) this.tellRemains(character);
    if (character.invitations.size > 0) this.tellGuild(character);
    if (items.length > 0) this.send(character, { type: 'items', items: items.map(viewItem) });
    this.tellDeparted(character);
  }

  private itemsInView({ x, y }: Point): Item[] {
    const items: Item[] = [];
    for (let dy = -VIEW_RANGE; dy <= VIEW_RANGE; dy++) {
      for (let dx = -VIEW_RANGE; dx <= VIEW_RANGE; dx++) items.push(...this.items.at({ x: x + dx, y: y + dy }));
    }
    return items;
  }

  /** After a step, tells the player about the items along the edges that came into and went out of view. */
  private shiftItems(character: Character, from: Point): void {
    const items = this.itemsOnlyIn(character.tile, from);
    if (items.length > 0) this.send(character, { type: 'items', items: items.map(viewItem) });
    const gone = this.itemsOnlyIn(from, character.tile);
    if (gone.length > 0) this.send(character, { type: 'gone', ids: gone.map(({ id }) => id) });
  }

  /** Items in view from one tile but not from its neighbour, without looking at the rest of the view. */
  private itemsOnlyIn(here: Point, neighbour: Point): Item[] {
    const dx = here.x - neighbour.x;
    const dy = here.y - neighbour.y;
    const items: Item[] = [];
    for (let i = -VIEW_RANGE; i <= VIEW_RANGE; i++) {
      if (dx !== 0) items.push(...this.items.at({ x: here.x + dx * VIEW_RANGE, y: here.y + i }));
      // The corner belongs to both edges and was covered above.
      if (dy !== 0 && !(dx !== 0 && i === dx * VIEW_RANGE)) {
        items.push(...this.items.at({ x: here.x + i, y: here.y + dy * VIEW_RANGE }));
      }
    }
    return items;
  }

  private refuse(character: Character, reason: Refusal, seconds?: number): void {
    this.send(character, { type: 'refused', reason, ...(seconds !== undefined && { seconds }) });
  }

  private correct(character: Character): void {
    // Things planned further along the way are no longer possible or no longer meant.
    if (character.queue.some(({ type }) => type !== 'step')) this.refuse(character, 'far');
    character.queue = [];
    this.rest(character);
    character.epoch++;
    this.send(character, {
      type: 'correct', epoch: character.epoch, direction: character.direction, ...character.tile,
    });
  }

  /** Announces who came into and went out of range, and returns those who knew the character before and still do. */
  private updateKnown(character: Character): Character[] {
    const near = this.grid.near(character.tile);
    near.delete(character);
    const stayed: Character[] = [];
    for (const other of character.known) if (!near.has(other)) this.forget(character, other);
    for (const other of character.seenBy) {
      if (near.has(other)) stayed.push(other);
      else this.forget(other, character);
    }
    for (const other of near) {
      this.notice(character, other);
      this.notice(other, character);
    }
    const monsters = this.monsters.grid.near(character.tile);
    for (const monster of character.monsters) if (!monsters.has(monster)) this.lose(character, monster);
    for (const monster of monsters) if (!character.monsters.has(monster)) this.meet(character, monster);
    return stayed;
  }

  /** Tells one character about another that is near, unless it knows of it or cannot see it. */
  private notice(character: Character, other: Character): void {
    if (other.hidden || character.known.has(other)) return;
    character.known.add(other);
    other.seenBy.add(character);
    if (this.guilds.areEnemies(character.id, other.id)) character.foes.add(other);
    this.show(character, other);
  }

  /** Tells one character all it may know of another. */
  private show(character: Character, other: Character): void {
    this.send(character, this.arrival(other));
    if (character.foes.has(other)) this.send(character, { type: 'enemy', id: other.id, enemy: true });
  }

  private forget(character: Character, other: Character): void {
    character.known.delete(other);
    character.foes.delete(other);
    other.seenBy.delete(character);
    if (character.target === other) this.setTarget(character, null);
    this.send(character, { type: 'leave', id: other.id });
  }

  /** Tries to vanish from the sight of everyone. */
  private hide(character: Character): void {
    const calmAt = character.foughtAt + CALM_MS;
    const wait = this.isDue(character.hideAt) ? this.isDue(calmAt) ? null : calmAt : character.hideAt;
    if (wait) return this.refuse(character, wait === calmAt ? 'fighting' : 'weary', Math.ceil((wait - this.now) / 1_000));
    const reason = character.trade || character.healing || character.healer ? 'engaged'
      : this.isStranger(character) ? 'strangeHouse'
      : [...character.monsters].some((monster) => monster.target === character && hasLine(this.sight, monster.tile, character.tile)) ? 'watched' : null;
    if (reason) return this.refuse(character, reason);
    character.hideAt = this.now + TRY_MS;
    this.rest(character);
    this.setTarget(character, null);
    if (!this.useSkill(character.id, 'hiding', HIDE_TASK)) {
      this.reveal(character);
      this.send(character, { type: 'hidden', steps: null, why: 'failed' });
      return;
    }
    character.hidden = { steps: this.mostSteps(character), at: this.now + STEP_BACK_MS };
    for (const other of character.seenBy) this.forget(other, character);
    for (const monster of character.monsters) {
      if (monster.target === character) monster.target = null;
      if (monster.fears === character) monster.fears = null;
    }
    this.tellHidden(character);
  }

  private mostSteps(character: Character): number {
    return stepsUnseen(character.skills.hiding, wearsMetal(this.wornBy(character)));
  }

  private tellHidden(character: Character): void {
    this.send(character, { type: 'hidden', steps: character.hidden!.steps, most: this.mostSteps(character) });
  }

  /** Whether someone is in a house that is not its own or that of a friend. Nobody listens in there unseen. */
  private isStranger(character: Character): boolean {
    const house = this.map.houseAt(character.tile);
    if (!house) return false;
    const { yours, friend } = this.standing(house, character);
    return !yours && !friend;
  }

  /** Lets everyone near see a character that was hidden. */
  private reveal(character: Character, why?: 'found'): void {
    if (!character.hidden) return;
    character.hidden = null;
    character.alertUntil = this.now + ALERT_MS;
    character.swingAt = Math.max(character.swingAt, character.alertUntil);
    this.send(character, { type: 'hidden', steps: null, ...(why && { why }) });
    const near = this.grid.near(character.tile);
    near.delete(character);
    for (const other of near) this.notice(other, character);
  }

  /** Counts a step of someone hidden, which may be one too many. */
  private sneak(character: Character, run: boolean): void {
    const { hidden } = character;
    if (!hidden) return;
    if (run || hidden.steps < 1 || this.mostSteps(character) === 0) return this.reveal(character);
    hidden.steps--;
    hidden.at = this.now + STEP_BACK_MS;
    this.tellHidden(character);
  }

  /** Gives someone who stands still hidden its steps back. */
  private lurk(character: Character): void {
    const { hidden } = character;
    if (!hidden) return;
    if (this.isStranger(character)) return this.reveal(character);
    if (!this.isDue(hidden.at) || hidden.steps >= this.mostSteps(character)) return;
    hidden.steps++;
    hidden.at = this.now + STEP_BACK_MS;
    this.tellHidden(character);
  }

  /** Looks for people who hide nearby. Only finding one teaches anything, or learning would tell that someone is there. */
  private search(character: Character): void {
    if (!this.isDue(character.searchAt)) return this.refuse(character, 'weary', Math.ceil((character.searchAt - this.now) / 1_000));
    character.searchAt = this.now + TRY_MS;
    const { tracking } = character.skills;
    const found = [...this.grid.near(character.tile)].filter((other) => other !== character && other.hidden
      && this.isInRange(character, other, searchRange(tracking)) && this.random() < findChance(tracking, other.skills.hiding));
    // Friends could train at home for ever.
    const teaches = found.some(({ tile }) => !this.map.houseAt(tile));
    for (const other of found) this.reveal(other, 'found');
    this.send(character, { type: 'searched', found: found.length });
    if (teaches) this.tellLearned(character, learn(character, 'tracking', this.random));
  }

  /** Whether one can find tracks of another: of a person only where both could fight, and never of the hidden or through the ground. */
  private isTraceable(character: Character, who: Fighter): boolean {
    return who.health > 0 && distance(character.tile, who.tile) <= trackRange(character.skills.tracking)
      && (isMonster(who) || (!who.hidden && this.mayHarm(character, who)))
      && this.land.isUnderground(who.tile) === this.land.isUnderground(character.tile);
  }

  private track(character: Character): void {
    if (!this.isDue(character.trackAt)) return this.refuse(character, 'weary', Math.ceil((character.trackAt - this.now) / 1_000));
    character.trackAt = this.now + TRY_MS;
    const away = (who: Fighter) => distance(character.tile, who.tile);
    const kinds = new Set<string>();
    const near = [...this.present.values(), ...this.monsters.present.values()].filter((who) => this.isTraceable(character, who))
      .sort((one, other) => away(one) - away(other))
      .filter((who) => !isMonster(who) || (!kinds.has(nameOf(who)) && kinds.add(nameOf(who)))).slice(0, MOST_TRACKS);
    character.tracks = new Set(near);
    this.send(character, {
      type: 'tracks', near: near.map((who) => ({ id: who.id, name: nameOf(who), ...(isMonster(who) && { monster: who.kind }), away: roughly(away(who)) })),
    });
    if (near.length > 0) this.tellLearned(character, learn(character, 'tracking', this.random));
  }

  private follow(character: Character, id: number | null): void {
    character.trail = null;
    if (id === null) return;
    const who = [...character.tracks].find((one) => one.id === id);
    if (!who) return this.refuse(character, 'gone');
    character.trail = { who, until: this.now + TRAIL_MS, told: '' };
  }

  /** Points the way to the one that is followed, after every change, until it is in view or lost. */
  private followTrail(character: Character): void {
    const { trail } = character;
    if (!trail) return;
    const { who, until } = trail;
    const over = character.health === 0 || this.fighterOf(who.id) !== who || !this.isTraceable(character, who) ? 'lost'
      : this.knows(character, who) ? 'inSight' : this.isDue(until) ? 'lost' : null;
    if (over) {
      character.trail = null;
      this.send(character, { type: 'trail', name: nameOf(who), over });
      return;
    }
    const direction = directionToward(tileToScreen({ x: who.tile.x - character.tile.x, y: who.tile.y - character.tile.y }))!;
    const away = roughly(distance(character.tile, who.tile));
    if (trail.told === `${direction} ${away}`) return;
    trail.told = `${direction} ${away}`;
    this.send(character, { type: 'trail', name: nameOf(who), direction, away });
  }

  /** The same after a monster appeared or took a step. */
  private updateWitnesses(monster: Monster): Character[] {
    const near = this.grid.near(monster.tile);
    const stayed: Character[] = [];
    for (const character of monster.known) {
      if (near.has(character)) stayed.push(character);
      else this.lose(character, monster);
    }
    for (const character of near) if (!monster.known.has(character)) this.meet(character, monster);
    return stayed;
  }

  private meet(character: Character, monster: Monster): void {
    character.monsters.add(monster);
    monster.known.add(character);
    this.send(character, this.arrival(monster));
  }

  private lose(character: Character, monster: Monster, died = false): void {
    character.monsters.delete(monster);
    monster.known.delete(character);
    if (character.target === monster) this.setTarget(character, null);
    this.send(character, { type: 'leave', id: monster.id, ...(died && { died }) });
  }

  /** What everyone in view of a newcomer is told, and a newcomer about everyone in view. */
  private arrival(who: Fighter): ServerMessage & { type: 'enter' } {
    if (isMonster(who)) {
      const { id, kind, direction, tile } = who;
      return { type: 'enter', id, name: nameOf(who), direction, working: false, monster: kind, ...(who.golden && { golden: true }), ...(this.poisoned.has(who) && { poisoned: true }), ...tile };
    }
    const crime = crimeOf(who, this.now);
    return {
      type: 'enter', ...describe(who), worn: this.wornOn(who), working: who.work !== null, ...(who.work?.tool && { tool: who.work.tool }), ...(who.work && spotOf(who.work.job)), ...(who.casting && { casting: who.casting.spell }), ...(who.health === 0 && { ghost: true }), ...(this.poisoned.has(who) && { poisoned: true }), ...(who.title && { title: who.title }), ...(who.sign && { sign: who.sign }), ...(crime && { crime }),
    };
  }

  /** Where to step off a rock, or null when there is none or no way. */
  private besideRock(tile: Position): Position | null {
    if (this.map.workplaceAt(tile) !== 'rock') return null;
    const direction = ([0, 1, 2, 3, 4, 5, 6, 7] as const).find((way) => canStep(this.map, tile, way) && !this.map.stairsAt(neighbour(tile, way)));
    return direction === undefined ? null : { ...neighbour(tile, direction), z: tile.z };
  }

  private spawnTile(): Position {
    const { x, y, width, height } = this.map.spawn;
    for (;;) {
      const tile = {
        x: x + Math.floor(this.random() * width), y: y + Math.floor(this.random() * height), z: 0,
      };
      if (this.map.isOpen(tile)) return tile;
    }
  }

  private send(character: Character, message: ServerMessage): void {
    this.outbox.push({ to: character.id, message });
  }
}

const placeOf = ({ x, y }: Point) => `${x} ${y}`;

function sidesOf({ sides: [one, other] }: Trade, character: Character): { mine: Side; theirs: Side } {
  return one.character === character ? { mine: one, theirs: other } : { mine: other, theirs: one };
}

function isForVendor(command: Command): command is VendorCommand {
  return ['hire', 'let', 'rent', 'notice', 'collectRent', 'dress', 'dismiss', 'stock', 'unstock', 'leaveGold', 'collectGold', 'purchase'].includes(command.type);
}

function isRented({ vendors = [] }: HouseRecord): boolean {
  return vendors.some(({ renter }) => renter);
}

function sumOf(stacks: Item[]): number {
  return stacks.reduce((sum, { amount }) => sum + amount, 0);
}

function isPart(item: Item, amount: number): boolean {
  return amount < item.amount;
}

function inView(from: Point, to: Point): boolean {
  return Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y)) <= VIEW_RANGE;
}

function hasRoomFor(stack: Item, thing: Pick<ItemView, 'kind' | 'material'>, amount: number): boolean {
  return stacksWith(stack, thing) && stack.amount + amount <= MAX_STACK;
}

function viewItem({ expires: _, wild: ___, corpse, chart, ...rest }: Item): ItemView {
  // Where treasure lies, and even in which region, is only for those who look at the map.
  const view: ItemView = { ...rest, ...(chart && { chart: { size: chart.size, ...(!chart.cross && { of: chart.of }) } }) };
  if (!corpse) return view;
  const { until: __, ...who } = corpse;
  return { ...view, corpse: who };
}

/** What everyone near may know of a thing that someone wears or uses. */
function seenOf({ kind, material }: Item): Worn[number] {
  return { kind, ...(material && { material }) };
}

const nameOf = (who: Fighter) => (isMonster(who) ? kindOfMonster(who.kind, who.golden).name : who.name);

/** A number of tiles to the next 5, as nobody can tell more from tracks. */
const roughly = (tiles: number) => Math.ceil(tiles / 5) * 5;

function isMonster(fighter: Fighter): fighter is Monster {
  return 'kind' in fighter;
}

function isCriminal({ criminalUntil }: Character, now: number): boolean {
  return criminalUntil > now;
}

/** What everyone sees of someone's crimes. Without any, it is innocent. */
function crimeOf(character: Character, now: number): Crime | null {
  return character.murders >= MURDERS ? 'murderer' : isCriminal(character, now) ? 'criminal' : null;
}

function hasMuted(listener: Character, speaker: Character): boolean {
  return speaker.account !== null && listener.muted.has(speaker.account);
}

/** The part of a character that is not saved, for one that does nothing. */
function atRest() {
  return {
    epoch: 0, queue: [], busyUntil: 0, speechUntil: 0, lingerUntil: null,
    open: new Set<number>(), work: null, spots: new Set<Spot>(), known: new Set<Character>(), seenBy: new Set<Character>(), trade: null, askAfter: 0, drinkAt: 0, prey: null, warnedAt: -Infinity,
    monsters: new Set<Monster>(), regainAt: 0, target: null, swingAt: 0, swungAt: -Infinity, readied: null, moveAt: 0, foughtAt: -Infinity, toldNoArrows: false, toldBetter: new Set<string>(),
    stunnedUntil: -Infinity, agreed: false, altar: null, criminalUntil: -Infinity, assaults: new Map<Character, Assault>(), suspects: [],
    sign: null, foes: new Set<Character>(), wounds: new Map<number, number>(), aidUntil: -Infinity, invitations: new Map<number, { by: number; until: number }>(),
    hidden: null, hideAt: 0, searchAt: 0, trackAt: 0, alertUntil: 0, tracks: new Set<Fighter>(), trail: null,
    healing: null, healer: null, casting: null, manaAt: 0, added: { health: 0, mana: 0 }, title: null, muted: new Set<number>(),
  };
}

/** With what the things it wears add. */
function mostHealth({ attributes, added }: Character): number {
  return maxHealth(attributes) + added.health;
}

function mostMana({ attributes, added }: Character): number {
  return maxMana(attributes) + added.mana;
}

function looksOf({ looks, tint }: Character): Looks {
  return looks ?? looksFrom(tint);
}

function describe(character: Character): CharacterView {
  const { id, name, direction, tile } = character;
  return { id, name, looks: looksOf(character), direction, ...tile };
}

function record(character: Character): CharacterRecord {
  const { looks, tint, template, skills, attributes, locks, health, mana, account, murders, fades, orders } = character;
  return { ...describe(character), looks, tint, account, template, health, mana, murders, fades: Math.ceil(fades), orders, skills: { ...skills }, attributes: { ...attributes }, locks: { ...locks } };
}
