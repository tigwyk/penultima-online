import type { Point } from '../shared/tiles.ts';

/** The soonest that a piece can grow back in an empty rock or tree. */
export const EMPTY_MS = 10 * 60_000;

/** Which rocks and trees the player was told are empty. */
export class Emptied {
  private readonly until = new Map<string, number>();

  add({ x, y }: Point, now: number): void {
    this.until.set(`${x} ${y}`, now + EMPTY_MS);
  }

  /** The nearest that may have something left, or else the nearest. */
  nearest(tiles: Point[], from: Point, now: number): Point | null {
    const full = tiles.filter(({ x, y }) => (this.until.get(`${x} ${y}`) ?? 0) <= now);
    const away = ({ x, y }: Point) => Math.hypot(x - from.x, y - from.y);
    return (full.length > 0 ? full : [...tiles]).sort((a, b) => away(a) - away(b))[0] ?? null;
  }
}
