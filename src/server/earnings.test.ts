/** What hunters, gatherers and crafters earn in the same time, selling only to the shopkeeper. The numbers are for the balance, so they are printed. */
import { expect, test } from 'vitest';
import { CRAFT_MS, RECIPES, craftChances, lossOf, makesOf, materialsOf, recipeOf, type Craftable } from '../shared/crafting.ts';
import { FISH } from '../shared/fishing.ts';
import { GATHER_MS, useOf } from '../shared/gathering.ts';
import { EXCEPTIONAL_DURABILITY, carryLimit, kindOf, newDurability, type ItemKind, type Slot } from '../shared/items.ts';
import type { MonsterKind } from '../shared/monsters.ts';
import type { Material } from '../shared/materials.ts';
import { MOVE_MANA } from '../shared/moves.ts';
import { DRINK_MS, type Potion } from '../shared/potions.ts';
import { HERBS, SPELLS, type Spell } from '../shared/spells.ts';
import { successChance } from '../shared/skills.ts';
import { SELLS, offerFor, priceOf, type Ware } from '../shared/shop.ts';
import { kindOfSet } from '../shared/sets.ts';
import type { Direction, Point } from '../shared/tiles.ts';
import { distance, neighbour } from '../shared/world.ts';
import type { Outgoing } from './simulation.ts';
import { ANN, dressed, fightWorld, item, lair } from './test-fights.ts';

/** Each begins with a new character and more than it can use up. */
const SESSIONS = 9;
const SESSION_MS = 20 * 60_000;
const HOME = { x: 128, y: 128 };
const SUPPLIES = 300;
/** Of each herb. With more, a new mage could not walk. */
const PLANTS = 150;
/** More than anyone can use in a session. */
const POTIONS_EACH = 80;

/** A warrior or archer who has come far, in plate. */
const GROWN = {
  skills: { swordsmanship: 900, fencing: 900, archery: 900, tactics: 900, parrying: 900, healing: 900 },
  attributes: { strength: 90, dexterity: 80, intelligence: 10 }, health: 95,
};
const PLATE: ItemKind[] = ['platetunic', 'plateleggings', 'platesleeves', 'platehelm', 'plategloves', 'plategorget'];
interface Piece { kind: ItemKind; material?: Material }

