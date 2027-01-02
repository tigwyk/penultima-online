import { WORKPLACES, type Workplace } from './gathering.ts';
import { isMonsterKind, type MonsterKind } from './monsters.ts';
import { isHerb, type HerbArea } from './spells.ts';
import type { Point } from './tiles.ts';
import { isChestLock, type ChestLock } from './locks.ts';
import { EDGE, canStep, neighbour, type Terrain } from './world.ts';

/** The parts of Tiled's JSON formats that the game uses. */
export interface TiledMap {
  width: number;
  height: number;
  tilesets: { firstgid: number; source: string }[];
  layers: (TiledTileLayer | TiledObjectLayer)[];
}
interface TiledTileLayer {
  type: 'tilelayer';
  name: string;
  data: number[];
  offsety?: number;
}
interface TiledObjectLayer {
  type: 'objectgroup';
  name: string;
  objects: {
    id: number; name: string; type: string; x: number; y: number; width: number; height: number;
    properties?: { name: string; value: unknown }[];
  }[];
}
export interface TiledTileset {
  tileheight: number;
  tiles: {
    id: number;
    image: string;
    /** Tiled's "class": what the tile is, such as `tree` or `water`. */
    type?: string;
    properties?: { name: string; value: unknown }[];
  }[];
}

/** What a blow can break, by what it is, and the chests of a dungeon, which it opens. */
export const BREAKABLES = ['barrel', 'crate', 'pot', 'hay', 'chest'] as const;
export type Breakable = (typeof BREAKABLES)[number];

export interface Tile {
  /** Path of the picture, relative to the site's root. */
  image: string;
  kind: string;
  blocks: boolean;
  /** Edges with a wall, as EDGE bits. */
  walls: number;
  breaks?: Breakable;
}

export interface Rect extends Point {
  width: number;
  height: number;
}

export interface Area extends Rect {
  name: string;
  /** `building`, `spawn`, `shopkeeper`, `healer`, `banker`, `forester`, `hermit`, `guard`, `monsters`, `herbs`, `hunting-ground`, `region`, `lock`, on a chest, `stairs`, which lead to those of the same name, `altar`, `border`, where the Lawless Lands begin, or `town`, where nothing breaks. */
  kind: string;
  /** How many live or grow there. Only for `monsters` and `herbs`, whose name is what does. */
  limit?: number;
  /** Only for `monsters` that are not always there: how likely they are. */
  chance?: number;
}

/** A spawn area: where monsters of one kind live, never more than its limit. */
export interface SpawnArea extends Rect {
  monster: MonsterKind;
  limit: number;
  /** How likely one is there, for those that come and go. Without it, they always are. */
  chance?: number;
  /** For wolves that live off a herd: whose it is, and where they roam while it is small. */
  hunting?: { ground: Rect; deer: SpawnArea };
}

/** The part of the map that the simulation needs. */
export interface Ground extends Terrain {
  /** Tiles along each side. */
  readonly size: number;
  /** Where new characters appear. */
  readonly spawn: Rect;
  /** Where the shopkeeper stands, if there is one. */
  readonly shopkeeper: Point | null;
  readonly healer: Point | null;
  readonly banker: Point | null;
  readonly forester: Point | null;
  /** Brings back ghosts in the Lawless Lands. */
  readonly hermit: Point | null;
  readonly guards: readonly Point[];
  /** Where guards let no murderer be. */
  readonly town: Rect | null;
  /** The first tiles of the Lawless Lands, across the only way there. */
  readonly border: Rect | null;
  /** The clearing of the altar where a champion can be woken. */
  readonly altar: Rect | null;
  readonly spawnAreas: readonly SpawnArea[];
  readonly herbAreas: readonly HerbArea[];
  /** Those of the map itself. */
  readonly buildings: readonly Rect[];
  /** Where several overlap, the last one counts. */
  readonly regions: readonly (Rect & { name: string })[];
  isGrass(tile: Point): boolean;
  /** Every tile of water. */
  readonly water: readonly Point[];
  buildingAt(tile: Point): { name: string } | null;
  /** What can be worked on at a tile. */
  workplaceAt(tile: Point): Workplace | null;
  /** What a blow would break at a tile. */
  breakableAt(tile: Point): Breakable | null;
  /** The lock on the chest at a tile. */
  lockAt(tile: Point): ChestLock | null;
  stairsAt(tile: Point): Point | null;
}

