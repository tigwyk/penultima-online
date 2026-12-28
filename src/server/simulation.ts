import { GATHER_MS, canWorkOn, toolFor } from '../shared/gathering.ts';
import {
  ITEM_SIZE, MAX_ITEMS, MAX_NESTING, MAX_STACK, PACK_SIZE, carryLimit, kindOf,
  type Destination, type ItemKind, type ItemView, type Place,
} from '../shared/items.ts';
import type { Hindrance, Refusal, ServerMessage } from '../shared/protocol.ts';
import { attempt, noSkills, type Sheet, type Skill, type Task } from '../shared/skills.ts';
import { templateOf, type Choice, type Template } from '../shared/templates.ts';
import { directionToward, tileToScreen, type Direction, type Point, type Position } from '../shared/tiles.ts';
import type { Ground } from '../shared/world-map.ts';
import { VIEW_RANGE, canReach, canStep, neighbour, stepDuration } from '../shared/world.ts';
import { Items, type Item, type ItemRecord } from './items.ts';
import { Resources, type ResourceRecord } from './resources.ts';
import { SpatialGrid } from './spatial-grid.ts';

export const TICK_MS = 100;
/** How late a step may arrive without slowing its walker down; absorbs network jitter. */
const LATENESS_MS = 200;
const MAX_QUEUED_STEPS = 5;
/** Of everything other than steps. */
const MAX_QUEUED_ACTIONS = 10;
/** How far speech carries, counting a diagonal as one tile. */
const HEARING_RANGE = 15;
/** Characters may say a few things in a row, and then one thing in each of these periods. */
const SPEECH_MS = 2_000;
const SPEECH_BURST = 4;
/** How long a character stays in the world after its player disconnects away from an inn. */
export const LINGER_MS = 120_000;

/** What others see of a character. */
interface CharacterView extends Position {
  id: number;
  name: string;
  /** Hue in degrees. */
  tint: number;
  direction: Direction;
}

/** What is remembered of a character while the server is not running. */
export interface CharacterRecord extends CharacterView, Sheet {
  /** Null for characters older than templates, until their player returns and chooses one. */
  template: Template | null;
}

/** The whole world, as loaded when the server starts. */
export interface World {
  /** Milliseconds during which the world has been running. */
  time: number;
  characters: CharacterRecord[];
  items: ItemRecord[];
  /** Resource areas that are not full, or were not for a while. */
  resources: ResourceRecord[];
}

/** What differs from the last snapshot. */
export interface Changes extends World {
  removedItems: number[];
}

type Command =
  | { type: 'step'; direction: Direction; run: boolean }
  | { type: 'move'; id: number; amount: number; to: Destination }
  | { type: 'open'; id: number }
  | { type: 'close'; id: number }
  | { type: 'use'; id: number; target: Point }
  | { type: 'stop' };

/** A backpack or a bag, as the first part of a place inside it. */
type Container = { in: 'pack'; owner: number } | { in: 'bag'; bag: number };

interface Character extends Sheet {
  readonly id: number;
  readonly name: string;
  tint: number;
  template: Template | null;
  tile: Position;
  direction: Direction;
  /** Steps planned before the latest correction carry an older epoch and are ignored. */
  epoch: number;
  /** Carried out in the order given, so a player can walk to something and pick it up. */
  queue: Command[];
  busyUntil: number;
  /** Speaking uses up time ahead; how far this may run ahead of the clock is limited. */
  speechUntil: number;
  /** When a lingering character vanishes; null while a player controls it. */
  lingerUntil: number | null;
  /** The bags whose contents the player is told about. */
  open: Set<number>;
  /** What it works on, and with which item; the next attempt succeeds or fails at `due`. */
  work: { tool: number; target: Point; due: number } | null;
  /** Characters this one has been told about. Always mutual. */
  known: Set<Character>;
}

export interface Outgoing {
  to: number;
  message: ServerMessage;
}

/**
 * The rules of the world. It has no network, database or clock of its own:
 * commands go in, `tick` is told the time, and messages come out.
 */
