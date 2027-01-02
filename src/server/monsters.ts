import { ITEM_KINDS, kindOf, type ItemKind } from '../shared/items.ts';
import type { Material } from '../shared/materials.ts';
import { TREASURES, type TreasureMap } from '../shared/charts.ts';
import { CHEST_LOCKS, type ChestLock } from '../shared/locks.ts';
import { isLawless } from '../shared/lawless.ts';
import { GILDED, GOLDEN_CHANCE, GOLDEN_HEAL_MS, GOLDEN_NOTICE, kindOfMonster, type MonsterKind } from '../shared/monsters.ts';
import { MAX_STEP, PROPERTIES, type Properties, type Property } from '../shared/properties.ts';
import { HERBS } from '../shared/spells.ts';
import type { Direction, Point, Position } from '../shared/tiles.ts';
import { contains, sightOf, tilesIn, type Ground, type Rect, type SpawnArea } from '../shared/world-map.ts';
import { VIEW_RANGE, canReach, canStep, distance, hasLine, neighbour, type Terrain } from '../shared/world.ts';
import { HERD } from './resources.ts';
import type { Character } from './simulation.ts';
import { SpatialGrid } from './spatial-grid.ts';

/** From the death of a monster until another takes its place. */
export const REFILL_MS = 3 * 60_000;
/** The same for a deer whose herd is empty. */
export const SLOWEST_REFILL_MS = 9 * 60_000;
/** How long one that is not always there stays or stays away, before chance decides again. */
export const STAY_MS = 10 * 60_000;
/** How far away a monster notices a character it can see. */
export const NOTICE_RANGE = 5;
/** How far away others of a pack are when they join in. */
export const PACK_RANGE = 5;
/** How long a frightened animal runs after the last blow. */
export const FRIGHT_MS = 6_000;
/** How far from its area a monster goes. */
export const LEASH = 20;
/** The same two for hungry wolves. */
export const HUNGRY_NOTICE_RANGE = 8;
export const HUNGRY_LEASH = 5;
/** Without getting near its target for so long, a monster gives up. */
const PATIENCE_MS = 10_000;
/** A monster that cannot find its way home in this time is put there. */
const HOMEWARD_MS = 20_000;
const LOOK_MS = 500;
/** Between the steps of a monster with nothing to do. */
const WANDER_MS = { least: 2_000, most: 6_000 };
/** How many of its last tiles a monster avoids, which gets it around simple obstacles. */
const TRAIL = 8;

let goldenChance = GOLDEN_CHANCE;
/** For tests, which cannot wait for one in twenty. */
export function gildMore(chance: number): void {
  goldenChance = chance;
}

export interface Monster {
  readonly id: number;
  readonly kind: MonsterKind;
  /** Much stronger than others of its kind, and worth more. */
  golden: boolean;
  readonly place: SpawnPlace;
  /** Where it lives now. It only changes while nobody can see it. */
  range: Range;
  home: Point;
  tile: Position;
  direction: Direction;
  busyUntil: number;
  /** Until then it neither strikes nor moves, by `busyUntil` and `swingAt`. */
  stunnedUntil: number;
  health: number;
  swingAt: number;
  swungAt: number;
  /** The characters who have been told about it. */
  known: Set<Character>;
  target: Character | null;
  /** Whom it runs away from. */
  fears: Character | null;
  /** How much each has done to it since it was last at home, whoever struck first coming first. */
  damage: Map<Character, number>;
  /** Until it is there, nothing hurts it. */
  goingHome: boolean;
  /** When it set out, was last close enough to its target to strike, or was last struck by whom it fears. */
  since: number;
  /** When it next looks around or takes a step for no reason. */
  lookAt: number;
  wanderAt: number;
  trail: Point[];
  /** When it may leave again, if its kind is not always there. */
  staysUntil: number;
  /** When a golden one next gets back a point of health. */
  healAt: number;
  /** At whom it is drawing breath, and when its fire comes, or else when it may draw breath again. */
  burns: Character | null;
  breathAt: number;
}

