import {
  AGAIN_MS, AWAY_MS, CHALLENGE_MS, MOST_MEMBERS, MOST_OFFICERS, MOST_WARS, RANKS, STAND_DOWN_MS, WAR_GOAL, WAR_MS, mayRemove,
  type ChallengeView, type GuildNews, type GuildView, type MemberView, type Rank, type Victory, type WarView,
} from '../shared/guilds.ts';
import { isReservedName, type Refusal } from '../shared/protocol.ts';

/** How often it is looked for what is over. */
const LOOK_MS = 1_000;

export interface Member {
  /** Of the character. */
  id: number;
  rank: Rank;
  /** World time when it joined, and when it was last seen playing. */
  since: number;
  seen: number;
  /** Whether it is a fighter. */
  fights?: boolean;
  /** World time when it stops being one, and whether it then leaves. */
  until?: number;
  leaving?: true;
}

/** A guild as it is saved. */
export interface GuildRecord {
  id: number;
  name: string;
  sign: string;
  won: number;
  lost: number;
  /** In the order in which they joined. */
  members: Member[];
}

/** A war as it is saved, or a challenge to one. */
export interface WarRecord {
  id: number;
  /** The guild that challenged, and the other. */
  by: number;
  against: number;
  /** World time of the challenge, and since when there is war, if that was accepted. */
  asked: number;
  since: number | null;
  /** How many of the others have fallen, for each side. */
  by_count: number;
  against_count: number;
  /** World time when each of the fallen last counted, by the id of the character. */
  fallen: Record<string, number>;
  /** The guild that has offered peace. */
  peace: number | null;
}

/** What guilds need from the world around them. */
export interface GuildWorld {
  readonly time: number;
  nameOf(character: number): string;
  tell(characters: Iterable<number>, news: GuildNews, about?: { name?: string; id?: number }): void;
  /** Tells everyone in the world. */
  announce(winner: GuildRecord, loser: GuildRecord, how: Victory): void;
}

/** Who belongs together, and who is at war with whom. Each command returns null when it was done, or why not. */
export class Guilds {
  readonly guilds = new Map<number, GuildRecord>();
  readonly wars = new Map<number, WarRecord>();
  private readonly world: GuildWorld;
  /** By the id of the character. */
  private readonly guildOf = new Map<number, GuildRecord>();
  /** Differ from what was last saved. Those that are not in the maps any more are gone. */
  private changedGuilds = new Set<number>();
  private changedWars = new Set<number>();
  /** The characters whose player must be told how things are now. */
  private stale = new Set<number>();
  private lastGuild: number;
  private lastWar: number;
  private lookAt = -Infinity;

  /** An older server may have deleted characters that are still members here. */
  constructor(world: GuildWorld, guilds: GuildRecord[], wars: WarRecord[], exists: (character: number) => boolean) {
    this.world = world;
    this.lastGuild = Math.max(0, ...guilds.map(({ id }) => id));
    this.lastWar = Math.max(0, ...wars.map(({ id }) => id));
    for (const record of guilds) {
      const guild = { ...record, members: record.members.map((member) => ({ ...member })) };
      this.guilds.set(guild.id, guild);
      for (const { id } of guild.members) this.guildOf.set(id, guild);
    }
    for (const record of wars) this.wars.set(record.id, { ...record, fallen: { ...record.fallen } });
    for (const { members } of [...this.guilds.values()]) for (const { id } of [...members]) if (!exists(id)) this.forget(id);
  }

  of(character: number): GuildRecord | undefined {
    return this.guildOf.get(character);
  }

  memberOf(character: number): Member | undefined {
    return this.of(character)?.members.find(({ id }) => id === character);
  }

  /** By its name or its sign. */
  find(name: string): GuildRecord | undefined {
    const sought = name.toLowerCase();
    return [...this.guilds.values()].find((guild) => guild.name.toLowerCase() === sought || guild.sign.toLowerCase() === sought);
  }

  isFighter(character: number): boolean {
    return this.memberOf(character)?.fights === true;
  }

  /** Whether two characters are fighters of guilds that are at war with each other. */
  areEnemies(one: number, other: number): boolean {
    const [mine, theirs] = [this.of(one), this.of(other)];
    return mine !== undefined && theirs !== undefined && mine !== theirs && this.warBetween(mine, theirs)?.since != null
      && this.isFighter(one) && this.isFighter(other);
  }

