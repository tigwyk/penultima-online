/**
 * Makes a new world: regions with a coast around them, from a seed, with a town in the middle.
 *
 * Usage: node maps/generate.ts --overwrite
 * This replaces maps/world.tmj, including every change made to it by hand.
 */
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { braziersOf, middleOf } from '../src/shared/altar.ts';
import { TOWN_STYLES, piecesOf, roofLift, type DoorSide } from '../src/shared/houses.ts';
import { WorldMap, contains, tilesIn, type Breakable, type TiledMap, type TiledTileset } from '../src/shared/world-map.ts';
import { distancesTo } from '../src/shared/world.ts';

/** Of the land. The map is larger: what is under the ground lies beyond it. */
export const SIZE = 256;
const MAP_SIZE = 340;
const CENTRE = 128;
export const SEED = 1997;
/** Inside this distance from the centre there is no wild water, rock or forest. */
const TOWN_RADIUS = 24;
/** The Lawless Lands begin in the middle of the bridge. */
const BORDER = { x: 127, y: 215 };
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
/** Pictures of the dungeon pack are in a folder of their own, because many are called the same as others. */
const art = (name: string) => `../public/placeholder/${name.startsWith('dungeon/') ? name : `tiles/${name}`}.png`;

/** All four rotations of a picture. */
const turned = (name: string, rest: Omit<TileDefinition, 'image'>) =>
  EDGES.map((edge) => ({ image: art(`${name}_${edge}`), ...rest }));
const wall = (name: string) =>
  EDGES.map((edge) => ({ image: art(`${name}_${edge}`), type: 'wall', walls: edge }));

/** What can be smashed outside the town. */
const BREAKABLE: Record<string, Breakable> = {
  'Misc A8': 'barrel', 'Misc A9': 'barrel', 'Misc B1': 'crate', 'Misc B2': 'crate', 'Misc B3': 'crate', 'Misc A3': 'pot',
  'Misc E1': 'hay', 'Misc E2': 'hay', 'Misc E3': 'hay', 'Misc E4': 'hay', 'Object A1': 'chest',
};
/** Props that characters can work at. */
const STATIONS: Record<string, string> = { 'Misc C8': 'forge', 'Misc C2': 'anvil', 'Misc B28': 'workbench', 'Misc B60': 'loom' };

/** The pictures of the two corners of each fence that need one; at the other two, straight pieces of different layers meet. */
const FENCE_CORNERS: Record<string, { NW: string; SE: string }> = {
  'Wall B2': { NW: 'N', SE: 'S' }, 'Wall B11': { NW: 'N', SE: 'S' }, 'Wall A11': { NW: 'N', SE: 'S' }, 'Wall E16': { NW: 'W', SE: 'E' }, 'Tree B3': { NW: 'W', SE: 'E' },
};
/** Straight pieces and corners. */
const FENCES = { palisade: ['Wall B1', 'Wall B2'], rail: ['Wall B7', 'Wall B11'], picket: ['Wall E15', 'Wall E16'], stone: ['Wall A10', 'Wall A11'], hedge: ['Tree B2', 'Tree B3'] } as const;

/**
 * Pieces for the edge of a patch: one that reaches in from two sides that meet, and one from a single side. The number is how many
 * pictures further the one for north (and east) is.
 */
type Fringe = { half: [name: string, from: number]; edge: [name: string, from: number] };
const FRINGES = {
  grass: { half: ['Ground A3', 0], edge: ['Ground A4', 0] },
  autumn: { half: ['Ground J2', 0], edge: ['Ground J3', 0] },
  gloom: { half: ['Ground A19', 1], edge: ['Ground A20', 1] },
  gravel: { half: ['Ground B2', 1], edge: ['Ground B3', 1] },
  earth: { half: ['Ground C2', 2], edge: ['Ground C1', 1] },
} satisfies Record<string, Fringe>;

