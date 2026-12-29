/**
 * Makes a new world: wilderness from a seed, with a town in the middle.
 *
 * Usage: node maps/generate.ts --overwrite
 * This replaces maps/world.tmj, including every change made to it by hand.
 */
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import type { TiledMap, TiledTileset } from '../src/shared/world-map.ts';

const SIZE = 256;
const CENTRE = 128;
const SEED = 1997;
/** Inside this distance from the centre there is no wild water, rock or forest. */
const TOWN_RADIUS = 24;
/** Tiled shows the art at its original size, where a tile is this large. */
const TILE = { width: 128, height: 64 };
const IMAGE = 256;
/** Centre of the ground tile within each picture. */
const ANCHOR = { x: 128, y: 209 };
/** How high the first roof layer sits, and each further one above it. Found by trying. */
const WALL_HEIGHT = 106;
const ROOF_RISE = 66;
const ROOF_LAYERS = 3;

// ---- Tiles ----------------------------------------------------------------

interface TileDefinition {
  image: string;
  type: string;
  blocks?: boolean;
  walls?: string;
}

const EDGES = ['N', 'E', 'S', 'W'] as const;
const CORNERS = { N: 'NE', E: 'SE', S: 'SW', W: 'NW' } as const;
const art = (name: string) => `../public/placeholder/tiles/${name}.png`;

/** All four rotations of a picture. */
const turned = (name: string, rest: Omit<TileDefinition, 'image'>) =>
  EDGES.map((edge) => ({ image: art(`${name}_${edge}`), ...rest }));
const wall = (name: string) =>
  EDGES.map((edge) => ({ image: art(`${name}_${edge}`), type: 'wall', walls: edge }));

/** Props that characters can work at. */
const STATIONS: Record<string, string> = { 'Misc C8': 'forge', 'Misc C2': 'anvil', 'Misc B28': 'workbench', 'Misc B60': 'loom' };

/** Add new tiles at the end: a tile's number is its place in this list. */
const TILES: TileDefinition[] = [
  { image: '../public/tiles/water.png', type: 'water', blocks: true },
  ...turned('Ground A2', { type: 'grass' }),
  ...turned('Ground A1', { type: 'dirt' }),
  ...turned('Ground B6', { type: 'dirt' }),
  ...turned('Ground B1', { type: 'gravel' }),
  ...turned('Ground H1', { type: 'paving' }),
  ...turned('Ground F1', { type: 'floor' }),
  ...['Ground A8', 'Ground A9', 'Flora A1', 'Flora A2', 'Flora A3', 'Flora B1']
    .flatMap((name) => turned(name, { type: 'plant' })),
  ...['Tree A1', 'Tree A2', 'Tree A3', 'Tree C1', 'Tree D1', 'Tree D2', 'Tree D3']
    .flatMap((name) => turned(name, { type: 'tree', blocks: true })),
  ...['Stone A1', 'Stone A2', 'Stone A18']
    .flatMap((name) => turned(name, { type: 'rock', blocks: true })),
  ...wall('Wall D9'),
  ...wall('Wall D16'),
  ...EDGES.map((edge) => ({
    image: art(`Wall D10_${edge}`), type: 'wall', walls: CORNERS[edge],
  })),
  ...turned('Wall D6', { type: 'doorway' }),
  ...['Roof C1', 'Roof C6', 'Roof D1', 'Roof D6'].flatMap((name) => turned(name, { type: 'roof' })),
  ...[
    'Misc A9', 'Misc B1', 'Misc B2', 'Misc B5', 'Misc B7', 'Misc B14', 'Misc B17', 'Misc B18',
    'Misc B26', 'Misc B27', 'Misc B28', 'Misc B42', 'Misc B52', 'Misc C2', 'Misc C8', 'Misc E1',
    'Chest A1',
  ].flatMap((name) => turned(name, { type: STATIONS[name] ?? 'prop', blocks: true })),
  ...['Misc B39', 'Misc B40'].flatMap((name) => turned(name, { type: 'rug' })),
  ...turned('Misc B60', { type: STATIONS['Misc B60']!, blocks: true }),
];

const tileNumbers = new Map(TILES.map((tile, i) => [tile.image, i + 1]));

