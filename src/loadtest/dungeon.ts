/**
 * Usage: node src/loadtest/dungeon.ts [treasure, for the hunts only | lich, for the fights with it only | altar, for those at the altar, which nothing else plays | golden, for duels with golden creatures, likewise | drake, for fights with it, likewise | bandits, for an hour with them, with demons and with knights, likewise]
 * How grown characters fare in the crypt on the real map: how often one, two or three of them beat the lich, and
 * what a group of three brings home in an hour, or until all of them die, beside what a miner does.
 * Also what hunting treasure yields to those who have enough maps, and how many maps a hunter of knights finds. Played by simple bots without a network, so hours take seconds.
 */
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { middleOf } from '../shared/altar.ts';
import { DIG_MS, TREASURE_MAP_SIZE, type TreasureMap } from '../shared/charts.ts';
import { WEAPONS } from '../shared/combat.ts';
import { canWorkOn } from '../shared/gathering.ts';
import { kindOf, type ItemKind, type Slot } from '../shared/items.ts';
import { isLawless } from '../shared/lawless.ts';
import { GILDED, GOLDEN_CHANCE, MONSTERS, type MonsterKind } from '../shared/monsters.ts';
import { MOVE_MANA } from '../shared/moves.ts';
import { kindOfSet } from '../shared/sets.ts';
import { offerFor } from '../shared/shop.ts';
import { maxHealth, maxMana, successChance } from '../shared/skills.ts';
import { DRINK_MS } from '../shared/potions.ts';
import { HERBS, SPELLS, SPELL_RANGE } from '../shared/spells.ts';
import type { Point } from '../shared/tiles.ts';
import { sightOf, tilesIn, type SpawnArea } from '../shared/world-map.ts';
import { VIEW_RANGE, canReach, canStep, distance, hasLine, neighbour } from '../shared/world.ts';
import { loadMap } from '../server/load-map.ts';
import type { ItemRecord } from '../server/items.ts';
import { gildMore, lootOf } from '../server/monsters.ts';
import { AREA_SIZE } from '../server/resources.ts';
import type { Outgoing } from '../server/simulation.ts';
import { fightWorld, item } from '../server/test-fights.ts';
import { TreasureLand } from '../server/treasure-land.ts';

const map = await loadMap();
const sight = sightOf(map);
const HOUR = 3_600_000;
const DIRECTIONS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const keyOf = ({ x, y }: Point) => y * map.size + x;
const lichRoom = map.spawnAreas.find(({ monster }) => monster === 'lich')!;
const entrance = map.stairsAt(map.areas.find(({ kind, x }) => kind === 'stairs' && x < lichRoom.x)!)!;
/** Where each tile leads by one step in each direction, over stairs too. */
const exits = tilesIn({ x: 0, y: 0, width: map.size, height: map.size }).map((tile) => (map.isOpen(tile)
  ? DIRECTIONS.filter((direction) => canStep(map, tile, direction)).map((direction) => {
    const next = neighbour(tile, direction);
    return [direction, keyOf(map.stairsAt(next) ?? next)] as const;
  }) : []));

/** How many steps each tile is from places far away that someone went to. */
const ways = new Map<number, Int32Array>();

/** The first step of a shortest way, around whoever stands on it, or null. */
function stepTo(from: Point, to: Point, taken: Set<number>) {
  const end = keyOf(to);
  if (distance(from, to) > 14) {
    // Looking all over the map at every step would take minutes.
    if (!ways.has(end)) ways.set(end, stepsFrom(to));
    const steps = ways.get(end)!;
    const free = exits[keyOf(from)]!.filter(([, next]) => !taken.has(next) && steps[next]! >= 0);
    return free.length ? free.reduce((a, b) => (steps[b[1]]! < steps[a[1]]! ? b : a))[0] : null;
  }
  const first = new Map<number, number>();
  const queue = [keyOf(from)];
  for (let i = 0; i < queue.length; i++) {
    for (const [direction, next] of exits[queue[i]!]!) {
      if (first.has(next) || next === queue[0] || (taken.has(next) && next !== end)) continue;
      first.set(next, first.get(queue[i]!) ?? direction);
      if (next === end) return first.get(next) as (typeof DIRECTIONS)[number];
      queue.push(next);
    }
  }
  return null;
}

/** A slayer is a warrior with an exceptional silver sword, a champion one in exceptional steelstone plate too, and a warden one with Gravewatch in place of half that plate. */
type Style = 'warrior' | 'slayer' | 'champion' | 'warden' | 'archer' | 'mage';
const PLATE: ItemKind[] = ['platetunic', 'plateleggings', 'platesleeves', 'platehelm', 'plategloves', 'plategorget'];
const LEATHER: ItemKind[] = ['leathertunic', 'leatherleggings', 'leathersleeves', 'leathercap', 'leathergloves', 'leathergorget'];
const FIGHTER = { strength: 90, dexterity: 80, intelligence: 10 };
const ATTRIBUTES = { warrior: FIGHTER, slayer: FIGHTER, champion: FIGHTER, warden: FIGHTER, archer: FIGHTER, mage: { strength: 70, dexterity: 10, intelligence: 100 } };
const POTIONS = 1_000, PICKS = 50, PICKAXE = 51, MAPS = 52, MOST_MAPS = 40;
const lasting = { durability: 1_000_000, maximum: 1_000_000 };

