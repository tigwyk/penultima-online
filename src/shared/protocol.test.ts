import { expect, test } from 'vitest';
import { MAX_SPEECH, cleanSpeech, parseClientMessage } from './protocol.ts';
import { looksFrom } from './looks.ts';

test('valid messages are accepted', () => {
  expect(parseClientMessage('{"type":"login","name":"Lord Brit"}'))
    .toEqual({ type: 'login', name: 'Lord Brit' });
  expect(parseClientMessage('{"type":"step","direction":7,"run":true,"epoch":0,"extra":1}'))
    .toEqual({ type: 'step', direction: 7, run: true, epoch: 0 });
  for (const text of ['<b>hi</b> & "bye"', 'Grüße 👩‍🌾', 'x'.repeat(MAX_SPEECH)]) {
    expect(parseClientMessage(JSON.stringify({ type: 'say', text }))).toEqual({ type: 'say', text });
  }
});

test('a login may carry a choice, which must be complete', () => {
  const login = (choice: unknown) => parseClientMessage(JSON.stringify({ type: 'login', name: 'Ann', choice }));
  const choice = { looks: looksFrom(359), template: 'smith' };
  expect(login({ ...choice, gold: 1_000 })).toEqual({ type: 'login', name: 'Ann', choice });
  expect(login({ looks: choice.looks })).toMatchObject({ choice: { looks: choice.looks } }); // for one that has started before
  for (const bad of [
    null, 'smith', {}, { template: 'smith' }, { ...choice, looks: null }, { ...choice, looks: 'robe' }, { ...choice, looks: { ...choice.looks, hair: 'green' } },
    { tint: 1, template: 'smith' }, { looks: choice.looks, template: null }, { ...choice, template: 'king' }, { ...choice, template: 'toString' },
  ]) expect(login(bad)).toBeNull();
});

test('a start put together by the player must keep to the limits', () => {
  const parse = (change: object) => parseClientMessage(JSON.stringify({ type: 'login', name: 'Ann', choice: { ...custom, ...change } }));
  const custom = { looks: looksFrom(1), template: 'custom', skills: { mining: 50, healing: 50, tactics: 20 }, attributes: { strength: 60, dexterity: 10, intelligence: 10 } };
  expect(parse({ gold: 1 })).toEqual({ type: 'login', name: 'Ann', choice: custom });
  for (const skills of [
    undefined, null, [], [50], {}, { mining: 51 }, { mining: 0 }, { mining: -5 }, { mining: 1.5 }, { mining: '50' }, { mining: null }, { magic: 5 }, { toString: 5 },
    { mining: 50, healing: 50, tactics: 21 }, { mining: 1, healing: 1, tactics: 1, archery: 1 },
  ]) expect(parse({ skills }), JSON.stringify(skills)).toBeNull();
  for (const attributes of [
    undefined, null, {}, [60, 10, 10], { strength: 60, dexterity: 20 }, { strength: 60, dexterity: 10, intelligence: 11 }, { strength: 50, dexterity: 10, intelligence: 10 },
    { strength: 61, dexterity: 10, intelligence: 9 }, { strength: 60, dexterity: 10, luck: 10 }, { strength: 40.5, dexterity: 29.5, intelligence: 10 },
  ]) expect(parse({ attributes }), JSON.stringify(attributes)).toBeNull();
});