export interface Layer {
  name: string;
  /** Tile numbers by `y * size + x`; 0 is empty. */
  tiles: Uint16Array;
  /** How far above the ground the layer is drawn, in pixels of the original art. */
  lift: number;
}

/** Height of a map tile in the editor, where the art is shown at its original size. */
const EDITOR_TILE_HEIGHT = 64;
/** How far inside a region one has to be to have entered it. */
const REGION_BORDER = 3;
/** From the ground up. Roofs are `roof-1`, `roof-2` and so on. */
const FIXED_LAYERS = ['ground', 'detail', 'walls-back', 'things', 'walls-front'];

/** The world as loaded from the map editor's files. Never changes while the game runs. */
export class WorldMap implements Ground {
  readonly size: number;
  readonly spawn: Rect;
  readonly shopkeeper: Point | null;
  readonly healer: Point | null;
  readonly banker: Point | null;
  readonly forester: Point | null;
  readonly hermit: Point | null;
  readonly guards: readonly Point[];
  readonly town: Rect | null;
  readonly border: Rect | null;
  readonly altar: Rect | null;
  readonly spawnAreas: readonly SpawnArea[];
  readonly herbAreas: readonly HerbArea[];
  readonly buildings: readonly Area[];
  readonly regions: readonly Area[];
  readonly areas: readonly Area[];
  readonly layers: readonly Layer[];
  readonly tiles: ReadonlyMap<number, Tile>;
  private readonly blocked: Uint8Array;
  private readonly walls: Uint8Array;
  private readonly grass: Uint8Array;
  readonly water: Point[] = [];
  private readonly workplaces = new Map<number, Workplace>();
  private readonly breakables = new Map<number, Breakable>();
  private readonly locks = new Map<number, ChestLock>();
  private readonly stairs = new Map<number, Point>();

