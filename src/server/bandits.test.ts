import { expect, test } from 'vitest';
import { damageBonus } from '../shared/combat.ts';
import type { MonsterKind } from '../shared/monsters.ts';
import { lootOf } from './monsters.ts';
import { ANN, FOE, fightWorld, item, lair, told, winners } from './test-fights.ts';

test('how fighters fare against bandits, one and several at once', () => {
  const { report, share } = winners(200);
  expect(share('middling', 1, 'bandit')).toBeGreaterThan(0.85);
  expect(share('middling', 1, 'cutthroat')).toBeGreaterThan(0.85);
  expect(share('middling', 1, 'bandit', 'bandit', 'bandit')).toBeLessThan(0.85);
  expect(share('middling', 1, 'chief')).toBeLessThan(0.5);
  expect(share('grown', 1, 'bandit', 'bandit', 'bandit', 'cutthroat')).toBeGreaterThan(0.8);
  const withChief = share('grown', 1, 'chief', 'bandit', 'bandit', 'cutthroat', 'cutthroat');
  share('grown', 1, 'chief');
  console.table(report);
  expect(withChief).toBeLessThan(0.3); // all at once; whoever draws them away one by one fares better
}, 60_000);

test('bandits, cutthroats and their chief help each other, but not wolves', () => {
  // Ann is at 128. Only the first is close enough to see her.
  const w = fightWorld({ people: ['Ann'], map: { spawnAreas: [lair(133, 128, 'bandit'), lair(137, 128, 'cutthroat'), lair(137, 130, 'chief'), lair(137, 126, 'wolf')] }, random: () => 0.9 });
  const came = new Set(told(w.run(1_500), ANN, 'step').filter(({ run }) => run).map(({ id }) => id));
  expect(came).toEqual(new Set([-1, -2, -3]));
});

test('whoever runs gets away from a bandit, and whoever walks does not', () => {
  const struck = (run: boolean) => {
    const w = fightWorld({ people: ['Ann'], map: { spawnAreas: [lair(132, 128, 'bandit')] }, random: () => 0.3 });
    const messages = [];
    for (let i = 0; i < (run ? 60 : 30); i++) {
      w.sim.step(ANN, 5, run, 0);
      messages.push(...w.run(run ? 200 : 400));
    }
    return told(messages, ANN, 'swing').some(({ id, target }) => id === FOE && target === ANN);
  };
  expect([struck(true), struck(false)]).toEqual([false, true]);
});

test('weapons against the undead or against animals do nothing extra to bandits', () => {
  const damage = (foe: MonsterKind, properties?: object) => {
    const w = fightWorld({ people: ['Ann'], items: [item(1, 'warhammer', { slot: 'right', properties: properties ?? null })], random: () => 0.01, map: { spawnAreas: [lair(129, 128, foe)] } });
    w.do(ANN, { type: 'attack', id: FOE });
    return told(w.run(8_000), ANN, 'swing').find(({ id }) => id === ANN)!.damage;
  };
  for (const foe of ['bandit', 'cutthroat', 'chief'] as const) for (const properties of [{ animals: 1 }, { undead: 1 }]) expect(damage(foe, properties), foe).toBe(damage(foe));
  expect(damage('wolf', { animals: 1 })).toBeGreaterThan(damage('wolf'));
  expect(damageBonus({ kind: 'sword', properties: { animals: 1 } }, null)).toBe(0); // as against a player
});

test('each leaves its own, and only the chief a magic item', () => {
  const all = (kind: MonsterKind) => Array.from({ length: 5_000 }, () => lootOf(kind, Math.random)).flat();
  for (const [kind, least, most, things] of [
    ['bandit', 8, 20, ['gold', 'bandage']], ['cutthroat', 12, 25, ['gold', 'dagger', 'lockpick']], ['chief', 60, 100, ['gold', 'fadedmap']],
  ] as const) {
    const loot = all(kind);
    const gold = loot.flatMap((one) => (one.kind === 'gold' ? [one.amount] : []));
    expect([Math.min(...gold), Math.max(...gold)]).toEqual([least, most]);
    expect(new Set(loot.filter(({ properties }) => !properties).map((one) => one.kind))).toEqual(new Set(things));
    expect(loot.filter(({ properties }) => properties).length / 5_000).toBeCloseTo(kind === 'chief' ? 0.1 : 0, 1);
  }
});