export class Simulation {
  private readonly present = new Map<number, Character>();
  /** Everyone who has ever joined, by lower-case name. */
  private readonly roster = new Map<string, Character>();
  /** Those who differ from what `takeChanges` last returned. */
  private readonly changed = new Set<Character>();
  private readonly grid = new SpatialGrid<Character>(VIEW_RANGE);
  private now = 0;
  private outbox: Outgoing[] = [];
  private readonly random: () => number;
  private readonly map: Ground;
  private readonly items: Items;
  private readonly resources: Resources;
  /** Who has each bag open: the same as every `Character.open`, seen from the other side. */
  private readonly watching = new Map<number, Set<Character>>();
  /** Add to the clock given to `tick` to get world time. */
  private timeOffset: number;
  private ticked = false;

  constructor({ random, map, characters = [], items = [], resources = [], time = 0 }: {
    random: () => number; map: Ground;
  } & Partial<World>) {
    this.timeOffset = time;
    this.items = new Items(items, (item, from, to) => this.announce(item, from, to));
    this.resources = new Resources(resources);
    this.random = random;
    this.map = map;
    for (const { x, y, z, skills, attributes, ...rest } of characters) {
      this.roster.set(rest.name.toLowerCase(), {
        ...rest, skills: { ...skills }, attributes: { ...attributes }, tile: { x, y, z },
        epoch: 0, queue: [], busyUntil: 0, speechUntil: 0, lingerUntil: null,
        open: new Set(), work: null, known: new Set(),
      });
    }
  }

  /** The id of a character who is in the world, or null. */
  idOf(name: string): number | null {
    const character = this.roster.get(name.toLowerCase());
    return character && this.present.has(character.id) ? character.id : null;
  }

  /** What is known of a character whose player must still make a choice, or null when there is none to make. */
  undecided(name: string): { tint: number | null } | null {
    const character = this.roster.get(name.toLowerCase());
    return character?.template ? null : { tint: character?.tint ?? null };
  }

  /**
   * Gives a player control of a character and returns its id. One that is still in the world,
   * lingering or played from elsewhere, carries on from where it is. The choice is needed for one
   * that is `undecided` and does nothing for any other, so nobody can start twice.
   */
  join(name: string, choice?: Choice): number {
    const key = name.toLowerCase();
    let character = this.roster.get(key);
    if (!character?.template && !choice) throw new Error(`${name} has no starting template`);
    if (!character) {
      character = {
        id: this.roster.size + 1, name, tint: 0, template: null, skills: noSkills(),
        attributes: { strength: 0, dexterity: 0, intelligence: 0 },
        tile: this.spawnTile(), direction: 2,
        epoch: 0, queue: [], busyUntil: 0, speechUntil: 0, lingerUntil: null,
        open: new Set(), work: null, known: new Set(),
      };
      this.roster.set(key, character);
    }
    if (!character.template) this.begin(character, choice!);
    character.epoch = 0;
    character.queue = [];
    this.rest(character);
    this.closeAll(character);
    character.lingerUntil = null;
    if (this.present.has(character.id)) {
      // Messages still waiting were meant for the connection this one replaces.
      this.outbox = this.outbox.filter(({ to }) => to !== character.id);
      this.send(character, { type: 'welcome', ...describe(character) });
      for (const other of character.known) this.send(character, { type: 'enter', ...describe(other), working: other.work !== null });
      this.introduce(character);
      return character.id;
    }
    if (!this.map.isOpen(character.tile)) { // the map was edited since the last visit
      character.tile = this.spawnTile();
      this.changed.add(character);
    }
    this.present.set(character.id, character);
    this.grid.add(character);
    this.send(character, { type: 'welcome', ...describe(character) });
    this.updateKnown(character);
    this.introduce(character);
    return character.id;
  }

  private begin(character: Character, { tint, template }: Choice): void {
    const { skills, attributes, gear } = templateOf(template);
    character.tint = tint;
    character.template = template;
    character.attributes = { ...attributes };
    for (const [skill, points] of Object.entries(skills)) character.skills[skill as Skill] = points * 10;
    this.changed.add(character);
    for (const [kind, amount] of gear) {
      this.items.create(kind, amount, this.spotIn({ in: 'pack', owner: character.id }), this.time);
    }
  }

