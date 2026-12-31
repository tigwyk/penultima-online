import { expect, test } from 'vitest';
import { FIXED_ITEMS, Land, NEGLECT_MS, areaOf, landFor, leavesWay } from '../shared/houses.ts';
import { ITEM_KINDS, type ItemKind } from '../shared/items.ts';
import { looksFrom } from '../shared/looks.ts';
import { parseClientMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import type { Direction, Point } from '../shared/tiles.ts';
import { tilesIn } from '../shared/world-map.ts';
import { canStep, neighbour } from '../shared/world.ts';
import { GROUND_MS } from './items.ts';
import { COLLAPSE_GRACE_MS, TICK_MS } from './simulation.ts';
import { item } from './test-fights.ts';
import { ANN, DOORSTEP, FAY, HOUSE, INSIDE, NAMES, SAM, home } from './test-home.ts';

const CRATE = 200;
/** Next to where everyone stands, and not in anyone's way. */
const BESIDE = { x: INSIDE.x - 1, y: INSIDE.y - 1 };
const lies = (id: number, kind: ItemKind, at: Point = BESIDE) => item(id, kind, { owner: null, ...at, expires: GROUND_MS });
const daggers = (count: number, first = 1_000, owner = ANN) => Array.from({ length: count }, (_, i) => item(first + i, 'dagger', { owner }));
const inside = ({ known }: ReturnType<typeof home>, box: number) => [...known.values()].filter(({ bag }) => bag === box).length;

test('a crate is carried, turned, fixed, filled, shared, emptied and released', () => {
  const w = home({ items: [item(CRATE, 'crate', { owner: ANN }), ...daggers(2)] });
  expect(w.put(ANN, 1_000, CRATE)).toBe('loose');
  expect(w.ask(ANN, { type: 'turn', id: CRATE })).toBe('outside');
  w.sim.move(ANN, CRATE, 1, { in: 'ground', ...BESIDE });
  w.run();
  expect(w.put(ANN, 1_000, CRATE)).toBe('loose');
  expect(w.ask(SAM, { type: 'turn', id: CRATE })).toBe('outside');
  for (const turned of [1, 2, 3, 0, 1]) {
    expect(w.ask(ANN, { type: 'turn', id: CRATE })).toBeNull();
    expect(w.known.get(CRATE)!.turned).toBe(turned);
  }
  expect(w.fix(CRATE, 'friends')).toBeNull();
  expect(w.ask(ANN, { type: 'turn', id: CRATE })).toBe('secured');
  expect([w.put(ANN, 1_000, CRATE), w.put(ANN, 1_001, CRATE)]).toEqual([null, null]);
  expect([w.open(SAM, CRATE), w.open(FAY, CRATE), w.take(FAY, 1_000)]).toEqual(['forbidden', null, null]);
  expect(w.take(ANN, CRATE)).toBe('secured');
  expect(w.fix(CRATE, null)).toBe('laden');
  expect(w.fix(CRATE, 'everyone')).toBeNull(); // which only changes for whom it is
  expect([w.open(ANN, CRATE), w.take(ANN, 1_001), w.fix(CRATE, null), w.take(ANN, CRATE)]).toEqual([null, null, null, null]);
  expect(w.known.get(CRATE)).toMatchObject({ owner: ANN, fixed: null, turned: 1 });
});

test.each([['crate', 40], ['chest', 80]] as const)('a %s holds %i things, counting what is in bags', (kind, holds) => {
  const w = home({ house: { size: 'medium' }, items: [lies(CRATE, kind), item(300, 'bag', { owner: ANN }), ...Array.from({ length: 3 }, (_, i) => item(400 + i, 'dagger', { owner: null, bag: 300 })), ...daggers(holds + 1)] });
  expect([w.fix(CRATE, 'owner'), w.open(ANN, CRATE)]).toEqual([null, null]);
  for (let i = 0; i < holds - 3; i++) expect(w.put(ANN, 1_000 + i, CRATE)).toBeNull();
  expect(w.put(ANN, 300, CRATE)).toBe('crateFull'); // four in all
  for (let i = holds - 3; i < holds - 1; i++) expect(w.put(ANN, 1_000 + i, CRATE)).toBeNull();
  expect(w.put(ANN, 300, CRATE)).toBe('crateFull');
  expect(w.put(ANN, 1_000 + holds - 1, CRATE)).toBeNull();
  expect([w.put(ANN, 1_000 + holds, CRATE), inside(w, CRATE)]).toEqual(['crateFull', holds]);
  // What is in it already can be moved about there.
  w.sim.move(ANN, 1_000, 1, { in: 'bag', id: CRATE, at: { x: 5, y: 5 } });
  w.run();
  expect(w.known.get(1_000)).toMatchObject({ bag: CRATE, x: 5, y: 5 });
});

test('a bag inside a full crate takes nothing more, and a crate in a crate stays empty', () => {
  const w = home({ items: [lies(CRATE, 'crate'), item(300, 'bag', { owner: null, bag: CRATE }), item(301, 'crate', { owner: ANN }), ...daggers(38)].map((one) => (one.id === CRATE ? { ...one, fixed: 'owner' as const, expires: null } : one)) });
  expect([w.open(ANN, CRATE), w.put(ANN, 301, CRATE)]).toEqual([null, null]);
  expect(w.put(ANN, 1_000, 301)).toBe('loose');
  for (let i = 0; i < 38; i++) expect(w.put(ANN, 1_000 + i, 300)).toBeNull();
  expect(inside(w, CRATE) + inside(w, 300)).toBe(40);
  const more = home({ items: [...w.known.values(), item(5_000, 'dagger', { owner: ANN })] });
  more.open(ANN, CRATE);
  expect([more.put(ANN, 5_000, 300), more.put(ANN, 5_000, CRATE)]).toEqual(['crateFull', 'crateFull']);
});

test('furniture is fixed only in the own house, not on people, vendors or other furniture, nor in the way', () => {
  const vendor = { id: 1, name: 'Vendor', looks: looksFrom(1), direction: 0 as const, x: BESIDE.x, y: BESIDE.y - 1, idle: false, paid: 1e9, sales: [] };
  const w = home({
    house: { vendors: [vendor] }, at: { [FAY]: { x: INSIDE.x + 1, y: INSIDE.y - 1 } },
    items: [lies(1, 'chair', { x: INSIDE.x + 1, y: INSIDE.y - 1 }), lies(2, 'table', { x: vendor.x, y: vendor.y }), lies(3, 'table'), lies(4, 'chair'), lies(5, 'chest', INSIDE), lies(6, 'chair', DOORSTEP)],
  });
  expect(w.fix(1, 'owner')).toBe('standing');
  expect(w.fix(2, 'owner')).toBe('furnished');
  expect([w.fix(3, 'owner'), w.fix(4, 'owner')]).toEqual([null, 'furnished']);
  expect(w.fix(6, 'owner')).toBe('outside');
  expect([w.fix(4, 'owner', SAM), w.fix(4, 'owner', FAY)]).toEqual(['outside', 'outside']);
  const empty = home({ at: Object.fromEntries(NAMES.map((_, i) => [i + 1, { x: INSIDE.x, y: INSIDE.y - 1 }])), items: [lies(5, 'chest', INSIDE)] });
  expect(empty.fix(5, 'owner')).toBe('blocking');
});

test('nobody walks through fixed furniture, but over what is loose, and everyone reaches across', () => {
  const at = { x: INSIDE.x, y: INSIDE.y - 1 };
  const w = home({ items: [lies(1, 'table', at), item(2, 'dagger', { owner: ANN })] });
  const north = ([0, 1, 2, 3, 4, 5, 6, 7] as Direction[]).find((d) => { const { x, y } = neighbour(INSIDE, d); return x === at.x && y === at.y; })!;
  const step = (who: number) => { w.sim.step(who, north, false, 0); w.run(1_000); return w.placeOf(who); };
  expect(step(SAM)).toEqual(at);
  expect(w.fix(1, 'owner')).toBe('standing');
  w.sim.disconnect(SAM);
  w.run(200_000);
  expect(w.fix(1, 'owner')).toBeNull();
  expect(step(FAY)).toEqual(INSIDE);
  w.sim.move(ANN, 2, 1, { in: 'ground', ...at });
  w.run();
  expect(w.known.get(2)).toMatchObject({ owner: null, ...at });
  w.sim.move(ANN, 2, 1, { in: 'ground', x: INSIDE.x, y: INSIDE.y - 2 }); // behind the table
  w.run();
  expect(w.known.get(2)).toMatchObject({ y: INSIDE.y - 2 });
  // Whoever left the world where the table stands now comes back before the door.
  w.sim.join('Sam');
  w.run();
  expect(w.placeOf(SAM)).toEqual(DOORSTEP);
});

test('however a house is furnished, everyone finds a way from every free tile to the door', () => {
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const change of [{ size: 'small', door: 'S' }, { size: 'small', door: 'E' }, { size: 'medium', door: 'S' }, { size: 'medium', door: 'E' }] as const) {
    for (let round = 0; round < 15; round++) {
      const house = { ...HOUSE, ...change };
      const land = new Land(testMap());
      land.put(house);
      const taken: Point[] = [];
      const isFurnished = ({ x, y }: Point) => taken.some((tile) => tile.x === x && tile.y === y);
      const tiles = tilesIn(areaOf(house));
      for (let i = 0; i < 150; i++) {
        const tile = tiles[Math.floor(random() * tiles.length)]!;
        if (!isFurnished(tile) && leavesWay(land, house, isFurnished, tile)) taken.push(tile);
      }
      expect(taken.length).toBeGreaterThan(5);
      // Walking out of the house, by the rule that the players follow.
      const way = landFor(land, () => true, isFurnished);
      for (const start of tiles.filter((tile) => !isFurnished(tile))) {
        const seen = new Set([`${start.x},${start.y}`]);
        const queue = [start];
        let isOut = false;
        for (const { x, y } of queue) {
          for (const d of [0, 1, 2, 3, 4, 5, 6, 7] as const) {
            if (!canStep(way, { x, y }, d)) continue;
            const next = neighbour({ x, y }, d);
            if (!tiles.some((tile) => tile.x === next.x && tile.y === next.y)) isOut = true;
            else if (!seen.has(`${next.x},${next.y}`)) { seen.add(`${next.x},${next.y}`); queue.push(next); }
          }
        }
        expect(isOut, JSON.stringify({ change, start, taken })).toBe(true);
      }
    }
  }
});