  /** The guilds whose fighters are the enemies of a character now. */
  enemiesOf(character: number): number[] {
    const guild = this.of(character);
    return guild && this.isFighter(character) ? this.warsOf(guild).map((war) => (war.by === guild.id ? war.against : war.by)) : [];
  }

  whyNotFound(character: number, name: string, sign: string): Refusal | null {
    return this.of(character) ? 'guilded' : this.whyNotName(name, sign);
  }

  whyNotName(name: string, sign: string, own?: GuildRecord): Refusal | null {
    if (isReservedName(name) || isReservedName(sign)) return 'reservedName';
    const taken = (what: string) => [undefined, own].includes(this.find(what)) === false;
    return taken(name) ? 'nameTaken' : taken(sign) ? 'signTaken' : null;
  }

  found(character: number, name: string, sign: string): void {
    const guild: GuildRecord = { id: ++this.lastGuild, name, sign, won: 0, lost: 0, members: [] };
    this.guilds.set(guild.id, guild);
    this.add(guild, character, 'leader');
    this.world.tell([character], 'founded', { name });
  }

  rename(guild: GuildRecord, name: string, sign: string): void {
    Object.assign(guild, { name, sign });
    this.touch(guild);
    for (const war of this.involving(guild)) this.touch(this.other(war, guild));
    this.tell(guild, 'renamed', { name });
  }

  /** Whether a character may ask others in now. */
  whyNotInvite(character: number, whom: number): Refusal | null {
    const [guild, member] = [this.of(character), this.memberOf(character)];
    return !guild || !member ? 'guildless' : member.rank === 'member' ? 'rank' : this.of(whom) ? 'belongs' : guild.members.length >= MOST_MEMBERS ? 'guildFull' : null;
  }

  join(character: number, id: number): Refusal | null {
    const guild = this.guilds.get(id);
    if (!guild) return 'uninvited';
    if (this.of(character)) return 'guilded';
    if (guild.members.length >= MOST_MEMBERS) return 'guildFull';
    this.add(guild, character, 'member');
    this.tell(guild, 'joined', { name: this.world.nameOf(character), id: character });
    return null;
  }

  leave(character: number): Refusal | null {
    const member = this.memberOf(character);
    if (!member) return 'guildless';
    if (member.leaving) return 'leaving';
    this.sendOff(member, 'left');
    return null;
  }

  remove(character: number, whom: number): Refusal | null {
    const [guild, member] = [this.of(character), this.memberOf(character)];
    if (!guild || !member) return 'guildless';
    const other = guild.members.find(({ id }) => id === whom);
    if (!other) return 'gone';
    if (!mayRemove(member.rank, other.rank)) return 'rank';
    if (other.leaving) return 'leaving';
    this.sendOff(other, 'removed');
    return null;
  }

  setRank(character: number, whom: number, rank: Rank): Refusal | null {
    const [guild, member] = [this.of(character), this.memberOf(character)];
    if (!guild || !member) return 'guildless';
    if (member.rank !== 'leader') return 'rank';
    const other = guild.members.find(({ id }) => id === whom);
    if (!other || other === member) return 'gone';
    if (other.leaving && rank === 'leader') return 'leaving';
    if (other.rank === rank) return null;
    if (rank === 'officer' && guild.members.filter((one) => one.rank === 'officer').length >= MOST_OFFICERS) return 'officersFull';
    if (rank === 'leader') this.handOver(guild, other);
    else {
      other.rank = rank;
      this.touch(guild);
      this.tell(guild, rank, { name: this.world.nameOf(whom), id: whom });
    }
    return null;
  }

  disband(character: number): Refusal | null {
    const [guild, member] = [this.of(character), this.memberOf(character)];
    if (!guild || !member) return 'guildless';
    if (member.rank !== 'leader') return 'rank';
    this.tell(guild, 'disbanded', { name: guild.name });
    this.end(guild);
    return null;
  }

  /** Turning it on works at once. */
  setFighting(character: number, on: boolean): Refusal | null {
    const [guild, member] = [this.of(character), this.memberOf(character)];
    if (!guild || !member) return 'guildless';
    if (member.leaving) return 'leaving';
    if (on ? member.fights && member.until === undefined : !member.fights || member.until !== undefined) return null;
    if (on) {
      member.fights = true;
      delete member.until;
    } else member.until = this.world.time + STAND_DOWN_MS;
    this.touch(guild);
    this.world.tell([character], on ? 'fighting' : 'standingDown');
    return null;
  }