  /** Throws a readable error for mistakes that are easy to make in the editor. */
  constructor(map: TiledMap, tileset: TiledTileset) {
    if (map.width !== map.height) throw new Error('The map must be square');
    if (map.tilesets.length !== 1) throw new Error('The map must use exactly one tileset');
    this.size = map.width;
    const firstId = map.tilesets[0]!.firstgid;
    this.tiles = new Map(tileset.tiles.map((tile) => [tile.id + firstId, readTile(tile)]));

    const count = this.size * this.size;
    this.blocked = new Uint8Array(count);
    this.walls = new Uint8Array(count);
    this.grass = new Uint8Array(count);
    const layers: Layer[] = [];
    let areas: Area[] = [];
    let objects: TiledObjectLayer['objects'] = [];
    for (const layer of map.layers) {
      if (layer.type === 'objectgroup') {
        objects = layer.objects;
        areas = objects.map((object) => readArea(object));
        continue;
      }
      if (!FIXED_LAYERS.includes(layer.name) && !/^roof-\d$/.test(layer.name)) {
        throw new Error(`Unknown layer "${layer.name}"`);
      }
      if (layer.data.length !== count) throw new Error(`Layer "${layer.name}" has the wrong size`);
      layer.data.forEach((id, index) => {
        if (id === 0) return;
        const tile = this.tiles.get(id);
        if (!tile) {
          throw new Error(`Layer "${layer.name}" has an unknown or flipped tile at `
            + `(${index % this.size}, ${Math.floor(index / this.size)})`);
        }
        if (tile.blocks) this.blocked[index] = 1;
        if (tile.kind === 'grass') this.grass[index] = 1;
        if (tile.kind === 'water') this.water.push({ x: index % this.size, y: Math.floor(index / this.size) });
        this.walls[index]! |= tile.walls;
        const workplace = WORKPLACES.find((kind) => kind === tile.kind);
        if (workplace) this.workplaces.set(index, workplace);
        if (tile.breaks) this.breakables.set(index, tile.breaks);
      });
      layers.push({
        name: layer.name, tiles: Uint16Array.from(layer.data), lift: -(layer.offsety ?? 0),
      });
    }
    for (const name of FIXED_LAYERS) {
      if (!layers.some((layer) => layer.name === name)) throw new Error(`Layer "${name}" is missing`);
    }
    // Holes in the ground cannot be walked on.
    layers.find((layer) => layer.name === 'ground')!.tiles.forEach((id, index) => {
      if (id === 0) this.blocked[index] = 1;
    });
    this.layers = layers;
    this.areas = areas;
    this.buildings = areas.filter(({ kind }) => kind === 'building');
    this.regions = areas.filter(({ kind }) => kind === 'region');
    for (const town of areas.filter(({ kind }) => kind === 'town')) {
      for (const { x, y } of tilesIn(town)) this.breakables.delete(y * this.size + x);
    }

    const spawn = areas.find((area) => area.kind === 'spawn');
    if (!spawn) throw new Error('The map has no area of class "spawn"');
    this.spawn = spawn;
    if (!tilesIn(spawn).some((tile) => this.isOpen(tile))) {
      throw new Error('Nobody can stand in the spawn area');
    }
    this.shopkeeper = areas.find((area) => area.kind === 'shopkeeper') ?? null;
    this.healer = areas.find((area) => area.kind === 'healer') ?? null;
    this.banker = areas.find((area) => area.kind === 'banker') ?? null;
    this.forester = areas.find((area) => area.kind === 'forester') ?? null;
    this.hermit = areas.find((area) => area.kind === 'hermit') ?? null;
    this.guards = areas.filter((area) => area.kind === 'guard');
    this.town = areas.find((area) => area.kind === 'town') ?? null;
    this.border = areas.find((area) => area.kind === 'border') ?? null;
    this.altar = areas.find((area) => area.kind === 'altar') ?? null;
    for (const who of ['shopkeeper', 'healer', 'banker', 'forester', 'hermit'] as const) {
      if (this[who] && !this.isOpen(this[who])) throw new Error(`Something stands where the ${who} is`);
    }
    const byId = new Map<unknown, SpawnArea>();
    areas.forEach(({ name, kind, limit, chance, x, y, width, height }, i) => {
      if (kind !== 'monsters') return;
      if (!isMonsterKind(name)) throw new Error(`Unknown monster "${name}"`);
      if (!limit) throw new Error(`The area of "${name}" at (${x}, ${y}) needs a property "limit" above 0`);
      byId.set(objects[i]!.id, { monster: name, limit, ...(chance !== undefined && { chance }), x, y, width, height });
    });
    this.spawnAreas = [...byId.values()];
    this.herbAreas = areas.filter(({ kind }) => kind === 'herbs').map(({ name, limit, x, y, width, height }) => {
      if (!isHerb(name)) throw new Error(`Unknown herb "${name}"`);
      if (!limit) throw new Error(`The area of "${name}" at (${x}, ${y}) needs a property "limit" above 0`);
      return { herb: name, limit, x, y, width, height };
    });
    areas.forEach(({ kind, x, y, width, height }, i) => {
      if (kind !== 'hunting-ground') return;
      const [wolves, deer] = (['wolf', 'deer'] as const).map((monster) => {
        const area = byId.get(objects[i]!.properties?.find(({ name }) => name === monster)?.value);
        if (area?.monster !== monster) throw new Error(`The hunting ground at (${x}, ${y}) needs a property "${monster}" that names an area of "${monster}"`);
        return area;
      }) as [SpawnArea, SpawnArea];
      wolves.hunting = { ground: { x, y, width, height }, deer };
    });
    for (const { name, x, y } of areas.filter(({ kind }) => kind === 'lock')) {
      if (!isChestLock(name)) throw new Error(`Unknown lock "${name}"`);
      if (this.breakableAt({ x, y }) !== 'chest') throw new Error(`The lock at (${x}, ${y}) is not on a chest`);
      this.locks.set(y * this.size + x, name);
    }
    const stairs = areas.filter(({ kind }) => kind === 'stairs');
    for (const one of stairs) {
      const others = stairs.filter((other) => other !== one && other.name === one.name);
      if (others.length !== 1) throw new Error(`The stairs "${one.name}" at (${one.x}, ${one.y}) need exactly one other end of the same name`);
      const [end] = others as [Area];
      const beside = ([0, 1, 2, 3, 4, 5, 6, 7] as const).filter((direction) => canStep(this, end, direction)).map((direction) => neighbour(end, direction))
        .find(({ x, y }) => x === end.x || y === end.y);
      if (!beside || !this.isOpen(end)) throw new Error(`Nobody can step off the stairs at (${end.x}, ${end.y})`);
      this.stairs.set(one.y * this.size + one.x, beside);
    }
  }

