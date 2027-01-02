/** The houses of a load test: as many as there is room for, full of things, with vendors in many of them. */
import { GROUND_MS, type ItemRecord } from '../server/items.ts';
import type { CharacterRecord, HouseRecord } from '../server/simulation.ts';
import { character } from '../server/test-people.ts';
import { TreasureLand } from '../server/treasure-land.ts';
import { TREASURE_MAP_SIZE } from '../shared/charts.ts';
import { middleOf } from '../shared/altar.ts';
import { repairCost } from '../shared/crafting.ts';
import { GUILD_COST } from '../shared/guilds.ts';
import { DAY_MS, HOUSE_SIZES, Land, WEEK_MS, areaOf, doorstepOf, whyNotBuild, yardOf, type Site } from '../shared/houses.ts';
import { isLawless } from '../shared/lawless.ts';
import { ITEM_KINDS, kindOf, type ItemKind, type Slot } from '../shared/items.ts';
import { looksFrom } from '../shared/looks.ts';
import type { Point } from '../shared/tiles.ts';
import { contains, tilesIn, type WorldMap } from '../shared/world-map.ts';
import { maxHealth } from '../shared/skills.ts';
import { distance, distancesTo } from '../shared/world.ts';
import type { GuildRecord, WarRecord } from '../server/guilds.ts';
import type { Kept, Work } from './life.ts';

const HOUSES = 120;
/** In each of these live an owner, who has a vendor, and a friend, who rents a spot for another. */
const KEPT = 30;
/** Houses that are put up and taken down all the time. Their sites come last. */
const BUILT = 4;
const MENDERS = 4;
/** Camps of two who hunt treasure. */
const CAMPS = 4;
/** In the Lawless Lands. */
const ROBBERS = 8;
/** Enough that some find others who hide, in every run. */
const MINERS = 6;
/** At the altar. */
const SLAYERS = 8;
/** At the drake. */
const DRAKE_HUNTERS = 4;
const VENDORS = 100;
const GOODS = 40;
const SWORDS = 200;
/** What each keeper begins with, and what each vendor has to pay its fee and rent from. */
const PURSE = 5_000;
const TILL = 1_000;
const RENT = 7;

export interface Village {
  /** The first collapses. The last are those that builders put up. */
  sites: Site[];
  /** The bots before this one live as they always did. */
  firstBot: number;
  camps: Camp[];
  south: South;
}

/** Where robbers live, where others dig starmetal, and where others fight at the altar or the drake. */
export interface South {
  shore: Point;
  altar: Point;
  lair: Point;
  mine: Point;
}

/** Both far from monsters and from the border, and from each other. */
export function planSouth(map: WorldMap): South {
  const steps = distancesTo(map, map.size, map.hermit!);
  const away = ({ x, y }: Point) => steps[y * map.size + x]!;
  const altar = middleOf(map.altar!);
  const calm = tilesIn({ x: 0, y: 0, width: map.size, height: map.size }).filter((tile) => map.isOpen(tile) && isLawless(map, tile) && away(tile) >= 0 && distance(tile, map.border!) > 20 && distance(tile, altar) > 40
    && !map.spawnAreas.some(({ x, y, width, height }) => contains({ x: x - 16, y: y - 16, width: width + 32, height: height + 32 }, tile))).sort((a, b) => away(a) - away(b));
  const lair = calm[0]!;
  const mine = calm.find((tile) => distance(tile, lair) >= 30 && tilesIn({ x: tile.x - 3, y: tile.y - 3, width: 7, height: 7 }).filter((rock) => map.workplaceAt(rock) === 'rock').length > 2)!;
  const drakes = map.spawnAreas.find(({ monster }) => monster === 'drake')!;
  const shore = tilesIn(drakes).filter((tile) => away(tile) >= 0).sort((a, b) => distance(a, middleOf(drakes)) - distance(b, middleOf(drakes)))[0]!;
  return { lair, mine, shore, altar: { x: altar.x, y: altar.y + 2 } };
}

/** Whether robbers would bother whoever is there. */
export const isNearLair = ({ lair }: South, tile: Point) => distance(lair, tile) < 20;