/** For the backs of rooms: plain, cracked, mossy, and with places for the dead. */
const CRYPT_WALLS = ['Wall B42', 'Wall B5', 'Wall B11', 'Wall B55', 'Wall B56'];
/** The straight walls of the dungeon pack are named by other sides than those of the main pack. By the side they stand on. */
const CRYPT_SIDES = { N: 'W', E: 'S', S: 'E', W: 'N' } as const;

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
  // Edges and patches that lie over the ground
  ...[
    'Ground A3', 'Ground A4', 'Ground A7', 'Ground A10', 'Ground A11', 'Ground A12', 'Ground A19', 'Ground A20', 'Ground A22', 'Ground A23', 'Ground J2', 'Ground J3',
  ].flatMap((name) => turned(name, { type: 'plant' })),
  ...['Ground B2', 'Ground B3', 'Ground C1', 'Ground C2'].flatMap((name) => turned(name, { type: 'dirt' })),
  // Tall enough to wade through
  ...['Misc E5', 'Misc E6'].flatMap((name) => turned(name, { type: 'brush' })),
  { image: art('Ground F3_S'), type: 'jetty' },
  ...['Wall B1', 'Wall B7', 'Wall E15', 'Wall A10', 'Tree B2'].flatMap(wall),
  ...Object.entries(FENCE_CORNERS).flatMap(([name, corners]) => Object.entries(corners).map(([walls, edge]) => ({ image: art(`${name}_${edge}`), type: 'wall', walls }))),
  // Only the sides that are used, because players download every picture
  ...Object.entries({
    NESW: ['Tree A4', 'Tree B1', 'Tree E4', 'Tree E5', 'Wall A8'],
    NES: ['Misc B8'],
    ES: ['Wall B6', 'Misc B9', 'Misc B24', 'Misc B41', 'Misc E4'],
    E: ['Misc B23', 'Misc B50'],
    S: [
      'Tree E2', 'Wall A6', 'Misc A3', 'Misc A7', 'Misc A8', 'Misc B3', 'Misc B6', 'Misc B10', 'Misc B11', 'Misc B12', 'Misc B15', 'Misc B19', 'Misc B20', 'Misc B22',
      'Misc B45', 'Misc B46', 'Misc B47', 'Misc B48', 'Misc B49', 'Misc B53', 'Misc B55', 'Misc B57', 'Misc C6', 'Misc C7', 'Misc C9', 'Misc C14', 'Misc E2', 'Misc E3',
    ],
  }).flatMap(([sides, names]) => names.flatMap((name) => [...sides].map((side) => ({ image: art(`${name}_${side}`), type: 'prop', blocks: true })))),
  { image: art('Torch2'), type: 'torch', blocks: true },
  { image: art('FirePlace'), type: 'campfire', blocks: true },
  { image: art('Tree Shadow'), type: 'shadow' },
  ...['Misc B12_E', 'Misc B19_N'].map((name) => ({ image: art(name), type: 'prop', blocks: true })),
  { image: art('Misc B61_S'), type: 'alchemytable', blocks: true },
  // The crypt
  ...['Ground B1', 'Ground B11'].flatMap((name) => turned(`dungeon/${name}`, { type: 'paving' })),
  ...(['N', 'W'] as const).flatMap((edge) => CRYPT_WALLS.map((name) => ({ image: art(`dungeon/${name}_${CRYPT_SIDES[edge]}`), type: 'wall', walls: edge }))),
  { image: art('dungeon/Wall Corner B21_N'), type: 'wall', walls: 'NW' },
  ...EDGES.map((edge) => ({ image: art(`dungeon/Wall B82_${CRYPT_SIDES[edge]}`), type: 'parapet', walls: edge })),
  { image: art('dungeon/Object B35_E'), type: 'stairs', walls: 'NEW' },
  { image: art('dungeon/Stairs B1_S'), type: 'stairs', walls: 'NSW' },
  ...['Object A1_E', 'Object B5_E', 'Object B5_S', 'Object B6_E', 'Object A23_S', 'Object A23_E', 'Object B14_S', 'Object B3_S', 'Object B8_E', 'Object B1_S']
    .map((name) => ({ image: art(`dungeon/${name}`), type: 'prop', blocks: true })),
  // An open chest, which is never part of the map
  { image: art('dungeon/Object A92_E'), type: 'prop', blocks: true },
  // The altar, its braziers, and the trophy of its champion, which is never part of the map
  ...['Object F1_S', 'Object F6_S', ...EDGES.map((edge) => `Object D5_${edge}`)].map((name) => ({ image: art(`dungeon/${name}`), type: 'prop', blocks: true })),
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
    tiles: TILES.map(({ image, type, blocks, walls }, id) => {
      const breaks = BREAKABLE[image.slice(image.lastIndexOf('/') + 1).replace(/_.\.png$/, '')];
      return {
        id,
        image,
        imagewidth: IMAGE,
        imageheight: IMAGE,
        type,
        properties: [
          ...(blocks ? [{ name: 'blocks', type: 'bool', value: true }] : []),
          ...(walls ? [{ name: 'walls', type: 'string', value: walls }] : []),
          ...(breaks ? [{ name: 'breaks', type: 'string', value: breaks }] : []),
        ],
      };
    }),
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

const TREES: Record<Exclude<Region, 'Fallowmead'>, string[]> = {
  Emberwood: ['Tree C1', 'Tree C1', 'Tree C1', 'Tree C1', 'Tree C1', 'Tree A2'],
  'The Hushwood': ['Tree D1', 'Tree D2', 'Tree D3'],
  'Greymantle Crags': ['Tree D2', 'Tree D1', 'Tree E1'],
  Kingsrest: ['Tree E1', 'Tree E3'],
  'The Withered Wood': ['Tree E1', 'Tree E1', 'Tree E3'],
  'Old Varrow': ['Tree E3'],
  'Hollow Mere': ['Tree A1', 'Tree A2', 'Tree A3', 'Tree D2'],
};
/** How thick the noise of the forest has to be for woods to begin, and what covers patches of the ground. */
const GROWTH: Record<Region, { from: number; cover?: string; ground?: string }> = {
  Fallowmead: { from: 0.64 },
  Emberwood: { from: 0.55, cover: 'Ground J1' },
  'The Hushwood': { from: 0.53 },
  'Greymantle Crags': { from: 0.6 },
  Kingsrest: { from: 0.66, ground: 'Ground C3' },
  'The Withered Wood': { from: 0.56, cover: 'Ground A18', ground: 'Ground C3' },
  'Old Varrow': { from: 0.72, ground: 'Ground B6' },
  'Hollow Mere': { from: 0.61 },
};

/**
 * Skeletons live where a newcomer can find one away from the others, and none near the rock straight up from the square. The one
 * newcomers go to is the largest, and the one in Old Varrow keeps away from the bridge. Knights live in the far crags, the graveyard
 * and beyond the lake. Skeleton alchemists live next to the nightshade, further from the deer than a hunted one runs. Harmless animals live around the town, the cows along the road north. Wolves live in the thickest forest and bears at the edge of the world,
 * both out of sight of everything a newcomer is sent to. The drake lives behind the bears, on the shore of the Hollow Mere. Demons live
 * at the western end of the Withered Wood, the imps where people arrive and the others behind them.
 */
