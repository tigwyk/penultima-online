import { expect, test } from 'vitest';
import type { ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import type { Direction } from '../shared/tiles.ts';
import { LINGER_MS, Simulation, TICK_MS } from './simulation.ts';
import { looksFrom } from '../shared/looks.ts';

const CHOICE = { looks: looksFrom(180), template: 'warrior' } as const;
const SE = 1; // tile (+1, 0)
const NW = 5; // tile (-1, 0)
const S = 2; // tile (+1, +1)
const LAST = testMap().size - 1;

/** A world with a fake clock. Everyone first appears at (128, 128). */
function world(map = testMap()) {
  const sim = new Simulation({ random: () => 0.5, map });
  let now = 0;
  return {
    sim,
    /** Runs the clock, calling `each` before every tick, and returns all messages. */
    run(ms: number, each: () => void = () => {}) {
      const messages: { to: number; message: ServerMessage }[] = [];
      for (const end = now + ms; now < end;) {
        now += TICK_MS;
        each();
        messages.push(...sim.tick(now));
      }
      return messages;
    },
  };
}

function walkMany(w: ReturnType<typeof world>, id: number, direction: Direction, count: number) {
  for (let i = 0; i < count; i++) {
    w.sim.step(id, direction, true, 0);
    w.run(200);
  }
}

const ofType = <T extends ServerMessage['type']>(
  messages: { to: number; message: ServerMessage }[], to: number, type: T,
) => messages.filter((m) => m.to === to && m.message.type === type)
  .map((m) => m.message as Extract<ServerMessage, { type: T }>);

test('a newcomer and those nearby are introduced to each other', () => {
  const w = world();
  const ann = w.sim.join('Ann', CHOICE);
  const bob = w.sim.join('Bob', CHOICE);
  const messages = w.run(TICK_MS);
  expect(ofType(messages, ann, 'welcome')[0]).toMatchObject({ name: 'Ann', x: 128, y: 128, z: 0 });
  expect(ofType(messages, ann, 'enter').map((m) => m.name)).toEqual(['Bob']);
  expect(ofType(messages, bob, 'enter').map((m) => m.name)).toEqual(['Ann']);
});

test('steps are seen by others but not echoed to the walker', () => {
  const w = world();
  const ann = w.sim.join('Ann', CHOICE);
  const bob = w.sim.join('Bob', CHOICE);
  w.run(TICK_MS);
  w.sim.step(ann, SE, false, 0);
  const messages = w.run(TICK_MS);
  expect(messages).toEqual([{
    to: bob, message: { type: 'step', id: ann, direction: SE, run: false, x: 129, y: 128, z: 0 },
  }]);
});

test.each([[false, 400], [true, 200]])('steady steps with run=%s take %i ms each', (run, ms) => {
  const w = world();
  const ann = w.sim.join('Ann', CHOICE);
  const bob = w.sim.join('Bob', CHOICE);
  w.run(TICK_MS);
  let elapsed = 0;
  const messages = w.run(4000, () => {
    if (elapsed % ms === 0) w.sim.step(ann, SE, run, 0);
    elapsed += TICK_MS;
  });
  expect(ofType(messages, bob, 'step')).toHaveLength(4000 / ms);
  expect(ofType(messages, ann, 'correct')).toHaveLength(0);
});

test('flooding steps gains no speed', () => {
  const w = world();
  const ann = w.sim.join('Ann', CHOICE);
  w.sim.join('Bob', CHOICE);
  w.run(1000);
  let epoch = 0;
  let steps = 0;
  for (let i = 0; i < 100; i++) {
    const messages = w.run(TICK_MS, () => {
      for (let n = 0; n < 4; n++) w.sim.step(ann, i % 40 < 20 ? SE : NW, true, epoch);
    });
    epoch = ofType(messages, ann, 'correct').at(-1)?.epoch ?? epoch;
    steps += messages.filter((m) => m.message.type === 'step').length;
  }
  // 10 seconds of running is 50 tiles; lateness allows one more, and tick tolerance another.
  expect(steps).toBeGreaterThan(40);
  expect(steps).toBeLessThanOrEqual(52);
});

test('the map edge stops a walker and corrects its client', () => {
  const w = world();
  const ann = w.sim.join('Ann', CHOICE);
  walkMany(w, ann, SE, LAST - 128);
  w.sim.step(ann, SE, false, 0);
  w.sim.step(ann, NW, false, 0); // planned from a place Ann never reached
  const messages = w.run(1000);
  expect(messages.map((m) => m.message)).toEqual([
    { type: 'correct', epoch: 1, direction: SE, x: LAST, y: 128, z: 0 },
  ]);
  w.sim.step(ann, NW, false, 0); // sent before the correction arrived
  w.sim.step(ann, S, false, 1);
  expect(ofType(w.run(1000), ann, 'correct')[0]).toMatchObject({ epoch: 2, x: LAST });
});

test('nobody squeezes diagonally between two blocked tiles', () => {
  const w = world(testMap({ blocked: [[129, 128], [128, 129]] }));
  const ann = w.sim.join('Ann', CHOICE);
  w.sim.step(ann, S, false, 0);
  expect(ofType(w.run(TICK_MS), ann, 'correct')[0]).toMatchObject({ x: 128, y: 128 });
});

test('characters meet and part at 20 tiles', () => {
  const w = world();
  const ann = w.sim.join('Ann', CHOICE);
  const bob = w.sim.join('Bob', CHOICE);
  walkMany(w, ann, SE, 20);
  expect(w.run(TICK_MS)).toEqual([]);

  w.sim.step(ann, SE, false, 0);
  let messages = w.run(500);
  expect(ofType(messages, bob, 'leave')).toEqual([{ type: 'leave', id: ann }]);
  expect(ofType(messages, ann, 'leave')).toEqual([{ type: 'leave', id: bob }]);

  w.sim.step(ann, SE, false, 0);
  expect(w.run(500)).toEqual([]); // out of sight

  w.sim.step(ann, NW, false, 0);
  w.sim.step(ann, NW, false, 0);
  messages = w.run(1000);
  expect(ofType(messages, bob, 'enter')[0]).toMatchObject({ id: ann, x: 148 });
  expect(ofType(messages, ann, 'enter')[0]).toMatchObject({ id: bob, x: 128 });
});

const INN = { x: 129, y: 128, width: 2, height: 1 };

test('a character vanishes at once in the inn and returns to the same place', () => {
  const w = world(testMap({ inn: INN }));
  const ann = w.sim.join('Ann', CHOICE);
  const bob = w.sim.join('Bob', CHOICE);
  walkMany(w, ann, SE, 2);
  w.sim.disconnect(ann);
  expect(w.run(TICK_MS)).toEqual([{ to: bob, message: { type: 'leave', id: ann } }]);
  expect(w.sim.join('ANN', CHOICE)).toBe(ann);
  expect(ofType(w.run(TICK_MS), ann, 'welcome')[0]).toMatchObject({ name: 'Ann', x: 130 });
});

test('elsewhere a character stands still for two minutes, then vanishes', () => {
  const w = world(testMap({ inn: INN }));
  const ann = w.sim.join('Ann', CHOICE);
  const bob = w.sim.join('Bob', CHOICE);
  walkMany(w, ann, SE, 3);
  w.sim.step(ann, SE, true, 0); // still queued when the player disconnects
  w.sim.disconnect(ann);
  expect(w.run(LINGER_MS - TICK_MS)).toEqual([]);
  expect(w.run(TICK_MS)).toEqual([{ to: bob, message: { type: 'leave', id: ann } }]);
  expect(w.sim.idOf('Ann')).toBeNull();
  expect(w.sim.join('Ann', CHOICE)).toBe(ann);
  expect(ofType(w.run(TICK_MS), ann, 'welcome')[0]).toMatchObject({ x: 131, y: 128 });
});

test('returning takes over the lingering character, and nobody else notices', () => {
  const w = world();
  const ann = w.sim.join('Ann', CHOICE);
  const bob = w.sim.join('Bob', CHOICE);
  w.run(TICK_MS);
  w.sim.disconnect(ann);
  w.run(LINGER_MS - TICK_MS);
  expect(w.sim.join('ann', CHOICE)).toBe(ann);
  expect(w.run(TICK_MS).map(({ to, message }) => [to, message.type]))
    .toEqual([[ann, 'welcome'], [ann, 'enter'], [ann, 'sheet'], [ann, 'load'], [ann, 'health'], [ann, 'mana'], [ann, 'orders'], [ann, 'items']]);
  expect(w.run(2 * LINGER_MS)).toEqual([]); // no longer lingering
  w.sim.step(ann, SE, true, 0);
  expect(ofType(w.run(TICK_MS), bob, 'step')).toHaveLength(1);
});

test('a second login replaces the first, without its unread messages or planned steps', () => {
  const w = world();
  const ann = w.sim.join('Ann', CHOICE);
  const bob = w.sim.join('Bob', CHOICE);
  w.run(TICK_MS);
  w.sim.step(ann, SE, true, 0);
  w.sim.say(bob, 'Hail');
  w.sim.join('Ann', CHOICE);
  const messages = w.run(TICK_MS);
  expect(messages.filter(({ to }) => to === ann).map(({ message }) => message.type))
    .toEqual(['welcome', 'enter', 'sheet', 'load', 'health', 'mana', 'orders', 'items']);
  expect(messages.filter(({ to }) => to === bob).map(({ message }) => message.type)).toEqual(['say']);
});

test('speech reaches the speaker and those up to 15 tiles away', () => {
  const w = world();
  const ann = w.sim.join('Ann', CHOICE);
  const bob = w.sim.join('Bob', CHOICE);
  walkMany(w, bob, SE, 15);
  w.sim.say(ann, 'Hail');
  let messages = w.run(TICK_MS);
  expect(ofType(messages, ann, 'say')).toEqual([{ type: 'say', id: ann, text: 'Hail' }]);
  expect(ofType(messages, bob, 'say')).toEqual([{ type: 'say', id: ann, text: 'Hail' }]);

  walkMany(w, bob, SE, 1);
  w.sim.say(ann, 'Hail?');
  messages = w.run(TICK_MS);
  expect(ofType(messages, ann, 'say')).toHaveLength(1);
  expect(ofType(messages, bob, 'say')).toEqual([]);
});

test('talking too often is refused, even after logging in again', () => {
  const w = world();
  const ann = w.sim.join('Ann', CHOICE);
  const bob = w.sim.join('Bob', CHOICE);
  w.run(TICK_MS);
  for (let i = 0; i < 6; i++) w.sim.say(ann, `${i}`);
  let messages = w.run(TICK_MS);
  expect(ofType(messages, bob, 'say').map(({ text }) => text)).toEqual(['0', '1', '2', '3']);
  expect(ofType(messages, ann, 'unheard')).toHaveLength(2);
  w.sim.disconnect(ann);
  w.sim.join('Ann', CHOICE);
  w.sim.say(ann, 'again');
  expect(ofType(w.run(TICK_MS), ann, 'unheard')).toHaveLength(1);
  w.run(2000);
  w.sim.say(ann, 'patient');
  w.sim.say(ann, 'hasty');
  messages = w.run(TICK_MS);
  expect(ofType(messages, bob, 'say').map(({ text }) => text)).toEqual(['patient']);
});