export const robber = (i: number): Partial<Work> => ({ robber: true, ...(i % 4 === 3 ? { role: 'archer', favourite: 'bow' } : { role: 'warrior', favourite: 'sword' }) });
export const robberSkills = { swordsmanship: 700, archery: 700, tactics: 500, healing: 500 };

export const slayer: Partial<Work> = { slayer: true, role: 'warrior', favourite: 'sword' };
/** What those have who fight at the altar. */
export function equipSlayer(add: (kind: ItemKind, amount: number, change: Partial<ItemRecord>) => unknown, owner: number): void {
  for (const kind of SUIT) add(kind, 1, { owner, slot: kindOf({ kind }).slot as Slot, ...(kind === 'sword' && { material: 'silver', maker: 'Smith' }) });
  add('bandage', 300, { owner });
}

/** What a robber begins with. */
export function equipRobber(add: (kind: ItemKind, amount: number, change: Partial<ItemRecord>) => unknown, i: number, owner: number): void {
  for (const [kind, amount] of [[i % 4 === 3 ? 'bow' : 'sword', 1], ['arrow', 100], ['bandage', 100], ['ringtunic', 1]] as const) add(kind, amount, { owner });
}

/** Where two hunt treasure, and the places close by where some of it lies. */
export interface Camp {
  home: Point;
  crosses: Point[];
}

/** Far from each other, from monsters and from what is taken. */
export function planCamps(map: WorldMap, count: number, isFree: (tile: Point) => boolean): Camp[] {
  const { spots } = TreasureLand.of(map);
  const camps: Camp[] = [];
  for (const home of spots) {
    if (camps.length === count) break;
    if (!isFree(home) || camps.some((other) => distance(other.home, home) < 22)) continue;
    if (map.spawnAreas.some(({ x, y, width, height }) => contains({ x: x - 14, y: y - 14, width: width + 28, height: height + 28 }, home))) continue;
    const crosses = spots.filter((spot) => distance(spot, home) <= 5 && isFree(spot));
    if (crosses.length > 60) camps.push({ home, crosses: crosses.filter((_, i) => i % 6 === 0) });
  }
  if (camps.length < count) throw new Error(`Only ${camps.length} camps have room`);
  return camps;
}

/** What makes those at a camp good at it, whether they dig or open. */
export const seekerSkills = { cartography: 1_000, lockpicking: 1_000, swordsmanship: 1_000, tactics: 1_000, parrying: 1_000, healing: 1_000 };
const SEEKER = { strength: 100, dexterity: 80, intelligence: 10 };
export const seekerBody = { attributes: SEEKER, health: maxHealth(SEEKER) };
export const SHEETS = 200;

const SUIT = ['sword', 'heater', 'chaintunic', 'plateleggings', 'platesleeves', 'platehelm', 'plategloves', 'plategorget'] as const;

/** What the two at a camp carry: `maps` that lead to places close by, and half as many that nobody has read. */
export function equipCamp(add: (kind: ItemKind, amount: number, change: Partial<ItemRecord>) => unknown, { crosses }: Camp, digger: number, opener: number, maps: number): void {
  for (const kind of SUIT) {
    add(kind, 1, { owner: digger, slot: kindOf({ kind }).slot as Slot });
  }
  for (const [kind, amount] of [['pickaxe', 1], ['bandage', 200]] as const) add(kind, amount, { owner: digger });
  for (let i = 0; i < maps; i++) {
    const cross = crosses[i % crosses.length]!;
    const corner = { x: Math.max(0, cross.x - TREASURE_MAP_SIZE / 2), y: Math.max(0, cross.y - TREASURE_MAP_SIZE / 2) };
    // Not the hard kind first at every camp: its guardians mostly kill both, who then need long to come back.
    add((i + (digger >> 1)) % 4 ? 'fadedmap' : 'ancientmap', 1, { owner: digger, chart: { ...corner, size: TREASURE_MAP_SIZE, of: 'the wilds', cross } });
  }
  for (let i = 0; i < maps / 2; i++) add('fadedmap', 1, { owner: digger });
  for (const [kind, amount] of [['lockpick', 200], ['paper', SHEETS], ['pen', 1], ['pen', 1], ['pen', 1], ['bandage', 50]] as const) add(kind, amount, { owner: opener });
}