function tile(name: string): number {
  const number = tileNumbers.get(name === 'water' ? '../public/tiles/water.png' : art(name));
  if (!number) throw new Error(`No tile called ${name}`);
  return number;
}

export function makeTileset() {
  return {
    type: 'tileset',
    version: '1.10',
    name: 'tiles',
    columns: 0,
    grid: { orientation: 'isometric', ...TILE },
    margin: 0,
    spacing: 0,
    tilecount: TILES.length,
    tilewidth: IMAGE,
    tileheight: IMAGE,
    // Tiled lines up the left and bottom of a picture with its tile; this moves the anchor to the centre.
    tileoffset: {
      x: TILE.width / 2 - ANCHOR.x,
      y: IMAGE - ANCHOR.y - TILE.height / 2,
    },
    tiles: TILES.map(({ image, type, blocks, walls }, id) => ({
      id,
      image,
      imagewidth: IMAGE,
      imageheight: IMAGE,
      type,
      properties: [
        ...(blocks ? [{ name: 'blocks', type: 'bool', value: true }] : []),
        ...(walls ? [{ name: 'walls', type: 'string', value: walls }] : []),
      ],
    })),
  } satisfies TiledTileset & Record<string, unknown>;
}

// ---- Randomness -----------------------------------------------------------

/** A repeatable random number from 0 to 1 for each place; `salt` gives independent sets. */
function chance(seed: number, salt: number, x: number, y: number): number {
  let h = Math.imul(seed ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ Math.imul(x, 0xc2b2ae35), 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15) ^ Math.imul(y, 0x165667b1), 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 13), 0x85ebca6b);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

/** Smoothly varying randomness from 0 to 1, with hills about `scale` tiles wide. */
function noise(seed: number, salt: number, x: number, y: number, scale: number): number {
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const at = (step: number, layer: number) => {
    const gx = Math.floor(x / step);
    const gy = Math.floor(y / step);
    const fx = smooth(x / step - gx);
    const fy = smooth(y / step - gy);
    const corner = (dx: number, dy: number) => chance(seed, salt * 10 + layer, gx + dx, gy + dy);
    const top = corner(0, 0) * (1 - fx) + corner(1, 0) * fx;
    const bottom = corner(0, 1) * (1 - fx) + corner(1, 1) * fx;
    return top * (1 - fy) + bottom * fy;
  };
  return at(scale, 0) * 0.6 + at(scale / 2, 1) * 0.3 + at(scale / 4, 2) * 0.1;
}

// ---- The world ------------------------------------------------------------

