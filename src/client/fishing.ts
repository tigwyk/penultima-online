import type Phaser from 'phaser';
import { CAST_MS, FISH, type Haul } from '../shared/fishing.ts';
import { tileToScreen, type Direction, type Point } from '../shared/tiles.ts';
import { PALETTE, drawItem } from './item-art.ts';

/** Where the hand of someone who stands still is, from its feet, for each direction. Measured in the pictures. */
const HANDS: readonly (readonly [x: number, y: number])[] = [[-3, -12], [-8, -16], [-8, -21], [-4, -23], [5, -24], [9, -20], [9, -15], [4, -12]];
/** How far the tip of the rod is from the hand, along the ground and upward. */
const ROD = { out: 30, up: 26 };
/** When in a cast the float leaves the rod. It is in the water at `CAST_MS`. */
const THROW_MS = 400;
/** For how long a fish that was caught flies to whoever caught it. */
const FLY_MS = 500;
/** How often a fish jumps at a spot, and for how long. */
const JUMP_MS = { every: 5_000, lasts: 700 };
/** How close to a spot a click counts, in pixels of the world. */
const CLICK = { side: 44, up: 30 };
/** On the water, and under everything that stands. */
const ON_WATER = -2;

/** What its player reads when the line comes in. */
export const HAULS: Record<Haul, string> = {
  perch: 'You catch a perch.', trout: 'You catch a trout.', salmon: 'You catch a salmon.', sturgeon: 'You catch a sturgeon!',
  fadedmap: 'You pull out a bottle with a faded map in it!', boot: 'You pull out an old boot and throw it back.',
  lost: 'The fish gets away.', early: 'Nothing had bitten yet.', late: 'Too late. The fish is gone.',
};

interface Line {
  spot: Point;
  castAt: number;
  bitesAt: number | null;
  graphics: Phaser.GameObjects.Graphics;
}

/** The spot nearest to a point of the world, if it is close enough to be meant. */
export function spotNear(spots: readonly Point[], { x, y }: Point): Point | null {
  const off = (spot: Point) => {
    const at = tileToScreen(spot);
    return Math.hypot((at.x - x) / CLICK.side, (at.y - y) / CLICK.up);
  };
  return spots.filter((spot) => off(spot) <= 1).sort((a, b) => off(a) - off(b))[0] ?? null;
}

