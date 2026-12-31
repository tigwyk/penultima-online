import { expect, test } from 'vitest';
import {
  AGAIN_MS, AID_MS, AWAY_MS, CHALLENGE_MS, GUILD_COST, INVITATION_MS, MOST_MEMBERS, MOST_OFFICERS, MOST_WARS, STAND_DOWN_MS, WAR_GOAL, WAR_MS, type GuildCommand, type Rank,
} from '../shared/guilds.ts';
import type { ItemKind } from '../shared/items.ts';
import type { Refusal } from '../shared/protocol.ts';
import { maxHealth, maxMana } from '../shared/skills.ts';
import { HERBS } from '../shared/spells.ts';
import type { GuildRecord, Member, WarRecord } from './guilds.ts';
import type { ItemRecord } from './items.ts';
import type { CharacterRecord, HouseRecord, Outgoing } from './simulation.ts';
import { ANN, BOB, fightWorld, item, told } from './test-fights.ts';

const CAT = 3, DAN = 4, EVE = 5;
const PEOPLE = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'];
const OAK = 1, ELM = 2;
const TOWN = { x: 100, y: 100, width: 20, height: 20 };
/** Everything from the row 200 on is lawless. All stand at (128, 128), outside the town. */
const LAND = { town: TOWN, border: { x: 0, y: 200, width: 256, height: 1 }, spawnAreas: [] };

/** The same with everyone in the Lawless Lands. */
const SOUTH = { ...LAND, spawn: { x: 5, y: 5 }, border: { x: 0, y: 128, width: 256, height: 1 } };

const member = (id: number, rank: Rank = 'member', change: Partial<Member> = {}): Member => ({ id, rank, since: 0, seen: 0, ...change });
const guild = (id: number, name: string, sign: string, members: Member[]): GuildRecord => ({ id, name, sign, won: 0, lost: 0, members });
const war = (change: Partial<WarRecord> = {}): WarRecord => ({ id: 1, by: OAK, against: ELM, asked: 0, since: 0, by_count: 0, against_count: 0, fallen: {}, peace: null, ...change });
/** Ann leads Oak, where Cat is; Bob leads Elm, where Dan is; Eve is in none. */
const GUILDS = (fights = true) => [
  guild(OAK, 'Oakhearts', 'OAK', [member(ANN, 'leader', { fights }), member(CAT, 'member')]),
  guild(ELM, 'Elm Watch', 'ELM', [member(BOB, 'leader', { fights }), member(DAN, 'member')]),
];

function world({ weapon = 'dagger', items = [], change, people = PEOPLE, random = () => 0, map = LAND, ...rest }: Parameters<typeof fightWorld>[0] & { weapon?: ItemKind } = {}) {
  const kit = people.flatMap((_, i): ItemRecord[] => {
    const [owner, first] = [i + 1, (i + 1) * 100];
    return [
      item(first, weapon, { owner, slot: 'right', durability: 150, maximum: 150, doses: 0 }), item(first + 1, 'spellbook', { owner }), item(first + 2, 'arrow', { owner, amount: 60 }),
      item(first + 3, 'bandage', { owner, amount: 60 }), item(first + 4, 'gold', { owner, amount: 1_500 }), ...HERBS.map((kind, j) => item(first + 5 + j, kind, { owner, amount: 60 })),
    ];
  });
  return fightWorld({
    people, random, map, ...rest, items: [...kit, ...items],
    change: (records) => {
      for (const one of records) {
        one.attributes = { strength: 100, dexterity: 60, intelligence: 60 };
        one.health = maxHealth(one.attributes);
        one.mana = maxMana(one.attributes);
        Object.assign(one.skills, { swordsmanship: 700, fencing: 700, macefighting: 700, archery: 700, magery: 700, healing: 900 });
      }
      change?.(records);
    },
  });
}
type World = ReturnType<typeof world>;
/** Oak and Elm at war, whose leaders are fighters. */
const atWar = (options: Parameters<typeof world>[0] = {}) => world({ guilds: GUILDS(), wars: [war()], ...options });
const person = (w: World, id: number) => w.sim['present'].get(id)!;
const ask = (w: World, id: number, command: GuildCommand, ms?: number) => { w.sim.guild(id, command); return w.run(ms); };
const refusals = (messages: Outgoing[], id: number) => told(messages, id, 'refused').map(({ reason }) => reason);
const viewOf = (messages: Outgoing[], id: number) => told(messages, id, 'guild').at(-1)?.guild;
const news = (messages: Outgoing[], id: number) => told(messages, id, 'guildNews').map((one) => one.news);
const ranks = (w: World, id: number) => w.guilds.get(id)?.members.map((one) => [one.id, one.rank]);
const put = (w: World, id: number, x: number, y: number) => { w.sim['jump'](person(w, id), { x, y }); w.run(); };
const attack = (w: World, who = ANN, whom = BOB, ms = 3_000) => { w.do(who, { type: 'attack', id: whom }); return w.run(ms); };
const slay = (w: World, who = ANN, whom = BOB) => { person(w, whom).health = 1; return attack(w, who, whom); };
const revive = (w: World, id: number) => { w.sim['resurrect'](person(w, id), 1); w.run(); };
const pass = (w: World, ms: number) => { w.sim['timeOffset'] += ms; return w.run(1_100); };
/** The same world after a restart. */
const restart = (w: World) => world({ guilds: structuredClone([...w.guilds.values()]), wars: structuredClone([...w.wars.values()]), time: w.time });
const crimes = (w: World) => [...w.sim['present'].values()].filter(({ criminalUntil }) => criminalUntil > w.now).map(({ id }) => id);

