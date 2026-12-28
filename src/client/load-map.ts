import tilesUrl from '../../maps/tiles.tsj?url';
import worldUrl from '../../maps/world.tmj?url';
import { WorldMap } from '../shared/world-map.ts';

export async function loadMap(): Promise<WorldMap> {
  const read = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return response.json();
  };
  const [world, tiles] = await Promise.all([read(worldUrl), read(tilesUrl)]);
  return new WorldMap(world, tiles);
}
