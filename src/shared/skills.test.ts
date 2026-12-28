import { expect, test } from 'vitest';
import {
  ATTRIBUTES, ATTRIBUTE_CAP, LEAST_ATTRIBUTE, LOCKS, MAX_ATTRIBUTE, MAX_SKILL, SKILLS, SKILL_CAP, attempt, learn, lesson, noLocks, noSkills, raise,
  successChance, type Lock, type Sheet, type Skill,
} from './skills.ts';
import { START_ATTRIBUTES, START_SKILLS, TEMPLATES, isAllowedStart, rebalance } from './templates.ts';

/** A small generator with a fixed seed, so that a failure can be repeated. */
function seeded(seed = 12345) {
  return () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) / 2 ** 24;
  };
}
const sheet = (skill = 0): Sheet => ({
  skills: { ...noSkills(), mining: skill * 10 },
  attributes: { strength: 45, dexterity: 25, intelligence: 10 },
  locks: noLocks(),
});
const ANY = { from: 0, sure: 100 };
const sum = (values: Record<string, number>) => Object.values(values).reduce((a, b) => a + b, 0);

/** How many attempts a skill takes from one value to another, on average over some characters. */
function attempts(from: number, to: number): number {
  const random = seeded();
  const characters = 50;
  let count = 0;
  for (let i = 0; i < characters; i++) {
    const now = sheet(from);
    while (now.skills.mining < to * 10) {
      attempt(now, 'mining', ANY, random);
      count++;
    }
  }
  return Math.round(count / characters);
}

test('the chance of success rises from where a task becomes possible to where it cannot fail', () => {
  const task = { from: 20, sure: 60 };
  expect([0, 199, 200, 600, 1000].map((skill) => successChance(skill, task))).toEqual([0, 0, 0.2, 1, 1]);
  expect(successChance(400, task)).toBeCloseTo(0.6);
  const random = seeded();
  let successes = 0;
  for (let i = 0; i < 10_000; i++) successes += Number(attempt(sheet(40), 'mining', task, random).success);
  expect(successes / 10_000).toBeCloseTo(0.6, 1);
});

test('gains become rarer as a skill climbs', () => {
  const pace = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90].map((from) => attempts(from, from + 10));
  console.log('Attempts for each ten points of skill, from 0 to 100:', pace.join(', '));
  expect(pace).toEqual(pace.toSorted((a, b) => a - b));
  expect(pace[5]).toBeGreaterThan(300);
  expect(pace[5]).toBeLessThan(700);
  expect(pace[9]).toBeGreaterThan(5 * pace[5]!);
});

test.each([[19.9, 0], [60, 1]])('at %f points the task teaches nothing', (skill, chance) => {
  const task = { from: 20, sure: 60 };
  const before = sheet(skill);
  const now = structuredClone(before);
  for (let i = 0; i < 1_000; i++) {
    expect(attempt(now, 'mining', task, () => 0)).toEqual({ success: chance === 1, learned: [] });
  }
  expect(now).toEqual(before);
});

test('each skill raises its own attribute, and no other', () => {
  for (const [skill, { raises }] of Object.entries(SKILLS)) {
    const now = sheet();
    const { skills, attributes } = now;
    expect(attempt(now, skill as Skill, ANY, () => 0).learned).toEqual([skill, raises]);
    expect(sum(skills)).toBe(1);
    expect(attributes[raises]).toBe({ ...sheet().attributes }[raises] + 1);
  }
});

test('no cap can be passed, whatever is tried', () => {
  // With a random source that always teaches, everything rises as fast as it can.
  for (const random of [() => 0, seeded()]) {
    const all = sheet();
    // Seven skills cannot exceed 700 together, so another one stands in for skills to come.
    const skills = { ...all.skills, magery: 950 };
    for (let i = 0; i < 60_000; i++) {
      const names = Object.keys(SKILLS) as Skill[];
      attempt({ ...all, skills }, names[i % names.length]!, ANY, random);
      if (i % 100) continue;
      expect(Math.max(...Object.values(skills))).toBeLessThanOrEqual(MAX_SKILL);
      expect(sum(skills)).toBeLessThanOrEqual(SKILL_CAP);
      expect(Math.max(...Object.values(all.attributes))).toBeLessThanOrEqual(MAX_ATTRIBUTE);
      expect(sum(all.attributes)).toBeLessThanOrEqual(ATTRIBUTE_CAP);
    }
    if (random() === 0) expect(sum(skills)).toBe(SKILL_CAP);
  }
});

test('below the cap nothing falls, and only what is set to rise does', () => {
  const now = sheet(50);
  Object.assign(now.locks, { archery: 'fall', mining: 'stay', dexterity: 'fall', strength: 'rise' });
  now.skills.archery = 300;
  expect(learn(now, 'mining', () => 0)).toEqual(['strength']);
  expect(learn(now, 'archery', () => 0)).toEqual([]);
  expect(learn(now, 'lumberjacking', () => 0)).toEqual(['lumberjacking', 'strength']);
  expect([now.skills.mining, now.skills.archery, now.attributes.dexterity]).toEqual([500, 300, 25]);
});