const LAIRS = ([
  ['skeleton', 10, 78, 10, 26, 26], ['skeleton', 10, 20, 50, 26, 26], ['skeleton', 10, 130, 44, 26, 26], ['skeleton', 10, 188, 10, 26, 26],
  ['skeleton', 10, 186, 98, 26, 26], ['skeleton', 10, 110, 232, 40, 16], ['skeleton', 10, 112, 176, 32, 32], ['skeleton', 10, 46, 190, 26, 26],
  ['knight', 5, 18, 14, 20, 20], ['knight', 5, 220, 14, 20, 20], ['knight', 5, 222, 186, 20, 20],
  ['alchemist', 6, 152, 6, 14, 14], ['alchemist', 6, 218, 122, 14, 14],
  ['chicken', 6, 146, 112, 14, 14], ['chicken', 6, 95, 126, 14, 14],
  ['sheep', 8, 146, 130, 20, 16], ['sheep', 8, 112, 141, 20, 14],
  ['cow', 5, 124, 95, 18, 12],
  ['boar', 5, 80, 118, 14, 20], ['boar', 5, 144, 150, 18, 18],
  ['deer', 8, 144, 84, 28, 24], ['deer', 8, 166, 148, 24, 19],
  ['wolf', 8, 161, 40, 28, 28], ['wolf', 6, 200, 42, 24, 24], ['wolf', 6, 50, 222, 26, 22],
  ['bear', 4, 224, 66, 20, 20], ['bear', 4, 192, 230, 20, 18],
  ['drake', 1, 217, 230, 18, 16],
  ['imp', 5, 22, 212, 10, 20], ['demonspawn', 2, 12, 212, 10, 20], ['winged', 1, 12, 212, 10, 20], ['demonlord', 1, 12, 212, 10, 20],
] as const).map(([name, limit, x, y, width, height]) => ({ name, limit, x, y, width, height }));

/** Bandits wait where a road is far from the town and from everything else that attacks. The camps are small, because nobody can build near them, and unlike a lair they leave the trees as they are. */
const CAMPS = ([
  [16, 128, 10, [['bandit', 3], ['cutthroat', 1]]], // the west road
  [175, 133, 8, [['bandit', 3], ['cutthroat', 1]]], // the east road
  [68, 52, 10, [['bandit', 2], ['cutthroat', 2], ['chief', 1]]], // the pass into the crags
  [178, 190, 10, [['bandit', 2], ['cutthroat', 3]]], // beside the road in the Lawless Lands, with a way past
] as const).flatMap(([x, y, size, who]) => who.map(([name, limit]) => ({ name, limit, x, y, width: size, height: size })));

/** Each flock of sheep has a shepherd dog, but not always. */
const DOGS = LAIRS.filter(({ name }) => name === 'sheep').map((flock) => ({ ...flock, name: 'dog', limit: 1, chance: 0.5 }));

/** Where herbs grow: what heals just outside the town, and the rest further out, but nowhere that something attacks. */
const HERB_PLACES = ([
  ['garlic', 108, 90], ['garlic', 153, 132], ['ginseng', 76, 92], ['ginseng', 124, 153],
  ['nightshade', 212, 148], ['nightshade', 132, 12], ['mandrake', 84, 60], ['mandrake', 164, 212],
] as const).map(([name, x, y]) => ({ name, limit: 8, x, y, width: 14, height: 14 }));

/** The clearing in the Withered Wood where the dead rise: further from every lair than anything there notices someone. */
export const ALTAR = { x: 81, y: 210, width: 24, height: 24 };

type Room = [x: number, y: number, width: number, height: number];
/** Where the crypt begins, in both directions: too far from the land to be seen or heard from there, on a large screen too. */
export const DEEP = 288;
/** The rooms of the crypt, each harder than the one before, with at least six tiles between them. All its places count from `DEEP`. */
const ROOMS: Room[] = [[1, 37, 10, 10], [0, 18, 12, 11], [18, 36, 12, 12], [0, 0, 12, 12], [18, 18, 12, 12], [18, 1, 12, 10], [36, 18, 12, 12], [35, 0, 13, 13]];
/** There are two ways round, so that a fight in one passage does not close the crypt. */
const PASSAGES: Room[] = [[5, 29, 2, 8], [11, 41, 7, 2], [5, 12, 2, 6], [23, 30, 2, 6], [12, 23, 6, 2], [12, 5, 6, 2], [30, 23, 6, 2], [23, 11, 2, 7], [30, 5, 5, 2], [41, 13, 2, 5]];
/** Who lives in which room, counted from 1. */
const CRYPT_LAIRS = ([
  ['skeleton', 4, 2], ['skeleton', 4, 3], ['alchemist', 2, 4], ['knight', 1, 4], ['alchemist', 2, 5], ['knight', 1, 5], ['knight', 2, 6], ['knight', 2, 7], ['knight', 2, 8], ['lich', 1, 8],
] as const).map(([name, limit, room]) => {
  const [x, y, width, height] = ROOMS[room - 1]!;
  return { name, limit, x: DEEP + x, y: DEEP + y, width, height };
});
/** Its stairs, and those that lead to them from the graveyard. */
const CRYPT_STAIRS = [{ x: 205, y: 19 }, { x: DEEP + 1, y: DEEP + 41 }];
/** Low things, mostly, that hide nobody. */
const CRYPT_PROPS: [x: number, y: number, name: string][] = [
  [2, 37, 'Torch2'], [10, 38, 'Torch2'], [9, 45, 'dungeon/Object B14_S'], [3, 45, 'dungeon/Object B5_S'],
  [1, 18, 'Torch2'], [10, 18, 'Torch2'], [1, 21, 'dungeon/Object B5_E'], [1, 23, 'dungeon/Object B5_E'], [1, 25, 'dungeon/Object B6_E'], [10, 27, 'dungeon/Object B3_S'], [9, 20, 'dungeon/Object A23_S'],
  [19, 36, 'Torch2'], [28, 36, 'Torch2'], [21, 38, 'dungeon/Object B5_S'], [27, 39, 'dungeon/Object B5_S'], [27, 45, 'dungeon/Object B6_E'], [20, 46, 'dungeon/Object A23_E'], [24, 42, 'dungeon/Object B14_S'],
  [0, 1, 'Torch2'], [10, 0, 'Torch2'], [2, 2, 'dungeon/Object A23_E'], [8, 2, 'dungeon/Object B5_S'], [2, 9, 'dungeon/Object B6_E'], [9, 9, 'dungeon/Object B14_S'],
  [19, 18, 'Torch2'], [28, 18, 'Torch2'], [20, 20, 'dungeon/Object B1_S'], [27, 20, 'dungeon/Object B1_S'], [20, 27, 'dungeon/Object B1_S'], [27, 27, 'dungeon/Object B1_S'], [28, 28, 'dungeon/Object A1_E'],
  [19, 1, 'Torch2'], [28, 1, 'Torch2'], [21, 3, 'dungeon/Object B5_S'], [26, 3, 'dungeon/Object B5_S'], [21, 8, 'dungeon/Object B5_S'], [26, 8, 'dungeon/Object B6_E'],
  [37, 18, 'Torch2'], [46, 18, 'Torch2'], [46, 21, 'dungeon/Object A1_E'], [38, 21, 'dungeon/Object B5_E'], [38, 26, 'dungeon/Object B5_E'], [45, 27, 'dungeon/Object B3_S'],
  [36, 0, 'Torch2'], [46, 0, 'Torch2'], [35, 11, 'Torch2'], [41, 1, 'dungeon/Object B8_E'], [46, 2, 'dungeon/Object A1_E'], [37, 3, 'dungeon/Object B5_S'], [44, 4, 'dungeon/Object B5_S'], [37, 9, 'dungeon/Object B1_S'], [45, 9, 'dungeon/Object B1_S'],
];