export function generate(seed: number) {
  const names = [
    'ground', 'detail', 'walls-back', 'things', 'walls-front',
    ...Array.from({ length: ROOF_LAYERS }, (_, i) => `roof-${i + 1}`),
  ];
  const layers = new Map(names.map((name) => [name, new Array<number>(SIZE * SIZE).fill(0)]));
  const areas: { name: string; type: string; x: number; y: number; width: number; height: number; limit?: number; hunts?: [wolf: number, deer: number] }[] = [];

  const put = (layer: string, x: number, y: number, name: string | null) => {
    layers.get(layer)![y * SIZE + x] = name === null ? 0 : tile(name);
  };
  const turn = (salt: number, x: number, y: number) =>
    EDGES[Math.floor(chance(seed, salt, x, y) * 4)]!;
  const pick = (salt: number, x: number, y: number, options: string[]) =>
    options[Math.floor(chance(seed, salt, x, y) * options.length)]!;

  // Wilderness
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      put('ground', x, y, `Ground A2_${turn(1, x, y)}`);
      const fromTown = Math.hypot(x - CENTRE, y - CENTRE) - TOWN_RADIUS;
      if (fromTown < 0) continue;
      // Fades the wilderness in, so that the town has open land around it.
      const wild = Math.min(1, fromTown / 12);
      const wet = noise(seed, 1, x, y, 40) * wild;
      const rocky = noise(seed, 2, x, y, 32) * wild;
      const forest = noise(seed, 3, x, y, 28) * wild;
      const roll = chance(seed, 2, x, y);
      if (wet > 0.66) {
        put('ground', x, y, 'water');
      } else if (rocky > 0.64) {
        put('ground', x, y, `Ground B1_${turn(3, x, y)}`);
        if (roll < 0.22) {
          put('things', x, y, `${pick(4, x, y, ['Stone A1', 'Stone A2', 'Stone A18'])}_${turn(5, x, y)}`);
        }
      } else if (roll < Math.max(0.01, (forest - 0.45) * 1.1)) {
        const cold = noise(seed, 4, x, y, 60) > 0.5;
        const kinds = cold
          ? ['Tree D1', 'Tree D2', 'Tree D3']
          : ['Tree A1', 'Tree A1', 'Tree A2', 'Tree A2', 'Tree A3', 'Tree A3', 'Tree C1'];
        put('things', x, y, `${pick(4, x, y, kinds)}_${turn(5, x, y)}`);
      } else if (roll > 0.93) {
        const plants = ['Ground A8', 'Ground A9', 'Flora A1', 'Flora A2', 'Flora A3', 'Flora B1'];
        put('detail', x, y, `${pick(4, x, y, plants)}_${turn(5, x, y)}`);
      }
    }
  }

  const clear = (x: number, y: number) => {
    put('things', x, y, null);
    put('detail', x, y, null);
  };
  const dirt = (x: number, y: number) => {
    clear(x, y);
    put('ground', x, y, `${pick(6, x, y, ['Ground A1', 'Ground A1', 'Ground B6'])}_${turn(7, x, y)}`);
  };

  // Roads to all four edges, three tiles wide. They bend outside town by at most one tile per step,
  // and cross water, so every part of the map they touch can be reached.
  for (const outward of [-1, 1]) {
    for (const salt of [5, 6]) {
      let bend = 0;
      for (let out = 0; ; out++) {
        const along = CENTRE + outward * out;
        if (along < 0 || along >= SIZE) break;
        const wanted = out < TOWN_RADIUS
          ? 0 : (noise(seed, salt, along, outward, 48) - 0.5) * 60 * Math.min(1, (out - TOWN_RADIUS) / 40);
        bend += Math.max(-1, Math.min(1, Math.round(wanted) - bend));
        for (let side = -1; side <= 1; side++) {
          const across = CENTRE + bend + side;
          if (salt === 5) dirt(along, across);
          else dirt(across, along);
        }
      }
    }
  }

  /** Fills a rectangle, given by its first and last tiles. */
  const fill = (x0: number, y0: number, x1: number, y1: number, each: (x: number, y: number) => void) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) each(x, y);
  };

  /** A house with a hipped roof. Width and height must be even, and the door is on the S or E side. */
  const building = (
    name: string, x0: number, y0: number, width: number, height: number,
    door: { side: 'S' | 'E'; at: number }, roof: 'C' | 'D',
  ) => {
    areas.push({ name, type: 'building', x: x0, y: y0, width, height });
    const isDoor = (x: number, y: number, side: string) =>
      door.side === side && (side === 'S' ? x : y) === door.at;
    fill(x0, y0, x0 + width - 1, y0 + height - 1, (x, y) => {
      clear(x, y);
      put('ground', x, y, 'Ground F1_N');
      const north = y - y0;
      const west = x - x0;
      const south = height - 1 - north;
      const east = width - 1 - west;
      const straight = (edge: string, place: number) =>
        isDoor(x, y, edge) ? `Wall D6_${edge}` : `Wall ${place % 2 ? 'D16' : 'D9'}_${edge}`;

      if (north === 0 && west === 0) put('walls-back', x, y, 'Wall D10_W');
      else if (north === 0) put('walls-back', x, y, straight('N', west));
      else if (west === 0) put('walls-back', x, y, straight('W', north));

      if (south === 0 && east === 0) put('walls-front', x, y, 'Wall D10_E');
      else if (south === 0) put('walls-front', x, y, straight('S', west));
      else if (east === 0) put('walls-front', x, y, straight('E', north));

      // Each ring of roof tiles sits one layer above the ring outside it.
      const ring = Math.min(north, south, west, east);
      const n = north === ring;
      const s = south === ring;
      const w = west === ring;
      const e = east === ring;
      const piece = n && e ? '6_N' : s && e ? '6_E' : s && w ? '6_S' : n && w ? '6_W'
        : n ? '1_N' : e ? '1_E' : s ? '1_S' : '1_W';
      put(`roof-${ring + 1}`, x, y, `Roof ${roof}${piece}`);
    });
  };

  // Town: a square with a well, and six buildings around it
  fill(123, 123, 133, 133, (x, y) => {
    clear(x, y);
    put('ground', x, y, `Ground H1_${turn(8, x, y)}`);
  });
  const props: [x: number, y: number, name: string][] = [
    [128, 128, 'Misc B42_S'], // well
    [124, 131, 'Misc B17_E'], [124, 125, 'Misc B14_E'], [132, 124, 'Misc B18_S'], // market stalls
    [126, 122, 'Misc B52_S'], [135, 126, 'Misc B26_S'],
  ];

  building('inn', 115, 113, 8, 6, { side: 'S', at: 119 }, 'C');
  fill(119, 119, 119, 122, dirt);
  fill(119, 122, 122, 124, dirt);
  props.push(
    [116, 113, 'Misc B7_N'], [118, 113, 'Misc B7_N'], [120, 113, 'Misc B7_N'], [122, 113, 'Misc B7_N'],
    [115, 116, 'Misc B27_W'], [115, 118, 'Misc A9_S'], [122, 117, 'Misc B1_S'], [122, 118, 'Misc A9_S'],
  );
  put('detail', 119, 116, 'Misc B39_N');

  building('smithy', 111, 130, 4, 6, { side: 'E', at: 132 }, 'D');
  fill(115, 130, 122, 132, dirt);
  props.push(
    [111, 130, 'Misc C8_S'], [113, 131, 'Misc C2_S'], [111, 134, 'Misc B2_S'],
    [116, 134, 'Misc B5_S'], [116, 129, 'Misc E1_S'],
  );

  building('workshop', 111, 122, 6, 4, { side: 'S', at: 113 }, 'C');
  fill(113, 126, 113, 126, dirt);
  props.push([112, 122, 'Misc B28_S'], [114, 122, 'Misc B60_S'], [116, 122, 'Misc B2_S'], [111, 125, 'Misc A9_S']);

  building('healer', 137, 119, 6, 4, { side: 'S', at: 139 }, 'D');
  fill(139, 123, 139, 126, dirt);
  props.push([138, 119, 'Misc B7_N'], [140, 119, 'Misc B7_N'], [142, 120, 'Chest A1_E'], [142, 122, 'Misc B1_S']);

  building('bank', 130, 116, 6, 4, { side: 'S', at: 132 }, 'C');
  fill(132, 120, 132, 122, dirt);
  props.push([131, 116, 'Chest A1_N'], [133, 116, 'Chest A1_N'], [135, 116, 'Misc B2_S'], [135, 118, 'Chest A1_E'], [130, 118, 'Misc A9_S']);

  building('shop', 137, 132, 6, 4, { side: 'S', at: 139 }, 'C');
  fill(139, 136, 139, 137, dirt);
  fill(134, 130, 135, 137, dirt);
  fill(136, 137, 138, 137, dirt);
  props.push(
    [137, 132, 'Misc B2_S'], [138, 132, 'Misc B1_S'], [140, 132, 'Chest A1_N'], [142, 133, 'Misc A9_S'],
    [142, 135, 'Misc B2_S'],
  );
  put('detail', 140, 134, 'Misc B40_N');

  for (const [x, y, name] of props) put('things', x, y, name);
  areas.push({ name: 'shopkeeper', type: 'shopkeeper', x: 139, y: 132, width: 1, height: 1 });
  areas.push({ name: 'healer', type: 'healer', x: 139, y: 119, width: 1, height: 1 });
  areas.push({ name: 'banker', type: 'banker', x: 132, y: 116, width: 1, height: 1 });
  areas.push({ name: 'forester', type: 'forester', x: 134, y: 124, width: 1, height: 1 });
  areas.push({ name: 'arrivals', type: 'spawn', x: 125, y: 129, width: 7, height: 4 });

  // Wide enough that a newcomer can find one skeleton away from the others, and none near the rock
  // straight up from the square. Knights live in three corners of the world.
  for (const [x, y] of [[48, 96], [32, 48], [128, 40], [152, 0], [176, 96], [192, 168], [112, 176], [64, 176]] as const) {
    areas.push({ name: 'skeleton', type: 'monsters', x, y, width: 32, height: 32, limit: 10 });
  }
  for (const [x, y] of [[4, 8], [228, 8], [228, 228]] as const) {
    areas.push({ name: 'knight', type: 'monsters', x, y, width: 24, height: 24, limit: 5 });
  }
  // Harmless animals around the town. Wolves live in the thickest forest and bears at the edge of the world, both out of sight of
  // everything a newcomer is sent to.
  for (const [name, limit, x, y, width, height] of [
    ['chicken', 6, 146, 112, 14, 14], ['chicken', 6, 95, 126, 14, 14],
    ['sheep', 8, 146, 130, 20, 16], ['sheep', 8, 112, 141, 20, 14],
    ['boar', 5, 80, 118, 14, 20], ['boar', 5, 144, 150, 18, 18],
    ['deer', 8, 144, 84, 28, 24], ['deer', 8, 166, 148, 24, 19],
    ['wolf', 8, 161, 40, 28, 28], ['wolf', 6, 200, 40, 24, 24], ['wolf', 6, 88, 232, 32, 22],
    ['bear', 4, 230, 48, 24, 24], ['bear', 4, 2, 152, 20, 18], ['bear', 4, 228, 176, 24, 24],
  ] as const) areas.push({ name, type: 'monsters', x, y, width, height, limit });
  const idOf = (monster: string) => areas.findIndex(({ name }) => name === monster) + 1;
  areas.push({ name: 'hungry wolves', type: 'hunting-ground', x: 161, y: 40, width: 28, height: 55, hunts: [idOf('wolf'), idOf('deer')] });

  const tileLayers = [...layers].map(([name, data], i) => ({
    type: 'tilelayer' as const,
    id: i + 1,
    name,
    x: 0,
    y: 0,
    width: SIZE,
    height: SIZE,
    opacity: 1,
    visible: true,
    ...(name.startsWith('roof-') && {
      offsety: -(WALL_HEIGHT + (Number(name.slice(5)) - 1) * ROOF_RISE),
    }),
    data,
  }));
  const map = {
    type: 'map',
    version: '1.10',
    orientation: 'isometric',
    renderorder: 'right-down',
    infinite: false,
    width: SIZE,
    height: SIZE,
    tilewidth: TILE.width,
    tileheight: TILE.height,
    nextlayerid: tileLayers.length + 2,
    nextobjectid: areas.length + 1,
    tilesets: [{ firstgid: 1, source: 'tiles.tsj' }],
    layers: [...tileLayers, {
      type: 'objectgroup' as const,
      id: tileLayers.length + 1,
      name: 'areas',
      draworder: 'topdown',
      x: 0,
      y: 0,
      opacity: 1,
      visible: true,
      objects: areas.map(({ x, y, width, height, limit, hunts, ...area }, i) => ({
        id: i + 1,
        ...area,
        rotation: 0,
        visible: true,
        x: x * TILE.height,
        y: y * TILE.height,
        width: width * TILE.height,
        height: height * TILE.height,
        ...(limit && { properties: [{ name: 'limit', type: 'int', value: limit }] }),
        ...(hunts && { properties: [{ name: 'wolf', type: 'object', value: hunts[0] }, { name: 'deer', type: 'object', value: hunts[1] }] }),
      })),
    }],
  };
  return map satisfies TiledMap;
}

/** JSON with each row of the map on its own line, so that changes can be compared. */
function format(map: ReturnType<typeof generate>): string {
  const text = JSON.stringify(
    map, (key, value) => (key === 'data' ? `rows:${value.join(',')}` : value), 1,
  );
  return `${text.replace(/"rows:([\d,]*)"/g, (_, data: string) => {
    const numbers = data.split(',');
    const rows = Array.from({ length: SIZE }, (_, y) => numbers.slice(y * SIZE, (y + 1) * SIZE).join(','));
    return `[${rows.join(',\n')}]`;
  })}\n`;
}

if (import.meta.main) {
  const target = new URL('./world.tmj', import.meta.url);
  if (existsSync(target) && !process.argv.includes('--overwrite')) {
    console.error('maps/world.tmj already exists and may have been edited by hand.\n'
      + 'To throw those edits away and start again, add --overwrite.');
    process.exit(1);
  }
  await writeFile(new URL('./tiles.tsj', import.meta.url), `${JSON.stringify(makeTileset(), null, 1)}\n`);
  await writeFile(target, format(generate(SEED)));
  console.log('Wrote maps/world.tmj and maps/tiles.tsj');
}