interface Range {
  area: Rect;
  /** Where monsters can live. All connected. */
  tiles: Point[];
  notice: number;
  leash: number;
}

interface SpawnPlace {
  area: SpawnArea;
  /** Where its monsters live, and where they do while they are hungry. */
  usual: Range;
  hunting: Range | null;
  /** The one of these that counts now. */
  range: Range;
  /** When those that died are replaced, the first first. */
  refills: number[];
  /** Its monsters guard treasure. They carry nothing, and nothing takes their place. */
  isGuarded?: true;
}

/** What monsters need from the world they live in. */
export interface Surroundings {
  readonly map: Ground;
  readonly random: () => number;
  readonly now: number;
  /** Whether a time has come, give or take half a tick. */
  isDue(time: number): boolean;
  /** Characters within sight of a tile. */
  near(tile: Point): ReadonlySet<Character>;
  /** Tells everyone near about a monster that was not there. */
  appear(monster: Monster): void;
  vanish(monster: Monster, died: boolean): void;
  step(monster: Monster, direction: Direction, hurried: boolean): void;
  /** Tells those fighting it how it is. */
  tellHealth(monster: Monster): void;
}

/**
 * Where monsters live and what they decide. How they strike, and what striking does, is the same
 * for them as for characters and is decided elsewhere.
 */
export class Monsters {
  readonly grid = new SpatialGrid<Monster>(VIEW_RANGE);
  readonly present = new Map<number, Monster>();
  private readonly places: SpawnPlace[];
  /** No two monsters stand on the same tile. */
  private readonly taken = new Set<string>();
  private readonly world: Surroundings;
  private readonly sight: Terrain;
  private lastId = 0;

  constructor(world: Surroundings) {
    this.world = world;
    this.sight = sightOf(world.map);
    this.places = world.map.spawnAreas.map((area) => {
      const usual = { area, tiles: largestPart(world.map, area), notice: NOTICE_RANGE, leash: LEASH };
      const ground = area.hunting?.ground;
      const hunting = ground ? { area: ground, tiles: largestPart(world.map, ground), notice: HUNGRY_NOTICE_RANGE, leash: HUNGRY_LEASH } : null;
      return { area, usual, hunting, range: usual, refills: new Array<number>(area.limit).fill(0) };
    });
  }

  get(id: number): Monster | undefined {
    return this.present.get(id);
  }

  /** Lets those of a spawn area roam their hunting ground, or go back. Returns whether that is new. */
  setHungry(area: SpawnArea, hungry: boolean): boolean {
    const place = this.places.find((one) => one.area === area)!;
    const range = hungry && place.hunting ? place.hunting : place.usual;
    const isNew = range !== place.range;
    place.range = range;
    return isNew;
  }

  /** Something was built there, or is gone: monsters live and stand only where they now can. */
  remap(where: Rect): void {
    const { map } = this.world;
    const changed = new Map<Range, Set<string>>();
    const guarded = [...this.present.values()].map(({ place }) => place).filter(({ isGuarded }) => isGuarded);
    for (const { usual, hunting } of [...this.places, ...guarded]) {
      for (const range of [usual, hunting]) {
        if (!range || !overlaps(range.area, where)) continue;
        range.tiles = largestPart(map, range.area);
        changed.set(range, new Set(range.tiles.map(keyOf)));
      }
    }
    for (const monster of [...this.present.values()]) {
      const tiles = changed.get(monster.range);
      const isShutIn = tiles && contains(monster.range.area, monster.tile) && !tiles.has(keyOf(monster.tile));
      const isHomeless = tiles && !tiles.has(keyOf(monster.home));
      if (!isShutIn && !isHomeless && !map.buildingAt(monster.tile)) continue;
      const home = this.freeTile(monster.place);
      if (!home) {
        this.remove(monster);
        continue;
      }
      monster.range = monster.place.range;
      monster.home = home;
      if (isShutIn || map.buildingAt(monster.tile)) this.putHome(monster);
    }
  }

