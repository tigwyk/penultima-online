import type { Source } from './gathering.ts';
import type { Point } from './tiles.ts';
import { EDGE, type Terrain } from './world.ts';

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
  objects: { name: string; type: string; x: number; y: number; width: number; height: number }[];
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

export interface Tile {
  /** Path of the picture, relative to the site's root. */
  image: string;
  kind: string;
  blocks: boolean;
  /** Edges with a wall, as EDGE bits. */
  walls: number;
}

export interface Rect extends Point {
  width: number;
  height: number;
}

export interface Area extends Rect {
  name: string;
  /** `building` or `spawn`. */
  kind: string;
}

/** The part of the map that the simulation needs. */
export interface Ground extends Terrain {
  /** Where new characters appear. */
  readonly spawn: Rect;
  buildingAt(tile: Point): { name: string } | null;
  /** What can be worked on at a tile. */
  sourceAt(tile: Point): Source | null;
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
/** From the ground up. Roofs are `roof-1`, `roof-2` and so on. */
const FIXED_LAYERS = ['ground', 'detail', 'walls-back', 'things', 'walls-front'];

/** The world as loaded from the map editor's files. Never changes while the game runs. */
export class WorldMap implements Ground {
  readonly size: number;
  readonly spawn: Rect;
  readonly areas: readonly Area[];
  readonly layers: readonly Layer[];
  readonly tiles: ReadonlyMap<number, Tile>;
  private readonly blocked: Uint8Array;
  private readonly walls: Uint8Array;
  private readonly sources = new Map<number, Source>();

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
    const layers: Layer[] = [];
    let areas: Area[] = [];
    for (const layer of map.layers) {
      if (layer.type === 'objectgroup') {
        areas = layer.objects.map((object) => readArea(object));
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
        this.walls[index]! |= tile.walls;
        if (tile.kind === 'rock' || tile.kind === 'tree') this.sources.set(index, tile.kind);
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

    const spawn = areas.find((area) => area.kind === 'spawn');
    if (!spawn) throw new Error('The map has no area of class "spawn"');
    this.spawn = spawn;
    if (!tilesIn(spawn).some((tile) => this.isOpen(tile))) {
      throw new Error('Nobody can stand in the spawn area');
    }
  }

  isOpen({ x, y }: Point): boolean {
    return x >= 0 && y >= 0 && x < this.size && y < this.size && !this.blocked[y * this.size + x];
  }

  wallsAt({ x, y }: Point): number {
    return x >= 0 && y >= 0 && x < this.size && y < this.size ? this.walls[y * this.size + x]! : 0;
  }

  sourceAt({ x, y }: Point): Source | null {
    return x >= 0 && x < this.size ? this.sources.get(y * this.size + x) ?? null : null;
  }

  buildingAt(tile: Point): Area | null {
    return this.areas.find((area) => area.kind === 'building' && contains(area, tile)) ?? null;
  }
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
  return {
    image: image.replace(/^(\.\.\/)*public\//, ''),
    kind: type,
    blocks: property('blocks') === true,
    walls,
  };
}

/** Isometric maps measure both axes of an area in tile heights. Areas snap to whole tiles. */
function readArea(object: TiledObjectLayer['objects'][number]): Area {
  const tiles = (pixels: number) => Math.round(pixels / EDITOR_TILE_HEIGHT);
  const area = {
    name: object.name, kind: object.type,
    x: tiles(object.x), y: tiles(object.y), width: tiles(object.width), height: tiles(object.height),
  };
  if (area.width < 1 || area.height < 1) throw new Error(`Area "${area.name}" is too small`);
  return area;
}