export function planVillage(map: WorldMap, start: Point, bots: number): Village {
  const distances = distancesTo(map, map.size, start);
  const away = ({ x, y }: Point) => distances[y * map.size + x]!;
  const land = new Land(map);
  const corners = tilesIn({ x: 0, y: 0, width: map.size, height: map.size }).filter((tile) => map.isOpen(tile) && away(tile) >= 0).sort((a, b) => away(a) - away(b));
  const south = planSouth(map);
  const sites: Site[] = [];
  const put = (tile: Point, size: Site['size']) => {
    const site: Site = { ...tile, size, design: sites.length % 3 ? 'log' : 'stone', door: 'S' };
    if (isNearLair(south, tile) || whyNotBuild(land, site, site, [], () => false)) return false;
    sites.push(site);
    land.put({ ...site, id: sites.length, name: '', builder: '', open: true });
    return true;
  };
  corners.toReversed().some((tile) => put(tile, 'medium')); // far from everyone, so that only those who wait for it are there
  for (const tile of corners) if (sites.length < 20) put(tile, 'medium');
  for (const tile of corners) if (sites.length < HOUSES) put(tile, 'small');
  if (sites.length < HOUSES) throw new Error(`Only ${sites.length} houses have room`);
  const camps = planCamps(map, CAMPS, (tile) => !isNearLair(south, tile) && !sites.some((site) => contains(yardOf(site), tile)));
  return { sites, camps, south, firstBot: bots - DRAKE_HUNTERS - SLAYERS - ROBBERS - MINERS - 2 * CAMPS - 2 * KEPT - BUILT - MENDERS };
}

/** The map for finding ways, with the walls of all houses except the one that collapses. */
export function mapWith(map: WorldMap, { sites }: Village): WorldMap {
  const land = new Land(map);
  for (const [i, site] of sites.entries()) if (i > 0) land.put({ ...site, id: i + 1, name: '', builder: '', open: true });
  return Object.create(map, { wallsAt: { value: (tile: Point) => land.wallsAt(tile) }, buildingAt: { value: (tile: Point) => land.buildingAt(tile) } }) as WorldMap;
}

export const builtBy = ({ sites, firstBot }: Village) => sites.slice(-BUILT).map((site, i) => ({ site, bot: firstBot + 2 * KEPT + i }));

/** The camp of one of the last bots, two of which share each. */
const campOf = ({ camps, firstBot }: Village, bot: number) => camps[(bot - firstBot - 2 * KEPT - BUILT - MENDERS) >> 1];

/** The number of one of the last bots in the Lawless Lands: robbers first, then miners, then those at the altar, then those at the drake. Negative for the others. */
const southerner = ({ firstBot }: Village, bot: number) => bot - firstBot - 2 * KEPT - BUILT - MENDERS - 2 * CAMPS;

/** Where a bot of the village begins, or null for the others. */
export function homeIn(village: Village, bot: number, smithy: Point): Point | null {
  const n = bot - village.firstBot;
  if (n < 0) return null;
  if (n < 2 * KEPT) { const { x, y } = village.sites[1 + (n >> 1)]!; return { x: x + 2 + n % 2, y: y + 2 }; }
  const camp = campOf(village, bot);
  if (camp) return camp.home;
  const far = southerner(village, bot);
  if (far >= 0) return far < ROBBERS ? village.south.lair : far < ROBBERS + MINERS ? village.south.mine : far < ROBBERS + MINERS + SLAYERS ? village.south.altar : village.south.shore;
  const built = builtBy(village).find((one) => one.bot === bot);
  if (!built) return smithy;
  const { x, y } = doorstepOf(built.site);
  return { x, y: y + 2 };
}