test('work needs an item and a tile', () => {
  const use = { type: 'use', id: 3, x: 0, y: 255 };
  expect(parseClientMessage(JSON.stringify({ ...use, extra: 1 }))).toEqual(use);
  expect(parseClientMessage(JSON.stringify({ ...use, type: 'repair' }))).toEqual({ ...use, type: 'repair' });
  expect(parseClientMessage(JSON.stringify({ ...use, type: 'recycle' }))).toEqual({ ...use, type: 'recycle' });
  const parse = (message: object) => parseClientMessage(JSON.stringify(message));
  expect(parse({ type: 'buy', kind: 'arrow', amount: 20 })).toEqual({ type: 'buy', kind: 'arrow', amount: 20 });
  for (const bad of [{ kind: 'gold' }, { kind: 'toString' }, { amount: 0 }, { amount: 1.5 }, { amount: -1 }, { amount: 60_001 }, { kind: 'pickaxe' }]) {
    expect(parse({ type: 'buy', kind: 'arrow', amount: 20, ...bad })).toBeNull();
  }
  expect(parse({ type: 'sell', id: 3, amount: 2 })).toEqual({ type: 'sell', id: 3, amount: 2 });
  expect(parse({ type: 'sell', id: 3, amount: -2 })).toBeNull();
  for (const good of [{ type: 'trade', id: 2 }, { type: 'offer', id: 2, amount: 0 }, { type: 'accept', version: 7 }, { type: 'cancel' }]) {
    expect(parse({ ...good, extra: 1 })).toEqual(good);
  }
  for (const bad of [{ type: 'trade' }, { type: 'offer', id: 2, amount: -1 }, { type: 'offer', id: 2 }, { type: 'accept' }, { type: 'accept', version: '7' }]) {
    expect(parse(bad)).toBeNull();
  }
  expect(parseClientMessage('{"type":"stop","id":1}')).toEqual({ type: 'stop' });
  for (const bad of [{ id: 0 }, { x: -1 }, { y: 1.5 }, { x: null }]) {
    expect(parseClientMessage(JSON.stringify({ ...use, ...bad }))).toBeNull();
  }
});

test('fighting and healing need little, but that must be right', () => {
  const parse = (message: object) => parseClientMessage(JSON.stringify(message));
  for (const good of [
    { type: 'attack', id: -1 }, { type: 'attack', id: 2 }, { type: 'takeAll', id: 3 }, { type: 'bandage', id: 1 }, { type: 'drink', id: 1 }, { type: 'envenom', id: 1, weapon: 2 },
    { type: 'answer', yes: false }, { type: 'healer' }, { type: 'forester' }, { type: 'hide' }, { type: 'search' }, { type: 'track' }, { type: 'follow', id: -7 }, { type: 'follow', id: null }, { type: 'ready', on: true }, { type: 'ready', on: false },
    { type: 'cast', spell: 'fireball', id: -4 }, { type: 'cast', spell: 'heal', id: 1 },
  ]) expect(parse({ ...good, extra: 1 })).toEqual(good);
  for (const bad of [
    { type: 'attack' }, { type: 'attack', id: 0.5 }, { type: 'attack', id: '1' }, { type: 'attack', id: -(2 ** 40) },
    { type: 'takeAll', id: -1 }, { type: 'bandage', id: 0 }, { type: 'drink', id: 0 }, { type: 'envenom', id: 1 }, { type: 'answer' }, { type: 'answer', yes: 1 }, { type: 'ready' }, { type: 'ready', on: 1 },
    { type: 'cast', spell: 'fireball' }, { type: 'cast', id: 1 }, { type: 'cast', spell: 'toString', id: 1 }, { type: 'cast', spell: ['heal'], id: 1 },
    { type: 'cast', spell: 'heal', id: 0.5 }, { type: 'cast', spell: 'heal', id: 2 ** 60 },
  ]) expect(parse(bad)).toBeNull();
});

