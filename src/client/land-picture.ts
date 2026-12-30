import type { Point } from '../shared/tiles.ts';
import type { Rect, WorldMap } from '../shared/world-map.ts';

export interface LandColours {
  /** By the kind of the ground. Whatever is not here is paving or a floor. */
  ground: Record<string, string>;
  on: Record<string, string>;
  paving: string;
  building: string;
}

/** The land from above, one pixel for each tile. Walls are left out: in the crypt they stand on its passages and would hide them. What is not `shown` stays transparent. */
export function drawLand(map: WorldMap, area: Rect, colours: LandColours, shown: (index: number) => boolean = () => true): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = area.width;
  canvas.height = area.height;
  const context = canvas.getContext('2d')!;
  const kindOn = (name: string) => {
    const { tiles } = map.layers.find((one) => one.name === name)!;
    return (at: number) => map.tiles.get(tiles[at]!)?.kind ?? '';
  };
  const [ground, thing] = [kindOn('ground'), kindOn('things')];
  for (let y = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++) {
      const tile: Point = { x: area.x + x, y: area.y + y };
      const at = tile.y * map.size + tile.x;
      if (!shown(at)) continue;
      context.fillStyle = map.buildingAt(tile) ? colours.building : colours.on[thing(at)] ?? colours.ground[ground(at)] ?? colours.paving;
      context.fillRect(x, y, 1, 1);
    }
  }
  return canvas;
}