  /** The player is gone. The character vanishes at once in the inn and lingers elsewhere. */
  disconnect(id: number): void {
    const character = this.present.get(id);
    if (!character) return;
    character.queue = [];
    this.rest(character);
    this.closeAll(character);
    if (this.map.buildingAt(character.tile)?.name === 'inn') this.vanish(character);
    else character.lingerUntil = this.now + LINGER_MS;
  }

  private vanish(character: Character): void {
    const { id } = character;
    this.present.delete(id);
    this.grid.remove(character);
    for (const other of character.known) {
      other.known.delete(character);
      this.send(other, { type: 'leave', id });
    }
    character.known.clear();
  }

  /** Queues a step; it happens on a tick once the previous step has finished. */
  step(id: number, direction: Direction, run: boolean, epoch: number): void {
    const character = this.present.get(id);
    if (!character || epoch !== character.epoch) return;
    const steps = character.queue.filter(({ type }) => type === 'step').length;
    if (steps >= MAX_QUEUED_STEPS) this.correct(character);
    else character.queue.push({ type: 'step', direction, run });
  }

  /** Queues moving some or all of an item. */
  move(id: number, item: number, amount: number, to: Destination): void {
    this.queueAction(id, { type: 'move', id: item, amount, to });
  }

  /** Queues looking into a bag. */
  open(id: number, bag: number): void {
    this.queueAction(id, { type: 'open', id: bag });
  }

  /** Queues no longer looking into a bag. */
  close(id: number, bag: number): void {
    this.queueAction(id, { type: 'close', id: bag });
  }

  /** Queues working on a tile with an item. */
  use(id: number, item: number, target: Point): void {
    this.queueAction(id, { type: 'use', id: item, target });
  }

  /** Queues putting down the work. */
  stop(id: number): void {
    this.queueAction(id, { type: 'stop' });
  }

  private queueAction(id: number, action: Command): void {
    const character = this.present.get(id);
    if (!character) return;
    const actions = character.queue.filter(({ type }) => type !== 'step').length;
    if (actions >= MAX_QUEUED_ACTIONS) this.refuse(character, 'busy');
    else character.queue.push(action);
  }

  /** Says something to everyone in hearing range. The text must be clean and short enough already. */
  say(id: number, text: string): void {
    const speaker = this.present.get(id);
    if (!speaker) return;
    const until = Math.max(speaker.speechUntil, this.now) + SPEECH_MS;
    if (until > this.now + SPEECH_BURST * SPEECH_MS) {
      this.send(speaker, { type: 'unheard' });
      return;
    }
    speaker.speechUntil = until;
    for (const listener of [speaker, ...speaker.known]) {
      const away = Math.max(
        Math.abs(listener.tile.x - speaker.tile.x), Math.abs(listener.tile.y - speaker.tile.y),
      );
      if (away <= HEARING_RANGE) this.send(listener, { type: 'say', id, text });
    }
  }

  /** A character tries something. Returns whether it succeeds, and tells the player what it learned. */
  useSkill(id: number, skill: Skill, task: Task): boolean {
    const character = this.present.get(id);
    if (!character) return false;
    const { success, risen } = attempt(character, skill, task, this.random);
    for (const what of risen) {
      this.changed.add(character);
      const value = { ...character.skills, ...character.attributes }[what];
      this.send(character, { type: 'risen', what, value });
      if (what === 'strength') this.sendLoad(character);
    }
    return success;
  }

  /** Everything that changed since the last call, as it is now. */
  takeChanges(): Changes {
    const characters = [...this.changed].map(record);
    this.changed.clear();
    const { items, removed } = this.items.takeChanges();
    return {
      time: this.time, characters, items, removedItems: removed, resources: this.resources.takeChanges(),
    };
  }

  private get time(): number {
    return this.timeOffset + this.now;
  }

  /** Advances the world to `now` and returns everything players must be told. */
  tick(now: number): Outgoing[] {
    if (!this.ticked) this.timeOffset -= now; // the clock may have started long before the world
    this.ticked = true;
    this.now = now;
    this.items.removeExpired(this.time);
    for (const character of this.present.values()) {
      if (character.lingerUntil !== null && now >= character.lingerUntil) this.vanish(character);
      else {
        this.act(character, now);
        this.labour(character);
      }
    }
    const messages = this.outbox;
    this.outbox = [];
    return messages;
  }

