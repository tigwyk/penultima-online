import type { Point } from '../shared/tiles.ts';
import { PLANT, REGROW_MS, type HerbArea } from '../shared/spells.ts';
import { tilesIn } from '../shared/world-map.ts';
import type { Item, Items } from './items.ts';

/** A plant of an area, or the place for one. */
interface Plant {
  item: Item | null;
  /** When the next one grows, once this one is picked. */
  due: number;
}

/** Lets herbs grow in their areas. What grows is not saved: after a restart every area is full. */
export class Herbs {
  private readonly areas: { area: HerbArea; plants: Plant[] }[];
  private readonly items: Items;
  private readonly isFree: (tile: Point) => boolean;
  private readonly random: () => number;

  constructor(areas: readonly HerbArea[], items: Items, isFree: (tile: Point) => boolean, random: () => number) {
    this.areas = areas.map((area) => ({ area, plants: Array.from({ length: area.limit }, () => ({ item: null, due: 0 })) }));
    this.items = items;
    this.isFree = isFree;
    this.random = random;
  }

  /** `time` is world time. */
  tick(time: number): void {
    for (const { area, plants } of this.areas) {
      for (const plant of plants) {
        if (plant.item) {
          if (plant.item.wild && this.items.get(plant.item.id)) continue;
          plant.item = null;
          plant.due = time + REGROW_MS;
        }
        if (time < plant.due) continue;
        const free = tilesIn(area).filter((tile) => this.isFree(tile) && this.items.at(tile).size === 0);
        const tile = free[Math.floor(this.random() * free.length)];
        if (!tile) {
          plant.due = time + REGROW_MS;
          continue;
        }
        const amount = PLANT.least + Math.floor(this.random() * (PLANT.most - PLANT.least + 1));
        plant.item = this.items.sprout(area.herb, amount, { in: 'ground', ...tile, z: 0 }, time);
      }
    }
  }
}
