import { readFile } from 'node:fs/promises';
import { WorldMap } from '../shared/world-map.ts';

export async function loadMap(): Promise<WorldMap> {
  const read = async (name: string) =>
    JSON.parse(await readFile(new URL(`../../maps/${name}`, import.meta.url), 'utf8'));
  return new WorldMap(await read('world.tmj'), await read('tiles.tsj'));
}