test('only known recipes can be asked for', () => {
  const craft = { type: 'craft', kind: 'sword', x: 0, y: 255 };
  expect(parseClientMessage(JSON.stringify({ ...craft, extra: 1 }))).toEqual(craft);
  expect(parseClientMessage(JSON.stringify({ ...craft, material: 'silver' }))).toEqual({ ...craft, material: 'silver' });
  for (const material of ['gold', 'toString', '', null, 3, ['silver']]) expect(parseClientMessage(JSON.stringify({ ...craft, material }))).toBeNull();
  expect(parseClientMessage(JSON.stringify({ ...craft, kind: 'bow', material: 'yew' }))).toEqual({ ...craft, kind: 'bow', material: 'yew' });
  // What it cannot be made of: arrows are always plain.
  for (const bad of [{ kind: 'bow', material: 'copper' }, { material: 'yew' }, { kind: 'arrow', material: 'oak' }]) {
    expect(parseClientMessage(JSON.stringify({ ...craft, ...bad }))).toBeNull();
  }
  for (const bad of [{ kind: 'gold' }, { kind: 'toString' }, { kind: 3 }, { x: -1 }, { y: null }]) {
    expect(parseClientMessage(JSON.stringify({ ...craft, ...bad }))).toBeNull();
  }
});

test('only what exists can be set, and only to what is known', () => {
  const lock = { type: 'lock', what: 'mining', lock: 'fall' };
  expect(parseClientMessage(JSON.stringify({ ...lock, extra: 1 }))).toEqual(lock);
  expect(parseClientMessage(JSON.stringify({ ...lock, what: 'strength' }))).toEqual({ ...lock, what: 'strength' });
  for (const bad of [{ what: 'wizardry' }, { what: 'toString' }, { what: '__proto__' }, { what: ['mining'] }, { what: null }, { lock: 'up' }, { lock: 1 }, { lock: ['fall'] }, { lock: null }]) {
    expect(parseClientMessage(JSON.stringify({ ...lock, ...bad })), JSON.stringify(bad)).toBeNull();
  }
});

test('item moves are accepted without extras', () => {
  for (const to of [
    { in: 'ground', x: 3, y: 0 }, { in: 'pack', at: null }, { in: 'pack', at: { x: 0, y: 128 } },
    { in: 'stack', id: 7 }, { in: 'worn' }, { in: 'bag', id: 7, at: null }, { in: 'bag', id: 7, at: { x: 1, y: 2 } },
  ]) {
    const message = { type: 'move', id: 1, amount: 60_000, to };
    expect(parseClientMessage(JSON.stringify({ ...message, to: { ...to, owner: 2 } }))).toEqual(message);
  }
});

test.each([
  { id: 0, amount: 1 }, { id: 1.5, amount: 1 }, { id: 2 ** 40, amount: 1 }, { id: '1', amount: 1 },
  { id: 1, amount: 0 }, { id: 1, amount: -5 }, { id: 1, amount: 0.5 }, { id: 1, amount: 60_001 }, { id: 1 },
  { id: 1, amount: 1, to: null }, { id: 1, amount: 1, to: { in: 'pocket' } },
  { id: 1, amount: 1, to: { in: 'pack' } }, { id: 1, amount: 1, to: { in: 'pack', at: { x: -1, y: 0 } } },
  { id: 1, amount: 1, to: { in: 'pack', at: { x: 225, y: 0 } } },
  { id: 1, amount: 1, to: { in: 'pack', at: { x: 0 } } },
  { id: 1, amount: 1, to: { in: 'ground', x: -1, y: 0 } }, { id: 1, amount: 1, to: { in: 'ground', x: 1 } },
  { id: 1, amount: 1, to: { in: 'stack', id: null } },
  { id: 1, amount: 1, to: { in: 'bag', id: 7 } }, { id: 1, amount: 1, to: { in: 'bag', at: null } },
])('rejects the move %o', (move) => {
  expect(parseClientMessage(JSON.stringify({ type: 'move', to: { in: 'pack', at: null }, ...move }))).toBeNull();
});

test('speech is cleaned the same way as the server checks it', () => {
  expect(cleanSpeech('  one\n two\t\u202ethree ')).toBe('one two three');
  for (const nothing of ['', '  ', '\n', '\u200b', '\u202e', '\u3164']) expect(cleanSpeech(nothing)).toBe('');
  const once = cleanSpeech(' a \u0007 b\ud800 ');
  expect(cleanSpeech(once)).toBe(once);
});