  tick(): void {
    for (const place of this.places) {
      while (place.refills.length > 0 && this.world.isDue(place.refills[0]!)) {
        if (place.area.chance !== undefined && this.world.random() >= place.area.chance) {
          place.refills.shift();
          place.refills.push(this.world.now + STAY_MS);
          continue;
        }
        const home = this.freeTile(place);
        if (!home) break;
        place.refills.shift();
        this.add(place, home, (GILDED as readonly MonsterKind[]).includes(place.area.monster) && isLawless(this.world.map, home) && this.world.random() >= 1 - goldenChance);
      }
    }
    for (const monster of this.present.values()) {
      if (monster.known.size > 0) this.think(monster);
      else if (monster.range !== monster.place.range) this.resettle(monster);
      else if (monster.target || monster.fears || monster.goingHome || monster.damage.size > 0) this.putHome(monster);
      else if (monster.place.area.chance !== undefined && this.world.isDue(monster.staysUntil)) this.remove(monster, 0);
    }
  }

  /** It was struck or, without a `blow`, lost health to poison, which neither frightens it nor makes it look for whoever did it. */
  wounded(monster: Monster, by: Character, damage: number, blow = true): void {
    monster.damage.set(by, (monster.damage.get(by) ?? 0) + damage);
    if (!blow) return;
    if (kindOfMonster(monster.kind).nature === 'flees') {
      monster.fears = by;
      monster.since = this.world.now;
      monster.trail = [];
    } else if (!monster.target) this.hunt(monster, by);
  }

  /** Takes one that is dead or leaves out of the world. Another comes later. */
  remove(monster: Monster, refillMs = REFILL_MS): void {
    this.leave(monster, true);
    this.present.delete(monster.id);
    const { refills } = monster.place;
    refills.push(this.world.now + refillMs);
    refills.sort((a, b) => a - b);
  }

  /** Puts guardians around a treasure, who go for whoever dug it up. */
  guard(kinds: readonly MonsterKind[], { x, y }: Point, digger: Character): Monster[] {
    const rect = { x: x - 2, y: y - 2, width: 5, height: 5 };
    const tiles = largestPart(this.world.map, rect).filter((tile) => tile.x !== x || tile.y !== y);
    return kinds.flatMap((monster) => this.raise(monster, rect, digger, null, tiles) ?? []);
  }

  /** Lets one rise that lives in an area, carries nothing and has nobody to take its place: as close to a tile as there is room, or anywhere. */
  raise(monster: MonsterKind, { x, y, width, height }: Rect, target: Character | null, near: Point | null = null, tiles?: Point[]): Monster | null {
    const area = { monster, limit: 1, x, y, width, height };
    const range = { area, tiles: tiles ?? largestPart(this.world.map, area), notice: NOTICE_RANGE, leash: LEASH };
    const place: SpawnPlace = { area, usual: range, hunting: null, range, refills: [], isGuarded: true };
    const home = near ? range.tiles.filter((tile) => !this.taken.has(keyOf(tile))).sort((a, b) => away(a, near) - away(b, near))[0] : this.freeTile(place);
    if (!home) return null;
    const risen = this.add(place, home);
    // Or all of them would strike before anyone sees them.
    risen.busyUntil = risen.swingAt = this.world.now + 1_000;
    if (target) this.hunt(risen, target);
    return risen;
  }

  /** Takes one out of the world that is not dead, for good. */
  dismiss(monster: Monster): void {
    if (!this.present.delete(monster.id)) return;
    monster.damage.clear(); // or poison would still work in it
    this.leave(monster, false);
  }

  /** Whoever did the most damage; of equals, the one who struck first. */
  heirOf({ damage }: Monster): Character {
    return [...damage].reduce((best, one) => (one[1] > best[1] ? one : best))[0];
  }

