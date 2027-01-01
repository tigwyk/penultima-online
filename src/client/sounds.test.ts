import { beforeEach, describe, expect, test } from 'vitest';
import { VIEW_RANGE } from '../shared/world.ts';
import { MOST, SOUNDS, Sounds, blowOf, strokeOf, type Speaker } from './sounds.ts';

interface Played { file: string; volume: number; pan: number; delay: number; detune: number; stopped: boolean; end: () => void }

let played: Played[];
let loads: number;
let missing: boolean;
const speaker: Speaker = {
  load: () => { loads++; },
  start(file, how, end) {
    if (missing) return null;
    const one = { file, ...how, stopped: false, end };
    played.push(one);
    return () => { one.stopped = true; };
  },
};
const heard = () => played.filter(({ stopped }) => !stopped).map(({ file }) => file.replace(/-\d$/, ''));
let sounds: Sounds;
beforeEach(() => {
  played = [];
  loads = 0;
  missing = false;
  sounds = new Sounds(null, () => 0);
  sounds.attach(speaker);
});

test('near is loud, far is quiet, and at the edge of view there is nothing', () => {
  for (const away of [0, 5, 10, VIEW_RANGE]) sounds.play('mine', { away }, away * 1_000);
  const volumes = played.map(({ volume }) => volume);
  expect(volumes).toHaveLength(3);
  expect(volumes[0]).toBe(sounds.volume);
  expect(volumes).toEqual([...volumes].sort((a, b) => b - a));
});

test('what happens on the left comes from the left', () => {
  sounds.play('mine', { side: -300 }, 0);
  sounds.play('chop', { side: 5_000 }, 0);
  expect(played[0]!.pan).toBeLessThan(0);
  expect(played[1]!.pan).toBeGreaterThan(0);
  expect(played[1]!.pan).toBeLessThanOrEqual(1);
});

test('a sound waits for what it belongs to', () => {
  sounds.play('arrow', { wait: 180 }, 0);
  expect(played[0]!.delay).toBe(0.18);
});

test('one that is heard often differs each time', () => {
  const rolls = [0, 0, 0.99, 0.99];
  sounds = new Sounds(null, () => rolls.shift()!);
  sounds.attach(speaker);
  sounds.play('mine', {}, 0);
  sounds.play('mine', {}, 1_000);
  expect(played.map(({ file }) => file)).toEqual(['mine-1', `mine-${SOUNDS.mine}`]);
  expect(played[0]!.detune).toBeLessThan(played[1]!.detune);
});

describe('a crowd', () => {
  test('the same sound comes once in a moment, from the nearest', () => {
    sounds.play('blade', { away: 9 }, 0);
    sounds.play('blade', { away: 12 }, 10);
    sounds.play('blade', { away: 2 }, 20);
    expect(heard()).toEqual(['blade']);
    expect(played.at(-1)!.stopped).toBe(false);
    expect(played).toHaveLength(2);
    sounds.play('blade', { away: 9 }, 100);
    expect(heard()).toHaveLength(2);
  });

  test('the moment is when it is heard, not when it is asked for', () => {
    sounds.play('fireball', { wait: 500 }, 0);
    sounds.play('fireball', { wait: 0 }, 0);
    expect(heard()).toHaveLength(2);
  });

  test('so many at most, and the farthest gives way', () => {
    for (let i = 0; i < MOST; i++) sounds.play('mine', { away: i === 3 ? 15 : 8 }, i * 100);
    sounds.play('chop', { away: 18 }, 5_000);
    expect(heard()).not.toContain('chop');
    sounds.play('gold', { own: true }, 5_000);
    expect(heard()).toHaveLength(MOST);
    expect(played[3]!.stopped).toBe(true);
  });

  test('ones own never gives way to another as near', () => {
    for (let i = 0; i < MOST; i++) sounds.play('blade', { own: true }, i * 100);
    sounds.play('chop', {}, 5_000);
    expect(heard()).not.toContain('chop');
  });

  test('one that is over makes room', () => {
    for (let i = 0; i < MOST; i++) sounds.play('mine', { own: true }, i * 100);
    played[0]!.end();
    sounds.play('chop', { away: 19 }, 5_000);
    expect(played.at(-1)!.file).toMatch('chop');
  });
});

describe('the switch', () => {
  test('off is silent at once and fetches nothing', () => {
    sounds.play('mine', {}, 0);
    sounds.set(false, 0.5);
    expect(played[0]!.stopped).toBe(true);
    sounds.play('mine', {}, 1_000);
    expect(played).toHaveLength(1);

    loads = 0;
    sounds = new Sounds(sounds.stored);
    sounds.attach(speaker);
    expect([sounds.on, sounds.volume, loads]).toEqual([false, 0.5, 0]);
    sounds.set(true, 0.5);
    expect(loads).toBe(1);
  });

  test('what cannot be read is as if nothing was stored', () => {
    for (const stored of ['{', '{"on":3,"volume":7}', 'null']) expect(new Sounds(stored).stored).toBe(new Sounds(null).stored);
  });

  test('silent while the tab is hidden, and before it is in the world', () => {
    sounds.hidden = true;
    sounds.play('mine', {}, 0);
    sounds.hidden = false;
    sounds.attach(null);
    sounds.play('mine', {}, 0);
    expect(played).toHaveLength(0);
  });

  test('a file that is missing takes no place', () => {
    missing = true;
    for (let i = 0; i < MOST; i++) sounds.play('mine', { own: true }, i * 100);
    missing = false;
    sounds.play('chop', { away: 19 }, 5_000);
    expect(heard()).toEqual(['chop']);
  });
});

test('each weapon sounds as what it is', () => {
  const held = (kind: 'sword' | 'dagger' | 'waraxe' | 'mace' | 'staff') => blowOf([{ kind: 'shield' }, { kind }]);
  expect([held('sword'), held('dagger'), held('waraxe'), held('mace'), held('staff'), blowOf([])]).toEqual(['blade', 'blade', 'blade', 'blunt', 'blunt', 'fist']);
  expect([blowOf([], 'knight'), blowOf([], 'wolf'), blowOf([], 'drake')]).toEqual(['blade', 'fist', 'fist']);
});

test('a shot is heard when it leaves and when it arrives', () => {
  expect(strokeOf({ damage: 4, shot: true, blocked: false }, 'fist', 180)).toEqual([['bow', 0], ['arrow', 180]]);
  expect(strokeOf({ damage: 0, shot: true, blocked: true }, 'fist', 180)).toEqual([['bow', 0], ['block', 180]]);
  expect(strokeOf({ damage: 0, shot: false, blocked: false }, 'blade', 150)).toEqual([['miss', 150]]);
  expect(strokeOf({ damage: 9, shot: false, blocked: false, move: 'rend' }, 'blade', 150)).toEqual([['blade', 150], ['special', 150]]);
  expect(strokeOf({ damage: 20, shot: true, blocked: false }, 'fist', 400, 'drake')).toEqual([['fireball', 400]]);
});
