import { expect, test } from 'vitest';
import { loadMap } from '../server/load-map.ts';
import { Simulation } from '../server/simulation.ts';
import { FIXED_ITEMS, VENDOR_ITEMS, areaOf } from '../shared/houses.ts';
import { contains, tilesIn } from '../shared/world-map.ts';
import { distancesTo } from '../shared/world.ts';
import { botName } from './names.ts';
import { fillVillage, homeIn, mapWith, planVillage } from './village.ts';

test('the village of the load test has 120 houses and 100 vendors, none beyond what the game allows', async () => {
  const map = await loadMap();
  const square = tilesIn(map.spawn).find((tile) => map.isOpen(tile))!;
  const village = planVillage(map, square, 300);
  expect(village.sites.length).toBe(120);
  const { characters, houses, items } = fillVillage(village, botName, square, 1);
  const inside = new Map<number, number>();
  for (const { bag } of items) if (bag !== null) inside.set(bag, (inside.get(bag) ?? 0) + 1);
  for (const { id, size, x, y } of houses) {
    const fixed = items.filter((item) => item.fixed && contains(areaOf({ x, y, size }), item));
    const count = fixed.reduce((sum, item) => sum + 1 + (inside.get(item.id) ?? 0), 0);
    expect(count, `house ${id}`).toBeLessThanOrEqual(FIXED_ITEMS[size]);
    expect(count, `house ${id}`).toBeGreaterThan(FIXED_ITEMS[size] * 0.8);
  }
  const vendors = houses.flatMap((house) => house.vendors!);
  expect(vendors.length).toBe(100);
  for (const { id } of vendors) expect(items.filter((item) => item.vendor === id && item.kind !== 'gold').length).toBeLessThanOrEqual(VENDOR_ITEMS);
  // The game itself accepts it, and every bot finds its way to its home.
  new Simulation({ random: Math.random, map, characters, houses, items });
  const steps = distancesTo(mapWith(map, village), map.size, square);
  for (let bot = village.firstBot; bot < 300; bot++) { const { x, y } = homeIn(village, bot, square)!; expect(steps[y * map.size + x], botName(bot)).toBeGreaterThanOrEqual(0); }
});
