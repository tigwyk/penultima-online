/** What two kinds of players earn in the same time. The numbers are for the balance, so they are printed. */
import { expect, test } from 'vitest';
import { offerFor } from '../shared/shop.ts';
import type { Direction, Point } from '../shared/tiles.ts';
import { distance, neighbour } from '../shared/world.ts';
import type { Outgoing } from './simulation.ts';
import { ANN, dressed, fightWorld, item, lair } from './test-fights.ts';

/** Each begins with a new character and more than it can use up. */
const SESSIONS = 9;
const SESSION_MS = 20 * 60_000;
const HOME = { x: 128, y: 128 };
const SUPPLIES = 300;

function hunt(template: 'warrior' | 'archer') {
  const { record, items } = dressed(template);
  const w = fightWorld({
    people: ['Ann'],
    items: [
      ...items.filter(({ kind }) => kind !== 'bandage' && kind !== 'arrow'), item(900, 'bandage', { amount: SUPPLIES }), item(901, 'arrow', { amount: SUPPLIES }),
      ...Array.from({ length: 6 }, (_, i) => item(1_000 + i, template === 'archer' ? 'bow' : i % 2 ? 'sword' : 'shield')),
    ],
    change: ([ann]) => { Object.assign(ann!, record); ann!.skills.tactics = 400; },
    map: { spawnAreas: [{ ...lair(140, 112, 'skeleton', 10), width: 32, height: 32 }], healer: HOME },
  });
  const foes = new Map<number, Point>();
  let me: Point = HOME;
  let [epoch, deaths, kills, busy, fleeing] = [0, 0, 0, false, false];
  const listen = (messages: Outgoing[]) => {
    for (const { message } of messages) {
      if (message.type === 'enter' || (message.type === 'step' && message.id < 0)) foes.set(message.id, message);
      if (message.type === 'leave') { foes.delete(message.id); if (message.died) kills++; }
      if (message.type === 'healing') busy = true;
      if (message.type === 'healed' || message.type === 'healingEnded') busy = false;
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
  const start = w.count('gold');
  while (w.now < SESSION_MS) {
    const { health } = w.saved.get(ANN)!;
    const near = [...foes].sort((a, b) => distance(me, a[1]) - distance(me, b[1]))[0];
    const away = near ? distance(me, near[1]) : Infinity;
    const store = [...w.known.values()];
    const corpse = w.corpses().filter(({ corpse: who, id }) => who!.owner === ANN && store.some(({ bag }) => bag === id))
      .sort((a, b) => distance(me, a) - distance(me, b))[0];
    fleeing = health < 25 || (fleeing && health < 55);
    if (health === 0) {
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
    } else if (near) {
      w.do(ANN, { type: 'attack', id: near[0] });
      if (away > reach) walk(near[1]);
    } else walk({ x: 145, y: 128 });
    for (const kind of template === 'archer' ? ['bow'] : ['sword', 'shield']) {
      if (health > 0 && !store.some((one) => one.owner === ANN && one.slot && one.kind === kind)) {
        const spare = store.find((one) => one.owner === ANN && one.kind === kind);
        if (spare) w.sim.move(ANN, spare.id, 1, { in: 'worn' });
      }
    }
    listen(w.run(200));
  }
  return {
    gold: w.count('gold', ANN) - start, kills, deaths,
    bandages: SUPPLIES - w.count('bandage', ANN), arrows: SUPPLIES - w.count('arrow', ANN),
  };
}

/** At rocks that never run out for long. The ore is sold as it is. */
function mine() {
  const rocks = Array.from({ length: 40 }, (_, i) => [128 + i * 8, 127, 'rock'] as [number, number, 'rock']);
  const { record, items } = dressed('smith');
  const w = fightWorld({
    people: ['Ann'], items: [...items, ...Array.from({ length: 5 }, (_, i) => item(1_000 + i, 'pickaxe'))],
    change: ([ann]) => { Object.assign(ann!, record); }, map: { spawnAreas: [], sources: rocks, size: 512 },
  });
  let x = 128;
  let ore = 0;
  while (w.now < SESSION_MS) {
    const pickaxe = [...w.known.values()].find(({ kind }) => kind === 'pickaxe')!;
    w.sim.use(ANN, pickaxe.id, { x, y: 127 });
    const rested = w.run(1_000).some(({ message }) => message.type === 'rest');
    const lumps = [...w.known.values()].filter(({ kind, owner }) => kind === 'ore' && owner === ANN);
    for (const { id, amount } of lumps) {
      if (amount < 50) continue;
      ore += amount;
      w.sim.move(ANN, id, amount, { in: 'ground', x, y: 128 });
    }
    if (!rested) continue;
    const to = x >= 128 + 39 * 8 ? 128 : x + 8;
    for (; x !== to; x += Math.sign(to - x)) {
      w.sim.step(ANN, to > x ? 1 : 5, true, 0);
      w.run(200);
    }
  }
  return { gold: ore * offerFor({ kind: 'ore' })!, kills: 0, deaths: 0, bandages: 0, arrows: 0 };
}

function perHour(session: () => Record<string, number>) {
  const all = Array.from({ length: SESSIONS }, session);
  const hours = SESSIONS * SESSION_MS / 3_600_000;
  return Object.fromEntries(Object.keys(all[0]!).map((key) => [key, Math.round(all.reduce((sum, one) => sum + one[key]!, 0) / hours)]));
}

test('skeletons and rocks earn a newcomer about the same', () => {
  const report = { 'Warrior on skeletons': perHour(() => hunt('warrior')), 'Archer on skeletons': perHour(() => hunt('archer')), 'Smith selling ore': perHour(mine) };
  console.table(report);
  expect(report['Warrior on skeletons']!.gold).toBeGreaterThan(200);
  expect(report['Smith selling ore']!.gold).toBeGreaterThan(200);
}, 120_000);