function hunt(template: 'warrior' | 'archer' | 'mage', monster: MonsterKind = 'skeleton', grown = false, { fences = false, potion, strong = false, moves, worn = PLATE.map((kind) => ({ kind })) }: { fences?: boolean; potion?: Potion | 'poisonpotion'; strong?: boolean; /** Uses special moves, with so much Intelligence. */ moves?: number; worn?: Piece[] } = {}) {
  const { record, items } = dressed(template);
  const w = fightWorld({
    people: ['Ann'],
    items: [
      ...items.filter(({ kind }) => !['bandage', 'arrow', ...HERBS, ...(fences ? ['sword'] : [])].includes(kind)), item(900, 'bandage', { amount: SUPPLIES }), ...(template === 'mage' ? HERBS.map((herb, i) => item(910 + i, herb, { amount: PLANTS })) : [item(901, 'arrow', { amount: SUPPLIES })]),
      ...Array.from({ length: 6 }, (_, i) => item(1_000 + i, template === 'archer' ? 'bow' : template === 'mage' ? 'dagger' : i % 2 ? (fences ? 'rapier' : 'sword') : 'shield')),
      ...(potion ? [item(950, potion, { amount: POTIONS_EACH })] : []),
      ...(grown ? worn.map(({ kind, material }, i) => item(2_000 + i, kind, { slot: kindOf({ kind }).slot as Slot, ...(material && { material, maker: 'Ann' }) })) : []),
    ],
    change: ([ann]) => { Object.assign(ann!, record); ann!.skills.tactics = 400; if (strong) ann!.attributes.strength = 60; if (fences) ann!.skills.fencing = ann!.skills.swordsmanship; if (grown) Object.assign(ann!, structuredClone({ ...GROWN, skills: { ...ann!.skills, ...GROWN.skills } })); if (moves) ann!.attributes.intelligence = ann!.mana = moves; },
    map: { spawnAreas: [{ ...lair(140, 112, monster, monster === 'skeleton' ? 10 : monster === 'knight' ? 5 : 8), width: monster === 'knight' ? 24 : 32, height: monster === 'knight' ? 24 : 32 }], healer: HOME },
  });
  const foes = new Map<number, Point>();
  let me: Point = HOME;
  let [epoch, deaths, kills, busy, fleeing, mana, casting] = [0, 0, 0, false, false, moves ?? 0, false];
  let rested = 0;
  const listen = (messages: Outgoing[]) => {
    for (const { message } of messages) {
      if (message.type === 'enter' || (message.type === 'step' && message.id < 0)) foes.set(message.id, message);
      if (message.type === 'leave') { foes.delete(message.id); if (message.died) kills++; }
      if (message.type === 'healing') busy = true;
      if (message.type === 'healed' || message.type === 'healingEnded') busy = false;
      if (message.type === 'mana') ({ mana } = message);
      if (message.type === 'ready') rested = w.now + message.rest;
      if (message.type === 'casting') casting = true;
      if (message.type === 'spell' || message.type === 'castingEnded') casting = false;
      if (message.type === 'correct') epoch = message.epoch;
      if (message.type === 'ghost' && message.ghost) deaths++;
    }
    me = w.saved.get(ANN)!;
  };
  listen(w.first);
  const walk = (to: Point) => {
    const left = (direction: Direction) => {
      const next = neighbour(me, direction);
      return Math.hypot(to.x - next.x, to.y - next.y);
    };
    if (distance(me, to) > 0) w.sim.step(ANN, ([0, 1, 2, 3, 4, 5, 6, 7] as const).toSorted((a, b) => left(a) - left(b))[0]!, true, epoch);
  };
  const reach = template === 'archer' ? 9 : 1;
  const cast = (spell: Spell, id: number) => mana >= SPELLS[spell].mana && w.do(ANN, { type: 'cast', spell, id }) === undefined;
  const start = w.count('gold');
  const own = new Set(w.known.keys());
  let loot = 0;
  let finds = 0;
  let drankAt = -Infinity;
  let prey = 0;
  let search: Point = { x: 145, y: 128 };
  while (w.now < SESSION_MS) {
    const { health } = w.saved.get(ANN)!;
    // Stays with the one it began with, or a deer that runs would be forgotten for the next.
    const near = [...foes].sort((a, b) => Number(b[0] === prey) - Number(a[0] === prey) || distance(me, a[1]) - distance(me, b[1]))[0];
    prey = near && (monster === 'deer' || monster === 'boar') ? near[0] : 0;
    const away = near ? distance(me, near[1]) : Infinity;
    const store = [...w.known.values()];
    const corpse = w.corpses().filter(({ corpse: who, id }) => who!.owner === ANN && store.some(({ bag }) => bag === id))
      .sort((a, b) => distance(me, a) - distance(me, b))[0];
    fleeing = health < 25 || (fleeing && health < 55);
    if (potion === 'manapotion' && health > 0 && mana < SPELLS.fireball.mana && w.now - drankAt >= DRINK_MS) {
      w.do(ANN, { type: 'drink', id: 950 });
      drankAt = w.now;
    }
    const blade = store.find(({ owner, slot, kind }) => owner === ANN && slot && kind === 'rapier');
    if (potion === 'poisonpotion' && health > 0 && blade && !blade.doses) w.do(ANN, { type: 'envenom', id: 950, weapon: blade.id });
    if (casting) { // stands still
    } else if (health === 0) {
      if (distance(me, HOME) <= 2) w.do(ANN, { type: 'healer' });
      else walk(HOME);
    } else if (fleeing && distance(me, HOME) > 2) walk(HOME);
    else if (health < 60 && away > 9) {
      if (!busy) w.do(ANN, { type: 'bandage', id: ANN });
    } else if (corpse && away > 3) {
      if (distance(me, corpse) > 1) walk(corpse);
      else {
        w.sim.open(ANN, corpse.id);
        w.do(ANN, { type: 'takeAll', id: corpse.id });
      }
    } else if (near && template === 'mage' && away <= 9 && (mana >= SPELLS.fireball.mana || away > 1)) {
      cast(mana >= SPELLS.fireball.mana ? 'fireball' : 'firedart', near[0]);
    } else if (near) {
      w.do(ANN, { type: 'attack', id: near[0] });
      if (moves && mana >= MOVE_MANA && w.now >= rested && !w.sim['present'].get(ANN)!.readied) w.do(ANN, { type: 'ready', on: true });
      if (away > reach) walk(near[1]);
    } else {
      if (distance(me, search) < 2) search = { x: 142 + Math.floor(Math.random() * 20), y: 114 + Math.floor(Math.random() * 20) };
      walk(search);
    }
    for (const kind of template === 'archer' ? ['bow'] : template === 'mage' ? ['dagger'] : [fences ? 'rapier' : 'sword', 'shield']) {
      if (health > 0 && !store.some((one) => one.owner === ANN && one.slot && one.kind === kind)) {
        const spare = store.find((one) => one.owner === ANN && one.kind === kind);
        if (spare) w.sim.move(ANN, spare.id, 1, { in: 'worn' });
      }
    }
    // What else was looted is worth what the shopkeeper pays, and is put down before it gets too heavy.
    for (const one of store) {
      if (one.owner !== ANN || one.slot || own.has(one.id) || ['gold', 'bandage', 'arrow', ...HERBS, potion].includes(one.kind)) continue;
      loot += one.amount * (offerFor({ kind: one.kind, durability: one.durability ?? undefined, material: one.material ?? undefined, properties: one.properties ?? undefined }) ?? 0);
      if (one.properties) finds++;
      w.sim.move(ANN, one.id, one.amount, { in: 'ground', x: me.x, y: me.y });
    }
    listen(w.run(200));
  }
  return {
    gold: w.count('gold', ANN) - start + loot, kills, deaths, finds,
    bandages: SUPPLIES - w.count('bandage', ANN), arrows: template === 'mage' ? 0 : SUPPLIES - w.count('arrow', ANN),
    potions: potion ? POTIONS_EACH - w.count(potion, ANN) : 0,
    herbs: template === 'mage' ? HERBS.reduce((sum, herb) => sum + PLANTS - w.count(herb, ANN), 0) : 0,
  };
}

