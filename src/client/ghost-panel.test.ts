import { expect, test } from 'vitest';
import { loadMap } from '../server/load-map.ts';
import { guideOver, way } from './ghost-panel.ts';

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