/** The two guilds, at war from the beginning, that share the robbers. Others who fight are too far apart to meet often. */
export function feud(first: number, count: number): { guilds: GuildRecord[]; wars: WarRecord[] } {
  const side = (id: number, sign: string): GuildRecord => ({
    id, name: `Side ${sign}`, sign, won: 0, lost: 0,
    members: Array.from({ length: count / 2 }, (_, n) => ({ id: first + 2 * n + id, rank: n ? 'member' : 'leader', since: 0, seen: 0, fights: true })),
  });
  return { guilds: [side(1, 'ONE'), side(2, 'TWO')], wars: [{ id: 1, by: 1, against: 2, asked: 0, since: 0, by_count: 0, against_count: 0, fallen: {}, peace: null }] };
}

export function workIn(village: Village, bot: number, kept: Kept): Partial<Work> {
  const n = bot - village.firstBot;
  if (n < 0) return {};
  if (campOf(village, bot)) return n % 2 ? { seeker: 'opens' } : { seeker: 'digs', role: 'warrior', favourite: 'sword' };
  const far = southerner(village, bot);
  if (far >= 0) return far < ROBBERS ? { ...robber(far), guild: { silent: true } } : far < ROBBERS + MINERS ? { miner: true } : slayer;
  const built = builtBy(village).find((one) => one.bot === bot);
  return n < 2 * KEPT ? { keeper: kept, slower: 10 } : built ? { site: built.site, slower: 10 } : { mender: true };
}

/** Whether nobody and nothing should be there in the beginning. */
export const isTaken = ({ sites }: Village, tile: Point) => sites.some((site) => contains(yardOf(site), tile));