  private add(place: SpawnPlace, home: Point, golden = false): Monster {
    const { random } = this.world;
    const monster: Monster = {
      id: -++this.lastId, kind: place.area.monster, golden, place, range: place.range, home, tile: { ...home, z: 0 },
      direction: Math.floor(random() * 8) as Direction, busyUntil: 0, stunnedUntil: 0, swingAt: 0, swungAt: -Infinity, health: 0, known: new Set(),
      target: null, fears: null, damage: new Map(), goingHome: false, since: 0, lookAt: 0, wanderAt: 0, trail: [],
      staysUntil: this.world.now + STAY_MS, healAt: 0, burns: null, breathAt: 0,
    };
    this.refresh(monster);
    this.present.set(monster.id, monster);
    this.arrive(monster);
    return monster;
  }

  private arrive(monster: Monster): void {
    this.taken.add(keyOf(monster.tile));
    this.grid.add(monster);
    this.world.appear(monster);
  }

  private leave(monster: Monster, died: boolean): void {
    this.taken.delete(keyOf(monster.tile));
    this.grid.remove(monster);
    this.world.vanish(monster, died);
  }

  /** As if nothing had happened to it. */
  private refresh(monster: Monster): void {
    monster.health = kindOfMonster(monster.kind, monster.golden).health;
    monster.damage.clear();
    monster.target = monster.fears = null;
    monster.goingHome = false;
    monster.trail = [];
  }

  /** Moves one that nobody sees to where its kind lives now, unless someone would see it there. */
  private resettle(monster: Monster): void {
    const home = this.freeTile(monster.place);
    if (!home || this.world.near(home).size > 0) return;
    monster.range = monster.place.range;
    monster.home = home;
    this.putHome(monster);
  }

  private putHome(monster: Monster): void {
    this.leave(monster, false);
    const { home } = monster;
    monster.home = this.taken.has(keyOf(home)) ? this.freeTile(monster.place) ?? home : home;
    monster.tile = { ...monster.home, z: 0 };
    this.refresh(monster);
    this.arrive(monster);
  }

  /** Out of everyone's sight if there is such a tile. */
  private freeTile({ range: { tiles } }: SpawnPlace): Point | undefined {
    const free = tiles.filter((tile) => !this.taken.has(keyOf(tile)));
    const unseen = free.filter((tile) => this.world.near(tile).size === 0);
    const from = unseen.length > 0 ? unseen : free;
    return from[Math.floor(this.world.random() * from.length)];
  }

  private think(monster: Monster): void {
    const { now } = this.world;
    if (monster.golden) this.heal(monster);
    if (monster.goingHome) {
      if (distance(monster.tile, monster.home) <= 1) {
        this.refresh(monster);
        this.world.tellHealth(monster);
      } else if (now - monster.since <= HOMEWARD_MS) this.walk(monster, monster.home);
      else if (monster.range === monster.place.hunting) this.refresh(monster); // someone sees it, so it tries again on foot
      else this.putHome(monster);
      return;
    }
    if (kindOfMonster(monster.kind).nature === 'flees') {
      this.graze(monster);
      return;
    }
    this.choose(monster);
    const { target } = monster;
    if (!target) {
      if (monster.damage.size > 0 || !contains(monster.range.area, monster.tile)) this.goHome(monster);
      else this.wander(monster);
    } else if (this.reaches(monster, target)) monster.since = now;
    else if (now - monster.since > PATIENCE_MS || beyond(monster.range.area, monster.tile) >= monster.range.leash) this.goHome(monster);
    else this.walk(monster, target.tile);
  }

  private heal(monster: Monster): void {
    if (!this.world.isDue(monster.healAt)) return;
    monster.healAt = this.world.now + GOLDEN_HEAL_MS;
    if (monster.health >= kindOfMonster(monster.kind, true).health) return;
    monster.health++;
    this.world.tellHealth(monster);
  }

  private reaches({ kind, tile }: Monster, target: Character): boolean {
    const { range } = kindOfMonster(kind);
    return range ? distance(tile, target.tile) <= range && hasLine(this.sight, tile, target.tile) : canReach(this.world.map, tile, target.tile, 1);
  }