function gear(style: Style, owner: number): ItemRecord[] {
  const set = kindOfSet('gravewatch');
  const plate = style === 'warden' ? [...set.pieces, ...PLATE.filter((kind) => !set.pieces.some((piece) => kindOf({ kind: piece }).slot === kindOf({ kind }).slot))] : PLATE;
  const worn = style === 'mage' ? LEATHER : [...plate, ...(style === 'archer' ? ['bow' as const] : ['katana' as const, 'heater' as const])];
  let id = owner * 100;
  return [
    ...worn.map((kind) => item(id++, kind === 'katana' && style !== 'warrior' ? 'sword' : kind, {
      owner, slot: kindOf({ kind }).slot as Slot, ...lasting,
      ...(kind === 'katana' && style !== 'warrior' && { maker: 'Smith', material: 'silver' }), ...(PLATE.includes(kind) && (style === 'champion' || style === 'warden') && { maker: 'Smith', material: 'steelstone' }),
      ...(style === 'warden' && set.pieces.includes(kind) && { maker: 'Smith', material: set.material }),
    })),
    item(id++, 'bandage', { owner, amount: 400 }),
    ...(style === 'archer' ? [item(id++, 'arrow', { owner, amount: 2_000 })] : []),
    ...(style === 'mage' ? [item(id++, 'spellbook', { owner }), ...HERBS.map((kind) => item(id++, kind, { owner, amount: 300 }))] : []),
  ];
}