/** At rocks that never run out for long. The ore is sold as it is. */
function mine(skill?: number, apart = 8) {
  const count = 320 / apart;
  const rocks = Array.from({ length: count }, (_, i) => [128 + i * apart, 127, 'rock'] as [number, number, 'rock']);
  const { record, items } = dressed('smith');
  const w = fightWorld({
    people: ['Ann'], items: [...items, ...Array.from({ length: 5 }, (_, i) => item(1_000 + i, 'pickaxe'))],
    change: ([ann]) => { Object.assign(ann!, structuredClone(record)); if (skill !== undefined) ann!.skills.mining = skill; }, map: { spawnAreas: [], sources: rocks, size: 512 },
  });
  let x = 128;
  let gold = 0;
  const mined = () => [...w.known.values()].filter(({ kind, owner }) => kind === 'ore' && owner === ANN);
  const worth = ({ amount, material }: ReturnType<typeof mined>[number]) => amount * offerFor({ kind: 'ore', material: material ?? undefined })!;
  while (w.now < SESSION_MS) {
    const pickaxe = [...w.known.values()].find(({ kind }) => kind === 'pickaxe')!;
    w.sim.use(ANN, pickaxe.id, { x, y: 127 });
    const rested = w.run(1_000).some(({ message }) => message.type === 'rest');
    for (const lump of mined()) {
      const { id, amount } = lump;
      if (amount < 10) continue;
      gold += worth(lump);
      w.sim.move(ANN, id, amount, { in: 'ground', x, y: 128 });
    }
    if (!rested) continue;
    const to = x >= 128 + (count - 1) * apart ? 128 : x + apart;
    for (; x !== to; x += Math.sign(to - x)) {
      w.sim.step(ANN, to > x ? 1 : 5, true, 0);
      w.run(200);
    }
  }
  gold += mined().reduce((sum, lump) => sum + worth(lump), 0);
  return { gold, kills: 0, deaths: 0, bandages: 0, arrows: 0, potions: 0, herbs: 0 };
}