  isOpen({ x, y }: Point): boolean {
    return x >= 0 && y >= 0 && x < this.size && y < this.size && !this.blocked[y * this.size + x];
  }

  wallsAt({ x, y }: Point): number {
    return x >= 0 && y >= 0 && x < this.size && y < this.size ? this.walls[y * this.size + x]! : 0;
  }

  workplaceAt({ x, y }: Point): Workplace | null {
    return x >= 0 && x < this.size ? this.workplaces.get(y * this.size + x) ?? null : null;
  }

  breakableAt({ x, y }: Point): Breakable | null {
    return x >= 0 && x < this.size ? this.breakables.get(y * this.size + x) ?? null : null;
  }

  lockAt({ x, y }: Point): ChestLock | null {
    return x >= 0 && x < this.size ? this.locks.get(y * this.size + x) ?? null : null;
  }

  stairsAt({ x, y }: Point): Point | null {
    return x >= 0 && x < this.size ? this.stairs.get(y * this.size + x) ?? null : null;
  }

  /** The region around a tile, or null close to its border, so that pacing along one does not change it all the time. */
  regionAt({ x, y }: Point): string | null {
    const [one, other] = [-REGION_BORDER, REGION_BORDER].map((off) =>
      this.regions.findLast((region) => contains(region, { x: x + off, y: y + off }))?.name);
    return one !== undefined && one === other ? one : null;
  }

  buildingAt(tile: Point): Area | null {
    return this.buildings.find((area) => contains(area, tile)) ?? null;
  }

  isGrass({ x, y }: Point): boolean {
    return x >= 0 && y >= 0 && x < this.size && y < this.size && this.grass[y * this.size + x] === 1;
  }
}

/** What can be seen through: everything but walls, rock and trees. */
export function sightOf(ground: Ground): Terrain {
  return {
    isOpen: (tile) => !['rock', 'tree'].includes(ground.workplaceAt(tile) ?? '') || ground.isOpen(tile), // a mined-out rock is open
    wallsAt: (tile) => ground.wallsAt(tile),
  };
}

export function contains(rect: Rect, { x, y }: Point): boolean {
  return x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;
}

export function tilesIn(rect: Rect): Point[] {
  return Array.from({ length: rect.width * rect.height }, (_, i) => ({
    x: rect.x + (i % rect.width), y: rect.y + Math.floor(i / rect.width),
  }));
}

function readTile({ image, type = '', properties = [] }: TiledTileset['tiles'][number]): Tile {
  const property = (name: string) => properties.find((p) => p.name === name)?.value;
  const walls = [...String(property('walls') ?? '')].reduce((bits, letter) => {
    if (!(letter in EDGE)) throw new Error(`Tile ${image} has a wall on unknown edge "${letter}"`);
    return bits | EDGE[letter as keyof typeof EDGE];
  }, 0);
  const breaks = property('breaks') as Breakable | undefined;
  if (breaks && !BREAKABLES.includes(breaks)) throw new Error(`Tile ${image} breaks like an unknown "${breaks}"`);
  return {
    image: image.replace(/^(\.\.\/)*public\//, ''),
    kind: type,
    blocks: property('blocks') === true,
    walls,
    ...(breaks && { breaks }),
  };
}

/** Isometric maps measure both axes of an area in tile heights. Areas snap to whole tiles. */
function readArea(object: TiledObjectLayer['objects'][number]): Area {
  const tiles = (pixels: number) => Math.round(pixels / EDITOR_TILE_HEIGHT);
  const [limit, chance] = ['limit', 'chance'].map((wanted) => object.properties?.find(({ name }) => name === wanted)?.value);
  const area = {
    name: object.name, kind: object.type, ...(typeof limit === 'number' && { limit }), ...(typeof chance === 'number' && { chance }),
    x: tiles(object.x), y: tiles(object.y), width: tiles(object.width), height: tiles(object.height),
  };
  if (area.width < 1 || area.height < 1) throw new Error(`Area "${area.name}" is too small`);
  return area;
}