/** Plays until the time is over, or until `done` says so. */
function play(styles: Style[], { start, areas = map.spawnAreas, ms, route, kite = false, careful = false, moves = false, dodges = false, locksmith = false, treasure, done = () => false }: {
  start: Point[]; areas?: readonly SpawnArea[]; ms: number;
  /** Where to look for more, one after the other. Without it they only fight what they see. */
  route?: Point[];
  /** Whether those who shoot keep out of the reach of what they shoot at. */
  kite?: boolean;
  /** Whether they step back when badly hurt, drink potions and bandage each other, as people do. */
  careful?: boolean;
  /** Whether they get behind something when the drake draws breath at them. */
  dodges?: boolean;
  /** Whether those with weapons use special moves. */
  moves?: boolean;
  /** Whether the first of them has 80 Lockpicking and all the lockpicks it needs. */
  locksmith?: boolean;
  /** What maps the first of them has, as many as it can use, each read already. */
  treasure?: TreasureMap;
  done?: (state: { killed: Partial<Record<MonsterKind, number>>; alive: number }) => boolean;
}) {
  const ground: typeof map = Object.create(map, { spawnAreas: { value: areas } });
  const names = styles.map((_, i) => `Hero ${'abcdef'[i]}`);
  const skills = { swordsmanship: 900, archery: 900, magery: 900, meditation: 900, tactics: 900, parrying: 900, healing: 900 };
  const { spots } = TreasureLand.of(map);
  const crosses = treasure ? Array.from({ length: MOST_MAPS }, () => spots[Math.floor(Math.random() * spots.length)]!) : [];
  let [chestId, workingUntil] = [0, 0];
  const w = fightWorld({
    people: names, ground, items: [...(careful ? styles.map((_, i) => item(POTIONS + i, 'healingpotion', { owner: i + 1, amount: 20 })) : []), ...(treasure ? [item(PICKAXE, 'pickaxe', { owner: 1, ...lasting }), ...crosses.map((cross, i) => item(MAPS + i, treasure, { owner: 1, chart: { x: 0, y: 0, size: TREASURE_MAP_SIZE, of: '', cross } }))] : []), ...styles.flatMap((style, i) => gear(style, i + 1)), ...(locksmith ? [item(PICKS, 'lockpick', { owner: 1, amount: 500 })] : [])],
    change: (all) => all.forEach((one, i) => {
      const attributes = ATTRIBUTES[styles[i]!];
      Object.assign(one, start[i], { attributes, skills: { ...one.skills, ...skills, ...(locksmith && i === 0 && { lockpicking: 800 }) }, health: maxHealth(attributes), mana: maxMana(attributes) });
    }),
  });
  const own = new Set(w.known.keys());
  const foes = new Map<number, { kind: MonsterKind; x: number; y: number }>();
  const me = styles.map(() => ({ epoch: 0, busy: false, casting: false, mana: 100, rested: 0, thirst: 0, leg: 0, burns: 0 }));
  const killed: Partial<Record<MonsterKind, number>> = {};
  const loot: Record<string, number> = {};
  let deaths = 0;
  let risen = false;
  let gone: number[] = [];
  const listen = (messages: Outgoing[]) => {
    for (const { to, message } of messages) {
      const hero = me[to - 1]!;
      if (message.type === 'champion') risen = true;
      if (message.type === 'enter' && message.monster) foes.set(message.id, { kind: message.monster, x: message.x, y: message.y });
      if (message.type === 'step' && message.id < 0 && foes.has(message.id)) Object.assign(foes.get(message.id)!, { x: message.x, y: message.y });
      if (message.type === 'leave' && message.died && foes.has(message.id)) {
        const { kind } = foes.get(message.id)!;
        killed[kind] = (killed[kind] ?? 0) + 1;
        foes.delete(message.id);
      }
      if (message.type === 'items' && to === 1) chestId = message.items.find(({ kind }) => kind === 'treasurechest')?.id ?? chestId;
      if (message.type === 'chest' || (message.type === 'dug' && message.result === 'gone')) chestId = 0;
      if (message.type === 'chest') {
        loot.chests = (loot.chests ?? 0) + 1;
        loot.chestGold = (loot.chestGold ?? 0) + message.contents.find(({ kind }) => kind === 'gold')!.amount;
      }
      if (message.type === 'picked') loot.broken = (loot.broken ?? 0) + 1;
      if (message.type === 'healing') hero.busy = true;
      if (message.type === 'healed' || message.type === 'healingEnded') hero.busy = false;
      if (message.type === 'mana') hero.mana = message.mana;
      if (message.type === 'ready') hero.rested = w.now + message.rest;
      if (message.type === 'breath' && message.target === to) {
        hero.burns = w.now + MONSTERS.drake.breath.drawMs;
        loot.breaths = (loot.breaths ?? 0) + 1;
      }
      if (message.type === 'swing' && message.shot && message.id < 0 && message.target === to && !message.damage) loot.avoided = (loot.avoided ?? 0) + 1;
      if (message.type === 'casting' && message.id === to) hero.casting = true;
      if ((message.type === 'spell' || message.type === 'castingEnded') && message.id === to) hero.casting = false;
      if (message.type === 'correct') hero.epoch = message.epoch;
      if (message.type === 'ghost' && message.id === to) hero.busy = false;
      if (message.type === 'ghost' && message.ghost && message.id === to) deaths++;
      if (message.type === 'broken') gone.push(...message.tiles.map(keyOf));
      if (message.type === 'breaks') gone.push(keyOf(message));
      if (message.type === 'mends') gone = gone.filter((one) => one !== keyOf(message));
    }
  };
  listen(w.first);
  const chests = tilesIn({ x: lichRoom.x - 60, y: lichRoom.y, width: 73, height: 48 }).filter((tile) => map.breakableAt(tile) === 'chest');
  while (w.now < ms) {
    const people = styles.map((_, i) => w.saved.get(i + 1)!);
    if (done({ killed, alive: people.filter(({ health }) => health > 0).length })) break;
    // What is out of everyone's view is forgotten.
    for (const [id, foe] of foes) if (!people.some((one) => distance(one, foe) <= VIEW_RANGE + 2)) foes.delete(id);
    const store = [...w.known.values()];
    for (const [i, one] of people.entries()) {
      const id = i + 1;
      const [hero, style] = [me[i]!, styles[i]!];
      const taken = new Set([...people.filter((other) => other !== one), ...foes.values()].map(keyOf));
      const walk = (to: Point) => {
        const direction = stepTo(one, to, taken) ?? stepTo(one, to, new Set());
        if (direction !== null) w.sim.step(id, direction, true, hero.epoch);
      };
      if (one.health === 0) {
        // Whoever is left brings it back, or else it goes to the healer.
        const friend = people.find((other) => other !== one && other.health > 0);
        if (treasure && canReach(map, one, map.healer!, 2)) w.do(id, { type: 'healer' });
        else if (friend && distance(friend, one) < 25) { w.do(id, { type: 'answer', yes: true }); if (distance(friend, one) > 1) walk(friend); }
        else if (map.healer && canReach(map, one, map.healer, 2)) w.do(id, { type: 'healer' });
        else if (route) walk(map.healer!);
        continue;
      }
      if (hero.casting) continue;
      const most = maxHealth(one.attributes);
      const near = [...foes].filter(([, foe]) => distance(one, foe) <= 12 && hasLine(sight, one, foe))
        .sort((a, b) => distance(one, a[1]) - distance(one, b[1]))[0];
      const away = near ? distance(one, near[1]) : Infinity;
      const reach = style === 'mage' ? SPELL_RANGE : WEAPONS[style === 'archer' ? 'bow' : 'katana']!.range;
      if (dodges && near && w.now < hero.burns) {
        const cover = tilesIn({ x: one.x - 5, y: one.y - 5, width: 11, height: 11 })
          .filter((tile) => map.isOpen(tile) && (!hasLine(sight, near[1], tile) || distance(near[1], tile) > MONSTERS.drake.breath.range))
          .sort((a, b) => distance(one, a) - distance(one, b))[0];
        if (cover && distance(one, cover) > 0) walk(cover);
        if (cover) continue;
      }
      const ghost = people.findIndex((other) => other.health === 0 && distance(one, other) <= 2);
      if (!hero.busy && ghost >= 0 && !near) { w.do(id, { type: 'bandage', id: ghost + 1 }); continue; }
      if (!hero.busy && one.health < most * (near ? 0.75 : 0.9)) w.do(id, { type: 'bandage', id });
      if (careful && one.health < most * 0.6 && w.now >= hero.thirst) {
        w.do(id, { type: 'drink', id: POTIONS + i });
        hero.thirst = w.now + DRINK_MS;
      }
      const hurt = careful && !hero.busy && one.health >= most * 0.75 ? people.findIndex((other) => other !== one && other.health > 0 && other.health < most * 0.7 && distance(one, other) <= 1) : -1;
      if (hurt >= 0) w.do(id, { type: 'bandage', id: hurt + 1 });
      if (!near && one.health < most * 0.8) continue;
      const fallen = treasure && !near && people.find((other) => other.health === 0 && distance(one, other) < 25);
      if (fallen) { if (distance(one, fallen) > 1) walk(fallen); continue; }
      const undressed = !near && store.find((thing) => thing.owner === id && !thing.slot && own.has(thing.id) && kindOf(thing).slot);
      if (undressed) { w.sim.move(id, undressed.id, 1, { in: 'worn' }); continue; }
      const corpse = !near && w.corpses().filter(({ corpse: who, id: bag }) => (who!.of !== 'person' || who!.owner === id) && store.some((thing) => thing.bag === bag) && ((treasure && who!.of === 'person') || distance(one, store.find((thing) => thing.id === bag)!) < 20))
        .sort((a, b) => distance(one, a) - distance(one, b))[0];
      const chest = !near && chests.find((tile) => (!map.lockAt(tile) || (locksmith && i === 0)) && !gone.includes(keyOf(tile)) && distance(one, tile) < 13);
      if (near) {
        const [foe, at] = near;
        const isSafe = away > (at.kind === 'lich' ? 8 : 3);
        const flees = careful && one.health < most * 0.45 && away <= 4;
        const free = (flees || (kite && (style === 'archer' || style === 'mage') && !isSafe)) && DIRECTIONS.filter((direction) => canStep(map, one, direction) && !map.stairsAt(neighbour(one, direction)) && !taken.has(keyOf(neighbour(one, direction))))
          .sort((a, b) => distance(neighbour(one, b), at) - distance(neighbour(one, a), at))[0];
        if (typeof free === 'number' && distance(neighbour(one, free), at) > away) w.sim.step(id, free, true, hero.epoch);
        else if (away > reach || !hasLine(sight, one, at)) walk(at);
        else if (style === 'mage') {
          const spell = hero.mana >= SPELLS.lightning.mana ? 'lightning' : hero.mana >= SPELLS.firedart.mana ? 'firedart' : null;
          if (spell) w.do(id, { type: 'cast', spell, id: foe });
        } else {
          w.do(id, { type: 'attack', id: foe });
          const { readied, mana } = w.sim['present'].get(id)!;
          if (moves && mana >= MOVE_MANA && w.now >= hero.rested && readied === null) w.do(id, { type: 'ready', on: true });
        }
      } else if (corpse) {
        if (distance(one, corpse) > 1) walk(corpse);
        else {
          w.sim.open(id, corpse.id);
          w.do(id, { type: 'takeAll', id: corpse.id });
        }
      } else if (chest) {
        if (distance(one, chest) > 1) walk(tilesIn({ x: chest.x - 1, y: chest.y - 1, width: 3, height: 3 }).find((tile) => map.isOpen(tile))!);
        else w.do(id, map.lockAt(chest) ? { type: 'pick', id: PICKS, x: chest.x, y: chest.y } : { type: 'smash', ...chest });
      } else if (treasure && i === 0 && crosses.some((_, n) => w.known.get(MAPS + n)?.owner === 1)) {
        const cross = crosses.find((_, n) => w.known.get(MAPS + n)?.owner === 1)!;
        if (w.now < workingUntil) continue;
        if (distance(one, cross) > 1) {
          if (people.every((other, n) => distance(one, other) < 12 && other.health >= maxHealth(ATTRIBUTES[styles[n]!]) * 0.85)) walk(cross);
        } else if (chestId) w.do(id, { type: 'pick', id: PICKS, lock: chestId });
        else {
          w.sim.use(id, PICKAXE, cross);
          workingUntil = w.now + DIG_MS + 400;
        }
      } else if (route && (i === 0 || distance(one, people[0]!) > 4 || people[0]!.health === 0)) {
        const to = i === 0 || people[0]!.health === 0 ? route[hero.leg % route.length]! : people[0]!;
        // The first waits until the others are there and all are well.
        if (i > 0 || people.every((other, n) => distance(one, other) < 12 && other.health >= maxHealth(ATTRIBUTES[styles[n]!]) * 0.85)) walk(to);
        if (distance(one, to) < 3) hero.leg++;
      }
    }
    listen(w.run(200));
    // Counted and put down at once, so that nobody carries too much.
    for (const one of [...w.known.values()]) {
      if (one.owner === null || own.has(one.id) || one.slot || ['bandage', 'arrow'].includes(one.kind)) continue;
      const what = `${one.material ? `${one.material} ` : ''}${one.kind}`;
      loot[what] = (loot[what] ?? 0) + one.amount;
      loot.value = (loot.value ?? 0) + one.amount * (one.kind === 'gold' ? 1 : offerFor({ kind: one.kind, durability: one.durability ?? undefined, material: one.material ?? undefined, properties: one.properties ?? undefined }) ?? 0);
      const at = w.saved.get(one.owner)!;
      w.sim.move(one.owner, one.id, one.amount, { in: 'ground', x: at.x, y: at.y });
    }
  }
  const people = styles.map((_, i) => w.saved.get(i + 1)!);
  return { killed, loot, deaths, risen, alive: people.filter(({ health }) => health > 0).length, ms: w.now };
}