test('founding a guild costs its gold and shows its sign, once for each name, sign and character', () => {
  const w = world();
  const messages = ask(w, ANN, { do: 'found', name: 'Oakhearts', sign: 'OAK' });
  expect(w.count('gold', ANN)).toBe(1_500 - GUILD_COST);
  expect(w.gold).toBe(-GUILD_COST);
  expect(viewOf(messages, ANN)).toMatchObject({ name: 'Oakhearts', sign: 'OAK', won: 0, lost: 0, wars: [], members: [{ id: ANN, name: 'Ann', rank: 'leader', playing: true, fights: false }] });
  expect(told(messages, BOB, 'sign')).toEqual([{ type: 'sign', id: ANN, sign: 'OAK' }]);
  expect(told(messages, BOB, 'guild')).toEqual([]);
  const tries: [number, string, string, Refusal][] = [
    [ANN, 'Others', 'OTH', 'guilded'], [BOB, 'oakHEARTS', 'ELM', 'nameTaken'], [BOB, 'Elm Watch', 'OAK', 'signTaken'], [BOB, 'Oak', 'ELM', 'nameTaken'], [BOB, 'The Admins', 'ELM', 'reservedName'], [BOB, 'Elm Watch', 'GM', 'reservedName'],
  ];
  for (const [id, name, sign, reason] of tries) expect([name, refusals(ask(w, id, { do: 'found', name, sign }), id)]).toEqual([name, [reason]]);
  w.sim['spend'](person(w, BOB), { kind: 'gold', amount: 501 }, { who: BOB, reason: 'fee' });
  expect(refusals(ask(w, BOB, { do: 'found', name: 'Elm Watch', sign: 'ELM' }), BOB)).toEqual(['poor']);
  expect(w.count('gold', BOB)).toBe(999);
  expect(w.guilds.size).toBe(1);
});

test('of two who ask for the same name in one moment, one gets it and only that one pays', () => {
  const w = world();
  w.sim.guild(ANN, { do: 'found', name: 'Oakhearts', sign: 'OAK' });
  w.sim.guild(BOB, { do: 'found', name: 'Oakhearts', sign: 'OKH' });
  expect(refusals(w.run(), BOB)).toEqual(['nameTaken']);
  expect([w.count('gold', ANN), w.count('gold', BOB)]).toEqual([500, 1_500]);
});

test('an invitation says what one joins, holds for a while, and nobody joins without saying yes', () => {
  const w = atWar();
  const asked = ask(w, ANN, { do: 'invite', name: 'eve' });
  expect(told(asked, EVE, 'guild').at(-1)).toEqual({ type: 'guild', guild: null, invitations: [{ id: OAK, name: 'Oakhearts', sign: 'OAK', by: 'Ann', members: 2, wars: ['Elm Watch'] }] });
  expect(w.guilds.get(OAK)!.members).toHaveLength(2);
  expect(news(ask(w, EVE, { do: 'answer', id: OAK, yes: false }), ANN)).toEqual(['declined']);
  expect(refusals(ask(w, EVE, { do: 'answer', id: OAK, yes: true }), EVE)).toEqual(['uninvited']);
  w.run(3_000);
  ask(w, ANN, { do: 'invite', name: 'Eve' });
  pass(w, INVITATION_MS);
  expect(refusals(ask(w, EVE, { do: 'answer', id: OAK, yes: true }), EVE)).toEqual(['uninvited']);
  w.run(3_000);
  ask(w, ANN, { do: 'invite', name: 'Eve' });
  const joined = ask(w, EVE, { do: 'answer', id: OAK, yes: true });
  expect(news(joined, CAT)).toEqual(['joined']);
  expect(viewOf(joined, EVE)!.members.map(({ name, fights }) => [name, fights])).toEqual([['Ann', true], ['Cat', false], ['Eve', false]]);
  expect(told(joined, BOB, 'sign')).toEqual([{ type: 'sign', id: EVE, sign: 'OAK' }]);
});

test('whoever is not playing cannot be invited, and one who muted the other is not asked, which is not told', () => {
  const w = world({ guilds: GUILDS(), change: (records) => records.forEach((one) => { one.account = one.id; }) });
  w.sim.mute(EVE, ANN, true);
  const messages = ask(w, ANN, { do: 'invite', name: 'Eve' });
  expect(news(messages, ANN)).toEqual(['invited']);
  expect(told(messages, EVE, 'guild')).toEqual([]);
  w.sim.disconnect(EVE);
  w.run(3_000);
  expect(told(ask(w, ANN, { do: 'invite', name: 'Eve' }), ANN, 'absent')).toEqual([{ type: 'absent', name: 'Eve' }]);
});

