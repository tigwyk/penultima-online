/**
 * Makes a new world: regions with a coast around them, from a seed, with a town in the middle.
 *
 * Usage: node maps/generate.ts --overwrite
 * This replaces maps/world.tmj, including every change made to it by hand.
 */
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { TOWN_STYLES, piecesOf, roofLift, type DoorSide } from '../src/shared/houses.ts';
import { contains, type TiledMap, type TiledTileset } from '../src/shared/world-map.ts';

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
  // Only for the houses of players, which are not part of the map
  ...['Wall C1', 'Wall C4', 'Wall F9', 'Wall F16'].flatMap(wall),
  ...['Wall C2', 'Wall F10'].flatMap((name) => EDGES.map((edge) => ({ image: art(`${name}_${edge}`), type: 'wall', walls: CORNERS[edge] }))),
  ...['Wall C6', 'Wall F6', 'Door A2'].flatMap((name) => turned(name, { type: 'doorway' })),
  ...['Roof F1', 'Roof F6'].flatMap((name) => turned(name, { type: 'roof' })),
  ...turned('Ground C3', { type: 'dirt' }),
  ...['Ground A18', 'Ground J1'].flatMap((name) => turned(name, { type: 'plant' })),
  ...['Tree E1', 'Tree E3'].flatMap((name) => turned(name, { type: 'tree', blocks: true })),
  ...turned('Stone A10', { type: 'rock', blocks: true }),
  ...['Stone A13', 'Stone A14', 'Stone A15', 'Stone A4', 'Stone A5'].flatMap((name) => turned(name, { type: 'prop', blocks: true })),
  ...turned('Door A1', { type: 'doorway' }),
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

// ---- The shape of the land ------------------------------------------------

type Place = [x: number, y: number];

/** How far a point is from a line through these places. */
function fromLine(places: readonly Place[], x: number, y: number): number {
  return Math.min(...places.slice(1).map(([bx, by], i) => {
    const [ax, ay] = places[i]!;
    const along = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2);
    const t = Math.max(0, Math.min(1, along));
    return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
  }));
}

/** Goes around the land south of the town where newcomers hunt, so that the bridge at its tip is the only way on. */
const STRAIT: Place[] = [[-10, 160], [40, 164], [84, 174], [98, 200], [112, 216], [145, 216], [158, 202], [172, 184], [212, 178], [266, 172]];
/** Mountains too steep to cross, except where a road does. */
const RIDGES: Place[][] = [[[0, 44], [30, 40], [62, 46], [84, 38], [104, 16], [104, 0]], [[60, 78], [76, 62], [84, 38]]];
/** Where the sea cuts into the coast. */
const BAYS = [[108, 0, 13], [255, 100, 13], [255, 200, 8], [0, 84, 10], [92, 255, 12], [170, 255, 11], [0, 0, 16], [255, 255, 18], [0, 255, 18], [255, 0, 14]] as const;
const LAKE = { x: 206, y: 216, width: 24, height: 13 };
/** Straight ones do not bend. All start at the end of a street of the town or on another road. */
const ROADS: { places: Place[]; straight?: boolean }[] = [
  { places: [[128, 104], [134, 72], [138, 36], [170, 24], [206, 24]] }, // to the graveyard
  { places: [[132, 76], [104, 66], [74, 54], [56, 30], [34, 22]] }, // through the pass into the crags
  { places: [[152, 128], [184, 136], [212, 122], [238, 124]] }, // to the east coast
  { places: [[104, 128], [70, 138], [44, 126], [16, 130]] }, // to the west coast
  { places: [[128, 152], [124, 178], [128, 204]] },
  { places: [[128, 204], [128, 228]], straight: true }, // the bridge
  { places: [[128, 228], [100, 232], [64, 214], [30, 206]] },
  { places: [[128, 228], [160, 234], [182, 204], [206, 196], [232, 200]] },
];

