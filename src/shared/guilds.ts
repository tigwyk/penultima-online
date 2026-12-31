/** What it costs to found one, in gold. */
export const GUILD_COST = 1_000;
export const MAX_GUILD_NAME = 24;
export const MAX_GUILD_SIGN = 4;
export const MOST_MEMBERS = 50;
export const MOST_OFFICERS = 5;
export const MOST_WARS = 3;
/** How many fallen enemies win a war. */
export const WAR_GOAL = 10;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** After this, whoever leads wins. */
export const WAR_MS = 7 * DAY_MS;
/** How long a guild can think about a challenge. */
export const CHALLENGE_MS = DAY_MS;
/** How long an invitation holds. */
export const INVITATION_MS = 10 * MINUTE_MS;
/** How long someone can still be attacked after it chose to fight no more, or to leave. */
export const STAND_DOWN_MS = 10 * MINUTE_MS;
/** How long the fall of the same person does not count again. */
export const AGAIN_MS = 10 * MINUTE_MS;
/** For how long after a blow of a war outsiders cannot heal those who fight. */
export const AID_MS = 10_000;
/** A leader who has not played for so long is followed by another. */
export const AWAY_MS = 30 * DAY_MS;

export type Rank = 'leader' | 'officer' | 'member';
export const RANKS: Rank[] = ['leader', 'officer', 'member'];

export interface MemberView {
  /** Of the character. */
  id: number;
  name: string;
  title: string | null;
  rank: Rank;
  playing: boolean;
  /** Whether the fighters of an enemy can attack it, and it them. */
  fights: boolean;
  /** Milliseconds until it stops being a fighter, if it asked for that, and whether it then leaves. */
  left?: number;
  leaving?: true;
}

export interface WarView {
  id: number;
  enemy: { name: string; sign: string };
  /** How many enemies fell, and how many of the own. */
  ours: number;
  theirs: number;
  left: number;
  /** Who has offered peace. */
  peace?: 'ours' | 'theirs';
}

export interface ChallengeView {
  id: number;
  enemy: WarView['enemy'];
  /** Whether it is the own guild that waits for an answer. */
  ours: boolean;
  left: number;
}

/** A guild as its members see it. */
export interface GuildView {
  id: number;
  name: string;
  sign: string;
  /** In the order of their ranks, and of joining. */
  members: MemberView[];
  won: number;
  lost: number;
  wars: WarView[];
  challenges: ChallengeView[];
}

export interface InvitationView {
  /** Of the guild. */
  id: number;
  name: string;
  sign: string;
  by: string;
  members: number;
  /** The names of the guilds it is at war with. */
  wars: string[];
}

/** What a player asks for in the guild window. Members are named by the ids of their characters. */
export type GuildCommand =
  | { do: 'found'; name: string; sign: string }
  /** By the name of a character anywhere in the world. */
  | { do: 'invite'; name: string }
  /** To the invitation of a guild. */
  | { do: 'answer'; id: number; yes: boolean }
  | { do: 'leave' }
  | { do: 'remove'; id: number }
  /** A new leader takes the place of the old one, who gets the rank it had. */
  | { do: 'rank'; id: number; rank: Rank }
  | { do: 'disband' }
  | { do: 'fight'; on: boolean }
  /** By the name or sign of the other guild. */
  | { do: 'challenge'; name: string }
  /** Accepts, declines or takes back a challenge. */
  | { do: 'war'; id: number; yes: boolean }
  /** Offers peace, or agrees to it. */
  | { do: 'peace'; id: number }
  | { do: 'giveUp'; id: number };

/** What happened in a guild, told to those it concerns. `name` is a character, or in a war the enemy. */
export type GuildNews =
  | 'founded' | 'invited' | 'declined' | 'joined' | 'left' | 'removed' | 'removing' | 'leader' | 'officer' | 'member' | 'disbanded' | 'renamed'
  | 'fighting' | 'standingDown' | 'resting'
  | 'challenging' | 'challenged' | 'refused' | 'war' | 'peaceOffered' | 'peaceAsked' | 'peace' | 'draw' | 'scored' | 'lost';

/** How a war was won. */
export type Victory = 'count' | 'givenUp' | 'time' | 'ended';

const NAME = /^[A-Za-z][A-Za-z' -]{1,22}[A-Za-z]$/;

export function isGuildName(value: unknown): value is string {
  return typeof value === 'string' && NAME.test(value);
}

/** Always in capitals. */
export function isGuildSign(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z]{2,4}$/.test(value);
}

/** Whether one rank may remove another. */
export function mayRemove(one: Rank, other: Rank): boolean {
  return one === 'leader' ? other !== 'leader' : one === 'officer' && other === 'member';
}