const RIGHTS: [string, GuildCommand, Record<Rank | 'stranger', Refusal | null>][] = [
  ['invite', { do: 'invite', name: 'Eve' }, { leader: null, officer: null, member: 'rank', stranger: 'guildless' }],
  ['remove a member', { do: 'remove', id: 13 }, { leader: null, officer: null, member: 'rank', stranger: 'guildless' }],
  ['remove an officer', { do: 'remove', id: 12 }, { leader: null, officer: 'rank', member: 'rank', stranger: 'guildless' }],
  ['remove the leader', { do: 'remove', id: 11 }, { leader: 'rank', officer: 'rank', member: 'rank', stranger: 'guildless' }],
  ['make an officer', { do: 'rank', id: 13, rank: 'officer' }, { leader: null, officer: 'rank', member: 'rank', stranger: 'guildless' }],
  ['hand the guild over', { do: 'rank', id: 13, rank: 'leader' }, { leader: null, officer: 'rank', member: 'rank', stranger: 'guildless' }],
  ['disband', { do: 'disband' }, { leader: null, officer: 'rank', member: 'rank', stranger: 'guildless' }],
  ['challenge', { do: 'challenge', name: 'Third' }, { leader: null, officer: 'rank', member: 'rank', stranger: 'guildless' }],
  ['accept a challenge', { do: 'war', id: 2, yes: true }, { leader: null, officer: 'rank', member: 'rank', stranger: 'guildless' }],
  ['offer peace', { do: 'peace', id: 1 }, { leader: null, officer: 'rank', member: 'rank', stranger: 'guildless' }],
  ['give up', { do: 'giveUp', id: 1 }, { leader: null, officer: 'rank', member: 'rank', stranger: 'guildless' }],
  ['become a fighter', { do: 'fight', on: true }, { leader: null, officer: null, member: null, stranger: 'guildless' }],
];
test.each(RIGHTS)('who may %s', (_, command, expected) => {
  const names = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus', 'Hal', 'Ida', 'Jon', 'Kay', 'Lea', 'Max'];
  for (const [who, reason] of Object.entries(expected)) {
    const w = world({
      people: names,
      guilds: [
        guild(OAK, 'Oakhearts', 'OAK', [member(11, 'leader'), member(ANN, 'officer'), member(12, 'officer'), member(CAT), member(13)]),
        guild(ELM, 'Elm Watch', 'ELM', [member(BOB, 'leader')]), guild(3, 'Third', 'TRD', [member(DAN, 'leader')]), guild(4, 'Fourth', 'FRT', [member(6, 'leader')]),
      ],
      wars: [war(), war({ id: 2, by: 4, against: OAK, since: null })],
    });
    // Whoever was thrown out has no more rights than a stranger.
    if (who === 'stranger') ask(w, 11, { do: 'remove', id: CAT });
    const id = { leader: 11, officer: ANN, member: CAT, stranger: CAT }[who]!;
    expect([who, refusals(ask(w, id, command), id)]).toEqual([who, reason ? [reason] : []]);
  }
});

test('what belongs to another guild cannot be touched by its id', () => {
  const w = world({ guilds: [...GUILDS(false), guild(3, 'Third', 'TRD', [member(EVE, 'leader')])], wars: [war(), war({ id: 2, by: ELM, against: OAK, since: null })] });
  for (const command of [{ do: 'remove', id: CAT }, { do: 'rank', id: CAT, rank: 'officer' }, { do: 'war', id: 2, yes: true }, { do: 'war', id: 2, yes: false }, { do: 'peace', id: 1 }, { do: 'giveUp', id: 1 }] as const) {
    expect(refusals(ask(w, EVE, command), EVE)).toEqual(['gone']);
  }
  expect([w.wars.size, ranks(w, OAK)]).toEqual([2, [[ANN, 'leader'], [CAT, 'member']]]);
  // Whoever challenged cannot accept for the other.
  expect(refusals(ask(w, BOB, { do: 'war', id: 2, yes: true }), BOB)).toEqual(['gone']);
});

test('a guild has 50 members, 5 officers and 3 wars at most', () => {
  const crowd = Array.from({ length: MOST_MEMBERS + 2 }, (_, i) => `Man ${String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26))}`);
  const members = [member(1, 'leader'), ...Array.from({ length: MOST_MEMBERS - 2 }, (_, i) => member(i + 2, i < MOST_OFFICERS ? 'officer' : 'member'))];
  const [last, more] = [MOST_MEMBERS, MOST_MEMBERS + 1];
  const w = world({ people: crowd, guilds: [guild(OAK, 'Oakhearts', 'OAK', members)] });
  ask(w, 1, { do: 'invite', name: crowd[last - 1]! });
  ask(w, 2, { do: 'invite', name: crowd[more - 1]! });
  ask(w, last, { do: 'answer', id: OAK, yes: true });
  expect(refusals(ask(w, more, { do: 'answer', id: OAK, yes: true }), more)).toEqual(['guildFull']);
  expect(refusals(ask(w, 3, { do: 'invite', name: crowd[more]! }), 3)).toEqual(['guildFull']);
  expect(refusals(ask(w, 1, { do: 'rank', id: 20, rank: 'officer' }), 1)).toEqual(['officersFull']);
  expect(w.guilds.get(OAK)!.members).toHaveLength(MOST_MEMBERS);

  const many = Array.from({ length: MOST_WARS + 2 }, (_, i) => guild(i + 1, `Guild ${'abcdef'[i]}`, `G${'ABCDEF'[i]}`, [member(i + 1, 'leader')]));
  const v = world({ guilds: many });
  for (let i = 2; i <= MOST_WARS + 1; i++) {
    v.run(3_000);
    expect(refusals(ask(v, 1, { do: 'challenge', name: `G${'ABCDEF'[i - 1]}` }), 1)).toEqual([]);
  }
  v.run(3_000);
  expect(refusals(ask(v, 1, { do: 'challenge', name: 'GE' }), 1)).toEqual(['warsFull']);
  for (const { id } of [...v.wars.values()]) ask(v, id + 1, { do: 'war', id, yes: true });
  expect([...v.wars.values()].filter(({ since }) => since !== null)).toHaveLength(MOST_WARS);
  ask(v, 5, { do: 'challenge', name: 'GA' });
  expect(refusals(ask(v, 1, { do: 'war', id: MOST_WARS + 1, yes: true }), 1)).toEqual(['warsFull']);
});

test('a leader is followed by the officer who joined first, or else such a member, and the last to leave ends the guild', () => {
  const w = world({ guilds: [guild(OAK, 'Oakhearts', 'OAK', [member(ANN, 'leader'), member(BOB), member(CAT, 'officer'), member(DAN, 'officer')])] });
  ask(w, ANN, { do: 'leave' });
  expect(ranks(w, OAK)).toEqual([[BOB, 'member'], [CAT, 'leader'], [DAN, 'officer']]);
  w.sim.remove(CAT);
  w.run();
  expect(ranks(w, OAK)).toEqual([[BOB, 'member'], [DAN, 'leader']]);
  const messages = ask(w, DAN, { do: 'leave' });
  expect(ranks(w, OAK)).toEqual([[BOB, 'leader']]);
  expect(viewOf(messages, DAN)).toBeNull();
  expect(told(messages, BOB, 'sign')).toEqual([{ type: 'sign', id: DAN, sign: null }]);
  ask(w, BOB, { do: 'leave' });
  expect(w.guilds.size).toBe(0);
  expect(refusals(ask(w, EVE, { do: 'found', name: 'Oakhearts', sign: 'OAK' }), EVE)).toEqual([]);
});

