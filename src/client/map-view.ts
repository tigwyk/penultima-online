import type Phaser from 'phaser';
import { TILE_HEIGHT, TILE_WIDTH, screenToTile, tileToScreen, type Point } from '../shared/tiles.ts';
import { DOORS, HOUSE_DESIGNS, areaOf, doorstepOf, piecesOf, type House, type Land, type Site } from '../shared/houses.ts';
import type { WorldMap } from '../shared/world-map.ts';
import { addFire, isFire } from './atmosphere.ts';
import { ANCHOR, ATLAS } from './tile-atlas.ts';

/** Tiles along each side of a chunk. */
const CHUNK = 8;
/** The art is drawn for tiles twice as large as ours. */
const ART_SCALE = 0.5;
/** How far art reaches outside its tile: trees and roofs stand well above the ground they are on. */
const REACH = { side: 96, up: 260, down: 32 };
/** Chunks stay until they are this much further away, so that pacing up and down does no work. */
const KEEP = 128;
/** Front walls would hide a character who stands close behind them. */
const FRONT_WALL_ALPHA = 0.35;
/** Trees, and whatever else is taller than a figure, while they hide someone who matters. */
const HIDING_ALPHA = 0.35;
const FADE_MS = 150;
const SHADOW_ALPHA = 0.22;
/** Lifts what lies on the ground over all of it, or the next row of ground would cut its edge off along the tile. */
const OVER_GROUND = 1e5;
/** A house that is only planned, by whether it could stand there. */
const PLAN = { alpha: 0.6, allowed: 0x8dff8d, refused: 0xff8080 };
/** The part of a figure that has to stay in sight, around its feet. */
const FIGURE = { side: 8, up: 44 };
/** Where upright things sort within their tile. Characters are at 0, and roofs are above all of these. */
const DEPTHS: Record<string, number> = { 'walls-back': -8, things: 0, 'walls-front': 8 };
const ROOF_DEPTH = 12;

interface Chunk {
  images: Phaser.GameObjects.Image[];
  /** Roofs and front walls, which give way when the player is inside. */
  covers: { image: Phaser.GameObjects.Image; roof: boolean; building: object }[];
  /** What is tall enough to hide a figure, with the box around its picture. */
  tall: { image: Phaser.GameObjects.Image; left: number; right: number; top: number; bottom: number }[];
}

/** Draws the part of the map around the camera. */
export class MapView {
  readonly chunks = new Map<number, Chunk>();
  private readonly scene: Phaser.Scene;
  private readonly land: Land<WorldMap>;
  /** The numbers of the tiles by the names of their pictures. */
  private readonly numbers: Map<string, number>;
  private readonly flat: Phaser.GameObjects.Layer;
  /** Shadows of trees, which fall on the ground of the tiles around them. */
  private readonly shade: Phaser.GameObjects.Layer;
  private readonly across: number;
  private inside: object | null = null;
  private plan: { key: string; images: Phaser.GameObjects.GameObject[] } | null = null;

  constructor(scene: Phaser.Scene, land: Land<WorldMap>) {
    this.scene = scene;
    this.land = land;
    this.numbers = new Map([...land.map.tiles].map(([id, { image }]) => [image.slice(image.lastIndexOf('/') + 1, -'.png'.length), id]));
    this.across = Math.ceil(land.map.size / CHUNK);
    this.flat = scene.add.layer().setDepth(-4);
    this.shade = scene.add.layer().setDepth(-3.5);
  }

