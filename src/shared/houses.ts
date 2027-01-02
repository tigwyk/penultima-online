import type { Need } from './crafting.ts';
import type { Access, ItemKind, ItemView } from './items.ts';
import type { Looks } from './looks.ts';
import { MONSTERS } from './monsters.ts';
import type { Direction, Point } from './tiles.ts';
import { contains, tilesIn, type Ground, type Rect } from './world-map.ts';
import { EDGE, canStep, distance, neighbour, type Terrain } from './world.ts';

/** Tiles along each side. Even, because the roof needs that. */
export const HOUSE_SIZES = { small: 6, medium: 8 } as const;
export type HouseSize = keyof typeof HOUSE_SIZES;
/** The size of house that each deed is for. */
export const DEEDS = { smalldeed: 'small', mediumdeed: 'medium' } as const satisfies Partial<Record<ItemKind, HouseSize>>;
/** What a house is built of. Half of it comes back when its owner takes the house down. */
export const HOUSE_NEEDS: Record<HouseSize, Need[]> = {
  small: [{ kind: 'log', amount: 50 }, { kind: 'ingot', amount: 20 }],
  medium: [{ kind: 'log', amount: 80 }, { kind: 'ingot', amount: 40 }],
};
export const MAX_HOUSE_NAME = 30;
export const MAX_FRIENDS = 10;
/** How many items can be fixed in a house, counting a stack as one and what is inside bags. */
export const FIXED_ITEMS: Record<HouseSize, number> = { small: 100, medium: 200 };

/** Gold that a house costs each week. */
export const UPKEEP: Record<HouseSize, number> = { small: 200, medium: 400 };
export const DAY_MS = 24 * 60 * 60_000;
export const WEEK_MS = 7 * DAY_MS;
/** How far ahead upkeep can be paid. */
export const MOST_WEEKS = 8;
/** How long after its paid time has ended a house collapses. */
export const NEGLECT_MS = 14 * DAY_MS;

/** How many vendors may stand in a house. */
export const VENDORS: Record<HouseSize, number> = { small: 2, medium: 4 };
/** How many things a vendor holds, counting a stack as one and without its gold. */
export const VENDOR_ITEMS = 40;
/** Gold that a vendor costs each day, whether it sells anything or not. */
export const FEE = 10;
/** How long after its paid time has ended a vendor leaves. */
export const VENDOR_STAYS_MS = 7 * DAY_MS;
export const MAX_PRICE = 1_000_000;
/** The most gold a day that a spot for a vendor may cost. */
export const MAX_RENT = 10_000;
/** How long a renter may stay after the owner of the house has given notice. */
export const NOTICE_MS = 7 * DAY_MS;

/** How far from its builder a house may go up, in tiles. */
export const BUILD_REACH = 12;
/** How many tiles stay free between a house and the town, and between a house and where something attacks. */
const FROM_TOWN = 8;
const FROM_DANGER = 5;
/** How much of where harmless animals live or herbs grow may be covered by houses, or building would end the hunt and the harvest. */
const MOST_BUILT_OVER = 1 / 4;
/** Nobody may be this close to where a house goes up, or walls would appear in front of a player whose page does not know them yet. */
export const BUILDING_ROOM = 2;
/** How far from its doorstep a house can be managed. */
const SIGN_REACH = 3;

/** The pictures of a building, without the edge they stand on. */
interface Style {
  plain: string;
  window: string;
  corner: string;
  doorway: string;
  /** Straight and corner pieces are its `1` and `6`. */
  roof: string;
}
const TOWN = { plain: 'Wall D9', window: 'Wall D16', corner: 'Wall D10', doorway: 'Wall D6' };
export const TOWN_STYLES = { C: { ...TOWN, roof: 'Roof C' }, D: { ...TOWN, roof: 'Roof D' } } satisfies Record<string, Style>;
export const HOUSE_DESIGNS = {
  log: { plain: 'Wall C1', window: 'Wall C4', corner: 'Wall C2', doorway: 'Wall C6', roof: 'Roof F' },
  stone: { plain: 'Wall F9', window: 'Wall F16', corner: 'Wall F10', doorway: 'Wall F6', roof: 'Roof D' },
} satisfies Record<string, Style>;
export type HouseDesign = keyof typeof HOUSE_DESIGNS;
/** Pictures of the door of an open house and of a private one. */
export const DOORS = { open: 'Door A2', closed: 'Door A1' } as const;

