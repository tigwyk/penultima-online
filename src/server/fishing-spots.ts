import { LINE_REACH, canCast } from '../shared/fishing.ts';
import type { Point } from '../shared/tiles.ts';
import { distance, distancesTo } from '../shared/world.ts';
import { sightOf, tilesIn, type Ground } from '../shared/world-map.ts';

/** How many spots there are at a time in a world with much shore, and how many of them near the town. */
export const SPOTS = 40;
export const SPOTS_NEAR_TOWN = 2;
/** On a small map, one for so many places where one could be. */
const PLACES_EACH = 100;
/** How many steps from the middle of the town still count as near. */
export const NEAR_TOWN = 40;
/** How much is in a spot. */
export const SPOT_HOLDS = [8, 15] as const;
/** After this time a spot moves, even if nobody empties it. */
export const SPOT_MS = 20 * 60_000;
/** How many people must find room to fish at a spot. */
const ROOM = 3;
/** How many tiles lie between two spots, and between one that closes and the one that opens instead. */
const APART = 8;

export interface Spot extends Point {
  /** How much is left in it. */
  left: number;
  /** When it moves. */
  until: number;
}

interface Waters {
  all: Point[];
  near: Point[];
}

/** By the water of a map, which those made from it share. */
const known = new WeakMap<Ground['water'], Waters>();

/** Every place where a spot can be. Working that out takes a while, and the ground never changes. */
export function watersOf(map: Ground): Waters {
  if (!known.has(map.water)) known.set(map.water, findWaters(map));
  return known.get(map.water)!;
}

function findWaters(map: Ground): Waters {
  const waters: Waters = { all: [], near: [] };
  const water = new Set(map.water.map(({ x, y }) => y * map.size + x));
  const wet = map.water.filter(({ x, y }) => tilesIn({ x: x - 1, y: y - 1, width: 3, height: 3 }).every((tile) => water.has(tile.y * map.size + tile.x)));
  const start = tilesIn(map.spawn).find((tile) => map.isOpen(tile));
  if (wet.length === 0 || !start) return waters;
  const steps = distancesTo(map, map.size, start);
  const sight = sightOf(map);
  const side = 2 * LINE_REACH + 1;
  for (const spot of wet) {
    const shore = tilesIn({ x: spot.x - LINE_REACH, y: spot.y - LINE_REACH, width: side, height: side })
      .filter((tile) => map.isOpen(tile) && steps[tile.y * map.size + tile.x]! >= 0 && canCast(sight, tile, spot));
    if (shore.length < ROOM) continue;
    waters.all.push(spot);
    if (shore.some(({ x, y }) => steps[y * map.size + x]! <= NEAR_TOWN)) waters.near.push(spot);
  }
  return waters;
}

/** Where the fish are at the moment. Never saved: after a restart they are elsewhere. */
export class FishingSpots {
  readonly all = new Set<Spot>();
  private readonly waters: Waters;
  private readonly random: () => number;
  private readonly most: number;
  private ticked = false;

  constructor(map: Ground, random: () => number) {
    this.waters = watersOf(map);
    this.random = random;
    this.most = Math.min(SPOTS, Math.ceil(this.waters.all.length / PLACES_EACH));
  }

  at({ x, y }: Point): Spot | undefined {
    return [...this.all].find((spot) => spot.x === x && spot.y === y);
  }

  /** Lets others open where spots are empty or were there for long enough. */
  tick(now: number): void {
    const closed = [...this.all].filter(({ left, until }) => left <= 0 || until <= now);
    for (const spot of closed) this.all.delete(spot);
    while (this.all.size < this.most) {
      const place = this.choose(closed);
      if (!place) break;
      const [least, most] = SPOT_HOLDS;
      // The first ones do not all move at the same moment.
      const stays = this.ticked ? SPOT_MS : SPOT_MS * (0.1 + 0.9 * this.random());
      this.all.add({ x: place.x, y: place.y, left: least + Math.floor(this.random() * (most - least + 1)), until: now + stays });
    }
    this.ticked = true;
  }

  private choose(closed: Spot[]): Point | undefined {
    const { all, near } = this.waters;
    const spots = [...this.all];
    const isWanting = near.length > 0 && spots.filter(({ x, y }) => near.some((place) => place.x === x && place.y === y)).length < SPOTS_NEAR_TOWN;
    const places = isWanting ? near : all;
    const isFar = (place: Point, others: Point[]) => others.every((other) => distance(place, other) >= APART);
    // Where there is little water, they may be closer together.
    for (const others of [[...spots, ...closed], spots]) {
      const free = places.filter((place) => isFar(place, others));
      if (free.length > 0) return free[Math.floor(this.random() * free.length)];
    }
    return places.find((place) => !this.at(place));
  }
}
