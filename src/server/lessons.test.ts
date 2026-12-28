import { expect, test } from 'vitest';
import { parseClientMessage, type ServerMessage } from '../shared/protocol.ts';
import { LESSON_MOST, SKILLS, SKILL_CAP, noSkills, titleOf, total, type Lock, type Skill } from '../shared/skills.ts';
import { testMap } from '../shared/test-map.ts';
import type { GoldRecord, ItemRecord } from './items.ts';
import { Simulation, TICK_MS } from './simulation.ts';
import { ANN, BOB, item } from './test-fights.ts';
import { character } from './test-people.ts';

function world({ gold = 1_000, skills = {}, locks = {}, health, keeper = { x: 130, y: 128 }, bob = {}, random = () => 0 }: {
  gold?: number; skills?: Partial<Record<Skill, number>>; locks?: Partial<Record<Skill, Lock>>; health?: number;
  keeper?: { x: number; y: number }; bob?: Partial<Record<Skill, number>>; random?: () => number;
} = {}) {
  const [ann, other] = [character(ANN, 'Ann'), character(BOB, 'Bob')];
  Object.assign(ann.skills, skills);
  Object.assign(ann.locks, locks);
  if (health !== undefined) ann.health = health;
  Object.assign(other.skills, bob);
  const items: ItemRecord[] = [item(1, 'gold', { amount: gold })];
  const sim = new Simulation({ random, items, characters: [ann, other], map: testMap({ shopkeeper: keeper }) });
  const log: GoldRecord[] = [];
  const known = new Map(items.map((record) => [record.id, record]));
  const saved = new Map([ann, other].map((record) => [record.id, record]));
  let now = 0;
  const run = () => {
    const messages = sim.tick(now += TICK_MS);
    const changes = sim.takeChanges();
    log.push(...changes.gold);
    for (const record of changes.items) known.set(record.id, record);
    for (const id of changes.removedItems) known.delete(id);
    for (const record of changes.characters) saved.set(record.id, record);
    return messages;
  };
  sim.join('Ann');
  sim.join('Bob');
  const arrival = run();
  const told = (who: number, messages = run()) => messages.filter(({ to }) => to === who).map(({ message }) => message);
  const learn = (skill: Skill, to: number) => { sim.learn(ANN, skill, to); return run(); };
  const purse = () => [...known.values()].reduce((sum, { amount }) => sum + amount, 0);
  return { sim, run, arrival, told, learn, log, purse, ann: () => saved.get(ANN)! };
}
const reasons = (messages: ServerMessage[]) => messages.flatMap((message) => (message.type === 'refused' ? [message.reason] : []));

test('a lesson costs 1 gold per tenth, raises the skill and nothing else, and is logged', () => {
  const w = world({ skills: { mining: 120 } });
  const before = structuredClone(w.ann());
  const messages = w.told(ANN, w.learn('mining', 300));
  expect(messages.filter(({ type }) => type === 'learned' || type === 'taught')).toEqual([
    { type: 'learned', what: 'mining', value: 300 }, { type: 'taught', skill: 'mining', gold: 180 },
  ]);
  expect(messages.at(-1)!.type).toBe('load');
  expect(w.ann()).toEqual({ ...before, skills: { ...before.skills, mining: 300 } });
  expect(w.purse()).toBe(820);
  expect(w.log.map(({ who, reason, amount }) => [who, reason, amount])).toEqual([[ANN, 'lesson', -180]]);
});

test('at the cap a lesson takes from what is set to fall, all or nothing', () => {
  const full = { swordsmanship: 1_000, tactics: 1_000, healing: 1_000, mining: 1_000, archery: 1_000, parrying: 1_000, fencing: 900, blacksmithing: 100 };
  const w = world({ skills: full, locks: { fencing: 'fall', blacksmithing: 'fall' } });
  w.learn('tailoring', 300);
  expect(w.ann().skills).toMatchObject({ tailoring: 300, fencing: 600, blacksmithing: 100 });
  expect(total(w.ann().skills)).toBe(SKILL_CAP);
  const short = world({ skills: { ...full, fencing: 1_000, blacksmithing: 0, swordsmanship: 750, tailoring: 250 }, locks: {} });
  expect(reasons(short.told(ANN, short.learn('tailoring', 300)))).toEqual(['capped']);
  // Too little to give way: nothing happens at all, rather than half.
  const half = world({ skills: { ...full, fencing: 960, blacksmithing: 40 }, locks: { blacksmithing: 'fall' } });
  expect(reasons(half.told(ANN, half.learn('tailoring', 50)))).toEqual(['capped']);
  expect(half.ann().skills).toMatchObject({ tailoring: 0, blacksmithing: 40 });
  expect([short.purse(), half.purse(), short.log.length, half.log.length]).toEqual([1_000, 1_000, 0, 0]);
});

