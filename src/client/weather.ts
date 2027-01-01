import type Phaser from 'phaser';
import type { Point } from '../shared/tiles.ts';
import { weatherAt, type Kind, type Strengths } from '../shared/weather.ts';

const WORDS: Record<Exclude<Kind, 'clear'>, { begins: string; is: string; ends: string }> = {
  rain: { begins: 'It begins to rain.', is: 'It is raining.', ends: 'The rain stops.' },
  snow: { begins: 'It begins to snow.', is: 'It is snowing.', ends: 'The snow stops.' },
  fog: { begins: 'Fog comes up.', is: 'It is foggy.', ends: 'The fog lifts.' },
};
/** How long someone must be in another region before it counts, so that walking along a border does not repeat the news. */
export const SETTLE_MS = 5_000;

/** Knows which weather someone stands in, and says when that changes. */
export class Witness {
  private region: string | null = null;
  private next: string | null = null;
  private nextSince = 0;
  private told: Kind = 'clear';

  /** Between regions the last one counts. */
  look(region: string | null, time: number): { strengths: Strengths; news: string | null } {
    if (region !== this.next) {
      this.next = region;
      this.nextSince = time;
    }
    const moved = region !== null && region !== this.region && (this.region === null || time - this.nextSince >= SETTLE_MS);
    if (moved) this.region = region;
    const { kind, strengths } = weatherAt(this.region ?? '', time);
    const before = this.told;
    this.told = kind;
    const news = kind === before ? null
      : kind !== 'clear' ? WORDS[kind][moved ? 'is' : 'begins']
        : before !== 'clear' ? WORDS[before].ends : null;
    return { strengths, news };
  }
}

const KINDS = ['rain', 'fog', 'snow'] as const;
/** What each does to the light. */
const WASHES = { rain: { colour: 0x162036, alpha: 0.3 }, fog: { colour: 0xbac4c8, alpha: 0.16 }, snow: { colour: 0xc4d2e2, alpha: 0.13 } };
/** What falls in two layers, the nearer one faster: how far it moves, in pixels a second. */
const FALLING = [
  { kind: 'rain', key: 'rain-far', count: 100, x: -36, y: 300 }, { kind: 'rain', key: 'rain-near', count: 50, x: -60, y: 460 },
  { kind: 'snow', key: 'snow-far', count: 110, x: 5, y: 32 }, { kind: 'snow', key: 'snow-near', count: 55, x: 9, y: 62 },
] as const;
/** The side of the picture that repeats. */
const SIDE = 256;
/** From nothing to all of it, for who walks into it, and for who steps under a roof. */
const ARRIVE_MS = 3_000;
const SHELTER_MS = 400;
/** The picture reaches this far beyond the screen, as the camera is a frame behind. */
const MARGIN = 32;

/** Draws rain, snow and the light of each weather over the world. */
export class Sky {
  /** How strong the fog is now, which the mist shows. */
  get fog(): number { return this.shown.fog; }
  private readonly shown: Strengths = { rain: 0, fog: 0, snow: 0 };
  /** How much of what falls is seen, which is nothing under a roof. */
  private open = 1;
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly washes: Record<keyof Strengths, Phaser.GameObjects.Rectangle>;
  private readonly falling: { kind: keyof Strengths; speed: Point; at: Point; image: Phaser.GameObjects.TileSprite }[];

  constructor(scene: Phaser.Scene, depth: number) {
    const wash = (kind: keyof Strengths) => scene.add.rectangle(0, 0, 1, 1, WASHES[kind].colour).setOrigin(0).setDepth(depth).setVisible(false);
    this.washes = { rain: wash('rain'), fog: wash('fog'), snow: wash('snow') };
    this.falling = FALLING.map(({ kind, key, count, x, y }, layer) => {
      if (!scene.textures.exists(key)) paint(scene, key, kind, count, layer % 2 === 1);
      return { kind, speed: { x, y }, at: { x: 0, y: 0 }, image: scene.add.tileSprite(0, 0, 1, 1, key).setOrigin(0).setDepth(depth).setVisible(false) };
    });
  }

  /** `centre` and the size of the view are in pixels of the map, `delta` in milliseconds. */
  update(delta: number, strengths: Strengths, indoors: boolean, centre: Point, width: number, height: number): void {
    const towards = (now: number, goal: number, ms: number) => now + Math.max(-delta / ms, Math.min(delta / ms, goal - now));
    this.open = towards(this.open, indoors ? 0 : 1, SHELTER_MS);
    const left = Math.floor(centre.x - width / 2) - MARGIN;
    const top = Math.floor(centre.y - height / 2) - MARGIN;
    const [across, down] = [Math.ceil(width) + 2 * MARGIN, Math.ceil(height) + 2 * MARGIN];
    for (const kind of KINDS) {
      this.shown[kind] = towards(this.shown[kind], strengths[kind], ARRIVE_MS);
      const seen = this.shown[kind] > 0;
      this.washes[kind].setVisible(seen);
      if (seen) this.washes[kind].setPosition(left, top).setSize(across, down).setAlpha(WASHES[kind].alpha * this.shown[kind]);
    }
    for (const { kind, speed, at, image } of this.falling) {
      const alpha = this.still.matches ? 0 : this.shown[kind] * this.open;
      image.setVisible(alpha > 0);
      if (alpha === 0) continue;
      at.x = (at.x + speed.x * delta / 1_000) % SIDE;
      at.y = (at.y + speed.y * delta / 1_000) % SIDE;
      // It falls over the land, and does not go along with who walks.
      image.setPosition(left, top).setSize(across, down).setAlpha(alpha).setTilePosition(left - Math.floor(at.x), top - Math.floor(at.y));
    }
  }
}

/** Drops or flakes on a picture that repeats, in pixels as large as those of the art. */
function paint(scene: Phaser.Scene, key: string, kind: 'rain' | 'snow', count: number, near: boolean): void {
  const picture = scene.textures.createCanvas(key, SIDE, SIDE)!;
  const { context } = picture;
  const dot = (x: number, y: number) => context.fillRect((x + SIDE) % SIDE, (y + SIDE) % SIDE, 1, 1);
  context.fillStyle = kind === 'rain' ? `rgba(176, 200, 232, ${near ? 0.42 : 0.25})` : `rgba(255, 255, 255, ${near ? 0.9 : 0.55})`;
  for (let i = 0; i < count; i++) {
    const [x, y] = [Math.floor(Math.random() * SIDE), Math.floor(Math.random() * SIDE)];
    if (kind === 'rain') for (let j = 0; j < (near ? 9 : 6); j++) dot(x - Math.floor(j / 4), y + j);
    else for (const [dx, dy] of near ? [[0, 0], [1, 0], [0, 1]] as const : [[0, 0]] as const) dot(x + dx, y + dy);
  }
  picture.refresh();
}