  private act(character: Character, now: number): void {
    for (let command = character.queue[0]; command; command = character.queue[0]) {
      if (command.type !== 'step') {
        character.queue.shift();
        if (command.type === 'move') this.moveItem(character, command);
        else if (command.type === 'open') this.openBag(character, command.id);
        else if (command.type === 'close') this.closeBag(character, command.id);
        else if (command.type === 'use') this.beginWork(character, command.id, command.target);
        else this.rest(character);
        continue;
      }
      // Half a tick of tolerance, or a tick that fires slightly early would delay the step by a whole one.
      if (character.busyUntil > now + TICK_MS / 2) return;
      character.queue.shift();
      const { direction, run } = command;
      if (this.isOverloaded(character) || !canStep(this.map, character.tile, direction)) {
        this.correct(character);
        return;
      }
      this.rest(character);
      character.busyUntil = Math.max(character.busyUntil, now - LATENESS_MS) + stepDuration(run);
      this.grid.remove(character);
      const from = character.tile;
      character.tile = { ...neighbour(from, direction), z: from.z };
      character.direction = direction;
      this.changed.add(character);
      this.grid.add(character);
      const stayed = this.updateKnown(character);
      this.shiftItems(character, from);
      this.closeLost(character);
      const message: ServerMessage = {
        type: 'step', id: character.id, direction, run, ...character.tile,
      };
      for (const other of stayed) this.send(other, message);
    }
  }

  private beginWork(character: Character, id: number, target: Point): void {
    const { work } = character;
    // Asking again must neither hurry nor delay the attempt under way.
    if (work?.tool === id && work.target.x === target.x && work.target.y === target.y) return;
    this.rest(character);
    const hindrance = this.whyNotWork(character, id, target);
    if (hindrance) {
      this.send(character, { type: 'rest', id: character.id, reason: hindrance });
      return;
    }
    character.work = { tool: id, target, due: Math.max(this.now, character.busyUntil) + GATHER_MS };
    const { x, y } = character.tile;
    character.direction = directionToward(tileToScreen({ x: target.x - x, y: target.y - y }))!;
    this.changed.add(character);
    this.announceWork(character, { type: 'work', id: character.id, direction: character.direction });
  }

  private whyNotWork(character: Character, id: number, target: Point): Hindrance | null {
    const item = this.items.get(id);
    const tool = item && toolFor(item);
    if (!tool || !this.carries(character, item)) return 'tool';
    if (this.map.sourceAt(target) !== tool.source) return 'target';
    if (!canWorkOn(this.map, character.tile, target)) return 'far';
    if (this.isOverloaded(character)) return 'heavy';
    return this.resources.has(tool.source, target, this.time) ? null : 'empty';
  }

  /** Makes the next attempt of a working character once it is due. */
  private labour(character: Character): void {
    const { work } = character;
    if (!work || work.due > this.now + TICK_MS / 2) return;
    const { tool: id, target } = work;
    // Since the last attempt, the tool may have gone or someone else may have taken the rest.
    const hindrance = this.whyNotWork(character, id, target);
    if (hindrance) {
      this.rest(character, hindrance);
      return;
    }
    work.due += GATHER_MS;
    const { source, gives, skill, task } = toolFor(this.items.get(id)!)!;
    if (!this.useSkill(character.id, skill, task)) return;
    this.resources.take(source, target, this.time);
    this.give(character, gives, 1);
    const after = this.whyNotWork(character, id, target);
    if (after) this.rest(character, after);
  }

  private rest(character: Character, reason?: Hindrance): void {
    if (!character.work) return;
    character.work = null;
    this.announceWork(character, { type: 'rest', id: character.id }, { reason });
  }

  private announceWork(
    character: Character, message: ServerMessage & { type: 'work' | 'rest' }, forItself: { reason?: Hindrance } = {},
  ): void {
    this.send(character, { ...message, ...forItself });
    for (const other of character.known) this.send(other, message);
  }

  private carries(character: Character, item: Item): boolean {
    const place = this.items.outermost(item);
    return place.in !== 'ground' && place.owner === character.id;
  }