/** The lower left or lower right side of the screen, where a door can be seen. */
export type DoorSide = 'S' | 'E';

/** A house as it could stand somewhere. Its place is that of its first tile. */
export interface Site extends Point {
  size: HouseSize;
  design: HouseDesign;
  door: DoorSide;
}

/** A house that a player built. */
export interface House extends Site {
  id: number;
  /** Chosen by its owner. */
  name: string;
  /** The character that built it. */
  builder: string;
  /** Whether everyone may enter, or only its owner and friends. */
  open: boolean;
}

/** Someone in a house who sells things for its owner. */
export interface Vendor extends Point {
  id: number;
  name: string;
  looks: Looks;
  direction: Direction;
  /** Whether it does not sell, because its fee is not paid. */
  idle: boolean;
}

/** A vendor as one player is told of it. */
export interface VendorView extends Vendor {
  /** Whether it is the player's, in a house of its own or rented. */
  yours: boolean;
  /** Of a rented one, only for its renter and the owner of the house. After a notice, `ends` is how long it may stay, in milliseconds from when this was sent. */
  rental?: { renter: string; rent: number; ends: number | null };
}

/** What a vendor sold since its owner last looked, added up for each kind of thing. */
export interface Sale extends Pick<ItemView, 'kind' | 'material' | 'amount'> {
  gold: number;
}

/** The same as one player is told of it. */
export interface HouseView extends House {
  yours: boolean;
  /** How much longer its upkeep is paid, in milliseconds from when this was sent. Below 0 it is owed for that long. */
  left: number;
  /** Whether the player's character is a friend. */
  friend: boolean;
  /** Missing when there are none. */
  vendors?: VendorView[];
  /** How many spots for vendors are free to rent, and for how much a day. Missing when none is offered. */
  offer?: { free: number; rent: number };
  /** What only its owner is told: how many spots it offers in all, taken or not, for how much a day, and the rent that waits. */
  letting?: { spots: number; rent: number; earned: number };
  /** The names of all friends. Only its owner is told. */
  friends?: string[];
}

/** One picture of a building. */
export interface Piece extends Point {
  /** A layer of the map, or a roof above those. */
  layer: string;
  picture: string;
  /** How far above the ground it is drawn, in pixels of the original art. */
  lift: number;
  /** Edges with a wall, as EDGE bits. */
  walls: number;
}

/** How high the first ring of a roof sits, and each further one above it. Found by trying. */
const WALL_HEIGHT = 106;
const ROOF_RISE = 66;
export const roofLift = (ring: number) => WALL_HEIGHT + ring * ROOF_RISE;

/** All pictures of a building with a hipped roof. Width and height must be even. The door is at a column or row of the map. */
export function piecesOf(area: Rect, style: Style, door: { side: DoorSide; at: number; picture?: string }): Piece[] {
  return tilesIn(area).flatMap(({ x, y }) => {
    const north = y - area.y;
    const west = x - area.x;
    const south = area.height - 1 - north;
    const east = area.width - 1 - west;
    const pieces: Piece[] = [];
    const put = (layer: string, picture: string, walls = 0, lift = 0) => { pieces.push({ x, y, layer, picture, walls, lift }); };
    const straight = (layer: string, edge: keyof typeof EDGE, place: number) => {
      if (door.side !== edge || (edge === 'S' ? x : y) !== door.at) {
        put(layer, `${place % 2 ? style.window : style.plain}_${edge}`, EDGE[edge]);
        return;
      }
      if (door.picture) put(layer, `${door.picture}_${edge}`);
      put(layer, `${style.doorway}_${edge}`);
    };

    put('ground', 'Ground F1_N');
    if (north === 0 && west === 0) put('walls-back', `${style.corner}_W`, EDGE.N | EDGE.W);
    else if (north === 0) straight('walls-back', 'N', west);
    else if (west === 0) straight('walls-back', 'W', north);

    if (south === 0 && east === 0) put('walls-front', `${style.corner}_E`, EDGE.S | EDGE.E);
    else if (south === 0) straight('walls-front', 'S', west);
    else if (east === 0) straight('walls-front', 'E', north);

    // Each ring of roof tiles sits one layer above the ring outside it.
    const ring = Math.min(north, south, west, east);
    const n = north === ring;
    const s = south === ring;
    const w = west === ring;
    const e = east === ring;
    const piece = n && e ? '6_N' : s && e ? '6_E' : s && w ? '6_S' : n && w ? '6_W'
      : n ? '1_N' : e ? '1_E' : s ? '1_S' : '1_W';
    put(`roof-${ring + 1}`, `${style.roof}${piece}`, 0, roofLift(ring));
    return pieces;
  });
}