  /** Keeps the view up to date with the visible size, in pixels of the map, and the player's place. */
  update(centre: Point, width: number, height: number, tile: Point): void {
    const building = this.land.buildingAt(tile);
    if (building !== this.inside) {
      this.inside = building;
      for (const chunk of this.chunks.values()) this.uncover(chunk);
    }

    for (const [index, chunk] of this.chunks) {
      if (this.isNear(index, centre, width + 2 * KEEP, height + 2 * KEEP)) continue;
      this.erase(index, chunk);
    }
    // A square of tiles that surely contains the screen.
    const middle = screenToTile(centre);
    const reach = (width / 2 + REACH.side) / TILE_WIDTH + (height / 2 + REACH.up) / TILE_HEIGHT;
    const first = (at: number) => Math.max(0, Math.floor((at - reach) / CHUNK));
    const last = (at: number) => Math.min(this.across - 1, Math.floor((at + reach) / CHUNK));
    for (let y = first(middle.y); y <= last(middle.y); y++) {
      for (let x = first(middle.x); x <= last(middle.x); x++) {
        const index = y * this.across + x;
        if (!this.chunks.has(index) && this.isNear(index, centre, width, height)) {
          const chunk = this.draw(x * CHUNK, y * CHUNK);
          this.chunks.set(index, chunk);
          this.uncover(chunk);
        }
      }
    }
  }

  /** A house was put up or is gone. What is around it is drawn again with the next update. */
  rebuild(house: House): void {
    const { x, y, width } = areaOf(house);
    for (const [index, chunk] of this.chunks) {
      const left = (index % this.across) * CHUNK;
      const top = Math.floor(index / this.across) * CHUNK;
      if (left < x + width && x < left + CHUNK && top < y + width && y < top + CHUNK) this.erase(index, chunk);
    }
  }