  /** Puts something new into the backpack, or on the ground at the character's feet when it is full. */
  private give(character: Character, kind: ItemKind, amount: number): void {
    const pack: Container = { in: 'pack', owner: character.id };
    const contents = this.contentsOf(pack);
    const room = (item: Item) => item.kind === kind && kindOf(item).stacks && item.amount + amount <= MAX_STACK;
    const stack = contents.find(room);
    if (stack) this.items.grow(stack, amount, this.time);
    else if (contents.length < MAX_ITEMS) this.items.create(kind, amount, this.spotIn(pack), this.time);
    else {
      const pile = [...this.items.at(character.tile)].find(room);
      if (pile) this.items.grow(pile, amount, this.time);
      else this.items.create(kind, amount, { in: 'ground', ...character.tile }, this.time);
    }
    this.sendLoad(character);
  }

  private moveItem(character: Character, { id, amount, to }: Command & { type: 'move' }): void {
    const item = this.items.get(id);
    const reason = !item || amount > item.amount ? 'gone'
      : this.whyNotTouch(character, item) ?? this.tryMove(character, item, amount, to);
    if (reason) this.refuse(character, reason);
    else this.sendLoad(character);
    // Whoever looked into a bag that moved away was near it, and so near whoever moved it.
    if (item && !reason && kindOf(item).bag) {
      for (const other of this.grid.near(character.tile)) this.closeLost(other);
    }
  }

  /** Moves the item if the rules allow it, and otherwise returns why not. */
  private tryMove(character: Character, item: Item, amount: number, to: Destination): Refusal | null {
    const { place, kind } = item;
    const fits = (other: Item) => other !== item && other.kind === kind
      && kindOf(item).stacks && other.amount + amount <= MAX_STACK;

    if (to.in === 'ground') {
      if (!this.map.isOpen(to) || !canReach(this.map, character.tile, to)) return 'far';
      if (place.in === 'ground' && place.x === to.x && place.y === to.y) return null;
      const pile = [...this.items.at(to)].find(fits);
      if (pile) this.items.merge(item, amount, pile, this.time);
      else this.items.move(item, amount, { ...to, z: character.tile.z }, this.time);
      return null;
    }
    if (to.in === 'worn') return this.wear(character, item);
    if (to.in === 'stack') {
      const stack = this.items.get(to.id);
      if (!stack || stack.place.in === 'ground') return 'gone';
      const reason = this.whyNotTouch(character, stack);
      if (reason) return reason;
      if (!fits(stack)) return 'full';
      this.items.merge(item, amount, stack, this.time);
      return null;
    }

    let container: Container = { in: 'pack', owner: character.id };
    if (to.in === 'bag') {
      const bag = this.items.get(to.id);
      if (!bag || !kindOf(bag).bag) return 'gone';
      const reason = this.whyNotTouch(character, bag);
      if (reason) return reason;
      const around = this.items.around(bag);
      if (around.includes(item)) return 'inside';
      if (around.length + this.items.nesting(item) > MAX_NESTING) return 'deep';
      container = { in: 'bag', bag: bag.id };
    }
    const contents = this.contentsOf(container);
    const stack = to.at === null && contents.find(fits);
    if (stack) {
      this.items.merge(item, amount, stack, this.time);
      return null;
    }
    if (contents.length >= MAX_ITEMS && (isPart(item, amount) || !contents.includes(item))) return 'full';
    this.items.move(item, amount, to.at ? { ...container, ...to.at } : this.spotIn(container), this.time);
    return null;
  }

  private wear(character: Character, item: Item): Refusal | null {
    const { slot, bothHands } = kindOf(item);
    if (!slot) return 'unwearable';
    for (const other of this.items.ownedBy(character.id)) {
      if (other.place.in !== 'worn' || other === item) continue;
      const taken = other.place.slot;
      if (taken === slot || (bothHands && taken === 'left')
        || (slot === 'left' && kindOf(other).bothHands)) return 'worn';
    }
    this.items.move(item, item.amount, { in: 'worn', owner: character.id, slot }, this.time);
    return null;
  }

  /** Why a player cannot take an item or put something into it; null when it can. */
  private whyNotTouch(character: Character, item: Item): Refusal | null {
    // An item the player cannot know about is not confirmed to exist.
    if (!this.sees(character, item.place)) return 'gone';
    return this.isAtHand(character, item) ? null : 'far';
  }