export function areaOf({ x, y, size }: Pick<Site, 'x' | 'y' | 'size'>): Rect {
  return { x, y, width: HOUSE_SIZES[size], height: HOUSE_SIZES[size] };
}

/** The tile right in front of the door. */
export function doorstepOf({ x, y, size, door }: Site): Point {
  const side = HOUSE_SIZES[size];
  const middle = side / 2 - 1;
  return door === 'S' ? { x: x + middle, y: y + side } : { x: x + side, y: y + middle };
}

/** Where the sign stands, next to the doorstep. Nobody is stopped by it. */
export function signOf(site: Site): Point {
  const { x, y } = doorstepOf(site);
  return site.door === 'S' ? { x: x + 1, y } : { x, y: y + 1 };
}

/** In steps to its doorstep, or 0 inside. */
export function distanceToHouse(house: Site, tile: Point): number {
  return contains(areaOf(house), tile) ? 0 : distance(doorstepOf(house), tile);
}

/** Whether someone is in a house or at its door, where its owner can change it. */
export function isAtHouse(house: Site, tile: Point): boolean {
  return distanceToHouse(house, tile) <= SIGN_REACH;
}

function grown({ x, y, width, height }: Rect, by: number): Rect {
  return { x: x - by, y: y - by, width: width + 2 * by, height: height + 2 * by };
}

/** The number of tiles that two areas share. */
function shared(a: Rect, b: Rect): number {
  const along = (from: number, size: number, other: number, otherSize: number) => Math.max(0, Math.min(from + size, other + otherSize) - Math.max(from, other));
  return along(a.x, a.width, b.x, b.width) * along(a.y, a.height, b.y, b.height);
}

/** Why a house cannot stand somewhere. */
export type Obstacle = 'distant' | 'grass' | 'narrow' | 'town' | 'danger' | 'pasture' | 'herbs' | 'people' | 'things';

/**
 * The rules for where a house may stand, null when it may. The page asks to colour the outline, and the server decides. The free ring
 * around every house also keeps all tiles in reach: whoever walked across its site before can walk around it.
 */
export function whyNotBuild(land: Land, site: Site, builder: Point, people: Iterable<Point>, hasThings: (tile: Point) => boolean): Obstacle | null {
  const area = areaOf(site);
  const { map } = land;
  if (!contains(grown(area, BUILD_REACH), builder)) return 'distant';
  if (!land.hasRoom(site) || !tilesIn(area).every((tile) => map.isGrass(tile))) return 'grass';
  if (!land.isClear(ringOf(site))) return 'narrow';
  const spots = [map.shopkeeper, map.healer, map.banker, map.forester, map.hermit].flatMap((at) => (at ? [{ ...at, width: 1, height: 1 }] : []));
  if ([...map.buildings, map.spawn, ...spots].some((other) => shared(grown(area, FROM_TOWN), other) > 0)) return 'town';
  const isCrowded = (place: Rect) => shared(area, place) > 0
    && [site, ...land.houses.values()].reduce((sum, house) => sum + shared(areaOf(house), place), 0) > place.width * place.height * MOST_BUILT_OVER;
  if (map.altar && shared(grown(area, FROM_DANGER), map.altar) > 0) return 'danger';
  for (const { monster, hunting, ...home } of map.spawnAreas) {
    const attacks = MONSTERS[monster].nature === 'hunts';
    if ([...(attacks ? [home] : []), ...(hunting ? [hunting.ground] : [])].some((other) => shared(grown(area, FROM_DANGER), other) > 0)) return 'danger';
    if (!attacks && isCrowded(home)) return 'pasture';
  }
  if (map.herbAreas.some(isCrowded)) return 'herbs';
  for (const tile of people) if (contains(yardOf(site), tile)) return 'people';
  return tilesIn(area).some(hasThings) ? 'things' : null;
}

