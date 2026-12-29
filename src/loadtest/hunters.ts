/**
 * Usage: node src/loadtest/hunters.ts
 * How new archers fare on the real map: what the woods yield to one who stays, to one who moves on, and
 * whether they live through hungry wolves. Played by simple bots without a network, so hours take seconds.
 * They sell what they carry and buy what they use up, and walk to the shop for it.
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { carryLimit, kindOf } from '../shared/items.ts';
import { MONSTERS, type MonsterKind } from '../shared/monsters.ts';
import { SELLS, SHOP_REACH, offerFor } from '../shared/shop.ts';
import type { Point } from '../shared/tiles.ts';
import { contains, sightOf, tilesIn, type Rect, type SpawnArea } from '../shared/world-map.ts';
import { canReach, canStep, distance, distancesTo, hasLine, neighbour } from '../shared/world.ts';
import { loadMap } from '../server/load-map.ts';
import { LEASH } from '../server/monsters.ts';
import { HERD, HERD_REGROW_MS, type ResourceRecord } from '../server/resources.ts';
import type { Outgoing } from '../server/simulation.ts';
import { ANN, dressed, fightWorld } from '../server/test-fights.ts';

const map = await loadMap();
const keyOf = ({ x, y }: Point) => y * map.size + x;
const HOUR = 3_600_000;
const sight = sightOf(map);
const areasOf = (kind: MonsterKind) => map.spawnAreas.filter(({ monster }) => monster === kind);
const [upperDeer, lowerDeer] = areasOf('deer') as SpawnArea[] as [SpawnArea, SpawnArea];
const lowerBoars = areasOf('boar')[1]!;
const { hunting } = areasOf('wolf').find((area) => area.hunting)!;
/** Where hungry wolves and deer meet. */
const shared: SpawnArea = {
  ...upperDeer,
  x: hunting!.ground.x, y: upperDeer.y,
  width: upperDeer.x + upperDeer.width - hunting!.ground.x, height: hunting!.ground.y + hunting!.ground.height - upperDeer.y,
};
const closeTo = (keeper: Point) => tilesIn({ x: 0, y: 0, width: map.size, height: map.size }).find((tile) => map.isOpen(tile) && canReach(map, tile, keeper, SHOP_REACH))!;
const [healer, shop] = [closeTo(map.healer!), closeTo(map.shopkeeper!)];

const DIRECTIONS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
/** The numbers of the tiles that each tile has a way to, worked out once because trips ask for ways all the time. */
const exits = tilesIn({ x: 0, y: 0, width: map.size, height: map.size }).map((tile) => (map.isOpen(tile)
  ? DIRECTIONS.filter((direction) => canStep(map, tile, direction)).map((direction) => keyOf(neighbour(tile, direction))) : []));
const steps = new Int32Array(map.size ** 2);
/** The next tile on the way, or null when there is none. */
function nextTo(from: Point, to: Point): number | null {
  const [start, end] = [keyOf(from), keyOf(to)];
  steps.fill(-1);
  steps[end] = 0;
  const queue = [end];
  for (let i = 0; i < queue.length && steps[start] === -1; i++) {
    for (const next of exits[queue[i]!]!) if (steps[next] === -1) { steps[next] = steps[queue[i]!]! + 1; queue.push(next); }
  }
  return steps[start]! < 1 ? null : exits[start]!.find((next) => steps[next] === steps[start]! - 1) ?? null;
}
const fromHealer = distancesTo(map, map.size, healer);
const placesIn = (area: Rect) => tilesIn(area).filter((tile) => fromHealer[keyOf(tile)]! >= 0);

interface Trip {
  /** One after the other, for so long each, and from the start again. */
  grounds: SpawnArea[];
  turnMs?: number;
  ms: number;
  /** How many deer are left of the upper herd at first. */
  herd?: number;
  /** As it was before there were herds. */
  endless?: boolean;
  /** Whether to run home on seeing a wolf, instead of only when badly hurt. */
  wary?: boolean;
  /** Never retreats. */
  reckless?: boolean;
  untilDeath?: boolean;
}

/** More than a new character has, or a bad half hour would leave it without a bow. */
const START_GOLD = 500;
/** Bought up to these amounts whenever it is at the shop. */
const SUPPLIES = { bow: 1, arrow: 300, bandage: 40 } as const;