test('a leader who has not played for 30 days is followed by someone who has', () => {
  const w = world({ guilds: [guild(OAK, 'Oakhearts', 'OAK', [member(ANN, 'leader'), member(BOB, 'officer'), member(CAT)])] });
  pass(w, AWAY_MS * 2);
  expect(ranks(w, OAK)![0]).toEqual([ANN, 'leader']); // it is playing all the time
  w.sim.disconnect(ANN);
  w.sim.disconnect(BOB);
  w.run(130_000);
  pass(w, AWAY_MS - 200_000);
  expect(ranks(w, OAK)![0]).toEqual([ANN, 'leader']);
  pass(w, 100_000);
  expect(ranks(w, OAK)).toEqual([[ANN, 'member'], [BOB, 'officer'], [CAT, 'leader']]);
});

test('members whom an older server deleted are gone after the start, and a guild without any as well', () => {
  const w = world({ guilds: [guild(OAK, 'Oakhearts', 'OAK', [member(99, 'leader'), member(ANN)]), guild(ELM, 'Elm Watch', 'ELM', [member(98, 'leader')])], wars: [war()] });
  expect(ranks(w, OAK)).toEqual([[ANN, 'leader']]);
  expect([w.guilds.size, w.wars.size]).toEqual([1, 0]);
});

test('what is said in a guild reaches its members who play, wherever they are, and is logged', () => {
  const w = world({ guilds: GUILDS(false), change: (records) => records.forEach((one) => { one.account = one.id; }) });
  put(w, CAT, 20, 20);
  w.sim.takeLines();
  w.sim.guildSay(ANN, 'To the altar!');
  const messages = w.run();
  expect(PEOPLE.map((_, i) => told(messages, i + 1, 'guildSay').length)).toEqual([1, 0, 1, 0, 0]);
  expect(told(messages, CAT, 'guildSay')).toEqual([{ type: 'guildSay', name: 'Ann', text: 'To the altar!' }]);
  expect(w.sim.takeLines()).toMatchObject([{ speaker: ANN, receiver: '[OAK]', text: 'To the altar!', heard: [ANN, CAT] }]);
  w.sim.mute(CAT, ANN, true);
  w.sim.guildSay(ANN, 'Hello?');
  expect(told(w.run(), CAT, 'guildSay')).toEqual([]);
  w.sim.guildSay(EVE, 'Anyone?');
  expect(refusals(w.run(), EVE)).toEqual(['guildless']);
  for (let i = 0; i < 6; i++) w.sim.guildSay(BOB, 'spam');
  const spam = w.run();
  expect([told(spam, DAN, 'guildSay').length, told(spam, BOB, 'unheard').length]).toEqual([4, 2]);
});

test('talking in the guild and looking at its window give away nobody who hides', () => {
  const w = world({ guilds: GUILDS(false) });
  Object.assign(person(w, ANN).skills, { hiding: 1000 });
  w.do(ANN, { type: 'hide' });
  w.run();
  expect(person(w, ANN).hidden).not.toBeNull();
  w.sim.guildSay(ANN, 'Hush');
  ask(w, ANN, { do: 'fight', on: true });
  expect(person(w, ANN).hidden).not.toBeNull();
});

test('members see each other come and go, their titles and new names, and never where they are or whose they are', () => {
  const w = world({ guilds: GUILDS(), wars: [war()], change: (records) => records.forEach((one) => { one.account = 77_000 + Math.ceil(one.id / 2); }) });
  w.sim.disconnect(CAT);
  const gone = viewOf(w.run(), ANN)!;
  expect(gone.members.map(({ name, playing }) => [name, playing])).toEqual([['Ann', true], ['Cat', false]]);
  w.sim.rename(CAT, 'Catherine');
  expect(viewOf(w.run(), ANN)!.members[1]).toEqual({ id: CAT, name: 'Catherine', title: gone.members[1]!.title, rank: 'member', playing: false, fights: false });
  const all = JSON.stringify([...w.first, ...ask(w, ANN, { do: 'invite', name: 'Eve' }), ...ask(w, ANN, { do: 'fight', on: false })]);
  expect(all).not.toContain('77');
  expect(all).not.toContain('account');
});

test('an admin can rename a guild, to what nobody else has', () => {
  const w = atWar();
  expect(w.sim.renameGuild(OAK, 'Elm Watch', 'OAK')).toBe('nameTaken');
  expect(w.sim.renameGuild(OAK, 'Oakhearts', 'NEW')).toBeNull();
  const messages = w.run();
  expect(told(messages, EVE, 'sign').map(({ id, sign }) => [id, sign])).toEqual([[ANN, 'NEW'], [CAT, 'NEW']]);
  expect(viewOf(messages, BOB)!.wars[0]!.enemy).toEqual({ name: 'Oakhearts', sign: 'NEW' });
});