  /** Whether an item is on the character or within its reach, also when it is inside bags. */
  private isAtHand(character: Character, item: Item): boolean {
    const place = this.items.outermost(item);
    return this.carries(character, item)
      || (place.in === 'ground' && canReach(this.map, character.tile, place));
  }

  private openBag(character: Character, id: number): void {
    const bag = this.items.get(id);
    const reason = bag && kindOf(bag).bag ? this.whyNotTouch(character, bag) : 'gone';
    if (reason) {
      this.refuse(character, reason);
      return;
    }
    character.open.add(id);
    const watchers = this.watching.get(id);
    if (watchers) watchers.add(character);
    else this.watching.set(id, new Set([character]));
    this.send(character, { type: 'opened', id, items: [...this.items.inBag(id)].map(viewItem) });
  }

  /** Always answered, so that a player who opens and closes in quick succession ends up with the truth. */
  private closeBag(character: Character, id: number): void {
    this.lookAway(character, id);
    this.send(character, { type: 'closed', ids: [id] });
  }

  /** Closes the bags that are gone or no longer at hand. */
  private closeLost(character: Character): void {
    const lost = [...character.open].filter((id) => {
      const bag = this.items.get(id);
      return !bag || !this.isAtHand(character, bag);
    });
    if (lost.length === 0) return;
    for (const id of lost) this.lookAway(character, id);
    this.send(character, { type: 'closed', ids: lost });
  }

  private closeAll(character: Character): void {
    for (const id of character.open) this.lookAway(character, id);
  }

  private lookAway(character: Character, id: number): void {
    character.open.delete(id);
    const watchers = this.watching.get(id);
    watchers?.delete(character);
    if (watchers?.size === 0) this.watching.delete(id);
  }

  private isOverloaded(character: Character): boolean {
    return this.items.weightOn(character.id) > carryLimit(character.attributes.strength);
  }

  private sendLoad(character: Character): void {
    this.send(character, {
      type: 'load', weight: this.items.weightOn(character.id),
      limit: carryLimit(character.attributes.strength),
    });
  }

  private contentsOf(container: Container): Item[] {
    return container.in === 'bag' ? [...this.items.inBag(container.bag)]
      : [...this.items.ownedBy(container.owner)].filter(({ place }) => place.in === 'pack');
  }

  /** The first spot in a container where nothing lies yet, or the first of all when it is crowded. */
  private spotIn(container: Container): Place {
    const taken = this.contentsOf(container).map(({ place }) => place as Place & Point);
    for (let y = 0; y <= PACK_SIZE.height - ITEM_SIZE; y += ITEM_SIZE) {
      for (let x = 0; x <= PACK_SIZE.width - ITEM_SIZE; x += ITEM_SIZE) {
        if (taken.every((at) => Math.abs(at.x - x) >= ITEM_SIZE || Math.abs(at.y - y) >= ITEM_SIZE)) {
          return { ...container, x, y };
        }
      }
    }
    return { ...container, x: 0, y: 0 };
  }

  private sees(character: Character, place: Place): boolean {
    if (place.in === 'ground') return inView(character.tile, place);
    return place.in === 'bag' ? character.open.has(place.bag) : place.owner === character.id;
  }

  private announce(item: Item, from: Place | null, to: Place | null): void {
    const before = this.viewers(from);
    const after = this.viewers(to);
    for (const viewer of after) this.send(viewer, { type: 'items', items: [viewItem(item)] });
    for (const viewer of before) {
      if (!after.has(viewer)) this.send(viewer, { type: 'gone', ids: [item.id] });
    }
    if (to) return;
    for (const viewer of this.watching.get(item.id) ?? []) {
      this.lookAway(viewer, item.id);
      this.send(viewer, { type: 'closed', ids: [item.id] });
    }
  }

  private viewers(place: Place | null): Set<Character> {
    if (place?.in === 'ground') return this.grid.near(place);
    if (place?.in === 'bag') return this.watching.get(place.bag) ?? new Set();
    const owner = place && this.present.get(place.owner);
    return new Set(owner ? [owner] : []);
  }