/** Later ones lie on top of earlier ones. The same rectangles tell players where they are. */
const REGIONS = [
  { name: 'Fallowmead', x: 0, y: 0, width: SIZE, height: 174 },
  { name: 'Emberwood', x: 178, y: 72, width: 78, height: 100 },
  { name: 'The Hushwood', x: 120, y: 0, width: 136, height: 84 },
  { name: 'Greymantle Crags', x: 0, y: 0, width: 112, height: 80 },
  { name: 'Kingsrest', x: 186, y: 0, width: 70, height: 40 },
  { name: 'The Withered Wood', x: 0, y: 178, width: 92, height: 78 },
  { name: 'Old Varrow', x: 100, y: 220, width: 64, height: 36 },
  { name: 'Hollow Mere', x: 164, y: 180, width: 92, height: 76 },
] as const;
type Region = (typeof REGIONS)[number]['name'];

/** What grows and lies about: the share of tiles with something on them, at least and where forest is thickest. */
const GROWTH: Record<Exclude<Region, 'Fallowmead'>, { least: number; most: number; things: string[]; cover?: string; ground?: string }> = {
  Emberwood: { least: 0.004, most: 0.3, things: ['Tree C1', 'Tree C1', 'Tree C1', 'Tree A2'], cover: 'Ground J1' },
  'The Hushwood': { least: 0.004, most: 0.27, things: ['Tree D1', 'Tree D2', 'Tree D3'] },
  'Greymantle Crags': { least: 0.004, most: 0.12, things: ['Tree D2', 'Tree E1'] },
  Kingsrest: { least: 0.08, most: 0.14, things: ['Stone A13', 'Stone A4', 'Stone A5', 'Stone A15', 'Stone A13', 'Stone A14', 'Tree E1', 'Tree E3'], ground: 'Ground C3' },
  'The Withered Wood': { least: 0.004, most: 0.3, things: ['Tree E1', 'Tree E1', 'Tree E3'], cover: 'Ground A18', ground: 'Ground C3' },
  'Old Varrow': { least: 0.02, most: 0.05, things: ['Tree E3', 'Stone A10'], ground: 'Ground B6' },
  'Hollow Mere': { least: 0.004, most: 0.2, things: ['Tree A1', 'Tree A2', 'Tree A3', 'Tree D2'] },
};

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

  const inland = (x: number, y: number) => Math.min(x, y, SIZE - 1 - x, SIZE - 1 - y, ...BAYS.map(([bx, by, reach]) => Math.hypot(x - bx, y - by) - reach)) - 2
    - Math.max(0, noise(seed, 7, x, y, 44) - 0.46) * 44 - noise(seed, 16, x, y, 14) * 4;
  const strait = (x: number, y: number) => fromLine(STRAIT, x, y) < 4 + noise(seed, 8, x, y, 14) * 4;

  // Roads, three tiles wide, are planned first, because lakes and mountains give way to them.
  const road = new Set<number>();
  const beside = new Set<number>();
  const mark = (into: Set<number>, x: number, y: number, reach: number) => {
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) into.add((y + dy) * SIZE + x + dx);
  };
  ROADS.forEach(({ places, straight }, salt) => places.slice(1).forEach(([bx, by], i) => {
    const [ax, ay] = places[i]!;
    const length = Math.hypot(bx - ax, by - ay);
    for (let at = 0; at <= length; at += 0.5) {
      const bend = straight ? 0 : (noise(seed, 20 + salt, at + i * 100, 0, 24) - 0.5) * 16 * Math.sin((at / length) * Math.PI);
      const x = Math.round(ax + ((bx - ax) * at - (by - ay) * bend) / length);
      const y = Math.round(ay + ((by - ay) * at + (bx - ax) * bend) / length);
      mark(road, x, y, 1);
      mark(beside, x, y, 4);
    }
  }));

  // Wilderness
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      put('ground', x, y, `Ground A2_${turn(1, x, y)}`);
      const fromCentre = Math.hypot(x - CENTRE, y - CENTRE);
      const fromTown = fromCentre - TOWN_RADIUS;
      if (fromTown < 0) continue;
      // Fades the wilderness in, so that the town has open land around it.
      const wild = Math.min(1, fromTown / 12);
      // The old lakes and rocks around the town, where newcomers go, end where the regions begin.
      const near = Math.max(0, Math.min(1, (84 - fromCentre) / 24));
      const wet = noise(seed, 1, x, y, 40) * wild * near;
      const rocky = noise(seed, 2, x, y, 32) * wild;
      const forest = noise(seed, 3, x, y, 28) * wild;
      const roll = chance(seed, 2, x, y);
      // Uneven borders between regions.
      const [wx, wy] = [x + (noise(seed, 9, x, y, 20) - 0.5) * 22, y + (noise(seed, 10, x, y, 20) - 0.5) * 22];
      const region = near > 0.5 ? 'Fallowmead' : REGIONS.findLast((r) => contains(r, { x: wx, y: wy }))?.name ?? 'Fallowmead';
      const isBeside = beside.has(y * SIZE + x);
      const ridge = Math.min(...RIDGES.map((places) => fromLine(places, x, y))) + (noise(seed, 11, x, y, 10) - 0.5) * 5;
      const lake = Math.hypot((x - LAKE.x) / LAKE.width, (y - LAKE.y) / LAKE.height) + (noise(seed, 12, x, y, 16) - 0.5) * 0.7;
      const rock = () => put('things', x, y, `${pick(4, x, y, ['Stone A1', 'Stone A2', 'Stone A18'])}_${turn(5, x, y)}`);
      if (inland(x, y) < 0 || strait(x, y) || ((wet > 0.66 || lake < 1) && !isBeside)) {
        put('ground', x, y, 'water');
      } else if (ridge < 5.5 || rocky > (region === 'Greymantle Crags' ? 0.6 : near > 0 ? 0.64 : region === 'The Withered Wood' ? 0.76 : 0.7)) {
        put('ground', x, y, `Ground B1_${turn(3, x, y)}`);
        if (ridge < 3.5 && !isBeside) put('things', x, y, `${pick(4, x, y, ['Stone A2', 'Stone A10'])}_${turn(5, x, y)}`);
        else if (roll < 0.22) rock();
      } else if (region === 'Fallowmead') {
        if (roll < (near > 0 ? Math.max(0.01, (forest - 0.45) * 1.1) : Math.max(0.004, (forest - 0.55) * 2))) {
          const cold = noise(seed, 4, x, y, 60) > 0.5;
          const kinds = cold
            ? ['Tree D1', 'Tree D2', 'Tree D3']
            : ['Tree A1', 'Tree A1', 'Tree A2', 'Tree A2', 'Tree A3', 'Tree A3', 'Tree C1'];
          put('things', x, y, `${pick(4, x, y, kinds)}_${turn(5, x, y)}`);
        } else if (roll > 0.93) {
          const plants = ['Ground A8', 'Ground A9', 'Flora A1', 'Flora A2', 'Flora A3', 'Flora B1'];
          put('detail', x, y, `${pick(4, x, y, plants)}_${turn(5, x, y)}`);
        }
      } else {
        const { least, most, things, cover, ground } = GROWTH[region];
        const patch = noise(seed, 13, x, y, 12);
        if (ground && patch < (cover ? 0.24 : 0.5)) put('ground', x, y, `${ground}_${turn(3, x, y)}`);
        if (cover && patch > 0.42) put('detail', x, y, `${cover}_${turn(6, x, y)}`);
        if (roll < Math.max(least, Math.min(most, (forest - 0.5) * most * 8))) put('things', x, y, `${pick(4, x, y, things)}_${turn(5, x, y)}`);
        else if (!cover && !ground && roll > 0.93) put('detail', x, y, `${pick(4, x, y, ['Ground A8', 'Ground A9', 'Flora A2'])}_${turn(5, x, y)}`);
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

  // The streets of the town, and the roads they lead to
  for (let out = -TOWN_RADIUS; out <= TOWN_RADIUS; out++) {
    mark(road, CENTRE + out, CENTRE, 1);
    mark(road, CENTRE, CENTRE + out, 1);
  }
  for (const index of road) {
    const [x, y] = [index % SIZE, Math.floor(index / SIZE)];
    if (strait(x, y)) put('ground', x, y, 'Ground F1_E');
    else dirt(x, y);
  }

  /** Fills a rectangle, given by its first and last tiles. */
  const fill = (x0: number, y0: number, x1: number, y1: number, each: (x: number, y: number) => void) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) each(x, y);
  };

  /** A house with a hipped roof. Width and height must be even, and the door is on the S or E side. */
  const building = (
    name: string, x0: number, y0: number, width: number, height: number,
    door: { side: DoorSide; at: number }, roof: keyof typeof TOWN_STYLES,
  ) => {
    const area = { x: x0, y: y0, width, height };
    areas.push({ name, type: 'building', ...area });
    fill(x0, y0, x0 + width - 1, y0 + height - 1, clear);
    for (const { x, y, layer, picture } of piecesOf(area, TOWN_STYLES[roof], door)) put(layer, x, y, picture);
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

  // What is left of Old Varrow: floors with holes, and pieces of wall
  for (const [x0, y0, x1, y1] of [[112, 226, 120, 232], [136, 226, 146, 233], [116, 237, 123, 243], [138, 238, 147, 243]] as const) {
    fill(x0, y0, x1, y1, (x, y) => {
      if (road.has(y * SIZE + x) || inland(x, y) < 0 || strait(x, y)) return;
      clear(x, y);
      if (chance(seed, 14, x, y) < 0.75) put('ground', x, y, `Ground H1_${turn(8, x, y)}`);
      if (chance(seed, 15, x, y) > 0.6) return;
      if (y === y0) put('walls-back', x, y, 'Wall D9_N');
      else if (x === x0) put('walls-back', x, y, 'Wall D9_W');
      else if (y === y1) put('walls-front', x, y, 'Wall D9_S');
      else if (x === x1) put('walls-front', x, y, 'Wall D9_E');
    });
  }

  for (const [x, y, name] of props) put('things', x, y, name);
  areas.push({ name: 'shopkeeper', type: 'shopkeeper', x: 139, y: 132, width: 1, height: 1 });
  areas.push({ name: 'healer', type: 'healer', x: 139, y: 119, width: 1, height: 1 });
  areas.push({ name: 'banker', type: 'banker', x: 132, y: 116, width: 1, height: 1 });
  areas.push({ name: 'forester', type: 'forester', x: 134, y: 124, width: 1, height: 1 });
  areas.push({ name: 'arrivals', type: 'spawn', x: 125, y: 129, width: 7, height: 4 });

  // Wide enough that a newcomer can find one skeleton away from the others, and none near the rock
  // straight up from the square. Knights live in the far crags, the graveyard and beyond the lake.
  // The one newcomers go to is the largest, and the one in Old Varrow keeps away from the bridge.
  for (const [x, y, width = 26, height = 26] of [
    [78, 10], [20, 50], [130, 44], [188, 10], [186, 98], [110, 232, 40, 16], [112, 176, 32, 32], [46, 190],
  ] as [x: number, y: number, width?: number, height?: number][]) {
    areas.push({ name: 'skeleton', type: 'monsters', x, y, width, height, limit: 10 });
  }
  for (const [x, y] of [[18, 14], [220, 14], [222, 186]] as const) {
    areas.push({ name: 'knight', type: 'monsters', x, y, width: 20, height: 20, limit: 5 });
  }
  // Harmless animals around the town. Wolves live in the thickest forest and bears at the edge of the world, both out of sight of
  // everything a newcomer is sent to.
  for (const [name, limit, x, y, width, height] of [
    ['chicken', 6, 146, 112, 14, 14], ['chicken', 6, 95, 126, 14, 14],
    ['sheep', 8, 146, 130, 20, 16], ['sheep', 8, 112, 141, 20, 14],
    ['boar', 5, 80, 118, 14, 20], ['boar', 5, 144, 150, 18, 18],
    ['deer', 8, 144, 84, 28, 24], ['deer', 8, 166, 148, 24, 19],
    ['wolf', 8, 161, 40, 28, 28], ['wolf', 6, 200, 42, 24, 24], ['wolf', 6, 50, 222, 26, 22],
    ['bear', 4, 224, 66, 20, 20], ['bear', 4, 12, 212, 20, 20], ['bear', 4, 192, 230, 20, 18],
  ] as const) areas.push({ name, type: 'monsters', x, y, width, height, limit });
  const idOf = (monster: string) => areas.findIndex(({ name }) => name === monster) + 1;
  areas.push({ name: 'hungry wolves', type: 'hunting-ground', x: 161, y: 40, width: 28, height: 55, hunts: [idOf('wolf'), idOf('deer')] });

  for (const region of REGIONS) areas.push({ type: 'region', ...region });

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
      offsety: -roofLift(Number(name.slice(5)) - 1),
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