/** At one spot after another, pulling a second after each bite. The fish are sold as they are. */
function angle(skill: number) {
  const w = fightWorld({
    people: ['Ann'], items: Array.from({ length: 4 }, (_, i) => item(1_000 + i, 'fishingrod', { durability: 150, maximum: 150 })),
    change: ([ann]) => { ann!.skills.fishing = skill; }, map: { spawnAreas: [], water: { x: 130, y: 127, width: 3, height: 3 } },
  });
  const spot = { x: 131, y: 128 }; // the only place, so that each new one opens there
  let [gold, fish] = [0, 0];
  while (w.now < SESSION_MS) {
    const rod = [...w.known.values()].find(({ kind }) => kind === 'fishingrod')!;
    w.sim.use(ANN, rod.id, spot);
    for (let rested = false; !rested && w.now < SESSION_MS;) {
      const messages = w.run(100).filter(({ to }) => to === ANN).map(({ message }) => message);
      if (messages.some(({ type }) => type === 'bite')) {
        w.run(900);
        w.sim.command(ANN, { type: 'pull' });
        messages.push(...w.run(100).filter(({ to }) => to === ANN).map(({ message }) => message));
      }
      for (const message of messages) {
        if (message.type === 'rest') rested = true;
        if (message.type !== 'haul' || !message.what || !(message.what in FISH)) continue;
        fish++;
        gold += offerFor({ kind: message.what as ItemKind })!;
      }
    }
    w.run(WAY * RUN_MS); // on to the next one
  }
  return { gold, fish };
}

function perHour(session: () => Record<string, number>, sessions = SESSIONS) {
  const all = Array.from({ length: sessions }, session);
  const hours = sessions * SESSION_MS / 3_600_000;
  return Object.fromEntries(Object.keys(all[0]!).map((key) => [key, Math.round(all.reduce((sum, one) => sum + one[key]!, 0) / hours)]));
}

/** Steps from the shop to where a hundred tiles of rock or trees are close, on the real map. */
const WAY = 33;
const RUN_MS = 200;

/** Seconds and gold for tools that one unit of a material takes on average, with a skill in tenths and all of it gathered by oneself. */
function costOf(kind: ItemKind, skill: number, hidesPerHour: number, strength = 80): { seconds: number; tools: number } {
  if (kind === 'hide') return { seconds: 3_600 / hidesPerHour, tools: 0 };
  if (kind === 'ingot') {
    const ore = costOf('ore', skill, hidesPerHour, strength);
    const { task, uses } = useOf({ kind: 'ore' }) as { task: { from: number; sure: number }; uses: number };
    const chance = successChance(skill, task);
    const used = (chance * uses + (1 - chance) * lossOf(uses)) / chance;
    return { seconds: used * ore.seconds + GATHER_MS / 1_000 / chance, tools: used * ore.tools };
  }
  const tool = kind === 'ore' ? 'pickaxe' : 'axe';
  const chance = successChance(skill, useOf({ kind: tool })!.task);
  const load = carryLimit(strength) / kindOf({ kind }).weight;
  return { seconds: (GATHER_MS / chance + 2 * WAY * RUN_MS / load) / 1_000, tools: wearOf(tool) / chance };
}

/** What one use of a tool costs, bought from the shopkeeper. */
function wearOf(tool: ItemKind): number {
  return SELLS[tool as Ware] / newDurability(tool, false)!;
}