  /** Shows a house that is not there yet, see-through and in the colour of whether it may stand there, or none. */
  showPlan(plan: { site: Site; allowed: boolean } | null): void {
    const key = JSON.stringify(plan);
    if (key === (this.plan?.key ?? 'null')) return;
    for (const image of this.plan?.images ?? []) image.destroy();
    this.plan = null;
    if (!plan) return;
    const { site, allowed } = plan;
    const colour = allowed ? PLAN.allowed : PLAN.refused;
    const area = areaOf(site);
    const step = doorstepOf(site);
    const ground = this.scene.add.graphics().setDepth(-3);
    for (const { x, y, width, height } of [area, { ...step, width: 1, height: 1 }]) {
      const corners = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]].map(([right, down]) => tileToScreen({ x: right! - 0.5, y: down! - 0.5 }));
      ground.fillStyle(colour, 0.45).fillPoints(corners as Phaser.Math.Vector2[], true);
    }
    const door = { side: site.door, at: site.door === 'S' ? step.x : step.y, picture: DOORS.closed };
    const atlas = this.scene.textures.get(ATLAS);
    const pieces = piecesOf(area, HOUSE_DESIGNS[site.design], door).flatMap(({ x, y, layer, picture, lift }) => {
      const id = this.numbers.get(picture) ?? 0;
      if (layer === 'ground' || !atlas.has(String(id))) return [];
      const at = tileToScreen({ x, y });
      return [this.scene.add.image(at.x, at.y - lift * ART_SCALE, ATLAS, id).setDisplayOrigin(ANCHOR.x, ANCHOR.y).setScale(ART_SCALE)
        .setTint(colour).setAlpha(PLAN.alpha).setDepth(depthOf(layer, at.y))];
    });
    this.plan = { key, images: [ground, ...pieces] };
  }

  /** One picture of the tileset by its name, or null when it is not there. */
  addPicture(name: string, at: Point): Phaser.GameObjects.Image | null {
    const id = this.numbers.get(name);
    if (id === undefined || !this.scene.textures.get(ATLAS).has(String(id))) return null;
    return this.scene.add.image(at.x, at.y, ATLAS, id).setDisplayOrigin(ANCHOR.x, ANCHOR.y).setScale(ART_SCALE);
  }

  private erase(index: number, chunk: Chunk): void {
    for (const image of chunk.images) image.destroy();
    this.chunks.delete(index);
  }

  /** Lets tall things in front of these figures fade, and all others return. `delta` is in milliseconds. */
  reveal(figures: (Point & { depth: number })[], delta: number): void {
    const step = delta / FADE_MS;
    for (const { tall } of this.chunks.values()) {
      for (const { image, left, right, top, bottom } of tall) {
        const hides = figures.some(({ x, y, depth }) => image.depth > depth
          && x + FIGURE.side > left && x - FIGURE.side < right && y > top && y - FIGURE.up < bottom);
        const alpha = hides ? Math.max(HIDING_ALPHA, image.alpha - step) : Math.min(1, image.alpha + step);
        if (alpha !== image.alpha) image.setAlpha(alpha);
      }
    }
  }

  private isNear(index: number, centre: Point, width: number, height: number): boolean {
    const x = (index % this.across) * CHUNK + (CHUNK - 1) / 2;
    const y = Math.floor(index / this.across) * CHUNK + (CHUNK - 1) / 2;
    const at = tileToScreen({ x, y });
    const below = at.y - centre.y;
    return Math.abs(at.x - centre.x) < (width + CHUNK * TILE_WIDTH) / 2 + REACH.side
      && below < (height + CHUNK * TILE_HEIGHT) / 2 + REACH.up
      && below > -(height + CHUNK * TILE_HEIGHT) / 2 - REACH.down;
  }

  private draw(left: number, top: number): Chunk {
    const { size, layers } = this.land.map;
    const atlas = this.scene.textures.get(ATLAS);
    const chunk: Chunk = { images: [], covers: [], tall: [] };
    for (let y = top; y < Math.min(top + CHUNK, size); y++) {
      for (let x = left; x < Math.min(left + CHUNK, size); x++) {
        const at = tileToScreen({ x, y });
        const drawn = this.land.piecesAt({ x, y })?.map(({ layer, picture, lift }) => ({ name: layer, id: this.numbers.get(picture) ?? 0, lift }))
          ?? layers.map(({ name, tiles, lift }) => ({ name, id: tiles[y * size + x]!, lift }));
        for (const { name, id, lift } of drawn) {
          if (id === 0 || !atlas.has(String(id))) continue;
          const image = this.scene.make.image({ key: ATLAS, frame: id }, false)
            .setPosition(at.x, at.y - lift * ART_SCALE)
            .setDisplayOrigin(ANCHOR.x, ANCHOR.y)
            .setScale(ART_SCALE);
          chunk.images.push(image);
          if (name === 'ground' || name === 'detail') {
            this.flat.add(image.setDepth(at.y + (name === 'detail' ? OVER_GROUND : 0)));
            continue;
          }
          const kind = this.land.map.tiles.get(id)?.kind;
          if (kind === 'tree') {
            const shadow = this.addPicture('Tree Shadow', at);
            if (shadow) {
              this.shade.add(shadow.setAlpha(SHADOW_ALPHA));
              chunk.images.push(shadow);
            }
          } else if (isFire(kind)) {
            chunk.images.push(...addFire(this.scene, kind, at, ART_SCALE));
          }
          const roof = name.startsWith('roof-');
          this.scene.add.existing(image.setDepth(depthOf(name, at.y)));
          const building = roof || name === 'walls-front' ? this.land.buildingAt({ x, y }) : null;
          if (building) chunk.covers.push({ image, roof, building });
          const { x: cutLeft, y: cutTop, cutWidth, cutHeight } = image.frame;
          if (name === 'things' && cutHeight * ART_SCALE > FIGURE.up) {
            const left = image.x + (cutLeft - ANCHOR.x) * ART_SCALE;
            const top = image.y + (cutTop - ANCHOR.y) * ART_SCALE;
            chunk.tall.push({ image, left, top, right: left + cutWidth * ART_SCALE, bottom: top + cutHeight * ART_SCALE });
          }
        }
      }
    }
    return chunk;
  }

  private uncover(chunk: Chunk): void {
    for (const { image, roof, building } of chunk.covers) {
      const inside = building === this.inside;
      if (roof) image.setVisible(!inside);
      else image.setAlpha(inside ? FRONT_WALL_ALPHA : 1);
    }
  }
}

/** For what stands upright, in a layer, at a place on the screen. */
function depthOf(layer: string, y: number): number {
  return y + (layer.startsWith('roof-') ? ROOF_DEPTH + Number(layer.slice(5)) : DEPTHS[layer]!);
}
