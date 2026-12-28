import type Phaser from 'phaser';
import { TILE_HEIGHT, TILE_WIDTH, screenToTile, tileToScreen, type Point } from '../shared/tiles.ts';
import type { Area, WorldMap } from '../shared/world-map.ts';
import { ANCHOR, ATLAS } from './tile-atlas.ts';

/** Tiles along each side of a chunk. */
const CHUNK = 8;
/** The art is drawn for tiles twice as large as ours. */
const ART_SCALE = 0.5;
/** How far art reaches outside its tile: trees and roofs stand well above the ground they are on. */
const REACH = { side: 96, up: 230, down: 32 };
/** Chunks stay until they are this much further away, so that pacing up and down does no work. */
const KEEP = 128;
/** Front walls would hide a character who stands close behind them. */
const FRONT_WALL_ALPHA = 0.35;
/** Trees, and whatever else is taller than a figure, while they hide someone who matters. */
const HIDING_ALPHA = 0.35;
const FADE_MS = 150;
/** The part of a figure that has to stay in sight, around its feet. */
const FIGURE = { side: 8, up: 44 };
/** Where upright things sort within their tile. Characters are at 0, and roofs are above all of these. */
const DEPTHS: Record<string, number> = { 'walls-back': -8, things: 0, 'walls-front': 8 };
const ROOF_DEPTH = 12;

interface Chunk {
  images: Phaser.GameObjects.Image[];
  /** Roofs and front walls, which give way when the player is inside. */
  covers: { image: Phaser.GameObjects.Image; roof: boolean; building: Area }[];
  /** What is tall enough to hide a figure, with the box around its picture. */
  tall: { image: Phaser.GameObjects.Image; left: number; right: number; top: number; bottom: number }[];
}

/** Draws the part of the map around the camera. */
export class MapView {
  readonly chunks = new Map<number, Chunk>();
  private readonly scene: Phaser.Scene;
  private readonly map: WorldMap;
  private readonly flat: Phaser.GameObjects.Layer;
  private readonly across: number;
  private inside: Area | null = null;

  constructor(scene: Phaser.Scene, map: WorldMap) {
    this.scene = scene;
    this.map = map;
    this.across = Math.ceil(map.size / CHUNK);
    this.flat = scene.add.layer().setDepth(-4);
  }

  /** Keeps the view up to date with the visible size, in pixels of the map, and the player's place. */
  update(centre: Point, width: number, height: number, tile: Point): void {
    const building = this.map.buildingAt(tile);
    if (building !== this.inside) {
      this.inside = building;
      for (const chunk of this.chunks.values()) this.uncover(chunk);
    }

    for (const [index, chunk] of this.chunks) {
      if (this.isNear(index, centre, width + 2 * KEEP, height + 2 * KEEP)) continue;
      for (const image of chunk.images) image.destroy();
      this.chunks.delete(index);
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
    const { size, layers } = this.map;
    const atlas = this.scene.textures.get(ATLAS);
    const chunk: Chunk = { images: [], covers: [], tall: [] };
    for (let y = top; y < Math.min(top + CHUNK, size); y++) {
      for (let x = left; x < Math.min(left + CHUNK, size); x++) {
        const at = tileToScreen({ x, y });
        for (const { name, tiles, lift } of layers) {
          const id = tiles[y * size + x]!;
          if (id === 0 || !atlas.has(String(id))) continue;
          const image = this.scene.make.image({ key: ATLAS, frame: id }, false)
            .setPosition(at.x, at.y - lift * ART_SCALE)
            .setDisplayOrigin(ANCHOR.x, ANCHOR.y)
            .setScale(ART_SCALE);
          chunk.images.push(image);
          if (name === 'ground' || name === 'detail') {
            this.flat.add(image.setDepth(at.y + (name === 'detail' ? 1 : 0)));
            continue;
          }
          const roof = name.startsWith('roof-');
          this.scene.add.existing(image.setDepth(
            at.y + (roof ? ROOF_DEPTH + Number(name.slice(5)) : DEPTHS[name]!),
          ));
          const building = roof || name === 'walls-front' ? this.map.buildingAt({ x, y }) : null;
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