function craftPerHour(kind: Craftable, skill: number, hidesPerHour: number): number {
  const { success, exceptional } = craftChances(skill, kind);
  if (success === 0) return 0;
  let [seconds, tools] = [CRAFT_MS / 1_000, wearOf(recipeOf(kind).tool)];
  for (const [of, amount] of materialsOf(kind)) {
    const used = success * amount + (1 - success) * lossOf(amount);
    const each = costOf(of, skill, hidesPerHour);
    seconds += used * each.seconds;
    tools += used * each.tools;
  }
  const price = (durability: number | undefined) => offerFor({ kind, durability })!;
  const usual = newDurability(kind, false);
  const income = makesOf(kind) * (usual === undefined ? success * price(undefined)
    : (success - exceptional) * price(usual) + exceptional * price(Math.round(usual * EXCEPTIONAL_DURABILITY)));
  return Math.round((income - tools) / seconds * 3_600);
}

test('no craft or gathering earns far more from the shopkeeper than another', () => {
  const hides = 370; // what a new archer gets on the real map from boars, or by moving on between woods (src/loadtest/hunters.ts)
  const report: Record<string, Record<string, number | string>> = {};
  for (const skill of [500, 750, 1_000]) {
    const raw = (kind: ItemKind) => { const { seconds, tools } = costOf(kind, skill, hides); return Math.round((offerFor({ kind })! - tools) / seconds * 3_600); };
    const column = `skill ${skill / 10}`;
    const earned: number[] = [];
    for (const kind of ['ore', 'ingot', 'log'] as const) earned.push((report[`selling ${kind}`] ??= {})[column] = raw(kind));
    for (const craft of ['blacksmithing', 'tinkering', 'carpentry', 'tailoring'] as const) {
      const all = (Object.keys(RECIPES) as Craftable[]).filter((kind) => recipeOf(kind).skill === craft && offerFor({ kind }) !== null
        && !materialsOf(kind).some(([of]) => ['wool', 'cloth', 'feather'].includes(of)))
        .map((kind) => [craftPerHour(kind, skill, hides), kind] as const).sort((a, b) => b[0] - a[0]);
      earned.push(all[0]![0]);
      (report[craft] ??= {})[column] = `${all[0]![0]} (${all[0]![1]})`;
    }
    expect(Math.max(...earned) / Math.min(...earned), column).toBeLessThan(2.5);
  }
  console.table(report);
});

/** What one potion costs an alchemist who buys everything, with what failures lose. */
function brewingCost(kind: Potion | 'poisonpotion', skill: number): number {
  const { success } = craftChances(skill, kind);
  const used = materialsOf(kind).reduce((sum, [of, amount]) => sum + (success * amount + (1 - success) * lossOf(amount)) * SELLS[of as Ware], 0);
  return (used + wearOf('mortar')) / success;
}

test('what potions cost to brew, and what they change for those who use them', () => {
  const kinds = ['curepotion', 'healingpotion', 'manapotion', 'poisonpotion'] as const;
  console.table(Object.fromEntries(kinds.map((kind) => [kind, Object.fromEntries([500, 750, 1_000].map((skill) => [`Alchemy ${skill / 10}`, Number(brewingCost(kind, skill).toFixed(1))]))])));
  for (const kind of kinds) expect(brewingCost(kind, 1_000)).toBeLessThan(brewingCost(kind, 500) + 0.001);
  const rows = {
    'Fencer on boars': perHour(() => hunt('warrior', 'boar', false, { fences: true })),
    'Fencer with poison on boars': perHour(() => hunt('warrior', 'boar', false, { fences: true, potion: 'poisonpotion' })),
    'Grown fencer on bears': perHour(() => hunt('warrior', 'bear', true, { fences: true })),
    'Grown fencer with poison on bears': perHour(() => hunt('warrior', 'bear', true, { fences: true, potion: 'poisonpotion' })),
    // Strong enough to carry a session's potions, which nobody would in the game.
    'Mage on skeletons': perHour(() => hunt('mage', 'skeleton', false, { strong: true })),
    'Mage with potions of mana on skeletons': perHour(() => hunt('mage', 'skeleton', false, { strong: true, potion: 'manapotion' })),
  };
  console.table(rows);
  expect(rows['Fencer with poison on boars'].potions).toBeGreaterThan(0);
  expect(rows['Mage with potions of mana on skeletons'].potions).toBeGreaterThan(0);
}, 120_000);

