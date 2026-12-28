import {
  ITEM_SIZE, MAX_STACK, PACK_SIZE, type Destination, type ItemView,
} from './items.ts';
import type { Attribute, Sheet, Skill } from './skills.ts';
import { TEMPLATES, type Choice, type Template } from './templates.ts';
import type { Direction, Point, Position } from './tiles.ts';

export const MAX_MESSAGE_BYTES = 1024;
/** Longest speech, in UTF-16 units as counted by `length` and by HTML's maxlength. */
export const MAX_SPEECH = 200;

export type ClientMessage =
  /** The choice only counts for a character who has none yet. Without it, `choose` may be the answer. */
  | { type: 'login'; name: string; choice?: Choice }
  /** `epoch` is the one from the latest `correct`; the server ignores steps planned before it. */
  | { type: 'step'; direction: Direction; run: boolean; epoch: number }
  /** The text must already be as `cleanSpeech` leaves it. */
  | { type: 'say'; text: string }
  /** Moves some or all of an item once the steps sent before have been taken. */
  | { type: 'move'; id: number; amount: number; to: Destination }
  /** Asks to see into a bag, and to be told what changes in it until it is closed. */
  | { type: 'open'; id: number }
  | { type: 'close'; id: number }
  /** Works on a tile with a tool, again and again, until something ends it. Any step does. */
  | { type: 'use'; id: number; x: number; y: number }
  | { type: 'stop' };

/** Why a move did not happen. */
export type Refusal = 'gone' | 'far' | 'full' | 'busy' | 'inside' | 'deep' | 'worn' | 'unwearable';

/** Why work did not begin or did not go on. */
export type Hindrance = 'tool' | 'target' | 'far' | 'empty' | 'heavy';

export type ServerMessage =
  /** The login needs a choice. `tint` is the present one of a character who exists already. */
  | { type: 'choose'; tint: number | null }
  /** `tint` is a hue in degrees. */
  | ({ type: 'welcome'; id: number; name: string; tint: number; direction: Direction } & Position)
  | ({ type: 'enter'; id: number; name: string; tint: number; direction: Direction; working: boolean } & Position)
  | { type: 'leave'; id: number }
  | ({ type: 'step'; id: number; direction: Direction; run: boolean } & Position)
  /** Someone in view, or the receiver, began to work, facing this way. */
  | { type: 'work'; id: number; direction: Direction }
  /** And stopped, or could not begin. Only the worker is told why, unless it chose to. */
  | { type: 'rest'; id: number; reason?: Hindrance }
  /** Also sent to the speaker, so everyone sees the same. */
  | { type: 'say'; id: number; text: string }
  /** The receiver spoke too often, and nobody heard the last thing said. */
  | { type: 'unheard' }
  /** Items that came into view or changed: on the ground, on the receiver or in an open bag. */
  | { type: 'items'; items: ItemView[] }
  /** Items that no longer exist or are out of the receiver's sight. */
  | { type: 'gone'; ids: number[] }
  /** What is in a bag that the receiver opened. */
  | { type: 'opened'; id: number; items: ItemView[] }
  /** Bags the receiver no longer looks into, by its own choice or because it cannot any more. */
  | { type: 'closed'; ids: number[] }
  /** What the receiver is good at, on arrival. */
  | ({ type: 'sheet'; template: Template } & Sheet)
  /** A skill or attribute of the receiver rose to this value. */
  | { type: 'risen'; what: Skill | Attribute; value: number }
  /** What the receiver carries and could carry, in hundredths of a stone. */
  | { type: 'load'; weight: number; limit: number }
  /** Every `move` is answered by this or, when it worked, by `load`. */
  | { type: 'refused'; reason: Refusal }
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
    const { name } = message;
    if (typeof name !== 'string' || !isValidName(name)) return null;
    if (message.choice === undefined) return { type: 'login', name };
    const choice = parseChoice(message.choice);
    return choice && { type: 'login', name, choice };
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
  if (message.type === 'move') {
    const { id, amount } = message;
    const to = parseDestination(message.to);
    return isWhole(id, 1, MAX_ID) && isWhole(amount, 1, MAX_STACK) && to
      ? { type: 'move', id, amount, to } : null;
  }
  if (message.type === 'open' || message.type === 'close') {
    return isWhole(message.id, 1, MAX_ID) ? { type: message.type, id: message.id } : null;
  }
  if (message.type === 'use') {
    const { id, x, y } = message;
    return isWhole(id, 1, MAX_ID) && isWhole(x, 0, MAX_ID) && isWhole(y, 0, MAX_ID)
      ? { type: 'use', id, x, y } : null;
  }
  if (message.type === 'stop') return { type: 'stop' };
  return null;
}

/** The largest number the database can store as an id or a coordinate. */
const MAX_ID = 2 ** 31 - 1;

function isWhole(value: unknown, low: number, high: number): value is number {
  return Number.isInteger(value) && (value as number) >= low && (value as number) <= high;
}

function parseChoice(value: unknown): Choice | null {
  if (typeof value !== 'object' || value === null) return null;
  const { tint, template } = value as Record<string, unknown>;
  return isWhole(tint, 0, 359) && typeof template === 'string' && Object.hasOwn(TEMPLATES, template)
    ? { tint, template: template as Template } : null;
}

function parseDestination(value: unknown): Destination | null {
  if (typeof value !== 'object' || value === null) return null;
  const to = value as Record<string, unknown>;
  if (to.in === 'stack') return isWhole(to.id, 1, MAX_ID) ? { in: 'stack', id: to.id } : null;
  if (to.in === 'ground') {
    const { x, y } = to;
    return isWhole(x, 0, MAX_ID) && isWhole(y, 0, MAX_ID) ? { in: 'ground', x, y } : null;
  }
  if (to.in === 'worn') return { in: 'worn' };
  const at = parseSpot(to.at);
  if (at === undefined) return null;
  if (to.in === 'bag') return isWhole(to.id, 1, MAX_ID) ? { in: 'bag', id: to.id, at } : null;
  return to.in === 'pack' ? { in: 'pack', at } : null;
}

/** A spot inside a container, null for any spot, or undefined when it is neither. */
function parseSpot(value: unknown): Point | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'object') return undefined;
  const { x, y } = value as Record<string, unknown>;
  return isWhole(x, 0, PACK_SIZE.width - ITEM_SIZE) && isWhole(y, 0, PACK_SIZE.height - ITEM_SIZE)
    ? { x, y } : undefined;
}
