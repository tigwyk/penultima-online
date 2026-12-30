import type Phaser from 'phaser';
import type { Tile, WorldMap } from '../shared/world-map.ts';
import { EDGE } from '../shared/world.ts';

/** Size of every tile picture, and where the centre of its tile is inside it. */
const IMAGE = 256;
export const ANCHOR = { x: 128, y: 209 };
export const ATLAS = 'tiles';

const WIDTH = 2048;
const SMOKE_ALPHA = 24;
const GAP = 2;
const STAND_IN_COLOURS: Record<string, string> = {
  water: '#265c7c', grass: '#4d6b35', dirt: '#6b4f2f', gravel: '#5c5a55', paving: '#7d7a72',
  floor: '#80603a', tree: '#2f4a22', rock: '#8d877c', wall: '#9b9182', prop: '#a0763f',
  forge: '#a0763f', anvil: '#4e5058', workbench: '#7a4a26', loom: '#b98a52', alchemytable: '#6a4a9c', stairs: '#1c1814', parapet: '#9b9182', torch: '#d98a2b', campfire: '#d98a2b', jetty: '#80603a',
};

export function loadTiles(scene: Phaser.Scene, map: WorldMap): void {
  for (const [id, tile] of map.tiles) scene.load.image(`tile-${id}`, tile.image);
}

/** The tiles of the map in one texture. Pictures that failed to load get a plain shape instead. */
export function buildAtlas(scene: Phaser.Scene, map: WorldMap): void {
  gather(scene, ATLAS, [...map.tiles].map(([id, tile]) => ({ id, key: `tile-${id}`, tile })));
}

/**
 * Gathers loaded pictures into one texture without their empty borders, so that thousands can be drawn together.
 * One that failed to load gets the plain shape of its tile, or is left out. `noSmoke` clears what is almost invisible,
 * for a picture that stays.
 */
export function gather(scene: Phaser.Scene, name: string, all: { id: number | string; key: string; tile?: Tile; noSmoke?: boolean }[]): void {
  const scratch = document.createElement('canvas');
  scratch.width = scratch.height = IMAGE;
  const context = scratch.getContext('2d', { willReadFrequently: true })!;
  const draw = ({ key, tile, noSmoke }: (typeof all)[number]) => {
    context.clearRect(0, 0, IMAGE, IMAGE);
    if (scene.textures.exists(key)) {
      context.drawImage(scene.textures.get(key).getSourceImage() as HTMLImageElement, 0, 0);
    } else if (tile) {
      drawStandIn(context, tile);
    }
    if (noSmoke) {
      const picture = context.getImageData(0, 0, IMAGE, IMAGE);
      for (let i = 3; i < picture.data.length; i += 4) if (picture.data[i]! <= SMOKE_ALPHA) picture.data[i] = 0;
      context.putImageData(picture, 0, 0);
    }
  };

  const pictures = all.flatMap((one) => {
    draw(one);
    const box = opaqueBox(context.getImageData(0, 0, IMAGE, IMAGE).data);
    return box ? [{ ...one, ...box }] : [];
  }).sort((a, b) => b.height - a.height);

  let x = 0;
  let y = 0;
  let rowHeight = 0;
  const places = pictures.map((picture) => {
    if (x + picture.width > WIDTH) {
      x = 0;
      y += rowHeight + GAP;
      rowHeight = 0;
    }
    const place = { x, y };
    x += picture.width + GAP;
    rowHeight = Math.max(rowHeight, picture.height);
    return place;
  });

  const atlas = scene.textures.createCanvas(name, WIDTH, Math.max(1, y + rowHeight))!;
  pictures.forEach((picture, i) => {
    const { id, left, top, width, height } = picture;
    const place = places[i]!;
    draw(picture);
    atlas.context.drawImage(scratch, left, top, width, height, place.x, place.y, width, height);
    atlas.add(id, 0, place.x, place.y, width, height)!
      .setTrim(IMAGE, IMAGE, left, top, width, height);
  });
  atlas.refresh();
  for (const { key } of all) {
    if (scene.textures.exists(key)) scene.textures.remove(key);
  }
}

function opaqueBox(pixels: Uint8ClampedArray) {
  let left = IMAGE;
  let top = IMAGE;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < IMAGE; y++) {
    for (let x = 0; x < IMAGE; x++) {
      if (pixels[(y * IMAGE + x) * 4 + 3] === 0) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  return right < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/** Roofs, doorways and small plants have no stand-in; nothing is drawn for them. */
function drawStandIn(context: CanvasRenderingContext2D, { kind, walls }: Tile): void {
  const colour = STAND_IN_COLOURS[kind];
  if (!colour) return;
  context.fillStyle = colour;
  const { x, y } = ANCHOR;
  const shape = (points: [number, number][]) => {
    context.beginPath();
    for (const [px, py] of points) context.lineTo(px, py);
    context.fill();
  };
  if (kind === 'wall' || kind === 'parapet') {
    const height = kind === 'wall' ? 100 : 40;
    const north: [number, number] = [x, y - 32];
    const east: [number, number] = [x + 64, y];
    const south: [number, number] = [x, y + 32];
    const west: [number, number] = [x - 64, y];
    const sides = [
      [EDGE.N, north, east], [EDGE.E, east, south], [EDGE.S, south, west], [EDGE.W, west, north],
    ] as const;
    for (const [edge, a, b] of sides) {
      if (walls & edge) shape([[...a], [...b], [b[0], b[1] - height], [a[0], a[1] - height]]);
    }
  } else if (kind === 'tree' || kind === 'rock' || ['prop', 'forge', 'anvil', 'workbench', 'loom', 'alchemytable', 'torch', 'campfire'].includes(kind)) {
    const height = kind === 'tree' ? 170 : 50;
    context.beginPath();
    context.ellipse(x, y - height / 2 + 10, 32, height / 2, 0, 0, Math.PI * 2);
    context.fill();
  } else {
    shape([[x, y - 32], [x + 64, y], [x, y + 32], [x - 64, y]]);
  }
}