const WAYS: [string, Parameters<typeof world>[0] & object, (w: World, who: number, whom: number) => void, ms: number][] = [
  ['a blow', {}, (w, who, id) => w.do(who, { type: 'attack', id }), 3_000],
  ['an arrow', { weapon: 'bow' }, (w, who, id) => w.do(who, { type: 'attack', id }), 6_000],
  ['a spell', {}, (w, who, id) => w.do(who, { type: 'cast', spell: 'lightning', id }), 4_000],
  ['the spell of poison', {}, (w, who, id) => w.do(who, { type: 'cast', spell: 'poison', id }), 8_000],
];
test.each(WAYS)('%s harms only an enemy who chose to fight, outside the town and houses, and is no crime', (_, options, begin, ms) => {
  const cases: [string, (w: World) => void, number, number, Refusal | null][] = [
    ['enemies', () => {}, ANN, BOB, null],
    ['the other way round', () => {}, BOB, ANN, null],
    ['one in town', (w) => put(w, BOB, 119, 110), ANN, BOB, 'truce'],
    ['one attacks from town', (w) => put(w, ANN, 119, 110), ANN, BOB, 'truce'],
    ['one who does not fight', () => {}, ANN, DAN, 'peaceful'],
    ['by one who does not fight', () => {}, CAT, BOB, 'peaceful'],
    ['an outsider', () => {}, ANN, EVE, 'peaceful'],
    ['by an outsider', () => {}, EVE, BOB, 'peaceful'],
    ['a friend', (w) => ask(w, CAT, { do: 'fight', on: true }), ANN, CAT, 'peaceful'],
    ['after peace', (w) => { ask(w, ANN, { do: 'peace', id: 1 }); ask(w, BOB, { do: 'peace', id: 1 }); }, ANN, BOB, 'peaceful'],
  ];
  for (const [name, prepare, who, whom, reason] of cases) {
    const w = atWar(options);
    prepare(w);
    // Beside each other, also when one of them is on the edge of the town.
    const at = person(w, who).tile.x < 120 ? who : whom;
    if (person(w, at).tile.x < 120) put(w, at === who ? whom : who, 120, 110);
    const { health } = person(w, whom);
    begin(w, who, whom);
    const messages = w.run(ms);
    expect([name, refusals(messages, who)]).toEqual([name, reason ? [reason] : []]);
    expect([name, person(w, whom).health < health]).toEqual([name, !reason]);
    expect(crimes(w)).toEqual([]);
  }
});

test('nobody gets better at anything by fighting an enemy', () => {
  const w = atWar();
  person(w, BOB).health = 100;
  const before = structuredClone(person(w, ANN).skills);
  const messages = attack(w, ANN, BOB, 8_000);
  expect(told(messages, BOB, 'swing').length).toBeGreaterThan(1);
  expect(person(w, ANN).skills).toEqual(before);
  expect(told(messages, BOB, 'learned')).toEqual([]);
});

test('a challenge that nobody has accepted is no war', () => {
  const w = world({ guilds: GUILDS(), wars: [war({ since: null })] });
  expect(refusals(attack(w), ANN)).toEqual(['peaceful']);
});

test('in the Lawless Lands enemies commit no crime against each other, but do against others, as others do against them', () => {
  const w = atWar({ map: SOUTH });
  slay(w);
  expect(person(w, BOB).health).toBe(0);
  expect(crimes(w)).toEqual([]);
  const [corpse] = w.corpses();
  expect(corpse!.corpse).toMatchObject({ innocent: true, foes: [OAK] });
  w.sim.open(ANN, corpse!.id);
  w.run();
  w.do(ANN, { type: 'takeAll', id: corpse!.id });
  expect(told(w.run(), BOB, 'murdered')).toEqual([]);
  expect(crimes(w)).toEqual([]);
  attack(w, ANN, EVE);
  expect(crimes(w)).toEqual([ANN]);

  const other = atWar({ map: SOUTH });
  const messages = slay(other, EVE, BOB);
  expect(told(messages, BOB, 'murdered')).toEqual([{ type: 'murdered', by: [{ id: EVE, name: 'Eve' }] }]);
  expect(crimes(other)).toEqual([EVE]);
  const v = atWar({ map: SOUTH });
  slay(v);
  const [body] = v.corpses();
  // Cat is of the same guild as Ann, but fights in no war.
  v.sim.open(CAT, body!.id);
  v.run();
  v.do(CAT, { type: 'takeAll', id: body!.id });
  v.run();
  expect(crimes(v)).toEqual([CAT]);
});

test('whoever dies in a war in the Heartland loses nothing to others', () => {
  const w = atWar();
  slay(w);
  const [corpse] = w.corpses();
  expect(corpse!.corpse).toMatchObject({ owner: BOB, until: null });
  w.sim.open(ANN, corpse!.id);
  expect(refusals(w.run(), ANN)).toEqual(['owned']);
});

test('what is on its way does not hit once the war is over, fighting is off or someone reached the town', () => {
  const ends: [string, (w: World) => void][] = [
    ['peace', (w) => { w.sim.guild(ANN, { do: 'peace', id: 1 }); w.sim.guild(BOB, { do: 'peace', id: 1 }); }],
    ['giving up', (w) => w.sim.guild(BOB, { do: 'giveUp', id: 1 })],
    ['the town', (w) => w.sim['jump'](person(w, BOB), { x: 119, y: 110 })],
    ['no fighter any more', (w) => { w.sim['guilds'].memberOf(BOB)!.fights = false; }],
    ['disbanding', (w) => w.sim.guild(BOB, { do: 'disband' })],
  ];
  for (const [name, end] of ends) {
    const w = atWar({ weapon: 'sword' });
    put(w, ANN, 120, 110);
    put(w, BOB, 121, 110);
    w.do(ANN, { type: 'ready', on: true });
    attack(w, ANN, BOB, 1_000);
    w.sim['poison'](person(w, BOB), person(w, ANN));
    w.do(ANN, { type: 'cast', spell: 'lightning', id: BOB });
    w.run();
    expect(w.sim['tears'].length + w.sim['poisoned'].size).toBe(2);
    expect(person(w, ANN).casting).not.toBeNull();
    end(w);
    const { health } = person(w, BOB);
    const messages = w.run(10_000);
    expect([name, person(w, BOB).health >= health, told(messages, BOB, 'swing')]).toEqual([name, true, []]);
    expect(w.sim['tears'].length + w.sim['poisoned'].size).toBe(0);
  }
});

