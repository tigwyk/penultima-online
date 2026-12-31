import { expect, test } from 'vitest';
import { loadMap } from '../server/load-map.ts';
import { START, placesOf, settingsFrom, showsLawless } from './radar.ts';

test('the crypt and the land above it are different places, and holes in the ground are none', async () => {
  const map = await loadMap();
  const places = placesOf(map);
  const at = ({ x, y }: { x: number; y: number }) => places[y * map.size + x];
  const [above, below] = map.areas.filter(({ kind }) => kind === 'stairs').sort((a, b) => a.x - b.x);
  expect(at(map.shopkeeper!)).toBe(at(above!));
  expect(at(below!)).toBeGreaterThan(0);
  expect(at(below!)).not.toBe(at(above!));
  expect(at({ x: 270, y: 270 })).toBe(0);
  // All of the crypt is one place, also where nobody can walk.
  const throne = map.spawnAreas.find(({ monster }) => monster === 'lich')!;
  expect(at(throne)).toBe(at(below!));
});

test('what the browser remembers is used if it makes sense, and otherwise the radar starts as if new', () => {
  expect(settingsFrom(null, false)).toEqual({ ...START, open: true });
  expect(settingsFrom(null, true)).toEqual({ ...START, open: false });
  const kept = { open: false, zoom: 2, at: { x: 30, y: 40 } };
  expect(settingsFrom(JSON.stringify(kept), false)).toEqual(kept);
  for (const broken of ['', '{', 'null', '7', '{"open":"yes","zoom":9,"at":{"x":"1"}}', '{"zoom":0.5,"at":{"x":null,"y":2}}']) {
    expect(settingsFrom(broken, false)).toEqual({ ...START, open: true });
  }
});

test('the radar says so as soon as it shows any of the Lawless Lands, but not in the crypt', async () => {
  const map = await loadMap();
  const places = placesOf(map);
  const bridge = { x: map.border!.x + 1, y: map.border!.y };
  const north = { x: bridge.x, y: bridge.y - 40 };
  expect(showsLawless(map, places, bridge, 25)).toBe(true);
  expect(showsLawless(map, places, north, 25)).toBe(false);
  expect(showsLawless(map, places, north, 50)).toBe(true);
  const throne = map.spawnAreas.find(({ monster }) => monster === 'lich')!;
  expect(showsLawless(map, places, { x: throne.x + 5, y: throne.y + 5 }, 100)).toBe(false);
});