  /** Tells a player who just arrived about itself and every item it can see. */
  private introduce(character: Character): void {
    const { x, y } = character.tile;
    const items = [...this.items.ownedBy(character.id)];
    for (let dy = -VIEW_RANGE; dy <= VIEW_RANGE; dy++) {
      for (let dx = -VIEW_RANGE; dx <= VIEW_RANGE; dx++) items.push(...this.items.at({ x: x + dx, y: y + dy }));
    }
    const { template, skills, attributes } = character;
    this.send(character, { type: 'sheet', template: template!, skills: { ...skills }, attributes: { ...attributes } });
    this.sendLoad(character);
    if (items.length > 0) this.send(character, { type: 'items', items: items.map(viewItem) });
  }

  /** After a step, tells the player about the items along the edges that came into and went out of view. */
  private shiftItems(character: Character, from: Point): void {
    const items = this.itemsOnlyIn(character.tile, from);
    if (items.length > 0) this.send(character, { type: 'items', items: items.map(viewItem) });
    const gone = this.itemsOnlyIn(from, character.tile);
    if (gone.length > 0) this.send(character, { type: 'gone', ids: gone.map(({ id }) => id) });
  }

  /** Items in view from one tile but not from its neighbour, without looking at the rest of the view. */
  private itemsOnlyIn(here: Point, neighbour: Point): Item[] {
    const dx = here.x - neighbour.x;
    const dy = here.y - neighbour.y;
    const items: Item[] = [];
    for (let i = -VIEW_RANGE; i <= VIEW_RANGE; i++) {
      if (dx !== 0) items.push(...this.items.at({ x: here.x + dx * VIEW_RANGE, y: here.y + i }));
      // The corner belongs to both edges and was covered above.
      if (dy !== 0 && !(dx !== 0 && i === dx * VIEW_RANGE)) {
        items.push(...this.items.at({ x: here.x + i, y: here.y + dy * VIEW_RANGE }));
      }
    }
    return items;
  }

  private refuse(character: Character, reason: Refusal): void {
    this.send(character, { type: 'refused', reason });
  }

  private correct(character: Character): void {
    // Things planned further along the way are no longer possible or no longer meant.
    if (character.queue.some(({ type }) => type !== 'step')) this.refuse(character, 'far');
    character.queue = [];
    this.rest(character);
    character.epoch++;
    this.send(character, {
      type: 'correct', epoch: character.epoch, direction: character.direction, ...character.tile,
    });
  }

  /** Announces who came into and went out of range, and returns those who knew the character before and still do. */
  private updateKnown(character: Character): Character[] {
    const near = this.grid.near(character.tile);
    near.delete(character);
    const stayed: Character[] = [];
    for (const other of character.known) {
      if (near.has(other)) {
        stayed.push(other);
        continue;
      }
      character.known.delete(other);
      other.known.delete(character);
      this.send(character, { type: 'leave', id: other.id });
      this.send(other, { type: 'leave', id: character.id });
    }
    for (const other of near) {
      if (character.known.has(other)) continue;
      character.known.add(other);
      other.known.add(character);
      this.send(character, { type: 'enter', ...describe(other), working: other.work !== null });
      this.send(other, { type: 'enter', ...describe(character), working: character.work !== null });
    }
    return stayed;
  }

  private spawnTile(): Position {
    const { x, y, width, height } = this.map.spawn;
    for (;;) {
      const tile = {
        x: x + Math.floor(this.random() * width), y: y + Math.floor(this.random() * height), z: 0,
      };
      if (this.map.isOpen(tile)) return tile;
    }
  }

  private send(character: Character, message: ServerMessage): void {
    this.outbox.push({ to: character.id, message });
  }
}

function isPart(item: Item, amount: number): boolean {
  return amount < item.amount;
}

function inView(from: Point, to: Point): boolean {
  return Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y)) <= VIEW_RANGE;
}

function viewItem({ id, kind, amount, place }: Item): ItemView {
  return { id, kind, amount, place };
}

function describe({ id, name, tint, direction, tile }: Character): CharacterView {
  return { id, name, tint, direction, ...tile };
}

function record(character: Character): CharacterRecord {
  const { template, skills, attributes } = character;
  return { ...describe(character), template, skills: { ...skills }, attributes: { ...attributes } };
}
