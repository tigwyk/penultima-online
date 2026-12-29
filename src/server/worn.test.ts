import { expect, test } from 'vitest';
import type { ServerMessage } from '../shared/protocol.ts';
import { ANN, BOB, fightWorld, item, told } from './test-fights.ts';

const PEACE = { map: { spawnAreas: [] } };
const wear = (id: number) => [ANN, id, 1, { in: 'worn' }] as const;
const types = (messages: { to: number; message: ServerMessage }[], id: number) => messages.filter(({ to }) => to === id).map(({ message }) => message.type);

test('everyone in view is told what someone wears, but not whose work it is or how worn', () => {
  const w = fightWorld({ ...PEACE, items: [
    item(1, 'sword', { slot: 'right', material: 'copper', maker: 'Cid', durability: 7, maximum: 9 }), item(2, 'platehelm', { slot: 'head' }), item(3, 'dagger'),
  ] });
  const worn = [{ kind: 'sword', material: 'copper' }, { kind: 'platehelm' }];
  expect(told(w.first, ANN, 'welcome')).toMatchObject([{ worn }]);
  expect(told(w.first, BOB, 'welcome')).toMatchObject([{ worn: [] }]);
  expect(told(w.first, BOB, 'enter')[0]!.worn).toEqual(worn);
  expect(told(w.first, ANN, 'enter')[0]!.worn).toEqual([]);
});

test('a change of gear is told once to the wearer and all in view, and to nobody else', () => {
  const w = fightWorld({ ...PEACE, people: ['Ann', 'Bob', 'Cid'], change: (all) => { all[2]!.x = 40; }, items: [
    item(1, 'sword', { slot: 'right' }), item(2, 'shield', { slot: 'left' }), item(3, 'bow', { material: 'yew' }),
  ] });
  w.sim.move(ANN, 1, 1, { in: 'pack', at: null });
  w.sim.move(...wear(3)); // sends the shield into the backpack
  const messages = w.run(1_000);
  const changes = told(messages, BOB, 'worn');
  expect(changes.at(-1)).toEqual({ type: 'worn', id: ANN, worn: [{ kind: 'bow', material: 'yew' }] });
  expect(changes.length).toBeLessThanOrEqual(2); // one for each tick in which something changed
  expect(told(messages, ANN, 'worn')).toEqual(changes);
  expect(types(messages, 3)).not.toContain('worn');
  w.sim.move(ANN, 1, 1, { in: 'ground', x: 128, y: 127 }); // was not worn
  w.sim.move(ANN, 3, 1, { in: 'pack', at: null });
  expect(told(w.run(1_000), BOB, 'worn')).toEqual([{ type: 'worn', id: ANN, worn: [] }]);
});

test('whoever dies falls in its gear, which its corpse keeps showing when it is empty', () => {
  const w = fightWorld({ change: ([ann, bob]) => { ann!.health = 1; bob!.x = 120; }, items: [
    item(1, 'dagger', { slot: 'right' }), item(2, 'leathercap', { slot: 'head', material: 'thick' }), item(3, 'log'),
  ] });
  const messages = [...w.first];
  for (let i = 0; i < 2_000 && w.corpses().length === 0; i++) messages.push(...w.run());
  const worn = [{ kind: 'dagger' }, { kind: 'leathercap', material: 'thick' }];
  const order = types(messages, BOB);
  // First it falls as it was, then there is a corpse for it, and only then is it a ghost with nothing.
  expect(order.indexOf('ghost')).toBeLessThan(order.lastIndexOf('items'));
  expect(order.lastIndexOf('items')).toBeLessThan(order.indexOf('worn'));
  expect(told(messages, BOB, 'worn')).toEqual([{ type: 'worn', id: ANN, worn: [] }]);
  const corpse = w.corpses()[0]!;
  expect(corpse.corpse!.worn).toEqual(worn);

  const again = fightWorld({ ...PEACE, items: [{ ...corpse, expires: 9e5 }] });
  expect(told(again.first, BOB, 'items')[0]!.items[0]!.corpse!.worn).toEqual(worn); // with nothing in it
});
