import type { Direction, Position } from './tiles.ts';

export const MAX_MESSAGE_BYTES = 1024;
/** Longest speech, in UTF-16 units as counted by `length` and by HTML's maxlength. */
export const MAX_SPEECH = 200;

export type ClientMessage =
  | { type: 'login'; name: string }
  /** `epoch` is the one from the latest `correct`; the server ignores steps planned before it. */
  | { type: 'step'; direction: Direction; run: boolean; epoch: number }
  /** The text must already be as `cleanSpeech` leaves it. */
  | { type: 'say'; text: string };

export type ServerMessage =
  /** `tint` is a hue in degrees. */
  | ({ type: 'welcome'; id: number; name: string; tint: number; direction: Direction } & Position)
  | ({ type: 'enter'; id: number; name: string; tint: number; direction: Direction } & Position)
  | { type: 'leave'; id: number }
  | ({ type: 'step'; id: number; direction: Direction; run: boolean } & Position)
  /** Also sent to the speaker, so everyone sees the same. */
  | { type: 'say'; id: number; text: string }
  /** The receiver spoke too often, and nobody heard the last thing said. */
  | { type: 'unheard' }
  /** The receiver's own character is here, whatever its client predicted. */
  | ({ type: 'correct'; epoch: number; direction: Direction } & Position);

/** The server sends at least an empty batch this often, so that silence means a dead connection. */
export const HEARTBEAT_MS = 5_000;

/** Reasons the server gives when it closes a connection. */
export const CLOSE = {
  invalid: 1008,
  replaced: 4001,
} as const;

const NAME = /^[A-Za-z][A-Za-z' -]{0,14}[A-Za-z]$/;

export function isValidName(name: string): boolean {
  return NAME.test(name);
}

/** Removes line breaks, invisible controls and needless spaces. Empty when nothing visible is left. */
export function cleanSpeech(text: string): string {
  const clean = text.toWellFormed()
    // The numbered ones reverse the direction of text and could disguise what a line says.
    .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim();
  return /[^\s\p{Cf}\p{M}\u3164\u115f\u1160\uffa0]/u.test(clean) ? clean : '';
}

/** Checks an incoming message completely; null means it is not one we understand. */
export function parseClientMessage(text: string): ClientMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const message = value as Record<string, unknown>;

  if (message.type === 'login') {
    return typeof message.name === 'string' && isValidName(message.name)
      ? { type: 'login', name: message.name }
      : null;
  }
  if (message.type === 'say') {
    const { text } = message;
    return typeof text === 'string' && text.length > 0 && text.length <= MAX_SPEECH
      && text === cleanSpeech(text) ? { type: 'say', text } : null;
  }
  if (message.type === 'step') {
    const { direction, run, epoch } = message;
    return Number.isInteger(direction) && (direction as number) >= 0 && (direction as number) < 8
      && typeof run === 'boolean' && Number.isInteger(epoch)
      ? { type: 'step', direction: direction as Direction, run, epoch: epoch as number }
      : null;
  }
  return null;
}
