/** The houses of a load test: as many as there is room for, full of things, with vendors in many of them. */
import { GROUND_MS, type ItemRecord } from '../server/items.ts';
import type { CharacterRecord, HouseRecord } from '../server/simulation.ts';
import { character } from '../server/test-people.ts';
import { repairCost } from '../shared/crafting.ts';
import { DAY_MS, HOUSE_SIZES, Land, WEEK_MS, areaOf, doorstepOf, whyNotBuild, yardOf, type Site } from '../shared/houses.ts';
import { ITEM_KINDS, type ItemKind } from '../shared/items.ts';
import { looksFrom } from '../shared/looks.ts';
import type { Point } from '../shared/tiles.ts';
import { contains, tilesIn, type WorldMap } from '../shared/world-map.ts';
import { distancesTo } from '../shared/world.ts';
import type { Kept, Work } from './life.ts';

const HOUSES = 120;
/** In each of these live an owner, who has a vendor, and a friend, who rents a spot for another. */
const KEPT = 30;
/** Houses that are put up and taken down all the time. Their sites come last. */
const BUILT = 4;
const MENDERS = 4;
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
}

export function planVillage(map: WorldMap, start: Point, bots: number): Village {
  const distances = distancesTo(map, map.size, start);
  const away = ({ x, y }: Point) => distances[y * map.size + x]!;
  const land = new Land(map);
  const corners = tilesIn({ x: 0, y: 0, width: map.size, height: map.size }).filter((tile) => map.isOpen(tile) && away(tile) >= 0).sort((a, b) => away(a) - away(b));
  const sites: Site[] = [];
  const put = (tile: Point, size: Site['size']) => {
    const site: Site = { ...tile, size, design: sites.length % 3 ? 'log' : 'stone', door: 'S' };
    if (whyNotBuild(land, site, site, [], () => false)) return false;
    sites.push(site);
    land.put({ ...site, id: sites.length, name: '', builder: '', open: true });
    return true;
  };
  corners.toReversed().some((tile) => put(tile, 'medium')); // far from everyone, so that only those who wait for it are there
  for (const tile of corners) if (sites.length < 20) put(tile, 'medium');
  for (const tile of corners) if (sites.length < HOUSES) put(tile, 'small');
  if (sites.length < HOUSES) throw new Error(`Only ${sites.length} houses have room`);
  return { sites, firstBot: bots - 2 * KEPT - BUILT - MENDERS };
}

/** The map for finding ways, with the walls of all houses except the one that collapses. */
export function mapWith(map: WorldMap, { sites }: Village): WorldMap {
  const land = new Land(map);
  for (const [i, site] of sites.entries()) if (i > 0) land.put({ ...site, id: i + 1, name: '', builder: '', open: true });
  return Object.create(map, { wallsAt: { value: (tile: Point) => land.wallsAt(tile) }, buildingAt: { value: (tile: Point) => land.buildingAt(tile) } }) as WorldMap;
}

const builtBy = ({ sites, firstBot }: Village) => sites.slice(-BUILT).map((site, i) => ({ site, bot: firstBot + 2 * KEPT + i }));

/** Where a bot of the village begins, or null for the others. */
export function homeIn(village: Village, bot: number, smithy: Point): Point | null {
  const n = bot - village.firstBot;
  if (n < 0) return null;
  if (n < 2 * KEPT) { const { x, y } = village.sites[1 + (n >> 1)]!; return { x: x + 2 + n % 2, y: y + 2 }; }
  const built = builtBy(village).find((one) => one.bot === bot);
  if (!built) return smithy;
  const { x, y } = doorstepOf(built.site);
  return { x, y: y + 2 };
}

export function workIn(village: Village, bot: number, kept: Kept): Partial<Work> {
  const n = bot - village.firstBot;
  if (n < 0) return {};
  const built = builtBy(village).find((one) => one.bot === bot);
  return n < 2 * KEPT ? { keeper: kept, slower: 10 } : built ? { site: built.site, slower: 10 } : { mender: true };
}

/** Whether nobody and nothing should be there in the beginning. */
export const isTaken = ({ sites }: Village, tile: Point) => sites.some((site) => contains(yardOf(site), tile));

/** Everything in the houses and on those who live there. Items are numbered from `firstItem`. */
export function fillVillage(village: Village, nameOf: (bot: number) => string, smithy: Point, firstItem: number): { characters: CharacterRecord[]; houses: HouseRecord[]; items: ItemRecord[] } {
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
  }
  const bots = Array.from({ length: 2 * KEPT + BUILT + MENDERS }, (_, i) => village.firstBot + i);
  for (const bot of bots.slice(-MENDERS)) {
    add('cloth', SWORDS, { owner: bot + 1 });
    add('ingot', SWORDS * repairCost('sword').amount, { owner: bot + 1 });
    for (let n = 0; n < SWORDS / 2; n++) add('sword', 1, { owner: bot + 1, durability: 10 });
  }
  const characters = bots.map((bot) => {
    const one = character(bot + 1, nameOf(bot));
    return { ...one, account: bot + 1, ...homeIn(village, bot, smithy)!, skills: { ...one.skills, blacksmithing: 700 } };
  });
  if (vendors !== VENDORS) throw new Error(`${vendors} vendors instead of ${VENDORS}`);
  return { characters, houses, items };
}
