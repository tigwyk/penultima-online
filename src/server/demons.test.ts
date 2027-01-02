import { expect, test } from 'vitest';
import { GILDED, type MonsterKind } from '../shared/monsters.ts';
import { lootOf } from './monsters.ts';
import { ANN, FOE, fightWorld, item, lair, told, winners } from './test-fights.ts';

const DEMONS = ['imp', 'demonspawn', 'winged', 'demonlord'] as const;

test('how grown fighters fare against demons, alone and together', () => {
  const { report, share } = winners(200);
  expect(share('grown', 1, 'imp', 'imp', 'imp', 'imp', 'imp')).toBeGreaterThan(0.85);
  expect(share('grown', 1, 'demonspawn')).toBeGreaterThan(0.85);
  expect(share('grown', 1, 'winged')).toBeGreaterThan(0.8);
  expect(share('middling', 1, 'winged')).toBeLessThan(0.5);
  expect(share('grown', 1, 'demonlord')).toBeLessThan(0.25);
  expect(share('grown', 3, 'demonlord')).toBeGreaterThan(0.55);
  share('grown', 3, 'demonspawn', 'demonspawn', 'winged');
  share('grown', 4, 'demonspawn', 'demonspawn', 'winged', 'demonlord');
  console.table(report);
}, 60_000);

test('imps help each other, and the greater demons do not come with them', () => {
  // Ann is at 128. Only the first is close enough to see her.
  const w = fightWorld({ people: ['Ann'], map: { spawnAreas: [lair(133, 128, 'imp'), lair(137, 128, 'imp'), lair(137, 130, 'demonspawn'), lair(137, 126, 'demonlord')] }, random: () => 0.9 });
  const came = new Set(told(w.run(1_500), ANN, 'step').filter(({ run }) => run).map(({ id }) => id));
  expect(came).toEqual(new Set([-1, -2]));
});

test('whoever runs gets away from every demon', () => {
  for (const kind of DEMONS) {
    const w = fightWorld({ people: ['Ann'], map: { spawnAreas: [lair(132, 128, kind)] }, random: () => 0.3 });
    const messages = [];
    for (let i = 0; i < 60; i++) {
      w.sim.step(ANN, 5, true, 0);
      messages.push(...w.run(200));
    }
    expect(told(messages, ANN, 'swing').some(({ id, target }) => id === FOE && target === ANN), kind).toBe(false);
  }
});

test('silver and weapons against the undead or animals do nothing extra to demons', () => {
  const damage = (foe: MonsterKind, change: Parameters<typeof item>[2] = {}) => {
    const w = fightWorld({ people: ['Ann'], items: [item(1, 'warhammer', { slot: 'right', ...change })], random: () => 0.01, map: { spawnAreas: [lair(129, 128, foe)] } });
    w.do(ANN, { type: 'attack', id: FOE });
    return told(w.run(8_000), ANN, 'swing').find(({ id }) => id === ANN)!.damage;
  };
  const silver = { material: 'silver' } as const;
  // Silver may be a better metal in general: what it does to an animal is what it may do here.
  const usual = damage('bear', silver) - damage('bear');
  expect(damage('skeleton', silver) - damage('skeleton')).toBeGreaterThan(usual);
  for (const foe of DEMONS) {
    for (const properties of [{ animals: 1 }, { undead: 1 }]) expect(damage(foe, { properties }), foe).toBe(damage(foe));
    expect(damage(foe, silver) - damage(foe), foe).toBeLessThanOrEqual(usual);
  }
});

test('each leaves its own, only the demon lord a magic item, and none is ever golden', () => {
  for (const [kind, least, most, things] of [
    ['imp', 8, 18, ['gold', 'nightshade']], ['demonspawn', 30, 60, ['gold', 'sword', 'shield']], ['winged', 40, 80, ['gold', 'fadedmap']], ['demonlord', 100, 150, ['gold', 'ancientmap']],
  ] as const) {
    const loot = Array.from({ length: 5_000 }, () => lootOf(kind, Math.random)).flat();
    const gold = loot.flatMap((one) => (one.kind === 'gold' ? [one.amount] : []));
    expect([Math.min(...gold), Math.max(...gold)]).toEqual([least, most]);
    expect(new Set(loot.filter(({ properties }) => !properties).map((one) => one.kind))).toEqual(new Set(things));
    expect(loot.filter(({ properties }) => properties).length / 5_000).toBeCloseTo(kind === 'demonlord' ? 0.2 : 0, 1);
    expect(GILDED).not.toContain(kind);
  }
});