  challenge(character: number, name: string): Refusal | null {
    const guild = this.ledBy(character);
    if (typeof guild === 'string') return guild;
    const enemy = this.find(name);
    if (!enemy) return 'unknownGuild';
    if (enemy === guild) return 'ownGuild';
    if (this.warBetween(guild, enemy)) return 'atWar';
    // Challenges by others do not count, or strangers could keep a guild from any war.
    if (this.involving(guild).filter(({ since, by }) => since !== null || by === guild.id).length >= MOST_WARS) return 'warsFull';
    const war: WarRecord = { id: ++this.lastWar, by: guild.id, against: enemy.id, asked: this.world.time, since: null, by_count: 0, against_count: 0, fallen: {}, peace: null };
    this.wars.set(war.id, war);
    this.touchWar(war);
    this.tell(guild, 'challenging', { name: enemy.name });
    this.tell(enemy, 'challenged', { name: guild.name });
    return null;
  }

  /** Accepts, declines or takes back a challenge. */
  answerWar(character: number, id: number, yes: boolean): Refusal | null {
    const guild = this.ledBy(character);
    if (typeof guild === 'string') return guild;
    const war = this.wars.get(id);
    if (!war || war.since !== null || (war.by !== guild.id && war.against !== guild.id)) return 'gone';
    const enemy = this.other(war, guild);
    if (!yes) {
      this.drop(war);
      for (const [side, other] of [[guild, enemy], [enemy, guild]] as const) this.tell(side, 'refused', { name: other.name });
      return null;
    }
    if (war.by === guild.id) return 'gone';
    if (this.warsOf(guild).length >= MOST_WARS) return 'warsFull';
    if (this.warsOf(enemy).length >= MOST_WARS) return 'theirWarsFull';
    war.since = this.world.time;
    this.touchWar(war);
    for (const [side, other] of [[guild, enemy], [enemy, guild]] as const) this.tell(side, 'war', { name: other.name });
    return null;
  }

  makePeace(character: number, id: number): Refusal | null {
    const guild = this.ledBy(character);
    if (typeof guild === 'string') return guild;
    const war = this.warsOf(guild).find((one) => one.id === id);
    if (!war) return 'gone';
    const enemy = this.other(war, guild);
    if (war.peace === guild.id) return null;
    if (war.peace === null) {
      war.peace = guild.id;
      this.touchWar(war);
      this.tell(guild, 'peaceOffered', { name: enemy.name });
      this.tell(enemy, 'peaceAsked', { name: guild.name });
    } else this.stop(war, 'peace');
    return null;
  }

  giveUp(character: number, id: number): Refusal | null {
    const guild = this.ledBy(character);
    if (typeof guild === 'string') return guild;
    const war = this.warsOf(guild).find((one) => one.id === id);
    if (!war) return 'gone';
    this.win(war, this.other(war, guild), 'givenUp');
    return null;
  }

  /** Counts a fighter who died, for each enemy guild one of whose fighters had just wounded it. */
  fell(character: number, wounders: Iterable<number>): void {
    const guild = this.of(character);
    if (!guild) return;
    const sides = new Set([...wounders].filter((id) => this.areEnemies(character, id)).map((id) => this.of(id)!));
    for (const enemy of sides) {
      const war = this.warBetween(guild, enemy)!;
      const last = war.fallen[character];
      if (last !== undefined && this.world.time < last + AGAIN_MS) continue;
      war.fallen[character] = this.world.time;
      const count = war.by === enemy.id ? ++war.by_count : ++war.against_count;
      this.touchWar(war);
      const name = this.world.nameOf(character);
      this.tell(enemy, 'scored', { name });
      this.tell(guild, 'lost', { name });
      if (count >= WAR_GOAL) this.win(war, enemy, 'count');
    }
  }

  /** A character is no more. */
  forget(character: number): void {
    const member = this.memberOf(character);
    if (member) this.take(member);
  }

  /** Someone came into the world or left it. */
  see(character: number): void {
    const [guild, member] = [this.of(character), this.memberOf(character)];
    if (!guild || !member) return;
    member.seen = this.world.time;
    this.touch(guild);
  }

  /** What others in the guild are shown of a character has changed. */
  refresh(character: number): void {
    for (const { id } of this.of(character)?.members ?? []) this.stale.add(id);
  }