test.each([
  '', 'null', '[]', '1', '{"type":"fly"}',
  '{"type":"login"}', '{"type":"login","name":""}', '{"type":"login","name":" a "}',
  '{"type":"login","name":"<b>hi</b>"}', '{"type":"login","name":"abcdefghijklmnopq"}',
  '{"type":"say"}', '{"type":"say","text":5}', '{"type":"say","text":""}', '{"type":"say","text":"  "}',
  '{"type":"say","text":"two\\nlines"}', `{"type":"say","text":"${'x'.repeat(MAX_SPEECH + 1)}"}`,
  '{"type":"step","direction":8,"run":true,"epoch":0}',
  '{"type":"step","direction":-1,"run":true,"epoch":0}',
  '{"type":"step","direction":1.5,"run":true,"epoch":0}',
  '{"type":"step","direction":"1","run":true,"epoch":0}',
  '{"type":"step","direction":1,"run":1,"epoch":0}',
  '{"type":"step","direction":1,"run":true}',
])('rejects %s', (text) => {
  expect(parseClientMessage(text)).toBeNull();
});

test('what is asked for in the guild window is checked', () => {
  const parse = (command: object) => parseClientMessage(JSON.stringify({ type: 'guild', ...command }));
  for (const command of [
    { do: 'found', name: "Ann's Own-Guild", sign: 'OAK' }, { do: 'invite', name: 'Ann' }, { do: 'answer', id: 1, yes: true }, { do: 'leave' }, { do: 'remove', id: 2 }, { do: 'rank', id: 2, rank: 'officer' },
    { do: 'disband' }, { do: 'fight', on: false }, { do: 'challenge', name: 'OAK' }, { do: 'challenge', name: 'Oakhearts' }, { do: 'war', id: 3, yes: false }, { do: 'peace', id: 3 }, { do: 'giveUp', id: 3 },
  ]) expect(parse(command)).toEqual({ type: 'guild', ...command });
  for (const command of [
    {}, { do: 'fly' }, { do: 'fly', id: 1 }, { do: 'found', name: 'Oa', sign: 'OAK' }, { do: 'found', name: 'x'.repeat(25), sign: 'OAK' }, { do: 'found', name: '<b>Oak</b>', sign: 'OAK' }, { do: 'found', name: 'Oakhearts', sign: 'oak' },
    { do: 'found', name: 'Oakhearts', sign: 'O' }, { do: 'found', name: 'Oakhearts', sign: 'OAKEN' }, { do: 'found', name: 'Oakhearts' }, { do: 'invite', name: 5 }, { do: 'answer', id: 1 }, { do: 'answer', id: -1, yes: true },
    { do: 'rank', id: 2, rank: 'king' }, { do: 'fight', on: 1 }, { do: 'remove' }, { do: 'peace', id: 1.5 }, { do: 'challenge' },
  ]) expect(parse(command)).toBeNull();
  expect(parseClientMessage('{"type":"guildSay","text":"Hello"}')).toEqual({ type: 'guildSay', text: 'Hello' });
  for (const text of ['""', '5', '" a"', `"${'x'.repeat(MAX_SPEECH + 1)}"`]) expect(parseClientMessage(`{"type":"guildSay","text":${text}}`)).toBeNull();
});

test('gifts are whole stacks or single things, and nothing that needs more than a kind', () => {
  const parse = (kind: unknown, amount: unknown) => parseClientMessage(JSON.stringify({ type: 'give', kind, amount }));
  expect(parse('gold', 60_000)).toEqual({ type: 'give', kind: 'gold', amount: 60_000 });
  expect(parse('smalldeed', 1)).toEqual({ type: 'give', kind: 'smalldeed', amount: 1 });
  for (const [kind, amount] of [['gold', 60_001], ['gold', 0], ['gold', 1.5], ['gold', '5'], ['smalldeed', 2], ['corpse', 1], ['map', 1], ['toString', 1], [null, 1]]) {
    expect(parse(kind, amount)).toBeNull();
  }
});