/** On the chests of the knights' hall and the lich. */
const CRYPT_LOCKS = [{ name: 'strong', x: 46, y: 21 }, { name: 'masterly', x: 46, y: 2 }];

/** Where hungry wolves roam, down to where the deer are. Too thick a wood would keep them from it. */
const HUNTING_GROUND = { x: 161, y: 40, width: 28, height: 55 };

// ---- The world ------------------------------------------------------------

export function generate(seed: number) {
  const names = [
    'ground', 'detail', 'walls-back', 'things', 'walls-front',
    ...Array.from({ length: ROOF_LAYERS }, (_, i) => `roof-${i + 1}`),
  ];
  const areas: { name: string; type: string; x: number; y: number; width: number; height: number; limit?: number; chance?: number; hunts?: [wolf: number, deer: number] }[] = [];
  const layers = new Map(names.map((name) => [name, new Array<number>(MAP_SIZE ** 2).fill(0)]));

  const put = (layer: string, x: number, y: number, name: string | null) => {
    layers.get(layer)![y * MAP_SIZE + x] = name === null ? 0 : tile(name);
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
  /** Where no tree hides the road. */
  const verge = new Set<number>();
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
      mark(verge, x, y, 2);
    }
  }));

  const treesOf = (region: Region, x: number, y: number) => {
    if (region !== 'Fallowmead') return TREES[region];
    return noise(seed, 4, x, y, 60) > 0.5 ? ['Tree D1', 'Tree D2', 'Tree D3'] : ['Tree A1', 'Tree A1', 'Tree A2', 'Tree A2', 'Tree A3', 'Tree A3', 'Tree C1'];
  };
  /** What would grow on each tile, for places that have to be filled later. */
  const regions: Region[] = [];

  // Wilderness
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      put('ground', x, y, `Ground A2_${turn(1, x, y)}`);
      const fromCentre = Math.hypot(x - CENTRE, y - CENTRE);
      const fromTown = fromCentre - TOWN_RADIUS;
      if (fromTown < 0) {
        if (noise(seed, 21, x, y, 10) > 0.55 && chance(seed, 22, x, y) < 0.35) put('detail', x, y, `${pick(4, x, y, ['Ground A7', 'Ground A8', 'Ground A9', 'Flora A1', 'Flora A3'])}_${turn(5, x, y)}`);
        continue;
      }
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
      regions[y * SIZE + x] = region;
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
      } else {
        // Woods are solid masses with ragged borders. Where something lives there is more room to walk and fight.
        const { from, ground, cover } = GROWTH[region];
        const depth = forest + (noise(seed, 17, x, y, 8) - 0.5) * 0.3 - from;
        const isLair = [...LAIRS, HUNTING_GROUND].some((lair) => contains(lair, { x, y }));
        const patch = noise(seed, 13, x, y, 12);
        const isVerge = verge.has(y * SIZE + x);
        if (ground && patch < (cover ? 0.24 : 0.5)) put('ground', x, y, `${ground}_${turn(3, x, y)}`);
        else if (cover && patch > 0.42) put('detail', x, y, `${cover}_${turn(6, x, y)}`);
        else if (depth > -0.05 && depth < 0.1 && patch > 0.4) put('detail', x, y, `${pick(4, x, y, ['Ground A10', 'Ground A10', 'Ground A11', 'Ground A12'])}_${turn(5, x, y)}`);
        else if (depth < 0 && noise(seed, 19, x, y, 9) > 0.72 && chance(seed, 22, x, y) < 0.45) put('detail', x, y, `${pick(4, x, y, ['Ground A23', 'Ground A23', 'Ground A22'])}_${turn(5, x, y)}`);
        else if (noise(seed, 21, x, y, 10) > 0.62 && chance(seed, 22, x, y) < 0.5) put('detail', x, y, `${pick(4, x, y, ['Ground A7', 'Ground A8', 'Ground A9', 'Flora A1', 'Flora A3'])}_${turn(5, x, y)}`);
        if (isVerge) continue;
        if (roll < (depth > 0 ? (isLair ? 0.3 : 0.56) : 0.002)) put('things', x, y, `${pick(4, x, y, treesOf(region, x, y))}_${turn(5, x, y)}`);
        else if (depth > -0.08 && depth < 0.03 && roll > 0.965) put('things', x, y, `${pick(4, x, y, ['Tree A4', 'Tree E4', 'Tree E5', 'Tree B1', 'Tree B1', 'Stone A1'])}_${turn(5, x, y)}`);
        else if (region === 'Kingsrest' || region === 'Old Varrow' ? roll > 0.95 : region !== 'Emberwood' && roll > 0.998) rock();
      }
    }
  }

  const clear = (x: number, y: number) => {
    put('things', x, y, null);
    put('detail', x, y, null);
  };
  const dirt = (x: number, y: number) => {
    clear(x, y);
    put('ground', x, y, `${noise(seed, 6, x, y, 9) > 0.62 ? 'Ground B6' : 'Ground A1'}_${turn(7, x, y)}`);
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
    // Market stalls, on the north and west sides only: there the open front faces both the square and the player
    [124, 125, 'Misc B14_E'], [124, 132, 'Misc B17_E'], [124, 133, 'Misc B19_N'], [130, 124, 'Misc B12_E'], [131, 124, 'Misc B18_S'],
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
  props.push([112, 122, 'Misc B28_S'], [114, 122, 'Misc B60_S'], [116, 122, 'Misc B61_S'], [116, 124, 'Misc B2_S'], [111, 125, 'Misc A9_S']);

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

  props.push(
    // The market
    [124, 131, 'Misc B20_S'], [133, 124, 'Misc A8_S'], [133, 126, 'Misc B10_S'], [131, 133, 'Misc B11_S'], [124, 126, 'Misc A3_S'],
    [123, 123, 'Misc B45_S'], [133, 123, 'Misc B45_S'], [123, 133, 'Misc B45_S'], [133, 133, 'Misc B45_S'],
    [126, 126, 'Torch2'], [130, 126, 'Torch2'], [126, 130, 'Torch2'], [130, 130, 'Torch2'],
    // Before the doors
    [118, 119, 'Torch2'], [120, 119, 'Torch2'], [121, 119, 'Misc B26_S'], [116, 119, 'Misc A9_S'], [131, 120, 'Torch2'], [133, 120, 'Torch2'],
    [138, 123, 'Tree B1_S'], [140, 123, 'Tree B1_E'], [142, 123, 'Tree B1_N'], [115, 126, 'Misc B53_S'], [116, 126, 'Misc B8_S'], [112, 126, 'Misc B8_E'],
    [115, 134, 'Misc B57_S'], [115, 135, 'Misc B8_S'], [115, 129, 'Misc A9_S'], [141, 136, 'Misc B2_S'], [142, 136, 'Misc A3_S'], [138, 136, 'Misc B20_S'], [143, 134, 'Misc B6_S'],
    // The yard of the inn
    [113, 114, 'Misc E3_S'], [113, 116, 'Misc E2_S'], [112, 118, 'Misc B5_S'], [111, 114, 'Misc E4_S'],
    // Trees among the houses
    [121, 109, 'Tree A1_S'], [109, 119, 'Tree A2_E'], [107, 124, 'Tree A1_N'], [140, 112, 'Tree A3_S'], [151, 126, 'Tree A2_S'], [145, 134, 'Tree A1_E'], [122, 137, 'Tree A2_W'],
    [119, 141, 'Tree A1_S'], [135, 142, 'Tree A3_E'], [110, 139, 'Tree A1_W'], [146, 125, 'Tree B1_S'], [120, 136, 'Tree B1_W'],
  );
  for (const [x, y, name] of props) put('things', x, y, name);


  // ---- Places to find ----

  const isRoad = (x: number, y: number) => road.has(y * SIZE + x);
  /** Makes room for something, but leaves the roads alone. */
  const plot = (x0: number, y0: number, x1: number, y1: number, ground = 'Ground A2') => fill(x0, y0, x1, y1, (x, y) => {
    if (isRoad(x, y)) return;
    clear(x, y);
    put('ground', x, y, `${ground}_${turn(1, x, y)}`);
  });
  /** A plot with ragged corners, so that it does not look measured. */
  const yard = (x0: number, y0: number, x1: number, y1: number, ground = 'Ground A1') => {
    plot(x0 - 1, y0 - 1, x1 + 1, y1 + 1);
    fill(x0, y0, x1, y1, (x, y) => {
      const isCorner = (x === x0 || x === x1) && (y === y0 || y === y1);
      if (!isRoad(x, y) && !isCorner) put('ground', x, y, `${ground}_${turn(7, x, y)}`);
    });
  };
  const place = (...these: [x: number, y: number, name: string][]) => {
    for (const [x, y, name] of these) if (!isRoad(x, y)) put('things', x, y, name);
  };
  /** Along the inside of a rectangle, open at the gates and wherever a road goes through. */
  const fence = (style: keyof typeof FENCES, x0: number, y0: number, x1: number, y1: number, gates: [x: number, y: number][] = []) => {
    const [straight, corner] = FENCES[style];
    const isOpen = (x: number, y: number) => isRoad(x, y) || gates.some(([gx, gy]) => gx === x && gy === y);
    const at = (x: number, y: number) => [y === y0 ? 'N' : '', y === y1 ? 'S' : '', x === x0 ? 'W' : '', x === x1 ? 'E' : ''].join('');
    fill(x0, y0, x1, y1, (x, y) => {
      const sides = at(x, y);
      if (!sides || isOpen(x, y)) return;
      if (sides === 'NW' || sides === 'SE') put(sides === 'NW' ? 'walls-back' : 'walls-front', x, y, `${corner}_${FENCE_CORNERS[corner]![sides]}`);
      else for (const side of sides) put('NW'.includes(side) ? 'walls-back' : 'walls-front', x, y, `${straight}_${side}`);
    });
  };
  /** A field of wheat with rounded corners. */
  const wheat = (x0: number, y0: number, x1: number, y1: number) => fill(x0, y0, x1, y1, (x, y) => {
    put('ground', x, y, `Ground C3_${turn(1, x, y)}`);
    const inward = [y > y0, x < x1, y < y1, x > x0];
    const corner = inward.filter(Boolean).length === 2;
    put('things', x, y, corner ? `Misc E6_${EDGES[inward.findIndex((side, i) => side && inward[(i + 1) % 4])]}` : `Misc E5_${turn(5, x, y)}`);
  });

  // Gardens in the town, and signposts where its streets end
  plot(131, 108, 136, 113);
  fence('picket', 131, 108, 136, 113, [[131, 110], [131, 111]]);
  fill(132, 109, 135, 112, (x, y) => { if (x !== 133) put('detail', x, y, `${pick(4, x, y, ['Ground A23', 'Flora A1', 'Ground A22'])}_${turn(5, x, y)}`); });
  plot(123, 113, 126, 118);
  fence('hedge', 123, 113, 126, 118, [[125, 118], [124, 118]]);
  place([125, 115, 'Misc C6_S'], [124, 114, 'Tree B1_S'], [126, 114, 'Tree B1_E']);
  place([130, 104, 'Misc B24_S'], [131, 152, 'Misc B24_S'], [152, 131, 'Misc B24_E'], [104, 131, 'Misc B24_E']);

  // The farm that feeds the town, on the way to the east coast
  plot(159, 108, 174, 124);
  fill(160, 115, 173, 116, dirt);
  fill(158, 115, 159, 134, dirt);
  yard(160, 118, 164, 123);
  wheat(161, 109, 172, 113);
  wheat(167, 118, 172, 122);
  fence('rail', 160, 108, 173, 114, [[164, 114], [165, 114]]);
  fence('rail', 166, 117, 173, 123, [[166, 120], [166, 121]]);
  place(
    [166, 110, 'Misc B15_S'], [161, 118, 'Misc E3_S'], [163, 118, 'Misc E2_S'], [160, 120, 'Misc E4_E'], [163, 122, 'Misc B6_S'], [161, 122, 'Misc B20_S'],
    [162, 122, 'Misc A7_S'], [164, 120, 'Misc B9_E'], [160, 122, 'Misc A3_S'], [157, 117, 'Misc B24_S'], [160, 114, 'Misc E1_S'],
  );

  // A palisade camp among the autumn trees
  yard(214, 127, 227, 138);
  fill(220, 122, 221, 128, (x, y) => { if (!isRoad(x, y)) dirt(x, y); });
  fence('palisade', 215, 128, 226, 137, [[220, 128], [221, 128], [215, 133]]);
  place(
    [220, 132, 'FirePlace'], [219, 126, 'Torch2'], [222, 126, 'Torch2'], [216, 130, 'Misc B47_S'], [216, 132, 'Misc B47_S'], [217, 135, 'Misc B46_S'],
    [224, 130, 'Misc B55_S'], [225, 133, 'Misc E3_S'], [225, 134, 'Misc E2_S'], [223, 136, 'Misc B6_S'], [221, 136, 'Misc A9_S'], [222, 134, 'Misc B26_S'],
    [218, 131, 'Misc B15_S'], [218, 126, 'Misc B45_S'], [223, 126, 'Misc B45_S'], [213, 130, 'Wall B6_S'], [213, 135, 'Wall B6_E'], [219, 135, 'Misc B2_S'],
  );

  // Where the pines are felled
  yard(144, 15, 154, 24);
  fill(149, 24, 150, 34, (x, y) => { if (!isRoad(x, y)) dirt(x, y); });
  place(
    [148, 19, 'FirePlace'], [146, 17, 'Misc B41_S'], [152, 17, 'Misc B41_E'], [145, 20, 'Misc B8_S'], [145, 21, 'Misc B8_E'], [151, 21, 'Misc B53_S'],
    [152, 22, 'Tree E2_S'], [154, 20, 'Misc B5_S'], [147, 23, 'Tree A4_S'], [146, 26, 'Tree A4_E'], [156, 21, 'Tree A4_N'], [142, 18, 'Tree A4_W'],
    [148, 13, 'Tree A4_S'], [152, 13, 'Tree A4_E'], [155, 16, 'Misc B8_N'], [149, 17, 'Misc A8_S'], [148, 30, 'Misc B24_S'],
  );

  // Miners in the crags
  yard(84, 64, 94, 72);
  place(
    [89, 68, 'FirePlace'], [86, 66, 'Misc B47_S'], [86, 69, 'Misc B47_S'], [92, 66, 'Misc B48_S'], [92, 69, 'Misc B9_S'], [90, 65, 'Misc B2_S'],
    [91, 71, 'Misc B3_S'], [88, 71, 'Misc A9_S'], [93, 71, 'Stone A2_S'], [94, 68, 'Stone A1_E'], [85, 71, 'Misc B57_S'], [87, 65, 'Torch2'],
  );

  // The fires of the bandits, all that shows their camps from afar
  place([20, 133, 'FirePlace'], [179, 139, 'FirePlace'], [72, 56, 'FirePlace'], [180, 196, 'FirePlace']);

  // The graveyard: rows of graves with room between them
  plot(195, 14, 214, 30, 'Ground C3');
  fence('stone', 196, 15, 213, 29, [[204, 29], [205, 29]]);
  for (let y = 17; y <= 28; y += 3) {
    for (let x = 198; x <= 212; x += 2) {
      if (Math.abs(x - 205) < 2 || chance(seed, 24, x, y) < 0.15) continue;
      place([x, y, `${pick(25, x, y, ['Stone A13', 'Stone A13', 'Stone A5', 'Stone A15', 'Stone A4', 'Stone A14'])}_S`]);
    }
  }
  place(
    [205, 17, 'Misc C6_S'], [203, 17, 'Misc C9_S'], [207, 17, 'Misc C9_S'], [197, 16, 'Tree E3_S'], [212, 16, 'Tree E1_S'], [212, 28, 'Tree E3_E'], [203, 30, 'Torch2'], [206, 30, 'Torch2'],
    [198, 28, 'Misc B22_S'], [200, 27, 'Misc B23_E'],
  );

  // The crypt under it. Its front walls are low, and so are the others where a room or passage behind them would be hidden.
  const inCrypt = (x: number, y: number) => [...ROOMS, ...PASSAGES].some(([left, top, width, height]) => contains({ x: DEEP + left, y: DEEP + top, width, height }, { x, y }));
  fill(DEEP, DEEP, MAP_SIZE - 1, MAP_SIZE - 1, (x, y) => {
    if (!inCrypt(x, y)) return;
    put('ground', x, y, `dungeon/${chance(seed, 28, x, y) < 0.8 ? 'Ground B1' : 'Ground B11'}_${turn(8, x, y)}`);
    const [north, east, south, west] = [!inCrypt(x, y - 1), !inCrypt(x + 1, y), !inCrypt(x, y + 1), !inCrypt(x - 1, y)];
    const isLow = inCrypt(x - 1, y - 1) || inCrypt(x - 2, y - 2);
    const back = chance(seed, 29, x, y) < 0.6 ? CRYPT_WALLS[0] : pick(30, x, y, CRYPT_WALLS);
    if (north && west) put('walls-back', x, y, 'dungeon/Wall Corner B21_N');
    else if (north || west) put('walls-back', x, y, `dungeon/${isLow ? 'Wall B82' : back}_${CRYPT_SIDES[north ? 'N' : 'W']}`);
    if (east) put('walls-front', x, y, `dungeon/Wall B82_${CRYPT_SIDES.E}`);
    else if (south) put('walls-front', x, y, `dungeon/Wall B82_${CRYPT_SIDES.S}`);
    // There is no low corner, so one of its sides is the back of the tile below.
    if (south && east) put('walls-back', x, y + 1, `dungeon/Wall B82_${CRYPT_SIDES.N}`);
  });
  for (const [x, y, name] of CRYPT_PROPS) put('things', DEEP + x, DEEP + y, name);
  CRYPT_STAIRS.forEach(({ x, y }, i) => {
    clear(x, y);
    put('things', x, y, ['dungeon/Object B35_E', 'dungeon/Stairs B1_S'][i]!);
    areas.push({ name: 'crypt', type: 'stairs', x, y, width: 1, height: 1 });
  });

  // What is left of a temple of Old Varrow
  plot(134, 241, 146, 250);
  fill(135, 242, 145, 249, (x, y) => {
    if (inland(x, y) >= 0 && chance(seed, 26, x, y) < 0.85) put('ground', x, y, `Ground H1_${turn(8, x, y)}`);
  });
  for (let x = 135; x <= 145; x += 2) for (const y of [242, 249]) place([x, y, chance(seed, 27, x, y) < 0.6 ? 'Wall A6_S' : `Wall A8_${turn(5, x, y)}`]);
  place([140, 245, 'Misc C14_S'], [138, 244, 'Misc C7_S'], [138, 247, 'Misc C7_S'], [143, 246, 'Wall A8_E'], [142, 244, 'Misc A3_S'], [137, 246, 'Misc A3_S']);

  // The altar in the Withered Wood
  fill(ALTAR.x, ALTAR.y, ALTAR.x + ALTAR.width - 1, ALTAR.y + ALTAR.height - 1, (x, y) => {
    put('things', x, y, null);
    const { x: mx, y: my } = middleOf(ALTAR);
    const far = Math.hypot(x - mx, y - my) + (noise(seed, 31, x, y, 6) - 0.5) * 4;
    if (isRoad(x, y) || far > 9) return;
    clear(x, y);
    put('ground', x, y, far < 3.6 ? `Ground H1_${turn(8, x, y)}` : `Ground C3_${turn(7, x, y)}`);
  });
  const altar = middleOf(ALTAR);
  put('things', altar.x, altar.y, 'dungeon/Object F1_S');
  for (const { x, y } of braziersOf(ALTAR)) put('things', x, y, 'dungeon/Object F6_S');
  areas.push({ name: 'altar', type: 'altar', ...ALTAR });

  // Cover from the fire of the drake
  place([219, 232, 'Stone A2_S'], [218, 237, 'Stone A2_E'], [222, 239, 'Stone A2_N'], [228, 231, 'Stone A2_W'], [229, 237, 'Stone A2_S'], [226, 242, 'Stone A2_E'], [219, 243, 'Stone A2_N'], [214, 235, 'Stone A2_W']);

  // A jetty on the great lake
  const isWater = (x: number, y: number) => layers.get('ground')![y * MAP_SIZE + x] === tile('water');
  let shore = 198;
  while (!isWater(206, shore) || !isWater(207, shore)) shore++;
  fill(206, 196, 207, shore, dirt);
  fill(206, shore, 207, shore + 7, (x, y) => put('ground', x, y, 'Ground F3_S'));
  place(
    [208, shore + 4, 'Misc B49_S'], [204, shore + 6, 'Misc B50_E'], [207, shore + 7, 'Misc A9_S'], [206, shore + 7, 'Torch2'],
    [205, shore - 3, 'Misc B2_S'], [208, shore - 3, 'Misc A8_S'], [203, shore - 4, 'Misc B41_S'],
  );

  // Ragged edges where two materials meet
  const at = (layer: string, x: number, y: number) => layers.get(layer)![y * MAP_SIZE + x]!;
  const isOneOf = (...names: string[]) => {
    const numbers = new Set(names.flatMap((name) => (name === 'water' ? [tile(name)] : EDGES.map((edge) => tile(`${name}_${edge}`)))));
    return (layer: string, x: number, y: number) => numbers.has(at(layer, x, y));
  };
  const blend = ({ half, edge }: Fringe, isPatch: (x: number, y: number) => boolean, takes: (x: number, y: number) => boolean, layer = 'detail') => {
    fill(1, 1, SIZE - 2, SIZE - 2, (x, y) => {
      if ((layer === 'detail' && at(layer, x, y)) || isPatch(x, y) || !takes(x, y)) return;
      const sides = [isPatch(x, y - 1), isPatch(x + 1, y), isPatch(x, y + 1), isPatch(x - 1, y)];
      const pair = sides.findIndex((side, i) => side && sides[(i + 1) % 4]);
      const one = sides.indexOf(true);
      if (one < 0) return;
      const [[name, from], side] = pair < 0 ? [edge, one] : [half, pair];
      put(layer, x, y, `${name}_${EDGES[(side + from) % 4]}`);
    });
  };
  const isBare = isOneOf('water', 'Ground A1', 'Ground B6', 'Ground B1', 'Ground B2', 'Ground B3', 'Ground C1', 'Ground C2', 'Ground C3', 'Ground H1');
  const isLawn = isOneOf('Ground A2');
  const isAutumn = isOneOf('Ground J1');
  const isGloom = isOneOf('Ground A18');
  const isOutdoors = (x: number, y: number) => !areas.some((area) => area.type === 'building' && contains(area, { x, y }));
  const isSoil = (x: number, y: number) => isOutdoors(x, y) && (isBare('ground', x, y) || isLawn('ground', x, y));
  const [isGravel, isEarth, isDirt] = [isOneOf('Ground B1'), isOneOf('Ground C3'), isOneOf('Ground A1', 'Ground B6')];
  blend(FRINGES.gravel, (x, y) => isGravel('ground', x, y), (x, y) => isDirt('ground', x, y), 'ground');
  blend(FRINGES.earth, (x, y) => isEarth('ground', x, y), (x, y) => isDirt('ground', x, y), 'ground');
  blend(FRINGES.autumn, (x, y) => isAutumn('detail', x, y), isSoil);
  blend(FRINGES.gloom, (x, y) => isGloom('detail', x, y), isSoil);
  blend(FRINGES.grass, (x, y) => isLawn('ground', x, y), (x, y) => isOutdoors(x, y) && isBare('ground', x, y));
  areas.push({ name: 'shopkeeper', type: 'shopkeeper', x: 139, y: 132, width: 1, height: 1 });
  areas.push({ name: 'healer', type: 'healer', x: 139, y: 119, width: 1, height: 1 });
  areas.push({ name: 'banker', type: 'banker', x: 132, y: 116, width: 1, height: 1 });
  areas.push({ name: 'forester', type: 'forester', x: 134, y: 124, width: 1, height: 1 });
  areas.push({ name: 'arrivals', type: 'spawn', x: 125, y: 129, width: 7, height: 4 });

  areas.push(...[...LAIRS, ...CRYPT_LAIRS].map((lair) => ({ type: 'monsters', ...lair })));
  const idOf = (monster: string) => areas.findIndex(({ name }) => name === monster) + 1;
  areas.push({ name: 'hungry wolves', type: 'hunting-ground', ...HUNTING_GROUND, hunts: [idOf('wolf'), idOf('deer')] });

  for (const region of REGIONS) areas.push({ type: 'region', ...region });
  areas.push({ name: 'Kingsrest Crypt', type: 'region', x: DEEP - 4, y: DEEP - 4, width: MAP_SIZE - DEEP + 4, height: MAP_SIZE - DEEP + 4 });
  areas.push({ name: 'town', type: 'town', x: SIZE / 2 - TOWN_RADIUS, y: SIZE / 2 - TOWN_RADIUS, width: 2 * TOWN_RADIUS + 1, height: 2 * TOWN_RADIUS + 1 });

  areas.push(...CRYPT_LOCKS.map(({ name, x, y }) => ({ name, type: 'lock', x: DEEP + x, y: DEEP + y, width: 1, height: 1 })));
  areas.push(...HERB_PLACES.map((place) => ({ type: 'herbs', ...place })));
  areas.push(...DOGS.map((dog) => ({ type: 'monsters', ...dog })));
  areas.push({ name: 'border', type: 'border', x: BORDER.x, y: BORDER.y, width: 3, height: 1 });
  // On the road, where nothing grows, and out of sight of the skeletons.
  areas.push({ name: 'hermit', type: 'hermit', x: 129, y: 224, width: 1, height: 1 });
  for (const x of [125, 131]) areas.push({ name: 'guard', type: 'guard', x, y: 127, width: 1, height: 1 });
  areas.push(...CAMPS.map((camp) => ({ type: 'monsters', ...camp })));

  const tileLayers = [...layers].map(([name, data], i) => ({
    type: 'tilelayer' as const,
    id: i + 1,
    name,
    x: 0,
    y: 0,
    width: MAP_SIZE,
    height: MAP_SIZE,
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
    width: MAP_SIZE,
    height: MAP_SIZE,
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
      objects: areas.map(({ x, y, width, height, limit, chance, hunts, ...area }, i) => ({
        id: i + 1,
        ...area,
        rotation: 0,
        visible: true,
        x: x * TILE.height,
        y: y * TILE.height,
        width: width * TILE.height,
        height: height * TILE.height,
        ...(limit && { properties: [{ name: 'limit', type: 'int', value: limit }, ...(chance ? [{ name: 'chance', type: 'float', value: chance }] : [])] }),
        ...(hunts && { properties: [{ name: 'wolf', type: 'object', value: hunts[0] }, { name: 'deer', type: 'object', value: hunts[1] }] }),
      })),
    }],
  };
  // Nobody can get into a clearing without a way in, so it grows over.
  const world = new WorldMap(map, makeTileset());
  const steps = distancesTo(world, MAP_SIZE, { x: CENTRE, y: CENTRE + 2 });
  for (const { x, y } of tilesIn({ x: 0, y: 0, width: SIZE, height: SIZE })) {
    if (!world.isOpen({ x, y }) || steps[y * MAP_SIZE + x]! >= 0) continue;
    const kinds = isLawn('ground', x, y) ? treesOf(regions[y * SIZE + x] ?? 'Fallowmead', x, y) : ['Stone A1', 'Stone A2', 'Stone A18'];
    put('things', x, y, `${pick(4, x, y, kinds)}_${turn(5, x, y)}`);
  }
  return map satisfies TiledMap;
}

/** JSON with each row of the map on its own line, so that changes can be compared. */
function format(map: ReturnType<typeof generate>): string {
  const text = JSON.stringify(
    map, (key, value) => (key === 'data' ? `rows:${value.join(',')}` : value), 1,
  );
  return `${text.replace(/"rows:([\d,]*)"/g, (_, data: string) => {
    const numbers = data.split(',');
    const rows = Array.from({ length: MAP_SIZE }, (_, y) => numbers.slice(y * MAP_SIZE, (y + 1) * MAP_SIZE).join(','));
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
