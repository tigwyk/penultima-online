/** What bots do with what only accounts can do: private messages, mutes and reports, and an admin who kicks them. */
import { testCookie } from '../server/test-sessions.ts';
import type { ClientMessage, ServerMessage } from '../shared/protocol.ts';
import { botName } from './names.ts';

export const ADMIN = 'Warden';
/** A private message that was on its way when its writer was muted still arrives. */
const MUTE_GRACE_MS = 1_000;

/** How often each thing was really done, by all bots together. */
export const newTalk = () => ({ told: 0, read: 0, muted: 0, unmuted: 0, reported: 0, kicked: 0, founded: 0, joined: 0, guildRead: 0, wars: 0, fell: 0 });
export type Talk = ReturnType<typeof newTalk> & { /** Private messages from someone muted. */ leaked?: number };

export class Talker {
  private readonly name: string;
  private readonly bots: number;
  private readonly talk: Talk;
  /** Whom it muted, and when. */
  private muted = new Map<string, number>();

  constructor(name: string, { bots, talk }: { bots: number; talk: Talk }) {
    this.name = name;
    this.bots = bots;
    this.talk = talk;
  }

  /** What it does instead of speaking aloud, now and then. */
  next(): ClientMessage | null {
    const name = botName(Math.floor(Math.random() * this.bots));
    const roll = Math.random();
    if (name === this.name || roll > 0.2) return null;
    if (roll < 0.01) return { type: 'report', name, reason: 'Was rude to my <b>horse</b>' };
    if (roll < 0.05) return { type: 'mute', name };
    const [known] = this.muted.keys();
    if (roll < 0.07 && known) return { type: 'unmute', name: known };
    return { type: 'tell', to: name, text: 'Meet me at the bank, and bring the ore' };
  }

  receive(message: ServerMessage): void {
    const { talk } = this;
    if (message.type === 'told') talk.told++;
    else if (message.type === 'tell') {
      talk.read++;
      if (performance.now() - (this.muted.get(message.name) ?? Infinity) > MUTE_GRACE_MS) talk.leaked = (talk.leaked ?? 0) + 1;
    } else if (message.type === 'mutes') {
      if (message.names.length > this.muted.size) talk.muted++;
      if (message.names.length < this.muted.size) talk.unmuted++;
      this.muted = new Map(message.names.map((name) => [name, this.muted.get(name) ?? performance.now()]));
    } else if (message.type === 'outcome' && message.of === 'reported') talk.reported++;
  }
}

/** Lets the admin kick someone. */
export async function kickSomeone(port: number, bots: number): Promise<void> {
  const response = await fetch(`http://127.0.0.1:${port}/api/admin/kick`, {
    method: 'POST', headers: { origin: 'http://loadtest', cookie: testCookie(ADMIN) },
    body: JSON.stringify({ character: botName(Math.floor(Math.random() * bots)), reason: 'Mind your manners' }),
  });
  if (!response.ok) throw new Error(`The admin could not kick anyone: ${response.status} ${await response.text()}`);
}