test.each([
  ['more than 30', {}, 301, 'untaught'], ['what is known already', { skills: { mining: 300 } }, 300, 'untaught'], ['less than is known', { skills: { mining: 200 } }, 150, 'untaught'],
  ['too little gold', { gold: 99 }, 100, 'poor'], ['a skill that stays', { locks: { mining: 'stay' } }, 100, 'unwilling'], ['one that falls', { locks: { mining: 'fall' } }, 100, 'unwilling'],
  ['too far away', { keeper: { x: 140, y: 128 } }, 100, 'far'], ['a ghost', { health: 0 }, 100, 'ghost'],
] as const)('no lesson, at no cost: %s', (_, how, to, reason) => {
  const w = world(how);
  const before = structuredClone(w.ann().skills);
  expect(reasons(w.told(ANN, w.learn('mining', to)))).toEqual([reason]);
  expect(w.ann().skills).toEqual(before);
  expect(w.purse()).toBe('gold' in how ? how.gold : 1_000);
  expect(w.log).toEqual([]);
});

test('only gold in the backpack that is not offered to someone counts', () => {
  const w = world({ gold: 100 });
  w.sim.trade(ANN, { type: 'trade', id: BOB });
  w.run();
  w.sim.trade(BOB, { type: 'trade', id: ANN });
  w.run();
  w.sim.trade(ANN, { type: 'offer', id: 1, amount: 60 });
  w.run();
  expect(reasons(w.told(ANN, w.learn('mining', 50)))).toEqual(['poor']);
});

test('titles begin at 50, rise with the highest skill, and at a tie the first in the list counts', () => {
  const at = (skills: Partial<Record<Skill, number>>) => titleOf({ ...noSkills(), ...skills });
  expect([499, 500, 599, 600, 700, 800, 900, 999, 1_000].map((tailoring) => at({ tailoring }))).toEqual([
    null, 'Apprentice Tailor', 'Apprentice Tailor', 'Journeyman Tailor', 'Expert Tailor', 'Adept Tailor', 'Master Tailor', 'Master Tailor', 'Grandmaster Tailor',
  ]);
  expect(at({ tailoring: 700, mining: 700 })).toBe('Expert Miner');
  expect(at({ tailoring: 701, mining: 700 })).toBe('Expert Tailor');
  expect(at({})).toBeNull();
  expect(new Set(Object.values(SKILLS).map(({ title }) => title)).size).toBe(Object.keys(SKILLS).length);
});

test('others see a title on arrival, and whoever is near sees it change', () => {
  const w = world({ skills: { mining: 499, tailoring: 0 }, bob: { tailoring: 900 } });
  const enter = (who: number) => w.told(who, w.arrival).find(({ type }) => type === 'enter');
  expect(enter(ANN)).toMatchObject({ name: 'Bob', title: 'Master Tailor' });
  expect(enter(BOB)).not.toHaveProperty('title');
  const titles = () => {
    w.sim.useSkill(ANN, 'mining', { from: 0, sure: 100 });
    return w.told(BOB).filter(({ type }) => type === 'title');
  };
  expect(titles()).toEqual([{ type: 'title', id: ANN, title: 'Apprentice Miner' }]);
  for (let i = 0; i < 99; i++) expect(titles()).toEqual([]);
  expect(titles()).toEqual([{ type: 'title', id: ANN, title: 'Journeyman Miner' }]);
});

test('a title changes for those near when its skill gives way to a lesson', () => {
  const others = Object.fromEntries((Object.keys(SKILLS) as Skill[]).map((skill) => [skill, 630]));
  const w = world({ skills: { ...others, parrying: 0, tailoring: 0, archery: 700 }, locks: { archery: 'fall' } });
  expect(w.told(BOB, w.arrival)).toContainEqual(expect.objectContaining({ title: 'Expert Archer' }));
  expect(w.told(BOB, w.learn('tailoring', 100)).filter(({ type }) => type === 'title')).toEqual([{ type: 'title', id: ANN, title: 'Journeyman Swordfighter' }]);
});

test('a message about a lesson is checked', () => {
  const parse = (message: object) => parseClientMessage(JSON.stringify({ type: 'learn', ...message }));
  expect(parse({ skill: 'mining', to: LESSON_MOST })).toEqual({ type: 'learn', skill: 'mining', to: LESSON_MOST });
  for (const wrong of [{ skill: 'mining', to: LESSON_MOST + 1 }, { skill: 'mining', to: 0 }, { skill: 'mining', to: 1.5 }, { skill: 'toString', to: 5 }, { to: 5 }]) expect(parse(wrong)).toBeNull();
});
