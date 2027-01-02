import type { ItemKind } from '../shared/items.ts';
import type { MonsterKind } from '../shared/monsters.ts';
import type { ClientMessage, ServerMessage } from '../shared/protocol.ts';
import { maxHealth, maxMana } from '../shared/skills.ts';
import { TEMPLATES, gearOf, type Template } from '../shared/templates.ts';
import { testMap } from '../shared/test-map.ts';
import type { Ground } from '../shared/world-map.ts';
import type { GuildRecord, WarRecord } from './guilds.ts';
import type { ItemRecord } from './items.ts';
import type { ResourceRecord } from './resources.ts';
import { Simulation, TICK_MS, type CharacterRecord, type Outgoing } from './simulation.ts';
import { character } from './test-people.ts';

export const ANN = 1, BOB = 2;
/** The first monster of every world. */
export const FOE = -1;

export const item = (id: number, kind: ItemKind, change: Partial<ItemRecord> = {}): ItemRecord => ({
  id, kind, amount: 1, owner: ANN, bag: null, slot: null, x: 0, y: 0, z: 0, expires: null,
  maker: null, durability: null, maximum: null, material: null, corpse: null, banked: false, fixed: null, vendor: null, price: null, each: false, turned: 0, repairs: null, wants: null, doses: 0, chart: null, properties: null, ...change,
});

/** A map where one monster lives on one tile. */
export const lair = (x = 129, y = 128, monster: MonsterKind = 'skeleton', limit = 1) =>
  ({ monster, limit, x, y, width: limit, height: 1 });

export function fightWorld({ items = [], people = ['Ann', 'Bob'], change, random = Math.random, map = {}, ground = testMap({ spawnAreas: [lair()], ...map }), time = 0, resources = [], guilds = [], wars = [] }: {
  items?: ItemRecord[];
  people?: string[];
  /** Makes the characters what the test needs. */
  change?: (records: CharacterRecord[]) => void;
  random?: () => number;
  map?: Parameters<typeof testMap>[0];
  /** Instead of a map made for the test. */
  ground?: Ground;
  time?: number;
  resources?: ResourceRecord[];
  guilds?: GuildRecord[];
  wars?: WarRecord[];
} = {}) {
  const characters = people.map((name, i) => character(i + 1, name));
  change?.(characters);
  const sim = new Simulation({ random, characters, items, map: ground, time, resources, guilds, wars });
  const known = new Map(items.map((record) => [record.id, record]));
  const saved = new Map(characters.map((record) => [record.id, record]));
  const guildsNow = new Map(guilds.map((record) => [record.id, record]));
  const warsNow = new Map(wars.map((record) => [record.id, record]));
  let worldTime = time;
  let gold = 0;
  let now = 0;
  const run = (ms = TICK_MS): Outgoing[] => {
    const messages: Outgoing[] = [];
    for (const end = now + ms; now < end;) messages.push(...sim.tick(now += TICK_MS));
    sync();
    return messages;
  };
  const sync = () => {
    const changes = sim.takeChanges();
    for (const record of changes.items) known.set(record.id, record);
    for (const id of changes.removedItems) known.delete(id);
    for (const record of changes.characters) saved.set(record.id, record);
    for (const record of changes.guilds ?? []) guildsNow.set(record.id, record);
    for (const id of changes.removedGuilds ?? []) guildsNow.delete(id);
    for (const record of changes.wars ?? []) warsNow.set(record.id, record);
    for (const id of changes.removedWars ?? []) warsNow.delete(id);
    worldTime = changes.time;
    gold += changes.gold.reduce((sum, { amount }) => sum + amount, 0);
  };
  for (const name of people) sim.join(name);
  const first = run();
  const count = (kind: ItemKind, owner?: number) => [...known.values()]
    .filter((record) => record.kind === kind && (owner === undefined || record.owner === owner))
    .reduce((sum, { amount }) => sum + amount, 0);
  type Order = ClientMessage & { type: 'attack' | 'ready' | 'smash' | 'takeAll' | 'bandage' | 'cast' | 'drink' | 'envenom' | 'pick' | 'draw' | 'look' | 'answer' | 'healer' | 'forester' | 'agree' | 'accuse' | 'hide' | 'search' | 'track' | 'follow' };
  return {
    sim, run, known, saved, count, first, guilds: guildsNow, wars: warsNow,
    get time() { return worldTime; },
    do: (id: number, command: Order) => sim.command(id, command),
    get now() { return now; },
    get gold() { return gold; },
    corpses: () => [...known.values()].filter(({ kind }) => kind === 'corpse'),
  };
}