/** Everything in the houses and on those who live there. Items are numbered from `firstItem`. */
export function fillVillage(village: Village, nameOf: (bot: number) => string, smithy: Point, firstItem: number): { characters: CharacterRecord[]; houses: HouseRecord[]; items: ItemRecord[]; guilds: GuildRecord[]; wars: WarRecord[] } {
  const items: ItemRecord[] = [];
  const add = (kind: ItemKind, amount: number, change: Partial<ItemRecord>) => {
    const durability = (ITEM_KINDS[kind] as { durability?: number }).durability ?? null;
    items.push({
      id: firstItem + items.length, kind, amount, owner: null, bag: null, slot: null, x: 0, y: 0, z: 0, expires: null,
      maker: null, durability, maximum: durability, material: null, corpse: null, ...change,
    });
    return firstItem + items.length - 1;
  };
  let vendors = 0;
  const vendorAt = (x: number, y: number, change: object = {}) => {
    const id = ++vendors;
    add('gold', TILL, { vendor: id });
    return { id, name: 'Vendor', looks: looksFrom(id), direction: 0 as const, x, y, idle: false, paid: id * 5_000, sales: [], ...change };
  };
  const wares = ['dagger', 'mace', 'leathercap', 'sword', 'buckler'] as const;
  const standing = village.sites.slice(0, -BUILT);
  const houses = standing.map((site, i): HouseRecord => {
    const { x, y, size } = site;
    const isKept = i > 0 && i <= KEPT;
    const owner = village.firstBot + 2 * (i - 1) + 1;
    const house: HouseRecord = {
      ...site, id: i + 1, name: `House ${i + 1}`, builder: isKept ? nameOf(owner - 1) : 'Nobody', account: isKept ? owner : null, open: true,
      paid: isKept ? -WEEK_MS : WEEK_MS, vendors: [],
    };
    // As much as may be fixed: crates along the wall behind, each with 40 things, and the rest on the floor. Whoever lives there needs some room to fix more.
    const crates = size === 'small' ? 2 : 4;
    for (let n = 0; n < crates; n++) {
      const bag = add('crate', 1, { x: x + n, y, fixed: i % 2 ? 'friends' : 'everyone' });
      for (let held = 0; held < 40; held++) add(wares[held % wares.length]!, 1, { bag });
    }
    const width = HOUSE_SIZES[size];
    for (let n = 0; n < (size === 'small' ? 18 : 36) - (isKept ? 14 : 0); n++) add(wares[n % wares.length]!, 1, { x: x + n % width, y: y + 1, fixed: 'owner' });
    if (isKept) {
      house.friends = [owner + 1];
      house.spots = 1;
      house.rent = RENT;
      house.vendors!.push(vendorAt(x + 3, y + 3), vendorAt(x + 2, y + 2, { renter: owner + 1, rent: RENT, ends: DAY_MS }));
      add('bag', 1, { x: x + 2, y: y + 3, expires: GROUND_MS });
      add('crate', 1, { x: x + 1, y: y + 3, fixed: 'friends' });
      add('chair', 1, { x: x + 1, y: y + 2, expires: GROUND_MS });
      for (const person of [owner, owner + 1]) {
        add('gold', PURSE, { owner: person });
        for (let n = 0; n < 6; n++) add('platehelm', 1, { owner: person });
      }
    } else if (vendors < VENDORS - 2 * Math.max(0, KEPT - i)) {
      const vendor = vendorAt(x + 3, y + 3);
      house.vendors!.push(vendor);
      for (let n = 0; n < GOODS; n++) add(wares[n % wares.length]!, 1, { vendor: vendor.id, price: 5 + n });
    }
    return house;
  });
  // What is not fixed falls too, and lies there for whoever waits.
  const ruin = areaOf(standing[0]!);
  for (let n = 0; n < 100; n++) add('dagger', 1, { x: ruin.x + 1 + n % (ruin.width - 2), y: ruin.y + 2 + Math.floor(n / 6) % (ruin.height - 3), expires: GROUND_MS });
  for (const { site, bot } of builtBy(village)) {
    for (let n = 0; n < 100; n++) add(site.size === 'small' ? 'smalldeed' : 'mediumdeed', 1, { owner: bot + 1 });
    add('log', 10_000, { owner: bot + 1 });
    add('ingot', 5_000, { owner: bot + 1 });
    add('gold', 20 * GUILD_COST, { owner: bot + 1 });
  }
  const bots = Array.from({ length: 2 * KEPT + BUILT + MENDERS }, (_, i) => village.firstBot + i);
  const seekers = village.camps.map((camp, i) => {
    const digger = village.firstBot + bots.length + 2 * i;
    equipCamp(add, camp, digger + 1, digger + 2, 40);
    return [digger, digger + 1];
  }).flat();
  for (const bot of bots.slice(-MENDERS)) {
    add('cloth', SWORDS, { owner: bot + 1 });
    add('ingot', SWORDS * repairCost('sword').amount, { owner: bot + 1 });
    for (let n = 0; n < SWORDS / 2; n++) add('sword', 1, { owner: bot + 1, durability: 10 });
  }
  const southerners = Array.from({ length: ROBBERS + MINERS + SLAYERS + DRAKE_HUNTERS }, (_, i) => village.firstBot + bots.length + seekers.length + i);
  for (const [i, bot] of southerners.entries()) {
    if (i < ROBBERS) equipRobber(add, i, bot + 1);
    else if (i >= ROBBERS + MINERS) equipSlayer(add, bot + 1);
    else for (let n = 0; n < 3; n++) add('pickaxe', 1, { owner: bot + 1 });
  }
  const isStrong = (bot: number) => seekers.includes(bot) || southerner(village, bot) >= ROBBERS + MINERS;
  const skillsOf = (bot: number) => (isStrong(bot) ? seekerSkills : southerner(village, bot) >= ROBBERS ? { mining: 1_000, hiding: 700, tracking: 700 } : southerners.includes(bot) ? robberSkills : { blacksmithing: 700 });
  const characters = [...bots, ...seekers, ...southerners].map((bot) => {
    const one = character(bot + 1, nameOf(bot));
    return { ...one, account: bot + 1, ...homeIn(village, bot, smithy)!, ...(isStrong(bot) && seekerBody), skills: { ...one.skills, ...skillsOf(bot) } };
  });
  if (vendors !== VENDORS) throw new Error(`${vendors} vendors instead of ${VENDORS}`);
  return { characters, houses, items, ...feud(southerners[0]!, ROBBERS) };
}