/** Fishing spots, and the rods and lines of those who fish. */
export class Fishing {
  spots: Point[] = [];
  private readonly lines = new Map<number, Line>();
  private readonly scene: Phaser.Scene;
  private readonly water: Phaser.GameObjects.Graphics;
  private readonly jumpers: Phaser.GameObjects.Image[] = [];
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.water = scene.add.graphics().setDepth(ON_WATER);
  }

  lineOf(id: number): Pick<Line, 'spot' | 'bitesAt'> | undefined {
    return this.lines.get(id);
  }

  /** Someone casts, or is seen with the line out already. */
  cast(id: number, spot: Point, castAt: number): void {
    this.end(id);
    this.lines.set(id, { spot, castAt, bitesAt: null, graphics: this.scene.add.graphics() });
  }

  bite(id: number, now: number): void {
    const line = this.lines.get(id);
    if (line) line.bitesAt = now;
  }

  /** The line comes in, with what its player was told, and goes out again. */
  haul(id: number, to: Point, now: number, what?: Haul): void {
    const line = this.lines.get(id);
    if (!line) return;
    Object.assign(line, { castAt: now, bitesAt: null });
    if (!what || !(what in FISH) || this.still.matches) return;
    const from = tileToScreen(line.spot);
    const fish = this.fish(what as keyof typeof FISH).setPosition(from.x, from.y).setDepth(Math.max(from.y, to.y) + 1);
    this.scene.tweens.add({ targets: fish, x: to.x, duration: FLY_MS });
    this.scene.tweens.add({ targets: fish, y: to.y - 24, duration: FLY_MS, ease: 'Back.easeIn', angle: 300, onComplete: () => fish.destroy() });
  }

  end(id: number): void {
    this.lines.get(id)?.graphics.destroy();
    this.lines.delete(id);
  }

  /** Once per frame. `figureOf` gives the sprite of someone in view, at its feet. */
  update(now: number, figureOf: (id: number) => (Point & { depth: number; direction: Direction }) | undefined): void {
    const time = this.still.matches ? 0 : now;
    this.water.clear();
    this.spots.forEach((spot, i) => this.drawSpot(spot, time, i));
    for (const fish of this.jumpers.splice(this.spots.length)) fish.destroy();
    for (const [id, line] of this.lines) {
      const figure = figureOf(id);
      line.graphics.clear();
      if (figure) this.drawLine(line, figure, now);
    }
  }

  private drawSpot(spot: Point, time: number, i: number): void {
    const { x, y } = tileToScreen(spot);
    const own = (spot.x * 7 + spot.y * 13) % 10 / 10; // so that they do not all move together
    for (const each of [0, 1 / 3, 2 / 3]) {
      const grown = (time / 2_400 + own + each) % 1;
      this.water.lineStyle(1.2, 0xd6eef4, 0.75 * (1 - grown)).strokeEllipse(x, y, 8 + 40 * grown, 4 + 20 * grown);
    }
    const fish = this.jumpers[i] ??= this.fish('perch').setScale(0.8).setDepth(ON_WATER + 0.1);
    const jumped = ((time + own * JUMP_MS.every) % JUMP_MS.every) / JUMP_MS.lasts;
    fish.setVisible(!this.still.matches && jumped < 1);
    fish.setPosition(x - 9 + 18 * jumped, y - 18 * Math.sin(Math.PI * jumped)).setAngle(140 + 80 * jumped);
  }

  private fish(kind: keyof typeof FISH): Phaser.GameObjects.Image {
    const key = `item-${kind}-plain`; // as the scene calls it when one lies on the ground
    if (!this.scene.textures.exists(key)) this.scene.textures.addCanvas(key, drawItem({ kind }));
    return this.scene.add.image(0, 0, key);
  }

  private drawLine({ spot, castAt, bitesAt, graphics }: Line, figure: Point & { depth: number; direction: Direction }, now: number): void {
    const { direction } = figure;
    const angle = direction * Math.PI / 4;
    const [dx, dy] = [Math.cos(angle), Math.sin(angle) / 2];
    const [handX, handY] = HANDS[direction]!;
    const hand = { x: figure.x + handX, y: figure.y + handY };
    const since = now - castAt;
    // First back over the shoulder, then forward.
    const swing = since < THROW_MS ? Math.sin(Math.PI * since / THROW_MS) : 0;
    const pulled = bitesAt === null ? 0 : 4 + 2 * Math.sin(now / 50);
    const tip = { x: hand.x + dx * ROD.out * (1 - 1.6 * swing), y: hand.y + dy * ROD.out * (1 - 1.6 * swing) - ROD.up - 6 * swing + pulled };
    const bend = { x: hand.x + dx * 12, y: hand.y + dy * 12 - 17 };
    graphics.setDepth(figure.depth + (direction >= 5 ? -0.05 : 0.05)); // whoever looks away hides the rod
    curve(graphics, { x: hand.x - dx * 6, y: hand.y - dy * 6 + 4 }, bend, tip, [[2.4, PALETTE.n!], [1.2, PALETTE.T!]]);
    if (since < THROW_MS) return;

    const water = tileToScreen(spot);
    const way = Math.min(1, (since - THROW_MS) / (CAST_MS - THROW_MS));
    const bob = bitesAt !== null ? 3 : this.still.matches ? 0 : Math.sin(now / 400);
    const float = { x: tip.x + (water.x - tip.x) * way, y: tip.y + (water.y - tip.y) * way - 22 * Math.sin(Math.PI * way) + (way < 1 ? 0 : bob) };
    const sag = bitesAt === null ? Math.max(tip.y, float.y) + 2 : (tip.y + float.y) / 2; // a fish pulls it straight
    curve(graphics, tip, { x: (tip.x + float.x) / 2, y: sag }, float, [[1, '#dfe6ea']]);
    if (bitesAt !== null) {
      const grown = ((now - bitesAt) % 500) / 500;
      graphics.lineStyle(1.5, 0xffffff, 1 - grown).strokeEllipse(water.x, water.y, 6 + 26 * grown, 3 + 13 * grown);
      graphics.fillStyle(0xffffff, 0.9).fillCircle(water.x - 4, water.y - 3 - 3 * grown, 1).fillCircle(water.x + 5, water.y - 4 - 4 * grown, 1);
      return; // the float is under
    }
    graphics.fillStyle(0xd83a30).fillRect(float.x - 1.5, float.y - 4, 3, 2.5).fillStyle(0xffffff).fillRect(float.x - 1.5, float.y - 1.5, 3, 2);
  }
}

/** Draws a bent line from one point to another, once in each width and colour. */
function curve(graphics: Phaser.GameObjects.Graphics, from: Point, by: Point, to: Point, strokes: [width: number, colour: string][]): void {
  for (const [width, colour] of strokes) {
    graphics.lineStyle(width, Number.parseInt(colour.slice(1), 16)).beginPath().moveTo(from.x, from.y);
    for (let i = 1; i <= 12; i++) {
      const t = i / 12;
      const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t ** 2];
      graphics.lineTo(a * from.x + b * by.x + c * to.x, a * from.y + b * by.y + c * to.y);
    }
    graphics.strokePath();
  }
}