function hunt({ grounds, turnMs = 20 * 60_000, ms, herd = HERD, endless = false, wary = false, reckless = false, untilDeath = false }: Trip) {
  const { record, items } = dressed('archer');
  const resources: ResourceRecord[] = herd < HERD
    ? [{ x: upperDeer.x, y: upperDeer.y, source: 'deer', full: (1 - herd / HERD) * HERD_REGROW_MS, hungry: herd < HERD / 3 }] : [];
  const w = fightWorld({
    people: ['Ann'], ground: map, resources, items: items.map((one) => (one.kind === 'gold' ? { ...one, amount: START_GOLD } : one)),
    change: ([ann]) => { Object.assign(ann!, record, healer); },
  });
  if (endless) (w.sim as unknown as { resources: { cull: () => void } }).resources.cull = () => {};
  const foes = new Map<number, Point & { kind: MonsterKind }>();
  let me: Point = healer;
  let [epoch, deaths, deer, wolves, busy, fleeing, shopping, prey, met] = [0, 0, 0, 0, false, false, false, 0, false];
  let search: Point | null = null;
  let hides = 0;
  const marks: { gold: number; deer: number; hides: number }[] = [];
  const listen = (messages: Outgoing[]) => {
    for (const { message } of messages) {
      if (message.type === 'enter' && message.monster) foes.set(message.id, { x: message.x, y: message.y, kind: message.monster });
      const foe = 'id' in message && typeof message.id === 'number' ? foes.get(message.id) : undefined;
      if (message.type === 'step' && foe) Object.assign(foe, { x: message.x, y: message.y });
      if (message.type === 'leave' && foe) {
        if (message.died && foe.kind === 'deer') deer++;
        if (message.died && foe.kind === 'wolf') wolves++;
        foes.delete(message.id);
      }
      if (message.type === 'swing' && message.target === ANN && foes.get(message.id)?.kind === 'wolf') met = true;
      if (message.type === 'healing') busy = true;
      if (message.type === 'healed' || message.type === 'healingEnded') busy = false;
      if (message.type === 'correct') epoch = message.epoch;
      if (message.type === 'ghost' && message.ghost) deaths++;
    }
    me = w.saved.get(ANN)!;
  };
  listen(w.first);
  const walk = (to: Point) => {
    const next = nextTo(me, to);
    const direction = DIRECTIONS.find((one) => keyOf(neighbour(me, one)) === next);
    if (direction !== undefined) w.sim.step(ANN, direction, true, epoch);
  };
  /** What it has, if it sold its loot now. */
  const wealth = () => [...w.known.values()].filter(({ owner }) => owner === ANN)
    .reduce((sum, { kind, amount }) => sum + (kind === 'gold' ? amount : kind === 'hide' ? amount * offerFor({ kind })! : 0), 0);
  const start = wealth();
  while (w.now < ms && !(untilDeath && deaths)) {
    const { health } = w.saved.get(ANN)!;
    const ground = grounds[Math.floor(w.now / turnMs) % grounds.length]!;
    const store = [...w.known.values()];
    // Whoever hunts it comes first, then the one it began with, or a deer that runs would be forgotten for the next.
    const rank = ([id, foe]: [number, Point & { kind: MonsterKind }]) => (MONSTERS[foe.kind].nature === 'hunts' ? 0 : id === prey ? 1_000 : 2_000) + distance(me, foe);
    const near = [...foes].filter(([, foe]) => (MONSTERS[foe.kind].nature === 'hunts' ? distance(me, foe) <= 8
      : foe.kind === ground.monster && contains({ x: ground.x - LEASH, y: ground.y - LEASH, width: ground.width + 2 * LEASH, height: ground.height + 2 * LEASH }, foe)))
      .sort((a, b) => rank(a) - rank(b))[0];
    const threat = near !== undefined && MONSTERS[near[1].kind].nature === 'hunts';
    prey = near && !threat ? near[0] : 0;
    const away = near ? distance(me, near[1]) : Infinity;
    const corpse = w.corpses().filter(({ corpse: who, id }) => who!.owner === ANN && store.some(({ bag }) => bag === id))
      .sort((a, b) => distance(me, a) - distance(me, b))[0];
    const mine = store.filter(({ owner }) => owner === ANN);
    const have = (kind: string) => mine.reduce((sum, one) => sum + (one.kind === kind ? one.amount : 0), 0);
    const load = mine.reduce((sum, one) => sum + kindOf(one).weight * one.amount, 0) / carryLimit(record.attributes!.strength);
    shopping = health > 0 && (shopping || have('arrow') < 20 || load > 0.85 || have('bow') === 0);
    fleeing = !reckless && (health < 25 || (wary && threat) || (fleeing && health < 55));
    if (health === 0) {
      if (distance(me, healer) === 0) w.do(ANN, { type: 'healer' });
      else walk(healer);
    } else if (fleeing && distance(me, healer) > 0) walk(healer);
    else if (health < 60 && !threat) {
      if (!busy) w.do(ANN, { type: 'bandage', id: ANN });
    } else if (corpse && !threat) {
      if (distance(me, corpse) > 0) walk(corpse);
      else {
        w.sim.open(ANN, corpse.id);
        w.do(ANN, { type: 'takeAll', id: corpse.id });
      }
    } else if (shopping && !threat) {
      if (distance(me, shop) > 0) walk(shop);
      else {
        const hide = mine.find(({ kind }) => kind === 'hide');
        const missing = (Object.keys(SUPPLIES) as (keyof typeof SUPPLIES)[]).find((kind) => have(kind) < SUPPLIES[kind] && have('gold') >= SELLS[kind]);
        if (hide) w.sim.sell(ANN, hide.id, hide.amount);
        else if (missing) w.sim.buy(ANN, missing, Math.min(SUPPLIES[missing] - have(missing), Math.floor(have('gold') / SELLS[missing]) * (missing === 'arrow' ? 5 : 1)));
        else shopping = false;
      }
    } else if (near) {
      w.do(ANN, { type: 'attack', id: near[0] });
      if (away > 9 || !hasLine(sight, me, near[1])) walk(near[1]);
    } else {
      if (!search || !contains(ground, search) || distance(me, search) < 2) {
        const places = placesIn(ground);
        search = places[Math.floor(Math.random() * places.length)]!;
      }
      walk(search);
    }
    if (health > 0 && !store.some(({ owner, slot, kind }) => owner === ANN && slot && kind === 'bow')) {
      const spare = store.find(({ owner, kind }) => owner === ANN && kind === 'bow');
      if (spare) w.sim.move(ANN, spare.id, 1, { in: 'worn' });
    }
    const before = have('hide');
    listen(w.run(200));
    hides += Math.max(0, [...w.known.values()].reduce((sum, { kind, owner, amount }) => sum + (kind === 'hide' && owner === ANN ? amount : 0), 0) - before);
    if (w.now >= HOUR * (marks.length + 1)) marks.push({ gold: wealth() - start, deer, hides });
  }
  return { marks, deaths, wolves, met };
}