test('fighting begins at once, but ends only after 10 minutes, and so does leaving for a fighter', () => {
  const w = world({ guilds: GUILDS(false), wars: [war()] });
  expect(told(ask(w, ANN, { do: 'fight', on: true }), ANN, 'enemy')).toEqual([]);
  const begun = ask(w, BOB, { do: 'fight', on: true });
  expect(news(begun, BOB)).toEqual(['fighting']);
  expect([ANN, BOB, CAT, DAN, EVE].map((id) => told(begun, id, 'enemy'))).toEqual([[{ type: 'enemy', id: BOB, enemy: true }], [{ type: 'enemy', id: ANN, enemy: true }], [], [], []]);
  ask(w, BOB, { do: 'fight', on: false });
  pass(w, STAND_DOWN_MS - 5_000);
  expect(refusals(attack(w, ANN, BOB, 1_000), ANN)).toEqual([]);
  const over = pass(w, 5_000);
  expect(news(over, BOB)).toEqual(['resting']);
  expect(told(over, ANN, 'enemy')).toEqual([{ type: 'enemy', id: BOB, enemy: false }]);
  w.sim.stop(ANN);
  w.run();
  expect(refusals(attack(w), ANN)).toEqual(['peaceful']);

  ask(w, BOB, { do: 'fight', on: true });
  ask(w, BOB, { do: 'leave' });
  expect(ranks(w, ELM)).toHaveLength(2);
  expect(refusals(ask(w, BOB, { do: 'fight', on: true }), BOB)).toEqual(['leaving']);
  expect(refusals(attack(w), ANN)).toEqual([]);
  expect(news(pass(w, STAND_DOWN_MS), DAN)).toEqual(['left', 'leader']);
  expect(ranks(w, ELM)).toEqual([[DAN, 'leader']]);
});

test('changing one\'s mind about fighting keeps one a fighter, and throwing out a fighter takes 10 minutes too', () => {
  const w = world({ guilds: [guild(OAK, 'Oakhearts', 'OAK', [member(ANN, 'leader'), member(CAT, 'member', { fights: true })])] });
  ask(w, CAT, { do: 'fight', on: false });
  ask(w, CAT, { do: 'fight', on: true });
  pass(w, STAND_DOWN_MS * 2);
  expect(w.guilds.get(OAK)!.members[1]).toMatchObject({ id: CAT, fights: true });
  expect(news(ask(w, ANN, { do: 'remove', id: CAT }), CAT)).toEqual(['removing']);
  expect(ranks(w, OAK)).toHaveLength(2);
  pass(w, STAND_DOWN_MS);
  expect(ranks(w, OAK)).toEqual([[ANN, 'leader']]);
});

test('only fighters of the same guild can heal someone who fights in a war in the Heartland, until 10 seconds after', () => {
  const w = atWar();
  ask(w, DAN, { do: 'fight', on: true });
  attack(w, ANN, BOB, 1_000);
  w.sim.stop(ANN);
  person(w, BOB).health = 10;
  for (const [id, reason] of [[EVE, 'outsider'], [CAT, 'outsider'], [DAN, null], [BOB, null]] as const) {
    w.do(id, { type: 'cast', spell: 'heal', id: BOB });
    expect([id, refusals(w.run(), id)]).toEqual([id, reason ? [reason] : []]);
    person(w, id).casting = null;
  }
  w.do(EVE, { type: 'bandage', id: BOB });
  expect(refusals(w.run(), EVE)).toEqual(['outsider']);
  w.run(AID_MS);
  w.do(EVE, { type: 'bandage', id: BOB });
  expect(refusals(w.run(), EVE)).toEqual([]);
  // A bandage or a spell that began before the next blow comes too late.
  w.do(CAT, { type: 'cast', spell: 'heal', id: BOB });
  attack(w, ANN, BOB, 6_000);
  const late = w.run(6_000);
  expect(told(late, EVE, 'healed')).toEqual([]);
  expect(person(w, EVE).healing).toBeNull();
  expect(crimes(w)).toEqual([]);
});

test('in a fight against a monster, or in the Lawless Lands, everyone can heal a fighter', () => {
  const w = atWar({ map: SOUTH });
  attack(w, ANN, BOB, 1_000);
  person(w, BOB).health = 10;
  w.do(EVE, { type: 'bandage', id: BOB });
  expect(refusals(w.run(), EVE)).toEqual([]);
});

test('each fallen fighter counts once in 10 minutes, for whoever had wounded it in the last minute', () => {
  const w = atWar();
  const count = () => { const { by_count, against_count } = w.wars.get(1)!; return [by_count, against_count]; };
  expect(news(slay(w), ANN)).toEqual(['scored']);
  expect(count()).toEqual([1, 0]);
  revive(w, BOB);
  slay(w);
  expect(person(w, BOB).health).toBe(0);
  expect(count()).toEqual([1, 0]);
  revive(w, BOB);
  slay(w, BOB, ANN);
  expect(count()).toEqual([1, 1]);
  revive(w, ANN);
  pass(w, AGAIN_MS);
  attack(w, ANN, BOB, 1_000);
  w.sim.stop(ANN);
  w.run(61_000);
  w.sim['drain'](person(w, BOB), 1_000, null); // a monster, more than a minute later
  expect(person(w, BOB).health).toBe(0);
  w.run();
  expect(count()).toEqual([1, 1]);
  revive(w, BOB);
  attack(w, ANN, BOB, 1_000);
  w.sim['drain'](person(w, BOB), 1_000, null);
  w.run();
  expect(count()).toEqual([2, 1]);
});