  /** Minds its own business unless it was struck. It keeps its wounds and can be struck again, or nobody could ever bring one down. */
  private graze(monster: Monster): void {
    const { now } = this.world;
    const { fears } = monster;
    if (fears && now - monster.since <= FRIGHT_MS && fears.health > 0 && !fears.hidden && monster.known.has(fears)) {
      this.walk(monster, fears.tile, -1);
      return;
    }
    if (fears) {
      monster.fears = null;
      monster.since = now;
      monster.trail = [];
    }
    if (contains(monster.range.area, monster.tile)) this.wander(monster);
    else if (now - monster.since > HOMEWARD_MS) this.putHome(monster);
    else this.walk(monster, monster.home);
  }

  /** Keeps its target while it can, unless another has done it more harm. */
  private choose(monster: Monster): void {
    const { now } = this.world;
    const canHunt = (who: Character) => who.health > 0 && !who.hidden && monster.known.has(who);
    if (monster.target && !canHunt(monster.target)) monster.target = null;
    const harm = (who: Character) => monster.damage.get(who) ?? 0;
    for (const enemy of monster.damage.keys()) {
      if (canHunt(enemy) && (!monster.target || harm(enemy) > harm(monster.target))) this.hunt(monster, enemy);
    }
    if (monster.target || kindOfMonster(monster.kind).nature !== 'hunts' || !this.world.isDue(monster.lookAt)) return;
    monster.lookAt = now + LOOK_MS;
    const seen = [...monster.known]
      .filter((who) => canHunt(who) && distance(monster.tile, who.tile) <= (monster.golden ? Math.max(GOLDEN_NOTICE, monster.range.notice) : monster.range.notice))
      .sort((a, b) => away(monster.tile, a.tile) - away(monster.tile, b.tile))
      .find((who) => hasLine(this.sight, monster.tile, who.tile));
    if (!seen) return;
    this.hunt(monster, seen);
  }

  private hunt(monster: Monster, target: Character): void {
    const { pack } = kindOfMonster(monster.kind);
    const joining = pack ? [...this.grid.near(monster.tile)].filter((other) => kindOfMonster(other.kind).pack === pack
      && !other.target && !other.goingHome && other.known.has(target) && distance(other.tile, monster.tile) <= PACK_RANGE) : [];
    for (const one of [monster, ...joining]) {
      one.target = target;
      one.since = this.world.now;
      one.trail = [];
    }
  }

  private goHome(monster: Monster): void {
    if (monster.range === monster.place.hunting) monster.home = this.nearestTile(monster); // its home may be far across the ground
    if (monster.stunnedUntil > this.world.now) monster.busyUntil = monster.stunnedUntil = this.world.now;
    monster.target = null;
    monster.goingHome = true;
    monster.since = this.world.now;
    monster.trail = [];
  }

  private nearestTile({ range, tile }: Monster): Point {
    return range.tiles.reduce((best, one) => (away(one, tile) < away(best, tile) ? one : best));
  }

  private wander(monster: Monster): void {
    const { random, now } = this.world;
    if (!this.world.isDue(monster.wanderAt)) return;
    const { least, most } = WANDER_MS;
    if (monster.wanderAt > 0) {
      const direction = Math.floor(random() * 8) as Direction;
      if (contains(monster.range.area, neighbour(monster.tile, direction)) && this.canGo(monster, direction)) {
        this.step(monster, direction, false);
      }
    }
    monster.wanderAt = now + least + random() * (most - least);
  }

  /** One step closer, or around what is in the way. With a `sign` of -1, one step further away. */
  private walk(monster: Monster, to: Point, sign = 1): void {
    if (!this.world.isDue(monster.busyUntil)) return;
    let best: { direction: Direction; left: number } | null = null;
    for (let direction = 0 as Direction; direction < 8; direction++) {
      const next = neighbour(monster.tile, direction);
      const left = sign * away(next, to);
      if ((best && left >= best.left) || monster.trail.some((tile) => tile.x === next.x && tile.y === next.y)
        || !this.canGo(monster, direction)) continue;
      best = { direction, left };
    }
    if (!best) {
      monster.trail = [];
      return;
    }
    monster.trail.push(monster.tile);
    if (monster.trail.length > TRAIL) monster.trail.shift();
    this.step(monster, best.direction, Boolean(monster.target ?? monster.fears));
  }

