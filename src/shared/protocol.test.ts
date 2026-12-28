import { expect, test } from 'vitest';
import { MAX_SPEECH, cleanSpeech, parseClientMessage } from './protocol.ts';

test('valid messages are accepted', () => {
  expect(parseClientMessage('{"type":"login","name":"Lord Brit"}'))
    .toEqual({ type: 'login', name: 'Lord Brit' });
  expect(parseClientMessage('{"type":"step","direction":7,"run":true,"epoch":0,"extra":1}'))
    .toEqual({ type: 'step', direction: 7, run: true, epoch: 0 });
  for (const text of ['<b>hi</b> & "bye"', 'Grüße 👩‍🌾', 'x'.repeat(MAX_SPEECH)]) {
    expect(parseClientMessage(JSON.stringify({ type: 'say', text }))).toEqual({ type: 'say', text });
  }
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