/** A house with the one tile around it that always stays free. */
export function ringOf(site: Site): Rect {
  return grown(areaOf(site), 1);
}

/** Within this area nobody may stand when a house goes up. */
export function yardOf(site: Site): Rect {
  return grown(areaOf(site), BUILDING_ROOM);
}

/** All tiles of a house share one of these, so that comparing them tells whether two tiles are in the same house. */
export interface Home<House_ extends House = House> {
  name: 'house';
  house: House_;
}

interface Plot<House_ extends House> {
  home: Home<House_>;
  pieces: Piece[];
  walls: number;
}

/** The map with the houses that stand on it now. The server and the page each keep one, and both walk by it. */
export class Land<Map_ extends Ground = Ground, House_ extends House = House> implements Ground {
  readonly map: Map_;
  readonly houses = new Map<number, House_>();
  private readonly plots = new Map<number, Plot<House_>>();
  /** The rocks that are mined out now, which can be walked over. */
  private readonly rubble = new Set<number>();

  constructor(map: Map_) {
    this.map = map;
  }

  get size() { return this.map.size; }
  get spawn() { return this.map.spawn; }
  get shopkeeper() { return this.map.shopkeeper; }
  get healer() { return this.map.healer; }
  get banker() { return this.map.banker; }
  get forester() { return this.map.forester; }
  get water() { return this.map.water; }
  get hermit() { return this.map.hermit; }
  get guards() { return this.map.guards; }
  get town() { return this.map.town; }
  get border() { return this.map.border; }
  get altar() { return this.map.altar; }
  get spawnAreas() { return this.map.spawnAreas; }
  get herbAreas() { return this.map.herbAreas; }
  get buildings() { return this.map.buildings; }
  get regions() { return this.map.regions; }

  isOpen(tile: Point): boolean {
    return this.map.isOpen(tile) || this.rubble.has(keyOf(tile));
  }

  /** Something broke or is whole again. Only a rock gives way; whatever else breaks still blocks. */
  setBroken(tile: Point, broken: boolean): void {
    if (!broken) this.rubble.delete(keyOf(tile));
    else if (this.map.workplaceAt(tile) === 'rock') this.rubble.add(keyOf(tile));
  }

  isGrass(tile: Point): boolean {
    return this.map.isGrass(tile);
  }

  wallsAt(tile: Point): number {
    return this.map.wallsAt(tile) | (this.plots.get(keyOf(tile))?.walls ?? 0);
  }

  workplaceAt(tile: Point) {
    return this.map.workplaceAt(tile);
  }

  breakableAt(tile: Point) {
    return this.map.breakableAt(tile);
  }

  lockAt(tile: Point) {
    return this.map.lockAt(tile);
  }

  stairsAt(tile: Point) {
    return this.map.stairsAt(tile);
  }

  buildingAt(tile: Point): { name: string } | null {
    return this.plots.get(keyOf(tile))?.home ?? this.map.buildingAt(tile);
  }

  houseAt(tile: Point): House_ | null {
    return this.plots.get(keyOf(tile))?.home.house ?? null;
  }

  /** The pictures of the house on a tile, which are drawn instead of the map. */
  piecesAt(tile: Point): readonly Piece[] | null {
    return this.plots.get(keyOf(tile))?.pieces ?? null;
  }

  /** Whether nothing of the map and no other building is where a house would stand. */
  hasRoom(site: Site): boolean {
    return this.isClear(areaOf(site));
  }

  /** Rubble is in the way too, since the rock will return. */
  isClear(area: Rect): boolean {
    return tilesIn(area).every((tile) => this.map.isOpen(tile) && this.wallsAt(tile) === 0 && !this.buildingAt(tile));
  }

