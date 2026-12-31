import { setTimeout as sleep } from 'node:timers/promises';
import type { ShardDatabase } from './database.ts';
import type { GoldRecord, ItemRecord } from './items.ts';
import { keyOf, type ResourceRecord } from './resources.ts';
import type { GuildRecord, WarRecord } from './guilds.ts';
import type { CharacterRecord, HouseRecord, Simulation } from './simulation.ts';

/** From the start of one snapshot to the start of the next. */
export const SNAPSHOT_MS = 30_000;
const RETRY_MS = 5_000;
const FINAL_ATTEMPTS = 5;
const FINAL_RETRY_MS = 1_000;

/** Writes what changed in the world to the database, one snapshot at a time. */
export class Saver {
  private readonly simulation: Simulation;
  private readonly database: Pick<ShardDatabase, 'save'>;
  private readonly intervalMs: number;
  /** Changes not yet safely written. Newer ones replace older ones. */
  /** Null for a character, item, house, guild or war that no longer exists. */
  private readonly characters = new Map<number, CharacterRecord | null>();
  private readonly items = new Map<number, ItemRecord | null>();
  private readonly houses = new Map<number, HouseRecord | null>();
  private readonly guilds = new Map<number, GuildRecord | null>();
  private readonly wars = new Map<number, WarRecord | null>();
  private readonly resources = new Map<string, ResourceRecord>();
  /** Unlike the rest, each of these is written once and never again. */
  private readonly gold: GoldRecord[] = [];
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(
    simulation: Simulation, database: Pick<ShardDatabase, 'save'>, intervalMs = SNAPSHOT_MS,
  ) {
    this.simulation = simulation;
    this.database = database;
    this.intervalMs = intervalMs;
    this.schedule(intervalMs);
  }

  /** Stops saving. Whatever was not written yet is lost. */
  abandon(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  /** Writes the last snapshot, once nothing changes any more. Returns whether everything is safe. */
  async finish(): Promise<boolean> {
    this.abandon();
    await this.running;
    for (let attempt = 1; ; attempt++) {
      if (await this.snapshot()) return true;
      if (attempt === FINAL_ATTEMPTS) return false;
      await sleep(FINAL_RETRY_MS);
    }
  }

  private schedule(ms: number): void {
    if (!this.stopped) this.timer = setTimeout(() => { this.running = this.run(); }, ms);
  }

  private async run(): Promise<void> {
    const startedAt = performance.now();
    const saved = await this.snapshot();
    const next = this.intervalMs - (performance.now() - startedAt);
    this.schedule(saved ? Math.max(0, next) : Math.min(RETRY_MS, this.intervalMs));
  }

  /** The changes are taken in one go between ticks, so they all belong to the same moment. */
  private async snapshot(): Promise<boolean> {
    const { time, characters, items, removedItems, removedCharacters = [], houses = [], removedHouses = [], guilds = [], removedGuilds = [], wars = [], removedWars = [], resources, gold } = this.simulation.takeChanges();
    for (const record of characters) this.characters.set(record.id, record);
    for (const record of items) this.items.set(record.id, record);
    for (const id of removedItems) this.items.set(id, null);
    for (const id of removedCharacters) this.characters.set(id, null);
    for (const record of houses) this.houses.set(record.id, record);
    for (const id of removedHouses) this.houses.set(id, null);
    for (const record of guilds) this.guilds.set(record.id, record);
    for (const id of removedGuilds) this.guilds.set(id, null);
    for (const record of wars) this.wars.set(record.id, record);
    for (const id of removedWars) this.wars.set(id, null);
    for (const record of resources) this.resources.set(keyOf(record), record);
    this.gold.push(...gold);
    try {
      await this.database.save({
        time,
        characters: [...this.characters.values()].filter((record) => record !== null),
        removedCharacters: [...this.characters].filter(([, record]) => record === null).map(([id]) => id),
        items: [...this.items.values()].filter((record) => record !== null),
        removedItems: [...this.items].filter(([, record]) => record === null).map(([id]) => id),
        houses: [...this.houses.values()].filter((record) => record !== null),
        removedHouses: [...this.houses].filter(([, record]) => record === null).map(([id]) => id),
        guilds: [...this.guilds.values()].filter((record) => record !== null),
        removedGuilds: [...this.guilds].filter(([, record]) => record === null).map(([id]) => id),
        wars: [...this.wars.values()].filter((record) => record !== null),
        removedWars: [...this.wars].filter(([, record]) => record === null).map(([id]) => id),
        resources: [...this.resources.values()],
        gold: [...this.gold],
      });
      this.characters.clear();
      this.items.clear();
      this.houses.clear();
      this.guilds.clear();
      this.wars.clear();
      this.resources.clear();
      this.gold.length = 0;
      return true;
    } catch (error) {
      console.error(`Saving ${this.characters.size} characters and ${this.items.size} items failed `
        + 'and will be retried:', error);
      return false;
    }
  }
}
