/** What bots do with guilds: they found, join and leave them, talk in them, and lead them into wars. Life does the fighting. */
import type { GuildView, InvitationView } from '../shared/guilds.ts';
import type { ClientMessage, ServerMessage } from '../shared/protocol.ts';
import { botName } from './names.ts';
import type { Talk } from './talk.ts';

/** On average, or for the loyal, whose world never lasts long. */
const ACT_EVERY_MS = 8_000;
const HASTY_MS = 2_000;
/** The signs of all guilds that any bot knows, for those who look for an enemy. */
const signs = new Set<string>();

export interface GuildWork {
  /** Has the gold to found one. */
  founder?: boolean;
  fighter?: boolean;
  /** Never leaves a guild and ends none, so that what is saved can be reckoned up. */
  loyal?: boolean;
  /** Asks for nothing, so that the war it was born into goes on. */
  silent?: boolean;
}

const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

export class Guildsman {
  private readonly bots: number;
  private readonly talk: Talk;
  private readonly work: GuildWork;
  private id = 0;
  private guild: GuildView | null = null;
  private invitations: InvitationView[] = [];
  private readonly every: number;
  private untilNext: number;

  constructor(work: GuildWork, { bots, talk }: { bots: number; talk: Talk }) {
    this.work = work;
    this.bots = bots;
    this.talk = talk;
    this.every = work.loyal ? HASTY_MS : ACT_EVERY_MS;
    this.untilNext = Math.random() * this.every;
  }

  /** What it asks for now, if anything. */
  update(delta: number): ClientMessage | null {
    this.untilNext -= delta;
    if (this.work.silent || this.untilNext > 0) return null;
    this.untilNext = Math.random() * 2 * this.every;
    return this.next();
  }

  private next(): ClientMessage | null {
    const type = 'guild';
    const { guild, work } = this;
    const roll = Math.random();
    if (!guild) {
      const invitation = pick(this.invitations);
      if (invitation) return { type, do: 'answer', id: invitation.id, yes: roll < 0.8 };
      const sign = Array.from({ length: 4 }, () => String.fromCharCode(65 + Math.random() * 26)).join('');
      return work.founder ? { type, do: 'found', name: `The ${sign} Guild`, sign } : null;
    }
    const own = guild.members.find(({ id }) => id === this.id);
    if (!own) return null;
    if (work.fighter && (!own.fights || own.left !== undefined)) return { type, do: 'fight', on: true };
    if (roll < 0.3) return { type: 'guildSay', text: 'To the altar, all of you, and bring bandages' };
    if (roll < 0.31 && !work.loyal) return { type, do: 'leave' };
    if (roll < 0.33) return { type, do: 'fight', on: false };
    if (own.rank === 'member') return null;
    if (roll < 0.6) return { type, do: 'invite', name: botName(Math.floor(Math.random() * this.bots)) };
    const other = pick(guild.members.filter(({ id }) => id !== this.id));
    if (roll < 0.63 && other && !work.loyal) return { type, do: 'remove', id: other.id };
    if (own.rank === 'officer') return null;
    if (roll < 0.7 && other) return { type, do: 'rank', id: other.id, rank: roll < 0.68 ? 'officer' : roll < 0.69 ? 'member' : 'leader' };
    if (roll < 0.71 && !work.loyal) return { type, do: 'disband' };
    const war = pick(guild.wars);
    if (roll < 0.74 && war) return { type, do: roll < 0.73 ? 'peace' : 'giveUp', id: war.id };
    const challenge = guild.challenges.find(({ ours }) => !ours);
    if (challenge) return { type, do: 'war', id: challenge.id, yes: roll < 0.95 };
    const enemy = pick([...signs]);
    return enemy ? { type, do: 'challenge', name: enemy } : null;
  }

  receive(message: ServerMessage): void {
    const { talk } = this;
    switch (message.type) {
      case 'welcome':
        this.id = message.id;
        this.guild = null;
        this.invitations = [];
        break;
      case 'guild':
        ({ guild: this.guild, invitations: this.invitations } = message);
        if (this.guild) signs.add(this.guild.sign);
        break;
      case 'guildNews': {
        const own = message.id === this.id;
        if (message.news === 'founded') talk.founded++;
        if (message.news === 'joined' && own) talk.joined++;
        if (message.news === 'war') talk.wars++;
        if (message.news === 'lost') talk.fell++;
        break;
      }
      case 'guildSay':
        talk.guildRead++;
        break;
    }
  }
}