/** How many steps each tile is away, or -1. */
function stepsFrom(start: Point): Int32Array {
  const steps = new Int32Array(map.size ** 2).fill(-1);
  const queue = [keyOf(start)];
  steps[queue[0]!] = 0;
  for (let i = 0; i < queue.length; i++) {
    for (const [, next] of exits[queue[i]!]!) {
      if (steps[next] !== -1) continue;
      steps[next] = steps[queue[i]!]! + 1;
      queue.push(next);
    }
  }
  return steps;
}

/** What a miner with 80 Mining takes home in an hour, whom no monster bothers. */
function mine(seeks: boolean) {
  const ground: typeof map = Object.create(map, { spawnAreas: { value: [] } });
  const start = tilesIn(map.spawn).find((tile) => map.isOpen(tile))!;
  const w = fightWorld({
    people: ['Miner'], ground, items: [item(1, 'pickaxe', { owner: 1, ...lasting })],
    change: ([one]) => { Object.assign(one!, start, { attributes: ATTRIBUTES.warrior, skills: { ...one!.skills, mining: 800 } }); },
  });
  // Each with the places to stand at it.
  const rocks = new Map(tilesIn({ x: 0, y: 0, width: map.size, height: map.size }).filter((tile) => map.workplaceAt(tile) === 'rock').map((rock) =>
    [keyOf(rock), DIRECTIONS.map((direction) => neighbour(rock, direction)).filter((tile) => map.isOpen(tile) && canWorkOn(map, tile, rock))] as const));
  const areaOf = (rock: number) => `${Math.floor(rock % map.size / AREA_SIZE)} ${Math.floor(rock / map.size / AREA_SIZE)}`;
  const dug = new Map<string, { lumps: number; steelstone: number }>();
  const ore: Record<string, number> = {};
  let steps = stepsFrom(start);
  while (w.now < HOUR && rocks.size > 0) {
    let best: { rock: number; stand: Point; away: number } | null = null;
    for (const [rock, places] of rocks) {
      const stand = places.filter((tile) => steps[keyOf(tile)]! >= 0).sort((a, b) => steps[keyOf(a)]! - steps[keyOf(b)]!)[0];
      const seen = dug.get(areaOf(rock));
      // Whoever looks for steelstone gives up an area after five lumps without any.
      if (!stand || (seeks && seen && seen.lumps >= 5 && !seen.steelstone)) rocks.delete(rock);
      else if (!best || steps[keyOf(stand)]! < best.away) best = { rock, stand, away: steps[keyOf(stand)]! };
    }
    if (!best) break;
    steps = stepsFrom(best.stand);
    for (let at: Point = w.saved.get(1)!; keyOf(at) !== keyOf(best.stand) && w.now < HOUR; at = w.saved.get(1)!) {
      const [way] = exits[keyOf(at)]!.reduce((a, b) => (steps[b[1]]! < steps[a[1]]! ? b : a));
      w.sim.step(1, way, true, 0);
      w.run(200);
    }
    const area = dug.get(areaOf(best.rock)) ?? { lumps: 0, steelstone: 0 };
    dug.set(areaOf(best.rock), area);
    w.sim.use(1, 1, { x: best.rock % map.size, y: Math.floor(best.rock / map.size) });
    for (let resting = false; !resting && w.now < HOUR && !(seeks && area.lumps >= 5 && !area.steelstone);) {
      resting = w.run(1_000).some(({ message }) => message.type === 'rest');
      for (const lump of [...w.known.values()].filter(({ kind, owner }) => kind === 'ore' && owner === 1)) {
        ore[lump.material ?? 'iron'] = (ore[lump.material ?? 'iron'] ?? 0) + lump.amount;
        area.lumps += lump.amount;
        if (lump.material === 'steelstone') area.steelstone += lump.amount;
        w.sim.move(1, lump.id, lump.amount, { in: 'ground', x: w.saved.get(1)!.x, y: w.saved.get(1)!.y });
      }
    }
    rocks.delete(best.rock);
  }
  // A failure at the forge loses half of what an attempt takes.
  const sure = successChance(800, { from: 0, sure: 100 });
  const ingots = (lumps = 0) => lumps * sure / (2 * sure + (1 - sure));
  return { minutes: w.now / 60_000, areas: dug.size, ore: Object.values(ore).reduce((sum, one) => sum + one, 0), steelstone: ingots(ore.steelstone), silver: ingots(ore.silver) };
}