test('furniture counts towards the fixed things of the house', () => {
  const items = [lies(1, 'bag'), ...Array.from({ length: FIXED_ITEMS.small - 1 }, (_, i) => item(1_000 + i, 'dagger', { owner: null, bag: 1 })), lies(2, 'chair')];
  const w = home({ items });
  expect([w.fix(1, 'owner'), w.fix(2, 'owner')]).toEqual([null, 'houseFull']);
});

test('after a collapse a full crate lies there and cannot be taken, but what is in it can', () => {
  const w = home({ graceMs: COLLAPSE_GRACE_MS, house: { paid: 60_000 - NEGLECT_MS }, items: [{ ...lies(CRATE, 'crate'), fixed: 'owner', expires: null, turned: 2 }, item(1, 'dagger', { owner: null, bag: CRATE })] });
  w.run(60_000 + COLLAPSE_GRACE_MS + TICK_MS * 20);
  expect(w.houses.size).toBe(0);
  expect(w.known.get(CRATE)).toMatchObject({ fixed: null, turned: 2, expires: expect.any(Number) });
  expect([w.take(SAM, CRATE), w.open(SAM, CRATE), w.take(SAM, 1), w.take(SAM, CRATE)]).toEqual(['laden', null, null, null]);
});

test('how furniture stands is kept over a restart, and only whole messages are taken', () => {
  const w = home({ items: [lies(1, 'chair')] });
  w.ask(ANN, { type: 'turn', id: 1 });
  const later = w.restart();
  later.join('Ann');
  expect(JSON.stringify(later.tick(w.now() + TICK_MS))).toContain('"turned":1');
  expect(parseClientMessage('{"type":"turn","id":3,"extra":1}')).toEqual({ type: 'turn', id: 3 });
  for (const bad of ['{"type":"turn"}', '{"type":"turn","id":0}', '{"type":"turn","id":1.5}']) expect(parseClientMessage(bad)).toBeNull();
  // The last is dug up, and nobody can move it.
  expect(Object.entries(ITEM_KINDS).filter(([, kind]) => 'furniture' in kind).map(([kind]) => kind)).toEqual(['crate', 'chair', 'table', 'chest', 'kingsarmour', 'treasurechest']);
});