  /** Ends whatever is over. */
  tick(isPlaying: (character: number) => boolean): void {
    const { time } = this.world;
    if (time < this.lookAt) return;
    this.lookAt = time + LOOK_MS;
    for (const guild of [...this.guilds.values()]) {
      for (const member of [...guild.members]) {
        if (member.until === undefined || time < member.until) continue;
        if (member.leaving) this.take(member);
        else {
          delete member.until;
          member.fights = false;
          this.touch(guild);
          this.world.tell([member.id], 'resting');
        }
      }
      const isAway = (member: Member) => !isPlaying(member.id) && time >= member.seen + AWAY_MS;
      const leader = guild.members.find(({ rank }) => rank === 'leader');
      if (!leader || !isAway(leader)) continue;
      const heir = heirOf(guild.members.filter((member) => !isAway(member)));
      if (heir) this.handOver(guild, heir);
    }
    for (const war of [...this.wars.values()]) {
      if (war.since === null) {
        if (time >= war.asked + CHALLENGE_MS) this.drop(war);
      } else if (time >= war.since + WAR_MS) {
        if (war.by_count === war.against_count) this.stop(war, 'draw');
        else this.win(war, this.guilds.get(war.by_count > war.against_count ? war.by : war.against)!, 'time');
      }
    }
  }

  /** Whose player must be told how things are now, since the last call. */
  takeStale(): Set<number> {
    const { stale } = this;
    if (stale.size > 0) this.stale = new Set();
    return stale;
  }

  view(guild: GuildRecord, look: (character: number) => Pick<MemberView, 'name' | 'title' | 'playing'>): GuildView {
    const { id, name, sign, won, lost, members } = guild;
    const { time } = this.world;
    const all = this.involving(guild);
    const enemyOf = (war: WarRecord) => {
      const enemy = this.other(war, guild);
      return { name: enemy.name, sign: enemy.sign };
    };
    return {
      id, name, sign, won, lost,
      members: [...members].sort((one, other) => RANKS.indexOf(one.rank) - RANKS.indexOf(other.rank)).map((member) => ({
        id: member.id, ...look(member.id), rank: member.rank, fights: member.fights === true,
        ...(member.until !== undefined && { left: Math.max(0, member.until - time) }), ...(member.leaving && { leaving: true as const }),
      })),
      wars: all.flatMap((war): WarView[] => (war.since === null ? [] : [{
        id: war.id, enemy: enemyOf(war), ...(war.by === id ? { ours: war.by_count, theirs: war.against_count } : { ours: war.against_count, theirs: war.by_count }),
        left: Math.max(0, war.since + WAR_MS - time), ...(war.peace !== null && { peace: war.peace === id ? 'ours' as const : 'theirs' as const }),
      }])),
      challenges: all.flatMap((war): ChallengeView[] => (war.since === null ? [{ id: war.id, enemy: enemyOf(war), ours: war.by === id, left: Math.max(0, war.asked + CHALLENGE_MS - time) }] : [])),
    };
  }

  /** The names of those a guild is at war with. */
  enemyNames(guild: GuildRecord): string[] {
    return this.warsOf(guild).map((war) => this.other(war, guild).name);
  }

  /** What changed since the last call, as it is now. */
  takeChanges(): { guilds: GuildRecord[]; removedGuilds: number[]; wars: WarRecord[]; removedWars: number[] } {
    const [guilds, wars] = [[...this.changedGuilds], [...this.changedWars]];
    this.changedGuilds = new Set();
    this.changedWars = new Set();
    return {
      guilds: guilds.flatMap((id) => { const guild = this.guilds.get(id); return guild ? [structuredClone(guild)] : []; }),
      removedGuilds: guilds.filter((id) => !this.guilds.has(id)),
      wars: wars.flatMap((id) => { const war = this.wars.get(id); return war ? [structuredClone(war)] : []; }),
      removedWars: wars.filter((id) => !this.wars.has(id)),
    };
  }

  /** The guild of a leader, or why the character cannot decide about war. */
  private ledBy(character: number): GuildRecord | 'guildless' | 'rank' {
    const guild = this.of(character);
    return !guild ? 'guildless' : this.memberOf(character)!.rank === 'leader' ? guild : 'rank';
  }

  private involving(guild: GuildRecord): WarRecord[] {
    return [...this.wars.values()].filter(({ by, against }) => by === guild.id || against === guild.id);
  }