test('skeletons and rocks earn a newcomer about the same', () => {
  const report = { 'Warrior on skeletons': perHour(() => hunt('warrior')), 'Archer on skeletons': perHour(() => hunt('archer')), 'Mage on skeletons': perHour(() => hunt('mage'), 9 * SESSIONS), /* whose luck varies most */ 'Smith selling ore': perHour(() => mine()),
    'Archer on deer': perHour(() => hunt('archer', 'deer')), 'Warrior on boars': perHour(() => hunt('warrior', 'boar')),
    'Grown warrior on knights': perHour(() => hunt('warrior', 'knight', true)), 'Grown archer on knights': perHour(() => hunt('archer', 'knight', true)),
    'Grown warrior on skeletons': perHour(() => hunt('warrior', 'skeleton', true)),
  };
  console.table(report);
  expect(report['Warrior on skeletons']!.gold).toBeGreaterThan(200);
  const mage = report['Mage on skeletons']!;
  expect(mage.gold! - priceOf('garlic', mage.herbs!)).toBeGreaterThan(100); // even one who never picks a herb
  expect(report['Smith selling ore']!.gold).toBeGreaterThan(200);
}, 120_000);

/** Gold an hour when fishing came, without the faded maps: fishers 384, 1066 and 1666; miners 1067 and 1452, among rocks that lie close together. */
test('fishing earns about as much as selling ore', () => {
  const report = { 'New fisher': perHour(() => angle(0)), 'Fisher with 50': perHour(() => angle(500)), 'Fisher with 90': perHour(() => angle(900)), 'Miner with 50': perHour(() => mine(500, 2)), 'Miner with 90': perHour(() => mine(900, 2)) } as Record<string, Record<string, number>>;
  console.table(report);
  expect(report['New fisher']!.gold).toBeGreaterThan(200);
  expect(report['Fisher with 90']!.gold).toBeGreaterThan(report['Fisher with 50']!.gold!);
}, 120_000);

/** Gold an hour when sets came: archer 2222 and 2227 with Bearskin, warrior 2646 and 2714 with Gravewatch, who died 27 times instead of 66. */
test('what a set changes for those who have come far', () => {
  const plate: Piece[] = PLATE.map((kind) => ({ kind, material: 'steelstone' }));
  const pieces = (set: 'gravewatch' | 'bearskin') => kindOfSet(set).pieces.map((kind): Piece => ({ kind, material: kindOfSet(set).material }));
  const gravewatch = [...pieces('gravewatch'), ...plate.filter(({ kind }) => /sleeves|gloves|gorget/.test(kind))];
  const report = {
    'Archer in plate on skeletons': perHour(() => hunt('archer', 'skeleton', true, { worn: plate })),
    'Archer in Bearskin on skeletons': perHour(() => hunt('archer', 'skeleton', true, { worn: pieces('bearskin') })),
    'Warrior in plate on knights': perHour(() => hunt('warrior', 'knight', true, { worn: plate })),
    'Warrior in Gravewatch on knights': perHour(() => hunt('warrior', 'knight', true, { worn: gravewatch })),
  };
  console.table(report);
  for (const [name, { gold }] of Object.entries(report)) expect(gold, name).toBeGreaterThan(0);
}, 120_000);

/**
 * Gold an hour when they came, over 24 hours each, without moves, with 10 and with 25 Intelligence:
 * warrior on knights 2493, 3294 and 3197; archer on knights 2173, 2328 and 2425. On skeletons, over 3 hours, an archer has 2283, 2230 and 2225.
 */
test('what special moves change for those who have come far', () => {
  const report = Object.fromEntries((['warrior', 'archer'] as const).flatMap((template) => [undefined, 10].map((moves) => [
    `${template} on knights, ${moves ? 'with' : 'without'} moves`, perHour(() => hunt(template, 'knight', true, { moves })),
  ] as const)));
  console.table(report);
  for (const [name, { gold }] of Object.entries(report)) expect(gold, name).toBeGreaterThan(0);
}, 120_000);
