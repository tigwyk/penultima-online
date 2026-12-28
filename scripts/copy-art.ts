/**
 * Copies the purchased art that the game uses into public/placeholder, which Git ignores.
 *
 * Usage: node scripts/copy-art.ts "<folder of the 2D Fantasy tileset>"
 */
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { TiledTileset } from '../src/shared/world-map.ts';

const pack = process.argv[2];
if (!pack) throw new Error('Give the folder that contains "Environment" and "Characters"');
const target = path.join(import.meta.dirname, '../public/placeholder');
await mkdir(path.join(target, 'tiles'), { recursive: true });
await mkdir(path.join(target, 'player'), { recursive: true });

const tileset: TiledTileset = JSON.parse(
  await readFile(path.join(import.meta.dirname, '../maps/tiles.tsj'), 'utf8'),
);
const tiles = tileset.tiles.map(({ image }) => image).filter((image) => image.includes('/placeholder/'));
for (const image of tiles) {
  const name = path.basename(image);
  await copyFile(path.join(pack, 'Environment', name), path.join(target, 'tiles', name));
}
for (const name of ['Idle.png', 'Walk.png', 'Run.png', 'Attack1.png']) {
  await copyFile(path.join(pack, 'Characters/Player', name), path.join(target, 'player', name));
}
console.log(`Copied ${tiles.length} tiles and the player character`);