  /** Also changes a house that stands there already. */
  put(house: House_): void {
    const area = areaOf(house);
    const { x, y } = doorstepOf(house);
    const door = { side: house.door, at: house.door === 'S' ? x : y, picture: DOORS[house.open ? 'open' : 'closed'] };
    const home: Home<House_> = { name: 'house', house };
    this.houses.set(house.id, house);
    for (const tile of tilesIn(area)) this.plots.set(keyOf(tile), { home, pieces: [], walls: 0 });
    for (const piece of piecesOf(area, HOUSE_DESIGNS[house.design], door)) {
      const plot = this.plots.get(keyOf(piece))!;
      plot.pieces.push(piece);
      plot.walls |= piece.walls;
    }
  }

  /** Returns the house that stood there. */
  remove(id: number): House_ | null {
    const house = this.houses.get(id);
    if (!house) return null;
    this.houses.delete(id);
    for (const tile of tilesIn(areaOf(house))) this.plots.delete(keyOf(tile));
    return house;
  }
}

/**
 * The land for someone who may enter only some houses: the doors of the others are closed, but whoever is inside can leave.
 * With `isFurnished` it is the land to walk on; without, that to reach across.
 */
export function landFor<House_ extends House>(land: Land<Ground, House_>, mayEnter: (house: House_) => boolean, isFurnished?: (tile: Point) => boolean): Terrain {
  return {
    isOpen: (tile) => {
      const house = land.houseAt(tile);
      return land.isOpen(tile) && (!house || (mayEnter(house) && !isFurnished?.(tile)));
    },
    wallsAt: (tile) => land.wallsAt(tile),
  };
}

/** Whether furniture can stand on one more tile of a house: from its door there must stay a way to every tile that is left. */
export function leavesWay(land: Terrain, house: House, isFurnished: (tile: Point) => boolean, more: Point): boolean {
  const area = areaOf(house);
  const step = doorstepOf(house);
  const entry = house.door === 'S' ? { x: step.x, y: step.y - 1 } : { x: step.x - 1, y: step.y };
  const free = new Set(tilesIn(area).filter((tile) => keyOf(tile) !== keyOf(more) && !isFurnished(tile)).map(keyOf));
  const room: Terrain = { isOpen: (tile) => free.has(keyOf(tile)) && land.isOpen(tile), wallsAt: (tile) => land.wallsAt(tile) };
  if (!room.isOpen(entry)) return false;
  const reached = new Set([keyOf(entry)]);
  const queue = [entry];
  for (const tile of queue) {
    for (const direction of [0, 1, 2, 3, 4, 5, 6, 7] as const) {
      const next = neighbour(tile, direction);
      if (reached.has(keyOf(next)) || !canStep(room, tile, direction)) continue;
      reached.add(keyOf(next));
      queue.push(next);
    }
  }
  return reached.size === free.size;
}

/** Whether someone may enter a house: also when its corpse lies there with something in it, at `remains`. */
export function isOpenTo(house: House & Pick<HouseView, 'yours' | 'friend'>, remains: Point | null = null): boolean {
  return house.open || house.yours || house.friend || (remains !== null && contains(areaOf(house), remains));
}

/** How close a house is to its collapse, by how much longer its upkeep is paid. */
export function conditionOf(left: number): 'good' | 'worn' | 'rundown' | 'falling' {
  const days = Math.floor(-left / DAY_MS);
  return days < 1 ? 'good' : days < 5 ? 'worn' : days < 10 ? 'rundown' : 'falling';
}

/** For how many weeks someone can pay now. */
export function weeksToPay(left: number): number {
  return Math.max(0, Math.floor((MOST_WEEKS * WEEK_MS - left) / WEEK_MS));
}

/** What a vendor needs to sell again, or to go on when the present day is over. */
export function feeOwed(left: number, rent = 0): number {
  return (FEE + rent) * (Math.floor(Math.max(0, -left) / DAY_MS) + 1);
}

/** What so many of a thing cost at a vendor. */
export function costOf({ price, each }: { price: number; each: boolean }, amount: number): number {
  return each ? price * amount : price;
}

/** Whether someone may put things into a bag that is fixed in a house, and take them out. */
export function mayUse(access: Access, { yours, friend }: Pick<HouseView, 'yours' | 'friend'>): boolean {
  return access === 'everyone' || yours || (access === 'friends' && friend);
}

function keyOf({ x, y }: Point): number {
  return y * 65_536 + x;
}