const TIMES = { stay: 8, meet: 60 };
const trips: Record<string, Trip> = {
  'Upper wood, without herds': { grounds: [upperDeer], ms: 2 * HOUR, endless: true },
  'Upper wood': { grounds: [upperDeer], ms: 2 * HOUR },
  'Lower wood, without herds': { grounds: [lowerDeer], ms: 2 * HOUR, endless: true },
  'Lower wood': { grounds: [lowerDeer], ms: 2 * HOUR },
  'Lower wood, deer and boars in turn': { grounds: [lowerDeer, lowerBoars], ms: 2 * HOUR },
  'Boars': { grounds: [lowerBoars], ms: 2 * HOUR },
  'Both woods and boars in turn': { grounds: [upperDeer, lowerDeer, lowerBoars], ms: 2 * HOUR },
};
/** Ten minutes where hungry wolves and deer meet. */
const visits: Record<string, Trip> = {
  'Wolves calm': { grounds: [shared], ms: HOUR / 6, untilDeath: true },
  'Wolves hungry, fights': { grounds: [shared], ms: HOUR / 6, untilDeath: true, herd: 8 },
  'Wolves hungry, never retreats': { grounds: [shared], ms: HOUR / 6, untilDeath: true, herd: 8, reckless: true },
  'Wolves hungry, runs when it sees one': { grounds: [shared], ms: HOUR / 6, untilDeath: true, herd: 8, wary: true },
};

if (isMainThread) {
  const run = (name: string) => new Promise<ReturnType<typeof hunt>[]>((resolve, reject) => {
    new Worker(new URL(import.meta.url), { workerData: name }).once('message', resolve).once('error', reject);
  });
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const income: Record<string, object> = {};
  const survival: Record<string, object> = {};
  await Promise.all([
    ...Object.keys(trips).map(async (name) => {
      const all = await run(name);
      const hour = (n: number, what: 'gold' | 'deer' | 'hides') => Math.round(mean(all.map(({ marks }) => marks[n]![what] - (marks[n - 1]?.[what] ?? 0))));
      income[name] = {
        'takings, hour 1': hour(0, 'hides') * offerFor({ kind: 'hide' })!, 'takings, hour 2': hour(1, 'hides') * offerFor({ kind: 'hide' })!,
        'net, hour 1': hour(0, 'gold'), 'net, hour 2': hour(1, 'gold'), 'deer, hour 1': hour(0, 'deer'), 'deer, hour 2': hour(1, 'deer'),
        'hides, hour 2': hour(1, 'hides'), deaths: mean(all.map(({ deaths }) => deaths)), wolves: mean(all.map(({ wolves }) => wolves)),
      };
    }),
    ...Object.keys(visits).map(async (name) => {
      const all = await run(name);
      const bitten = all.filter(({ met }) => met);
      survival[name] = {
        visits: all.length, 'met a wolf': bitten.length, 'of those alive': bitten.filter(({ deaths }) => deaths === 0).length,
        'wolves killed each': Number(mean(all.map(({ wolves }) => wolves)).toFixed(1)),
      };
    }),
  ]);
  const sorted = (report: Record<string, object>, names: object) => Object.fromEntries(Object.keys(names).map((name) => [name, report[name]]));
  console.table(sorted(income, trips));
  console.table(sorted(survival, visits));
} else {
  const trip = trips[workerData] ?? visits[workerData]!;
  parentPort!.postMessage(Array.from({ length: trips[workerData] ? TIMES.stay : TIMES.meet }, () => hunt(trip)));
}