  /** Without challenges. */
  private warsOf(guild: GuildRecord): WarRecord[] {
    return this.involving(guild).filter(({ since }) => since !== null);
  }

  /** Or a challenge. */
  private warBetween(one: GuildRecord, other: GuildRecord): WarRecord | undefined {
    for (const war of this.wars.values()) if ((war.by === one.id && war.against === other.id) || (war.by === other.id && war.against === one.id)) return war;
    return undefined;
  }

  private other(war: WarRecord, guild: GuildRecord): GuildRecord {
    return this.guilds.get(war.by === guild.id ? war.against : war.by)!;
  }

  private tell(guild: GuildRecord, news: GuildNews, about?: { name?: string; id?: number }): void {
    this.world.tell(guild.members.map(({ id }) => id), news, about);
  }

  private touch(guild: GuildRecord): void {
    this.changedGuilds.add(guild.id);
    for (const { id } of guild.members) this.stale.add(id);
  }

  private touchWar(war: WarRecord): void {
    this.changedWars.add(war.id);
    for (const id of [war.by, war.against]) for (const member of this.guilds.get(id)?.members ?? []) this.stale.add(member.id);
  }

  private add(guild: GuildRecord, character: number, rank: Rank): void {
    const { time } = this.world;
    guild.members.push({ id: character, rank, since: time, seen: time });
    this.guildOf.set(character, guild);
    this.touch(guild);
  }

  /** Someone leaves or must: at once, or a fighter a while later, so that nobody steps out of a fight. */
  private sendOff(member: Member, why: 'left' | 'removed'): void {
    const guild = this.of(member.id)!;
    if (!member.fights) {
      if (why === 'removed') this.world.tell([member.id], 'removed', { id: member.id, name: this.world.nameOf(member.id) });
      this.take(member);
      return;
    }
    member.until = Math.min(member.until ?? Infinity, this.world.time + STAND_DOWN_MS);
    member.leaving = true;
    this.touch(guild);
    this.world.tell([member.id], why === 'left' ? 'standingDown' : 'removing');
  }

  /** Takes someone out of its guild, which goes on with a leader or ends. */
  private take(member: Member): void {
    const guild = this.of(member.id)!;
    this.touch(guild);
    this.tell(guild, 'left', { name: this.world.nameOf(member.id), id: member.id });
    guild.members = guild.members.filter((one) => one !== member);
    this.guildOf.delete(member.id);
    if (guild.members.length === 0) this.end(guild);
    else if (member.rank === 'leader') this.handOver(guild, heirOf(guild.members)!);
  }

  /** The old leader, if there still is one, gets the rank of the new. */
  private handOver(guild: GuildRecord, heir: Member): void {
    const leader = guild.members.find(({ rank }) => rank === 'leader');
    if (leader) leader.rank = heir.rank;
    heir.rank = 'leader';
    this.touch(guild);
    this.tell(guild, 'leader', { name: this.world.nameOf(heir.id), id: heir.id });
  }

  /** A guild is no more, and loses its wars. */
  private end(guild: GuildRecord): void {
    this.touch(guild);
    for (const war of this.involving(guild)) {
      if (war.since === null) this.drop(war);
      else this.win(war, this.other(war, guild), 'ended');
    }
    this.guilds.delete(guild.id);
    for (const { id } of guild.members) this.guildOf.delete(id);
  }

  private win(war: WarRecord, winner: GuildRecord, how: Victory): void {
    const loser = this.other(war, winner);
    winner.won++;
    loser.lost++;
    this.drop(war);
    this.touch(winner);
    this.touch(loser);
    this.world.announce(winner, loser, how);
  }

  /** Ends a war that nobody wins. */
  private stop(war: WarRecord, how: 'peace' | 'draw'): void {
    const [one, other] = [this.guilds.get(war.by)!, this.guilds.get(war.against)!];
    this.drop(war);
    this.tell(one, how, { name: other.name });
    this.tell(other, how, { name: one.name });
  }

  private drop(war: WarRecord): void {
    this.touchWar(war);
    this.wars.delete(war.id);
  }
}

/** Who follows a leader: the officer who joined first, or else such a member, but nobody who is about to leave if there is another. */
function heirOf(members: Member[]): Member | undefined {
  const staying = members.filter(({ leaving }) => !leaving);
  const heirs = staying.length > 0 ? staying : members;
  return heirs.find(({ rank }) => rank === 'officer') ?? heirs.find(({ rank }) => rank === 'member');
}
