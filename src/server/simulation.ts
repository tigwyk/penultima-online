import type { ServerMessage } from '../shared/protocol.ts';
import type { Direction, Position } from '../shared/tiles.ts';
import type { Ground } from '../shared/world-map.ts';
import { VIEW_RANGE, canStep, neighbour, stepDuration } from '../shared/world.ts';
import { SpatialGrid } from './spatial-grid.ts';

export const TICK_MS = 100;
/** How late a step may arrive without slowing its walker down; absorbs network jitter. */
const LATENESS_MS = 200;
const MAX_QUEUED_STEPS = 5;
/** How far speech carries, counting a diagonal as one tile. */
const HEARING_RANGE = 15;
/** Characters may say a few things in a row, and then one thing in each of these periods. */
const SPEECH_MS = 2_000;
const SPEECH_BURST = 4;
/** How long a character stays in the world after its player disconnects away from an inn. */
export const LINGER_MS = 120_000;

/** What is remembered of a character while the server is not running. */
export interface CharacterRecord extends Position {
  id: number;
  name: string;
  /** Hue in degrees. */
  tint: number;
  direction: Direction;
}

interface Character {
  readonly id: number;
  readonly name: string;
  readonly tint: number;
  tile: Position;
  direction: Direction;
  /** Steps planned before the latest correction carry an older epoch and are ignored. */
  epoch: number;
  steps: { direction: Direction; run: boolean }[];
  busyUntil: number;
  /** Speaking uses up time ahead; how far this may run ahead of the clock is limited. */
  speechUntil: number;
  /** When a lingering character vanishes; null while a player controls it. */
  lingerUntil: number | null;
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

  constructor({ random, map, characters = [] }: {
    random: () => number; map: Ground; characters?: CharacterRecord[];
  }) {
    this.random = random;
    this.map = map;
    for (const { id, name, tint, direction, x, y, z } of characters) {
      this.roster.set(name.toLowerCase(), {
        id, name, tint, direction, tile: { x, y, z },
        epoch: 0, steps: [], busyUntil: 0, speechUntil: 0, lingerUntil: null, known: new Set(),
      });
    }
  }

  /** The id of a character who is in the world, or null. */
  idOf(name: string): number | null {
    const character = this.roster.get(name.toLowerCase());
    return character && this.present.has(character.id) ? character.id : null;
  }

  /**
   * Gives a player control of a character and returns its id. One that is still in the world,
   * lingering or played from elsewhere, carries on from where it is.
   */
  join(name: string): number {
    const key = name.toLowerCase();
    let character = this.roster.get(key);
    if (!character) {
      character = {
        id: this.roster.size + 1, name, tint: Math.floor(this.random() * 360),
        tile: this.spawnTile(), direction: 2,
        epoch: 0, steps: [], busyUntil: 0, speechUntil: 0, lingerUntil: null, known: new Set(),
      };
      this.roster.set(key, character);
      this.changed.add(character);
    }
    character.epoch = 0;
    character.steps = [];
    character.lingerUntil = null;
    if (this.present.has(character.id)) {
      // Messages still waiting were meant for the connection this one replaces.
      this.outbox = this.outbox.filter(({ to }) => to !== character.id);
      this.send(character, { type: 'welcome', ...describe(character) });
      for (const other of character.known) this.send(character, { type: 'enter', ...describe(other) });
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
    return character.id;
  }

  /** The player is gone. The character vanishes at once in the inn and lingers elsewhere. */
  disconnect(id: number): void {
    const character = this.present.get(id);
    if (!character) return;
    character.steps = [];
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
    if (character.steps.length >= MAX_QUEUED_STEPS) this.correct(character);
    else character.steps.push({ direction, run });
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

  /** Everyone who changed since the last call, as they are now. */
  takeChanges(): CharacterRecord[] {
    const records = [...this.changed].map(describe);
    this.changed.clear();
    return records;
  }

  /** Advances the world to `now` and returns everything players must be told. */
  tick(now: number): Outgoing[] {
    this.now = now;
    for (const character of this.present.values()) {
      if (character.lingerUntil !== null && now >= character.lingerUntil) this.vanish(character);
      else this.walk(character, now);
    }
    const messages = this.outbox;
    this.outbox = [];
    return messages;
  }

  private walk(character: Character, now: number): void {
    // Half a tick of tolerance, or a tick that fires slightly early would delay the step by a whole one.
    while (character.steps.length > 0 && character.busyUntil <= now + TICK_MS / 2) {
      const { direction, run } = character.steps.shift()!;
      if (!canStep(this.map, character.tile, direction)) {
        this.correct(character);
        return;
      }
      character.busyUntil = Math.max(character.busyUntil, now - LATENESS_MS) + stepDuration(run);
      this.grid.remove(character);
      character.tile = { ...neighbour(character.tile, direction), z: character.tile.z };
      character.direction = direction;
      this.changed.add(character);
      this.grid.add(character);
      const stayed = this.updateKnown(character);
      const message: ServerMessage = {
        type: 'step', id: character.id, direction, run, ...character.tile,
      };
      for (const other of stayed) this.send(other, message);
    }
  }

  private correct(character: Character): void {
    character.steps = [];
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
      this.send(character, { type: 'enter', ...describe(other) });
      this.send(other, { type: 'enter', ...describe(character) });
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

function describe({ id, name, tint, direction, tile }: Character): CharacterRecord {
  return { id, name, tint, direction, ...tile };
}
