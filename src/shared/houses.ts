import type { Point } from './tiles.ts';
import { tilesIn, type Ground, type Rect } from './world-map.ts';
import { EDGE } from './world.ts';

/** Tiles along each side. Even, because the roof needs that. */
export const HOUSE_SIZES = { small: 6, medium: 8 } as const;

/** The pictures of a building, without the edge they stand on. */
interface Style {
  plain: string;
  window: string;
  corner: string;
  doorway: string;
  door?: string;
  /** Straight and corner pieces are its `1` and `6`. */
  roof: string;
}
const TOWN = { plain: 'Wall D9', window: 'Wall D16', corner: 'Wall D10', doorway: 'Wall D6' };
export const TOWN_STYLES = { C: { ...TOWN, roof: 'Roof C' }, D: { ...TOWN, roof: 'Roof D' } } satisfies Record<string, Style>;
export const HOUSE_DESIGNS = {
  log: { plain: 'Wall C1', window: 'Wall C4', corner: 'Wall C2', doorway: 'Wall C6', door: 'Door A2', roof: 'Roof F' },
  stone: { plain: 'Wall F9', window: 'Wall F16', corner: 'Wall F10', doorway: 'Wall F6', door: 'Door A2', roof: 'Roof D' },
} satisfies Record<string, Style>;

/** The lower left or lower right side of the screen, where a door can be seen. */
export type DoorSide = 'S' | 'E';

/** A house that players own. Its place is that of its first tile. */
export interface House extends Point {
  id: number;
  size: keyof typeof HOUSE_SIZES;
  design: keyof typeof HOUSE_DESIGNS;
  door: DoorSide;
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
export function piecesOf(area: Rect, style: Style, door: { side: DoorSide; at: number }): Piece[] {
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
      if (style.door) put(layer, `${style.door}_${edge}`);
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

export function areaOf({ x, y, size }: Omit<House, 'id'>): Rect {
  return { x, y, width: HOUSE_SIZES[size], height: HOUSE_SIZES[size] };
}

/** All tiles of a house share one of these, so that comparing them tells whether two tiles are in the same house. */
export interface Home {
  name: 'house';
  house: House;
}

interface Plot {
  home: Home;
  pieces: Piece[];
  walls: number;
}

/** The map with the houses that stand on it now. The server and the page each keep one, and both walk by it. */
export class Land<Map_ extends Ground = Ground> implements Ground {
  readonly map: Map_;
  readonly houses = new Map<number, House>();
  private readonly plots = new Map<number, Plot>();

  constructor(map: Map_) {
    this.map = map;
  }

  get spawn() { return this.map.spawn; }
  get shopkeeper() { return this.map.shopkeeper; }
  get healer() { return this.map.healer; }
  get banker() { return this.map.banker; }
  get forester() { return this.map.forester; }
  get spawnAreas() { return this.map.spawnAreas; }

  isOpen(tile: Point): boolean {
    return this.map.isOpen(tile);
  }

  wallsAt(tile: Point): number {
    return this.map.wallsAt(tile) | (this.plots.get(keyOf(tile))?.walls ?? 0);
  }

  workplaceAt(tile: Point) {
    return this.map.workplaceAt(tile);
  }

  buildingAt(tile: Point): { name: string } | null {
    return this.plots.get(keyOf(tile))?.home ?? this.map.buildingAt(tile);
  }

  /** The pictures of the house on a tile, which are drawn instead of the map. */
  piecesAt(tile: Point): readonly Piece[] | null {
    return this.plots.get(keyOf(tile))?.pieces ?? null;
  }

  /** Whether nothing of the map and no other building is where a house would stand. */
  hasRoom(house: Omit<House, 'id'>): boolean {
    return tilesIn(areaOf(house)).every((tile) => this.isOpen(tile) && this.wallsAt(tile) === 0 && !this.buildingAt(tile));
  }

  put(house: House): void {
    const area = areaOf(house);
    const middle = area.width / 2 - 1;
    const home: Home = { name: 'house', house };
    this.houses.set(house.id, house);
    for (const tile of tilesIn(area)) this.plots.set(keyOf(tile), { home, pieces: [], walls: 0 });
    for (const piece of piecesOf(area, HOUSE_DESIGNS[house.design], { side: house.door, at: middle + (house.door === 'S' ? area.x : area.y) })) {
      const plot = this.plots.get(keyOf(piece))!;
      plot.pieces.push(piece);
      plot.walls |= piece.walls;
    }
  }

  /** Returns the house that stood there. */
  remove(id: number): House | null {
    const house = this.houses.get(id);
    if (!house) return null;
    this.houses.delete(id);
    for (const tile of tilesIn(areaOf(house))) this.plots.delete(keyOf(tile));
    return house;
  }
}

function keyOf({ x, y }: Point): number {
  return y * 65_536 + x;
}
