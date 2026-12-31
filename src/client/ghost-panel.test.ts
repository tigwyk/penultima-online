import { expect, test } from 'vitest';
import { loadMap } from '../server/load-map.ts';
import { guideOver, helperFor, way } from './ghost-panel.ts';

test('a ghost is sent to the healer or the hermit, whoever is closer, and a murderer always to the hermit', async () => {
  const map = await loadMap();
  const north = { x: map.spawn.x, y: map.spawn.y };
  const south = { x: map.hermit!.x, y: map.hermit!.y + 10 };
  expect(helperFor(map, north, false)).toBe(map.healer);
  expect(helperFor(map, south, false)).toBe(map.hermit);
  expect(helperFor(map, north, true)).toBe(map.hermit);
  expect(helperFor({ healer: map.healer, hermit: null }, south, true)).toBeNull();
});

test('a ghost is led to the stairs when the healer or its remains are beyond them, and straight there otherwise', async () => {
  const map = await loadMap();
  const guide = guideOver(map);
  const [above, below] = map.areas.filter(({ kind }) => kind === 'stairs').sort((a, b) => a.x - b.x);
  const throne = map.spawnAreas.find(({ monster }) => monster === 'lich')!;
  const inside = { x: throne.x + 5, y: throne.y + 5 };
  const graveyard = map.stairsAt(below!)!;
  expect(guide(inside, map.healer!)).toBe(`beyond the stairs ${way(inside, below!)}`);
  expect(guide(graveyard, inside)).toBe(`beyond the stairs ${way(graveyard, above!)}`);
  expect(guide(graveyard, map.healer!)).toBe(way(graveyard, map.healer!));
  expect(guide(map.stairsAt(above!)!, inside)).toBe(way(map.stairsAt(above!)!, inside));
});