  private canGo(monster: Monster, direction: Direction): boolean {
    const next = neighbour(monster.tile, direction);
    return canStep(this.world.map, monster.tile, direction) && !this.world.map.buildingAt(next) && !this.world.map.stairsAt(next)
      && !this.taken.has(keyOf(next)) && beyond(monster.range.area, next) <= monster.range.leash;
  }

  private step(monster: Monster, direction: Direction, hurried: boolean): void {
    this.taken.delete(keyOf(monster.tile));
    this.world.step(monster, direction, hurried);
    this.taken.add(keyOf(monster.tile));
  }
}

/** How long until a dead deer is replaced. Longer while its herd is less than half full, but one always comes. */
export function refillOf(herd: number): number {
  return REFILL_MS + (SLOWEST_REFILL_MS - REFILL_MS) * Math.max(0, 1 - herd / (HERD / 2));
}

export interface Loot {
  kind: ItemKind;
  amount: number;
  material?: Material;
  /** Only on magic items. */
  properties?: Properties;
  /** What is left of its durability, for something its bearer has used. */
  left?: number;
}

/** What an animal is good for, and how much of it there is. */
const SPOILS: Partial<Record<MonsterKind, { kind: ItemKind; least: number; most: number; material?: Material }>> = {
  chicken: { kind: 'feather', least: 4, most: 8 },
  sheep: { kind: 'wool', least: 3, most: 5 },
  cow: { kind: 'hide', least: 2, most: 3 },
  deer: { kind: 'hide', least: 3, most: 5 },
  boar: { kind: 'hide', least: 3, most: 5 },
  dog: { kind: 'hide', least: 1, most: 2 },
  wolf: { kind: 'hide', least: 2, most: 3 },
  bear: { kind: 'hide', least: 6, most: 8, material: 'thick' },
};

/** What a skeleton alchemist may have finished. */
const BREWS = ['curepotion', 'healingpotion', 'manapotion', 'poisonpotion'] as const;

/** How likely a magic item is there, and the least and the highest step of its properties. */
const FINDS = {
  skeleton: { chance: 0.01, steps: [1, 2] },
  alchemist: { chance: 0.03, steps: [1, 3] },
  knight: { chance: 0.05, steps: [1, 4] },
  chief: { chance: 0.1, steps: [1, 4] },
  demonlord: { chance: 0.2, steps: [2, 4] },
  chest: { chance: 0.05, steps: [1, 4] },
  lockedChest: { chance: 0.15, steps: [1, 4] },
  fadedmap: { chance: 1, steps: [1, 4] },
  ancientmap: { chance: 1, steps: [3, MAX_STEP] },
  lich: { chance: 1, steps: [3, MAX_STEP] },
  golden: { chance: 0.25, steps: [2, MAX_STEP] },
} as const;
const SECOND_PROPERTY = 0.25;
/** The chance that a step is followed by the next. */
const NEXT_STEP = 0.5;
/** Each is as likely as the others. Those in one group never come together. */
const ON_WEAPONS: readonly (readonly Property[])[] = [['damage'], ['accuracy'], ['speed'], ['undead', 'animals'], ['durability']];
const ON_ARMOUR: readonly (readonly Property[])[] = [['protection'], ['health'], ['mana'], ['durability']];
const WORN = (Object.keys(ITEM_KINDS) as ItemKind[]).filter((kind) => kindOf({ kind }).slot);