test('at the cap a gain is taken from the highest that is set to fall and can, or does not happen', () => {
  const limits = { least: 10, most: 100, cap: 225 };
  const values = { a: 100, b: 60, c: 55, d: 10 };
  const locks: Record<keyof typeof values, Lock> = { a: 'stay', b: 'fall', c: 'rise', d: 'fall' };
  expect(raise(values, locks, 'c', limits, () => false)).toEqual([]);
  expect(raise(values, locks, 'c', limits, () => true)).toEqual(['c', 'b']);
  expect(values).toEqual({ a: 100, b: 59, c: 56, d: 10 });
  locks.b = 'rise';
  expect(raise(values, locks, 'c', limits, () => true)).toEqual([]); // d is at its least
  expect(values).toEqual({ a: 100, b: 59, c: 56, d: 10 });
});

test('with thirteen skills, lessons and changing locks, no limit is ever passed', () => {
  for (const luck of [() => 0, seeded()]) {
    const random = seeded(77);
    const pick = <T>(all: readonly T[]) => all[Math.floor(random() * all.length)]!;
    const made = ['fencing', 'macefighting', 'parrying', 'tailoring', 'carpentry', 'tinkering'];
    const now = sheet();
    const skills: Record<string, number> = Object.assign(now.skills, Object.fromEntries(made.map((name) => [name, 0])));
    const locks: Record<string, Lock> = Object.assign(now.locks, Object.fromEntries(made.map((name) => [name, 'rise' as Lock])));
    const names = Object.keys(skills);
    expect(names).toHaveLength(13);
    let falls = 0;
    let most = 0;
    let lessons = 0;
    for (let i = 0; i < 150_000; i++) {
      if (i % 50 === 0) locks[pick([...names, ...Object.keys(ATTRIBUTES)])] = pick([...LOCKS, 'rise']);
      const before = { ...skills, ...now.attributes };
      // A few at a time, so that some get to the top.
      const name = random() < 0.9 ? names[Math.floor(i / 10_000) % 13]! : pick(names);
      const taught = i % 20 === 0 ? lesson(now, pick(names) as Skill, 1 + Math.floor(random() * 300)) : 'untaught';
      if (typeof taught === 'string') learn(now, name as Skill, luck);
      else {
        Object.assign(skills, taught);
        lessons++;
      }
      const after: Record<string, number> = { ...skills, ...now.attributes };
      for (const [what, value] of Object.entries(before)) {
        const change = after[what]! - value;
        if (change > 0) expect(locks[what]).toBe('rise');
        if (change < 0) expect(locks[what]).toBe('fall');
        if (change < 0) falls++;
      }
      if (sum(skills) > SKILL_CAP || sum(now.attributes) > ATTRIBUTE_CAP) throw new Error(`Over a cap after ${i}`);
      if (i % 100) continue;
      expect(Math.min(...Object.values(skills))).toBeGreaterThanOrEqual(0);
      expect(Math.max(...Object.values(skills))).toBeLessThanOrEqual(MAX_SKILL);
      expect(Math.min(...Object.values(now.attributes))).toBeGreaterThanOrEqual(LEAST_ATTRIBUTE);
      expect(Math.max(...Object.values(now.attributes))).toBeLessThanOrEqual(MAX_ATTRIBUTE);
      const full = Object.values(skills).filter((value) => value === MAX_SKILL).length;
      expect(full).toBeLessThanOrEqual(7);
      most = Math.max(most, full);
    }
    expect(falls).toBeGreaterThan(1_000);
    expect(lessons).toBeGreaterThan(20);
    if (luck() === 0) expect(most).toBeGreaterThan(2);
  }
});

test('every template is one that a player could put together', () => {
  for (const template of Object.values(TEMPLATES)) {
    expect(isAllowedStart(template), template.name).toBe(true);
    expect(template.attributes.intelligence).toBe(START_ATTRIBUTES.least); // which the player is not asked for
  }
});

test('moving one slider moves the others only as far as needed', () => {
  const attributes = { ...START_ATTRIBUTES, exact: true };
  expect(rebalance([45, 25, 10], 0, attributes)).toEqual([45, 25, 10]);
  expect(rebalance([60, 25, 10], 0, attributes)).toEqual([60, 10, 10]);
  expect(rebalance([10, 25, 10], 0, attributes)).toEqual([10, 35, 35]);
  expect(rebalance([60, 60, 10], 1, attributes)).toEqual([10, 60, 10]);
  const skills = { ...START_SKILLS, exact: false };
  expect(rebalance([50, 50, 50], 2, skills)).toEqual([35, 35, 50]);
  expect(rebalance([50, 1], 1, skills)).toEqual([50, 1]);
  for (let i = 0; i < 500; i++) {
    const values = Array.from({ length: 3 }, () => 10 + Math.floor(Math.random() * 51));
    const [strength, dexterity, intelligence] = rebalance(values, i % 3, attributes) as [number, number, number];
    expect(isAllowedStart({ skills: { mining: 1 }, attributes: { strength, dexterity, intelligence } })).toBe(true);
  }
});
