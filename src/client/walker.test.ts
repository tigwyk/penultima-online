import { expect, test } from 'vitest';
import { Follower, Walker, type Step } from './walker.ts';

const always = () => true;
const east = { direction: 0, run: false } as const;
const walker = (allowed: () => boolean = always, onStep: (step: Step) => void = () => {}) =>
  new Walker({ x: 5, y: 5 }, 2, onStep, allowed);

test('a step takes 400 ms walking and 200 ms running', () => {
  for (const [run, ms] of [[false, 400], [true, 200]] as const) {
    const w = walker();
    w.update(16, { direction: 1, run });
    expect(w.tile).toEqual({ x: 6, y: 5 });
    expect(w.position).toEqual({ x: 5, y: 5 });
    w.update(ms / 2, null);
    expect(w.position).toEqual({ x: 5.5, y: 5 });
    w.update(ms / 2, null);
    expect(w.position).toEqual({ x: 6, y: 5 });
  }
});

test('speed does not depend on frame rate, and every step is reported', () => {
  const steps: [Step[], Step[]] = [[], []];
  const smooth = walker(always, (step) => steps[0].push(step));
  const choppy = walker(always, (step) => steps[1].push(step));
  smooth.update(0, east);
  choppy.update(0, east);
  for (let i = 0; i < 300; i++) smooth.update(10, east);
  for (let i = 0; i < 4; i++) choppy.update(750, east);
  expect(choppy.position.x).toBeCloseTo(smooth.position.x);
  expect(choppy.position.x).toBeCloseTo(5 + 3000 / 400);
  expect(steps[0]).toHaveLength(8);
  expect(steps[1]).toEqual(steps[0]);
});

test('a forbidden step turns the walker without moving or reporting it', () => {
  const steps: Step[] = [];
  const w = walker(() => false, (step) => steps.push(step));
  w.update(16, east);
  expect(w.direction).toBe(0);
  expect(w.moving).toBe(false);
  expect(w.position).toEqual({ x: 5, y: 5 });
  expect(steps).toEqual([]);
});

test('a correction takes effect at once, even in mid-step', () => {
  const w = walker();
  w.update(16, east);
  w.update(100, null);
  w.correct({ x: 5, y: 5 }, 3);
  expect(w.position).toEqual({ x: 5, y: 5 });
  expect(w.direction).toBe(3);
});

test('a follower walks without stuttering when steps arrive up to 100 ms late', () => {
  const f = new Follower({ x: 0, y: 0 }, 2);
  const arrivals = [0, 490, 800, 1290, 1600];
  let last = 0;
  for (let now = 0; now < 2000; now += 10) {
    const i = arrivals.indexOf(now);
    if (i >= 0) f.follow({ x: i + 1, y: 0 }, { direction: 1, run: false });
    f.update(10);
    if (now > 120) expect(f.position.x).toBeGreaterThan(last);
    last = f.position.x;
  }
  for (let i = 0; i < 40; i++) f.update(10);
  expect(f.position).toEqual({ x: 5, y: 0 });
  expect(f.moving).toBe(false);
});

test('a follower that falls behind catches up', () => {
  const f = new Follower({ x: 0, y: 0 }, 2);
  for (let i = 1; i <= 5; i++) f.follow({ x: i, y: 0 }, { direction: 1, run: false });
  for (let now = 0; now < 1500; now += 10) f.update(10);
  expect(f.position).toEqual({ x: 5, y: 0 });
});