/** Fights in the last room only, from its door. */
const fights: Record<string, { styles: Style[]; kite?: boolean; moves?: boolean }> = {
  'One warrior': { styles: ['warrior'] },
  'One with a silver sword': { styles: ['slayer'] },
  'One with a silver sword and the best plate': { styles: ['champion'] },
  'One with a silver sword and Gravewatch': { styles: ['warden'] },
  'One with a silver sword and Gravewatch, special moves': { styles: ['warden'], moves: true },
  'Two warriors': { styles: ['warrior', 'warrior'] },
  'Two with silver swords': { styles: ['slayer', 'slayer'] },
  'Three warriors': { styles: ['warrior', 'warrior', 'warrior'] },
  'Warrior, archer and mage': { styles: ['warrior', 'archer', 'mage'] },
  'One archer who stands': { styles: ['archer'] },
  'One archer who keeps away': { styles: ['archer'], kite: true },
  'One archer who keeps away, special moves': { styles: ['archer'], kite: true, moves: true },
  'One mage who stands': { styles: ['mage'] },
  'One mage who keeps away': { styles: ['mage'], kite: true },
};
/** All four waves and the champion on the real map. */
const altar: Record<string, { styles: Style[]; kite?: boolean; moves?: boolean; careful?: boolean }> = {
  'One with a silver sword and Gravewatch, special moves, at the altar': { styles: ['warden'], moves: true },
  'One archer who keeps away, special moves, at the altar': { styles: ['archer'], kite: true, moves: true },
  'One mage who keeps away, at the altar': { styles: ['mage'], kite: true },
  'Two warriors at the altar': { styles: ['warrior', 'warrior'] },
  'Three warriors at the altar': { styles: ['warrior', 'warrior', 'warrior'] },
  'Four warriors at the altar': { styles: ['warrior', 'warrior', 'warrior', 'warrior'] },
  'Four with silver swords, special moves, at the altar': { styles: ['slayer', 'slayer', 'slayer', 'slayer'], moves: true },
  'Two warriors, archer and mage at the altar': { styles: ['warrior', 'warrior', 'archer', 'mage'] },
  'Three warriors at the altar, careful': { styles: ['warrior', 'warrior', 'warrior'], careful: true },
  'Four warriors at the altar, careful': { styles: ['warrior', 'warrior', 'warrior', 'warrior'], careful: true },
  'Four with silver swords, special moves, at the altar, careful': { styles: ['slayer', 'slayer', 'slayer', 'slayer'], moves: true, careful: true },
  'One with a silver sword and Gravewatch, special moves, at the altar, careful': { styles: ['warden'], moves: true, careful: true },
  'Six warriors at the altar': { styles: ['warrior', 'warrior', 'warrior', 'warrior', 'warrior', 'warrior'] },
};
/** Against one creature of the Lawless Lands, always a golden one. */
const DUELISTS: Record<string, { styles: Style[]; kite?: boolean }> = {
  'One warrior': { styles: ['warrior'] }, 'Two warriors': { styles: ['warrior', 'warrior'] },
  'One archer who keeps away': { styles: ['archer'], kite: true }, 'One mage who keeps away': { styles: ['mage'], kite: true },
};
const duels = Object.keys(DUELISTS).flatMap((who) => GILDED.flatMap((kind) => `${who} against a golden ${kind}`));
/** Against the drake. */
const HUNTERS: Record<string, { styles: Style[]; kite?: boolean; moves?: boolean; careful?: boolean; dodges?: boolean }> = {
  'One warrior': { styles: ['warrior'] },
  'One warrior, careful': { styles: ['warrior'], careful: true, dodges: true },
  'One in the best plate, special moves, careful': { styles: ['champion'], moves: true, careful: true, dodges: true },
  'One archer who keeps away': { styles: ['archer'], kite: true },
  'One archer who keeps away and takes cover': { styles: ['archer'], kite: true, dodges: true },
  'One archer who keeps away, careful': { styles: ['archer'], kite: true, moves: true, careful: true, dodges: true },
  'One mage who keeps away': { styles: ['mage'], kite: true },
  'One mage who keeps away and takes cover': { styles: ['mage'], kite: true, dodges: true },
  'Two warriors': { styles: ['warrior', 'warrior'] },
  'Two warriors, careful': { styles: ['warrior', 'warrior'], careful: true, dodges: true },
  'Warrior and archer': { styles: ['warrior', 'archer'] },
  'Three warriors': { styles: ['warrior', 'warrior', 'warrior'] },
  'Warrior, archer and mage': { styles: ['warrior', 'archer', 'mage'] },
  'Warrior, archer and mage, careful': { styles: ['warrior', 'archer', 'mage'], careful: true, dodges: true },
};
const beasts = Object.keys(HUNTERS).map((who) => `${who} against the drake`);
const DUELS = 40;
const RISINGS = 6;
const miners: Record<string, boolean> = { 'Miner with 80 Mining, digs everything': false, 'Miner with 80 Mining, seeks steelstone': true };
const hunts: Record<string, { styles: Style[]; treasure?: TreasureMap }> = {
  'Three warriors with faded maps': { styles: ['warrior', 'warrior', 'warrior'], treasure: 'fadedmap' },
  'Three warriors with ancient maps': { styles: ['warrior', 'warrior', 'warrior'], treasure: 'ancientmap' },
  'Warrior, archer and mage with ancient maps': { styles: ['warrior', 'archer', 'mage'], treasure: 'ancientmap' },
  'One warrior with faded maps': { styles: ['warrior'], treasure: 'fadedmap' },
  'One warrior among knights': { styles: ['warrior'] },
  'Three warriors among knights': { styles: ['warrior', 'warrior', 'warrior'] },
};
/** Who stays for an hour where these live, and where that is. */
const STAYS = { knights: { x: 18, y: 14 }, 'bandits on the west road': { x: 16, y: 128 }, 'the bandit chief': { x: 68, y: 52 }, 'bandits in the Lawless Lands': { x: 178, y: 190 }, imps: { x: 22, y: 212 }, 'the greater demons': { x: 12, y: 212 } };
const stays: Record<string, { styles: Style[]; at: Point }> = Object.fromEntries(Object.entries(STAYS).flatMap(([who, at]) => [
  [`One warrior with ${who}`, { styles: ['warrior'], at }], [`Two warriors with ${who}`, { styles: ['warrior', 'warrior'], at }],
]));
const FIGHTS = 600, HOURS = 6, SHIFTS = 12;
const center = ({ x, y, width, height }: SpawnArea): Point => tilesIn({ x: x + 3, y: y + 3, width: width - 6, height: height - 6 }).find((tile) => map.isOpen(tile))!;
const door = { x: lichRoom.x - 3, y: lichRoom.y + 5 };