/** A magic item, or nothing: any weapon, or any piece of armour or shield. */
export function magicFind(where: keyof typeof FINDS, random: () => number): Loot[] {
  const { chance, steps: [least, highest] } = FINDS[where];
  if (random() >= chance) return [];
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!;
  const armed = random() < 0.5;
  const kind = pick(WORN.filter((one) => (kindOf({ kind: one }).slot === 'right') === armed));
  const properties: Properties = {};
  let groups = armed ? ON_WEAPONS : ON_ARMOUR;
  do {
    const group = pick(groups);
    const property = pick(group);
    let step: number = least;
    while (step < highest && random() < NEXT_STEP) step++;
    properties[property] = 'single' in PROPERTIES[property] ? 1 : step;
    groups = groups.filter((other) => other !== group);
  } while (Object.keys(properties).length < 2 && random() < SECOND_PROPERTY);
  return [{ kind, amount: 1, properties }];
}

/** How many times as much of everything a golden creature leaves. */
const GOLDEN_LOOT = 3;

/** What a monster carried. */
export function lootOf(kind: MonsterKind, random: () => number, golden = false): Loot[] {
  if (golden) {
    const usual = lootOf(kind, random).filter(({ properties }) => !properties);
    return [...usual.map((one): Loot => (one.kind === 'fadedmap' ? { ...one, kind: 'ancientmap' }
      : kindOf(one).stacks ? { ...one, amount: one.amount * GOLDEN_LOOT } : one)), ...magicFind('golden', random)];
  }
  const between = (least: number, most: number) => least + Math.floor(random() * (most - least + 1));
  const spoils = SPOILS[kind];
  if (spoils) return [{ kind: spoils.kind, amount: between(spoils.least, spoils.most), material: spoils.material }];
  const loot: Loot[] = [];
  if (kind === 'skeleton') {
    loot.push({ kind: 'gold', amount: between(5, 15) });
    if (random() < 0.3) loot.push({ kind: 'ingot', amount: between(1, 3) });
    if (random() < 0.3) loot.push({ kind: 'bandage', amount: between(2, 6) });
    if (random() < 0.3) loot.push({ kind: 'arrow', amount: between(3, 10) });
    if (random() < 0.01) loot.push({ kind: 'fadedmap', amount: 1 });
    return [...loot, ...magicFind(kind, random)];
  }
  if (kind === 'alchemist') {
    loot.push({ kind: 'gold', amount: between(15, 30) });
    if (random() < 0.3) loot.push({ kind: 'bottle', amount: between(1, 3) });
    if (random() < 0.3) loot.push({ kind: 'nightshade', amount: between(2, 5) });
    if (random() < 0.15) loot.push({ kind: BREWS[between(0, BREWS.length - 1)]!, amount: 1 });
    if (random() < 0.04) loot.push({ kind: 'fadedmap', amount: 1 });
    return [...loot, ...magicFind(kind, random)];
  }
  if (kind === 'lich') {
    return [
      { kind: 'gold', amount: between(100, 200) }, { kind: 'ingot', amount: between(6, 10), material: 'steelstone' },
      { kind: BREWS[between(0, BREWS.length - 1)]!, amount: 1 }, { kind: 'ancientmap', amount: 1 }, ...magicFind(kind, random),
    ];
  }
  if (kind === 'drake') {
    return [
      { kind: 'gold', amount: between(120, 160) }, { kind: 'fadedmap', amount: 1 }, { kind: HERBS[between(0, HERBS.length - 1)]!, amount: 3 },
      { kind: 'hide', amount: 10, material: 'scaled' },
    ];
  }
  if (kind === 'bandit') {
    loot.push({ kind: 'gold', amount: between(8, 20) });
    if (random() < 0.3) loot.push({ kind: 'bandage', amount: between(2, 6) });
    return loot;
  }
  if (kind === 'cutthroat') {
    loot.push({ kind: 'gold', amount: between(12, 25) });
    if (random() < 0.15) loot.push({ kind: 'dagger', amount: 1, left: between(30, 90) });
    if (random() < 0.15) loot.push({ kind: 'lockpick', amount: between(1, 2) });
    return loot;
  }
  if (kind === 'chief') {
    loot.push({ kind: 'gold', amount: between(60, 100) });
    if (random() < 0.1) loot.push({ kind: 'fadedmap', amount: 1 });
    return [...loot, ...magicFind(kind, random)];
  }
  if (kind === 'imp') {
    loot.push({ kind: 'gold', amount: between(8, 18) });
    if (random() < 0.15) loot.push({ kind: 'nightshade', amount: between(1, 3) });
    return loot;
  }
  if (kind === 'demonspawn') {
    loot.push({ kind: 'gold', amount: between(30, 60) });
    if (random() < 0.15) loot.push({ kind: 'sword', amount: 1, left: between(30, 90) });
    if (random() < 0.15) loot.push({ kind: 'shield', amount: 1, left: between(30, 90) });
    return loot;
  }
  if (kind === 'winged') {
    loot.push({ kind: 'gold', amount: between(40, 80) });
    if (random() < 0.05) loot.push({ kind: 'fadedmap', amount: 1 });
    return loot;
  }
  if (kind === 'demonlord') {
    loot.push({ kind: 'gold', amount: between(100, 150) });
    if (random() < 0.25) loot.push({ kind: 'ancientmap', amount: 1 });
    return [...loot, ...magicFind(kind, random)];
  }
  loot.push({ kind: 'gold', amount: between(40, 80) }, { kind: 'ingot', amount: between(3, 8) });
  if (random() < 0.25) loot.push({ kind: 'sword', amount: 1, left: between(30, 90) });
  if (random() < 0.25) loot.push({ kind: 'shield', amount: 1, left: between(30, 90) });
  if (random() < 0.02) loot.push({ kind: 'ancientmap', amount: 1 });
  return [...loot, ...magicFind('knight', random)];
}