test('the first side with 10 wins, which everyone reads and both guilds keep', () => {
  const w = atWar({ wars: [war({ by_count: WAR_GOAL - 1, against_count: 4 })] });
  const messages = slay(w);
  for (const id of [ANN, EVE]) expect(told(messages, id, 'warOver')).toEqual([{ type: 'warOver', winner: 'Oakhearts', loser: 'Elm Watch', how: 'count' }]);
  expect([w.wars.size, w.guilds.get(OAK), w.guilds.get(ELM)]).toMatchObject([0, { won: 1, lost: 0 }, { won: 0, lost: 1 }]);
  expect(told(messages, ANN, 'enemy').at(-1)).toEqual({ type: 'enemy', id: BOB, enemy: false });
});

test('a war also ends by giving up, by peace, after 7 days, or with one of the guilds', () => {
  const ends: [string, Partial<WarRecord>, (w: World) => Outgoing[], [string, string] | null][] = [
    ['givenUp', { by_count: 5 }, (w) => ask(w, ANN, { do: 'giveUp', id: 1 }), ['Elm Watch', 'Oakhearts']],
    ['time', { against_count: 1 }, (w) => pass(w, WAR_MS), ['Elm Watch', 'Oakhearts']],
    ['draw', { against_count: 1, by_count: 1 }, (w) => pass(w, WAR_MS), null],
    ['ended', {}, (w) => ask(w, BOB, { do: 'disband' }), ['Oakhearts', 'Elm Watch']],
    ['peace', { by_count: 5 }, (w) => { ask(w, BOB, { do: 'peace', id: 1 }); ask(w, BOB, { do: 'peace', id: 1 }); expect(w.wars.size).toBe(1); return ask(w, ANN, { do: 'peace', id: 1 }); }, null],
  ];
  for (const [how, change, end, result] of ends) {
    const w = atWar({ wars: [war(change)] });
    pass(w, WAR_MS - 10_000);
    expect(w.wars.size).toBe(1);
    const messages = end(w);
    expect([how, told(messages, EVE, 'warOver')]).toEqual([how, result ? [{ type: 'warOver', winner: result[0], loser: result[1], how }] : []]);
    if (!result) expect(news(messages, ANN)).toEqual([how]);
    expect(w.wars.size).toBe(0);
  }
});

test('a challenge can be accepted for a day, declined or taken back', () => {
  const w = world({ guilds: GUILDS(false) });
  const challenge = () => { w.run(3_000); return ask(w, ANN, { do: 'challenge', name: 'elm watch' }); };
  const messages = challenge();
  expect([news(messages, CAT), news(messages, DAN)]).toEqual([['challenging'], ['challenged']]);
  expect(viewOf(messages, BOB)!.challenges).toMatchObject([{ enemy: { name: 'Oakhearts', sign: 'OAK' }, ours: false }]);
  w.run(3_000);
  expect(refusals(ask(w, BOB, { do: 'challenge', name: 'OAK' }), BOB)).toEqual(['atWar']);
  expect(refusals(ask(w, BOB, { do: 'challenge', name: 'ELM' }), BOB)).toEqual(['ownGuild']);
  expect(refusals(ask(w, BOB, { do: 'challenge', name: 'Nobody' }), BOB)).toEqual(['unknownGuild']);
  ask(w, BOB, { do: 'war', id: 1, yes: false });
  expect(w.wars.size).toBe(0);
  challenge();
  ask(w, ANN, { do: 'war', id: 2, yes: false });
  expect(w.wars.size).toBe(0);
  challenge();
  pass(w, CHALLENGE_MS);
  expect(refusals(ask(w, BOB, { do: 'war', id: 3, yes: true }), BOB)).toEqual(['gone']);
  challenge();
  expect(news(ask(w, BOB, { do: 'war', id: 4, yes: true }), CAT)).toEqual(['war']);
});

test('guilds, wars, counts and times are the same after a restart', () => {
  const w = atWar();
  slay(w);
  ask(w, ANN, { do: 'fight', on: false });
  pass(w, STAND_DOWN_MS / 2);
  const again = restart(w);
  expect([again.guilds.get(OAK), again.wars.get(1)]).toMatchObject([{ members: [{ id: ANN, fights: true }, { id: CAT }] }, { by_count: 1 }]);
  slay(again);
  expect(again.wars.get(1)!.by_count).toBe(1);
  expect(news(pass(again, STAND_DOWN_MS / 2), ANN)).toContain('resting');
  // Whoever comes into the world is told.
  expect(viewOf(again.first, ANN)!.wars).toMatchObject([{ enemy: { sign: 'ELM' }, ours: 1, theirs: 0 }]);
  expect(told(again.first, ANN, 'enemy')).toEqual([{ type: 'enemy', id: BOB, enemy: true }]);
  expect(told(again.first, EVE, 'enemy')).toEqual([]);
});

test('whoever comes into view is shown with its sign, and as an enemy to its enemies only', () => {
  const w = atWar();
  put(w, BOB, 20, 20);
  w.sim['jump'](person(w, BOB), { x: 128, y: 128 });
  const messages = w.run();
  expect(told(messages, EVE, 'enter')).toMatchObject([{ id: BOB, sign: 'ELM' }]);
  expect([told(messages, ANN, 'enemy').length, told(messages, CAT, 'enemy').length, told(messages, EVE, 'enemy').length]).toEqual([1, 0, 0]);
  // The page forgets the mark whenever someone leaves its view for a moment.
  w.sim.rename(BOB, 'Robert');
  expect(told(w.run(), ANN, 'enemy')).toEqual([{ type: 'enemy', id: BOB, enemy: true }]);
});