if (isMainThread) {
  const run = <T = ReturnType<typeof play>>(name: string) => new Promise<T[]>((resolve, reject) => {
    new Worker(new URL(import.meta.url), { workerData: name }).once('message', resolve).once('error', reject);
  });
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const report: Record<string, object> = {};
  const income: Record<string, object> = {};
  const mined: Record<string, object> = {};
  const hunted: Record<string, object> = {};
  const onlyHunts = process.argv[2] === 'treasure';
  const onlyLich = process.argv[2] === 'lich';
  if (process.argv[2] === 'altar') {
    const left = Object.keys(altar).flatMap((name) => Array.from({ length: 5 }, () => name));
    const all: Record<string, ReturnType<typeof play>[]> = {};
    await Promise.all(Array.from({ length: Math.ceil(availableParallelism() / 2) }, async () => {
      for (let name = left.shift(); name; name = left.shift()) (all[name] ??= []).push(...await run(name));
    }));
    console.table(Object.fromEntries(Object.keys(altar).map((name) => {
      const won = all[name]!.filter(({ killed }) => killed.king);
      return [name, {
        fights: all[name]!.length, 'king killed': won.length, 'king risen': all[name]!.filter(({ risen }) => risen).length, 'minutes to win': Number(mean(won.map(({ ms }) => ms / 60_000)).toFixed(1)),
        'nobody left': all[name]!.filter(({ alive }) => !alive).length, 'deaths a fight': Number(mean(all[name]!.map(({ deaths }) => deaths)).toFixed(1)), 'killed a fight': Math.round(mean(all[name]!.map(({ killed }) => Object.values(killed).reduce((sum, one) => sum + one, 0)))),
      }];
    })));
    process.exit();
  }
  if (process.argv[2] === 'golden' || process.argv[2] === 'drake') {
    const names = process.argv[2] === 'drake' ? beasts : duels;
    const left = [...names];
    await Promise.all(Array.from({ length: Math.ceil(availableParallelism() / 2) }, async () => {
      for (let name = left.shift(); name; name = left.shift()) {
        const all = await run(name);
        const won = all.filter(({ killed, deaths }) => Object.keys(killed).length > 0 && !deaths);
        report[name] = { 'won without a death %': Math.round(100 * won.length / all.length), 'nobody left %': Math.round(100 * all.filter(({ alive }) => !alive).length / all.length), seconds: Math.round(mean(won.map(({ ms }) => ms / 1_000))), ...(names === beasts && { 'drake killed %': Math.round(100 * all.filter(({ killed }) => killed.drake).length / all.length), 'breaths a fight': Number(mean(all.map(({ loot }) => loot.breaths ?? 0)).toFixed(1)), avoided: Number(mean(all.map(({ loot }) => loot.avoided ?? 0)).toFixed(1)) }) };
      }
    }));
    console.table(Object.fromEntries(names.map((name) => [name, report[name]])));
    if (names === beasts) process.exit();
    const worth = (kind: MonsterKind, golden: boolean) => mean(Array.from({ length: 20_000 }, () => lootOf(kind, Math.random, golden)
      .reduce((sum, { left: _, ...one }) => sum + one.amount * (one.kind === 'gold' ? 1 : offerFor(one) ?? 0), 0)));
    console.table(Object.fromEntries(GILDED.map((kind) => {
      const [usual, golden] = [worth(kind, false), worth(kind, true)];
      return [kind, { 'gold with sales': Number(usual.toFixed(1)), golden: Number(golden.toFixed(1)), 'on average': Number((usual * (1 - GOLDEN_CHANCE) + golden * GOLDEN_CHANCE).toFixed(1)) }];
    })));
    process.exit();
  }
  if (process.argv[2] === 'bandits') {
    const all: Record<string, ReturnType<typeof play>[]> = {};
    const left = Object.keys(stays).flatMap((name) => Array.from({ length: HOURS }, () => name));
    await Promise.all(Array.from({ length: Math.ceil(availableParallelism() / 2) }, async () => {
      for (let name = left.shift(); name; name = left.shift()) (all[name] ??= []).push(...await run(name));
    }));
    console.log('In an hour, for all of them together:');
    console.table(Object.fromEntries(Object.keys(stays).map((name) => [name, {
      gold: Math.round(mean(all[name]!.map(({ loot }) => loot.gold ?? 0))), 'with sales': Math.round(mean(all[name]!.map(({ loot }) => loot.value ?? 0))), deaths: Number(mean(all[name]!.map(({ deaths }) => deaths)).toFixed(1)),
      ...Object.fromEntries((['knight', 'bandit', 'cutthroat', 'chief', 'imp', 'demonspawn', 'winged', 'demonlord'] as const).map((kind) => [kind, Number(mean(all[name]!.map(({ killed }) => killed[kind] ?? 0)).toFixed(1))])),
    }])));
    process.exit();
  }
  // One hour each, and not all at once, or the computer could do nothing else.
  const waiting = onlyLich ? [] : Object.entries(hunts).flatMap(([name, { treasure }]) => Array.from({ length: treasure ? HOURS : 2 * HOURS }, () => name));
  const done: Record<string, ReturnType<typeof play>[]> = {};
  await Promise.all(Array.from({ length: Math.ceil(availableParallelism() / 2) }, async () => {
    for (let name = waiting.shift(); name; name = waiting.shift()) (done[name] ??= []).push(...await run(name));
  }));
  for (const name of onlyLich ? [] : Object.keys(hunts)) {
    const all = done[name]!;
    const hours = all.reduce((sum, { ms }) => sum + ms / HOUR, 0);
    const total = (what: string) => all.reduce((sum, { loot }) => sum + (loot[what] ?? 0), 0);
    const chests = total('chests');
    const each = (what: string) => Number((total(what) / hours).toFixed(1));
    hunted[name] = {
      hours, chests: each('chests'), 'minutes a chest': Number((hours * 60 / chests).toFixed(1)), 'gold a chest': Math.round(total('chestGold') / chests), 'gold in all': Math.round(each('gold')), 'with sales': Math.round(each('value')),
      steelstone: each('steelstone ingot'), silver: each('silver ingot'), yew: each('yew log'), knights: Number((all.reduce((sum, { killed }) => sum + (killed.knight ?? 0), 0) / hours).toFixed(1)),
      'faded maps': each('fadedmap'), 'ancient maps': each('ancientmap'), deaths: Number((all.reduce((sum, { deaths }) => sum + deaths, 0) / hours).toFixed(1)),
    };
  }
  if (!onlyLich) {
    console.log('In an hour, for all of them together:');
    console.table(Object.fromEntries(Object.keys(hunts).map((name) => [name, hunted[name]])));
  }
  if (onlyHunts) process.exit();
  await Promise.all([
    ...Object.keys(fights).map(async (name) => {
      const all = await run(name);
      const won = all.filter(({ killed }) => killed.lich);
      report[name] = { fights: all.length, 'lich killed': won.length, 'killed without a death': won.filter(({ deaths }) => !deaths).length, 'minutes to win': Number(mean(won.map(({ ms }) => ms / 60_000)).toFixed(1)), 'nobody won': all.filter(({ killed, alive }) => !killed.lich && alive > 0).length };
    }),
    ...(onlyLich ? [] : ['Three warriors for an hour', 'Three warriors, one a locksmith, for an hour', 'Warrior, archer and mage for an hour']).map(async (name) => {
      const all = await run(name);
      const each = (what: string) => Math.round(mean(all.map(({ loot }) => loot[what] ?? 0)));
      income[name] = {
        gold: each('gold'), chests: Number(mean(all.map(({ loot }) => loot.chests ?? 0)).toFixed(1)), 'gold in chests': each('chestGold'), 'lockpicks broken': Number(mean(all.map(({ loot }) => loot.broken ?? 0)).toFixed(1)), 'gold and sales': each('value'), 'all died': all.filter(({ alive }) => alive === 0).length, minutes: Math.round(mean(all.map(({ ms }) => ms / 60_000))), steelstone: each('steelstone ingot'), silver: each('silver ingot'), yew: each('yew log'),
        deaths: mean(all.map(({ deaths }) => deaths)), liches: mean(all.map(({ killed }) => killed.lich ?? 0)), knights: mean(all.map(({ killed }) => killed.knight ?? 0)),
      };
    }),
    ...(onlyLich ? [] : Object.keys(miners)).map(async (name) => {
      const all = (await Promise.all(Array.from({ length: SHIFTS }, () => run<ReturnType<typeof mine>>(name)))).flat();
      mined[name] = Object.fromEntries((['ore', 'steelstone', 'silver', 'areas', 'minutes'] as const).map((what) => [what, Number(mean(all.map((one) => one[what])).toFixed(1))]));
    }),
  ]);
  console.table(Object.fromEntries(Object.keys(fights).map((name) => [name, report[name]])));
  if (onlyLich) process.exit();
  console.table(income);
  console.table(mined); // steelstone and silver as ingots
} else {
  const fight = fights[workerData];
  const crypt = map.spawnAreas.filter(({ x }) => x >= entrance.x - 2);
  const last = map.spawnAreas.filter(({ x, y }) => x === lichRoom.x && y === lichRoom.y);
  const search = hunts[workerData];
  const knights = map.spawnAreas.filter(({ monster, x }) => monster === 'knight' && x < entrance.x - 2);
  const square = tilesIn(map.spawn).filter((tile) => map.isOpen(tile));
  const rising = altar[workerData];
  const middle = middleOf(map.altar!);
  const edge = tilesIn(map.altar!).filter((tile) => map.isOpen(tile)).sort((a, b) => a.x - b.x || distance(a, middle) - distance(b, middle));
  const [, who, kind] = /^(.+) against (?:a golden|the) (\w+)$/.exec(workerData) ?? [];
  const home = map.spawnAreas.find((area) => area.monster === kind && isLawless(map, area));
  if (home) gildMore(1);
  const duelist = DUELISTS[who!] && kind !== 'drake' ? DUELISTS[who!]! : HUNTERS[who!]!;
  const steps = home && stepsFrom(center(home));
  const paths = home ? tilesIn(home).filter((tile) => steps![keyOf(tile)]! >= 0).sort((a, b) => steps![keyOf(a)]! - steps![keyOf(b)]!) : [];
  const stay = stays[workerData];
  const there = stay && map.spawnAreas.filter(({ x, y }) => x === stay.at.x && y === stay.at.y);
  parentPort!.postMessage(stay ? [play(stay.styles, { start: tilesIn(there![0]!).filter((tile) => map.isOpen(tile)), areas: there, ms: HOUR, route: tilesIn(there![0]!).filter((tile) => map.isOpen(tile)).filter((_, i) => i % 9 === 0) })] : home ? Array.from({ length: DUELS }, () => play(duelist.styles, {
    ...duelist, start: paths, areas: [{ ...home, limit: 1 }], ms: HOUR / 15, route: Array.from({ length: 12 }, () => paths[Math.floor(Math.random() * paths.length)]!),
    done: ({ killed, alive }) => Boolean(killed[home.monster]) || alive === 0,
  })) : rising ? Array.from({ length: RISINGS }, () => play(rising.styles, {
    start: edge, areas: [], ms: HOUR, kite: rising.kite, moves: rising.moves, careful: rising.careful, done: ({ killed, alive }) => Boolean(killed.king) || alive === 0, route: [{ x: middle.x - 3, y: middle.y }, { x: middle.x + 3, y: middle.y }],
  })) : search ? [play(search.styles, { start: square, ms: HOUR, locksmith: true, treasure: search.treasure, route: knights.map(center) })] : workerData in miners ? [mine(miners[workerData]!)] : fight
    ? Array.from({ length: FIGHTS }, () => play(fight.styles, {
      start: fight.styles.map((_, i) => ({ x: door.x - i, y: door.y + i % 2 })), areas: last, ms: HOUR / 6, kite: fight.kite, moves: fight.moves,
      done: ({ killed, alive }) => Boolean(killed.lich) || alive === 0, route: [center(lichRoom)],
    }))
    : Array.from({ length: HOURS }, () => play(workerData.startsWith('Three') ? ['warrior', 'warrior', 'warrior'] : ['warrior', 'archer', 'mage'], {
      start: [0, 1, 2].map((i) => ({ x: entrance.x + i, y: entrance.y })), ms: HOUR, locksmith: workerData.includes('locksmith'), done: ({ alive }) => alive === 0,
      route: [...new Map(crypt.map((area) => [`${area.x},${area.y}`, center(area)])).values()],
    })));
}