/** What is in a chest of a dungeon. A lock guards more gold. */
export function chestLoot(random: () => number, lock?: ChestLock | null): Loot[] {
  return [...chestOf(random, 1, lock ? CHEST_LOCKS[lock].gold : [20, 40]), ...magicFind(lock ? 'lockedChest' : 'chest', random)];
}

/** What is in the chest that a map led to. */
export function treasureLoot(kind: TreasureMap, random: () => number): Loot[] {
  return [...chestOf(random, TREASURES[kind].piles, TREASURES[kind].gold), ...magicFind(kind, random)];
}

function chestOf(random: () => number, piles: number, [few, many]: readonly [number, number]): Loot[] {
  const between = (least: number, most: number) => least + Math.floor(random() * (most - least + 1));
  const materials = Array.from({ length: piles }, (): Loot => {
    const [kind, material, least, most] = ([['ingot', 'silver', 6, 10], ['ingot', 'steelstone', 4, 8], ['log', 'yew', 6, 10]] as const)[between(0, 2)]!;
    return { kind, material, amount: between(least, most) };
  });
  return [...materials, { kind: 'gold', amount: between(few, many) }];
}

/** The open tiles of an area that belong together, without pockets that nothing could leave. Not those of mined-out rocks, which return. */
function largestPart(map: Ground, area: Rect): Point[] {
  const land: Terrain = { isOpen: (tile) => map.isOpen(tile) && map.workplaceAt(tile) !== 'rock', wallsAt: (tile) => map.wallsAt(tile) };
  const left = new Map(tilesIn(area).filter((tile) => land.isOpen(tile) && !map.buildingAt(tile) && !map.stairsAt(tile))
    .map((tile) => [keyOf(tile), tile]));
  let largest: Point[] = [];
  for (const start of left.values()) {
    const part = [start];
    left.delete(keyOf(start));
    for (const tile of part) {
      for (let direction = 0 as Direction; direction < 8; direction++) {
        const next = neighbour(tile, direction);
        if (canStep(land, tile, direction) && left.delete(keyOf(next))) part.push(next);
      }
    }
    if (part.length > largest.length) largest = part;
  }
  return largest;
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** How many tiles outside an area a tile is. */
export function beyond({ x, y, width, height }: Rect, tile: Point): number {
  return Math.max(0, x - tile.x, tile.x - (x + width - 1), y - tile.y, tile.y - (y + height - 1));
}

/** As the crow flies, so that of two steps the straighter one is closer. */
function away(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function keyOf({ x, y }: Point): string {
  return `${x},${y}`;
}