export const told = <T extends ServerMessage['type']>(messages: Outgoing[], id: number, type: T) => messages
  .flatMap(({ to, message }) => (to === id && message.type === type ? [message as Extract<ServerMessage, { type: T }>] : []));

/** What a new character of a template is, wearing what it starts with. */
export function dressed(template: Template, id = ANN): { record: Partial<CharacterRecord>; items: ItemRecord[] } {
  const { skills, attributes } = TEMPLATES[template];
  const { skills: none } = character(id, 'Nobody');
  const slots: Partial<Record<ItemKind, ItemRecord['slot']>> = { sword: 'right', shield: 'left', bow: 'right' };
  return {
    record: {
      template, attributes: { ...attributes }, health: maxHealth(attributes), mana: maxMana(attributes),
      skills: { ...none, ...Object.fromEntries(Object.entries(skills).map(([skill, points]) => [skill, points * 10])) },
    },
    items: gearOf(skills).map(([kind, amount], i) => item(id * 100 + i, kind, { amount, owner: id, x: i * 32, slot: slots[kind] ?? null })),
  };
}

const STAGES = {
  middling: { skill: 700, attributes: { strength: 70, dexterity: 50, intelligence: 10 }, suit: { leathertunic: 'chest', leatherleggings: 'legs', leathersleeves: 'arms' } },
  grown: { skill: 900, attributes: { strength: 90, dexterity: 80, intelligence: 10 }, suit: { platetunic: 'chest', plateleggings: 'legs', platesleeves: 'arms', platehelm: 'head', plategloves: 'hands', plategorget: 'neck' } },
} as const;
export type Stage = keyof typeof STAGES;

/** As many people with a sword and a shield, without bandages, against all of these at once. Whether they won. */
function beats(stage: Stage, people: number, foes: readonly MonsterKind[]): boolean {
  const { skill, attributes, suit } = STAGES[stage];
  const ids = Array.from({ length: people }, (_, i) => i + 1);
  const w = fightWorld({
    people: ['Ann', 'Bob', 'Cat', 'Dan'].slice(0, people),
    items: ids.flatMap((owner) => Object.entries({ sword: 'right', shield: 'left', ...suit }).map(([kind, slot], i) => item(owner * 100 + i, kind as ItemKind, { owner, slot: slot as ItemRecord['slot'] }))),
    change: (all) => { for (const [i, one] of all.entries()) Object.assign(one, { x: 128, y: 128 + i, attributes, health: maxHealth(attributes), skills: { ...one.skills, swordsmanship: skill, tactics: skill, parrying: skill } }); },
    map: { spawnAreas: foes.map((kind, i) => lair(130, 127 + i, kind)) },
  });
  const alive = new Set(ids), left = new Set(foes.map((_, i) => FOE - i));
  const attack = () => { for (const id of alive) w.do(id, { type: 'attack', id: [...left][0]! }); };
  attack();
  for (let i = 0; i < 3_000; i++) {
    const messages = w.run();
    for (const id of ids) if (told(messages, id, 'ghost').length > 0) alive.delete(id);
    if (alive.size === 0) return false;
    const fallen = ids.flatMap((to) => told(messages, to, 'leave')).filter(({ id, died }) => died && left.delete(id));
    if (left.size === 0) return true;
    if (fallen.length > 0) attack();
  }
  return false;
}

/** How often they win, and a table of all that was asked. */
export function winners(fights: number) {
  const report: Record<string, Record<string, string>> = {};
  const share = (stage: Stage, people: number, ...foes: MonsterKind[]) => {
    const won = Array.from({ length: fights }, () => beats(stage, people, foes)).filter(Boolean).length / fights;
    (report[foes.join(', ')] ??= {})[`${people} ${stage}`] = `${Math.round(100 * won)}%`;
    return won;
  };
  return { report, share };
}
