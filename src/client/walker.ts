import type { Direction, Point } from '../shared/tiles.ts';
import { WALK_MS, neighbour, stepDuration } from '../shared/world.ts';

/** How long a follower waits before setting off, so that later steps arrive in time to be smooth. */
const FOLLOW_DELAY_MS = 100;
/** Brief gaps between steps shorter than this still look like walking. */
const PAUSE_MS = 150;

export interface Step {
  direction: Direction;
  run: boolean;
}

/** Something that glides from tile to tile. */
abstract class Mover {
  tile: Point;
  direction: Direction;
  running = false;
  private from: Point;
  private duration = WALK_MS;
  protected remaining = 0;
  protected stillFor = PAUSE_MS;

  constructor(tile: Point, direction: Direction) {
    this.tile = tile;
    this.from = tile;
    this.direction = direction;
  }

  get moving(): boolean {
    return this.remaining > 0 || this.stillFor < PAUSE_MS;
  }

  /** Fractional tile position between the previous tile and the current one. */
  get position(): Point {
    const left = this.remaining / this.duration;
    return {
      x: this.tile.x + (this.from.x - this.tile.x) * left,
      y: this.tile.y + (this.from.y - this.tile.y) * left,
    };
  }

  /** Lets time pass, calling `next` whenever a step may begin; it returns false to stand still. */
  protected advance(delta: number, next: () => boolean): void {
    // Time spent standing still is not credited to the next step.
    if (this.remaining > 0) this.remaining -= delta;
    else this.stillFor += delta;
    // Time left over from one step counts towards the next, so speed does not depend on frame rate.
    while (this.remaining <= 0) {
      if (!next()) {
        this.remaining = 0;
        return;
      }
      this.stillFor = 0;
    }
  }

  protected begin(to: Point, { direction, run }: Step, duration: number): void {
    this.from = this.tile;
    this.tile = to;
    this.direction = direction;
    this.running = run;
    this.duration = duration;
    this.remaining += duration;
  }

  protected place(tile: Point, direction: Direction): void {
    this.tile = tile;
    this.from = tile;
    this.direction = direction;
    this.remaining = 0;
  }
}

/** The player's own character: moves at once and reports each step as it begins. */
export class Walker extends Mover {
  private readonly onStep: (step: Step) => void;
  private readonly allowed: (tile: Point, direction: Direction) => boolean;

  constructor(
    tile: Point, direction: Direction, onStep: (step: Step) => void,
    allowed: (tile: Point, direction: Direction) => boolean,
  ) {
    super(tile, direction);
    this.onStep = onStep;
    this.allowed = allowed;
  }

  update(delta: number, intent: Step | null): void {
    this.advance(delta, () => {
      if (!intent) return false;
      this.direction = intent.direction;
      if (!this.allowed(this.tile, intent.direction)) return false;
      this.begin(neighbour(this.tile, intent.direction), intent, stepDuration(intent.run));
      this.onStep(intent);
      return true;
    });
  }

  /** Accepts the server's word on where this character is. */
  correct(tile: Point, direction: Direction): void {
    this.place(tile, direction);
  }
}

/** Another player's character, or a monster: replays the steps the server reports. */
export class Follower extends Mover {
  private readonly queue: (Step & { to: Point })[] = [];
  private delay = 0;
  private readonly durationOf: (run: boolean) => number;

  constructor(tile: Point, direction: Direction, durationOf = stepDuration) {
    super(tile, direction);
    this.durationOf = durationOf;
  }

  follow(to: Point, step: Step): void {
    if (!this.moving && this.queue.length === 0) this.delay = FOLLOW_DELAY_MS;
    this.queue.push({ ...step, to });
  }

  update(delta: number): void {
    this.delay -= delta;
    this.advance(delta, () => {
      if (this.delay > 0) return false;
      const next = this.queue.shift();
      if (!next) return false;
      // Hurry when several steps are waiting, to catch up with where the server has them.
      this.begin(next.to, next, this.durationOf(next.run) / Math.max(1, this.queue.length));
      return true;
    });
  }
}