test('an enemy who comes back after the war is no enemy any more', () => {
  const w = atWar();
  w.sim.disconnect(BOB);
  w.run(130_000);
  ask(w, ANN, { do: 'giveUp', id: 1 });
  w.sim.join('Bob');
  const messages = w.run();
  expect(told(messages, ANN, 'enter').map(({ id }) => id)).toEqual([BOB]);
  expect(told(messages, ANN, 'enemy')).toEqual([]);
});

/** A generator of numbers that gives the same game each time. */
function numbers(seed: number): () => number {
  return () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
    return seed / 2 ** 31;
  };
}

test.each([1, 2, 3])('in a long random game nobody in the Heartland is harmed but a fighter by its enemy, and nobody there becomes a criminal (%i)', (seed) => {
  const random = numbers(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
  const names = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus', 'Hal'];
  const signs = ['OAK', 'ELM', 'ASH'];
  const items = names.map((_, i) => item(5_000 + i, pick(['bow', 'sword', 'dagger', 'mace'] as const), { owner: i + 1, x: 50 }));
  // The town, the border and everyone are close together.
  const map = { town: { x: 124, y: 120, width: 8, height: 8 }, border: { x: 0, y: 132, width: 256, height: 1 }, spawn: { x: 5, y: 5 }, spawnAreas: [] };
  const w = world({ people: names, random, map, items, change: (records: CharacterRecord[]) => records.forEach((one) => { one.account = one.id; }) });
  w.sim.putUp({ x: 132, y: 128, size: 'small', design: 'log', door: 'S', name: 'Home', builder: 'Ann', account: ANN, open: true, paid: 1e12 } as Omit<HouseRecord, 'id'>);
  const { sim } = w;
  const [fought, seen] = [new Set<string>(), { harms: 0, inHeartland: 0 }];
  const lawless = (id: number) => person(w, id).tile.y >= 132;
  const sheltered = (id: number) => { const { tile } = person(w, id); return (tile.y >= 120 && tile.y < 128 && tile.x >= 124 && tile.x < 132) || sim['map'].houseAt(tile) !== null && sim['map'].houseAt(tile) !== undefined; };
  /** Worked out here from the records alone, not by asking the code under test. */
  const mayBeHarmed = (one: number, other: number) => {
    if (lawless(one) && lawless(other)) return true;
    const guildOf = (id: number) => [...sim['guilds'].guilds.values()].find(({ members }) => members.some((who) => who.id === id));
    const [mine, theirs] = [guildOf(one), guildOf(other)];
    const isWar = [...sim['guilds'].wars.values()].some(({ by, against, since }) => since !== null && [by, against].includes(mine?.id ?? -1) && [by, against].includes(theirs?.id ?? -1) && by !== against);
    return mine !== theirs && isWar && [[mine, one], [theirs, other]].every(([where, id]) => (where as GuildRecord).members.find((who) => who.id === id)!.fights) && !sheltered(one) && !sheltered(other);
  };
  const drain = sim['drain'].bind(sim);
  sim['drain'] = (who, damage, by) => {
    if (by) {
      expect(mayBeHarmed(by.id, who.id), `${by.name} harms ${who.name}`).toBe(true);
      if (!lawless(who.id)) {
        fought.add(`${by.id} ${who.id}`);
        seen.inHeartland++;
      }
      seen.harms++;
    }
    drain(who, damage, by);
  };
  const commit = sim['commit'].bind(sim);
  sim['commit'] = (who) => { expect(lawless(who.id)).toBe(true); commit(who); };
  for (let i = 0; i < 8_000; i++) {
    const id = 1 + Math.floor(random() * names.length);
    const other = 1 + Math.floor(random() * names.length);
    const me = person(w, id);
    if (me.health === 0) sim['resurrect'](me, 1);
    if (random() < 0.05) me.mana = 60;
    const chance = random();
    const guild = sim['guilds'].of(id);
    if (chance < 0.35) sim.step(id, pick([0, 1, 2, 3, 4, 5, 6, 7] as const), false, me.epoch);
    else if (chance < 0.6) w.do(id, { type: 'attack', id: other });
    else if (chance < 0.7) w.do(id, { type: 'cast', spell: pick(['lightning', 'poison', 'heal'] as const), id: other });
    else if (chance < 0.74) w.do(id, { type: 'ready', on: true });
    else if (chance < 0.76) sim.move(id, 5_000 + id - 1, 1, { in: 'worn' });
    else if (chance < 0.78) sim['jump'](me, { x: 122 + Math.floor(random() * 14), y: 124 + Math.floor(random() * 12) });
    else if (!guild) {
      const sign = pick(signs);
      if (sim.findGuild(sign)) { sim.guild(sim['guilds'].find(sign)!.members[0]!.id, { do: 'invite', name: me.name }); sim.guild(id, { do: 'answer', id: sim.findGuild(sign)!.id, yes: true }); }
      else { sim['give'](me, 'gold', 1_000, {}, { who: id, reason: 'admin' }); sim.guild(id, { do: 'found', name: `The ${sign}`, sign }); }
    } else if (chance < 0.9) sim.guild(id, { do: 'fight', on: random() < 0.7 });
    else if (chance < 0.96) { sim.guild(id, { do: 'challenge', name: pick(signs) }); for (const { id: war } of sim['guilds'].wars.values()) sim.guild(id, { do: 'war', id: war, yes: true }); }
    else if (chance < 0.97) for (const { id: war } of [...sim['guilds'].wars.values()]) sim.guild(id, { do: pick(['peace', 'giveUp'] as const), id: war });
    else if (chance < 0.975) sim.guild(id, { do: pick(['leave', 'disband'] as const) });
    else if (chance < 0.98) sim['timeOffset'] += STAND_DOWN_MS;
    w.run(200);
  }
  // Or it would prove nothing.
  expect(fought.size).toBeGreaterThan(5);
  expect(seen.harms).toBeGreaterThan(50);
  expect(seen.inHeartland).toBeGreaterThan(20);
}, 60_000);
