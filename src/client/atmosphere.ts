import Phaser from 'phaser';
import type { Point } from '../shared/tiles.ts';

/** A soft round spot, for the light of fires and for mist. */
export const SPOT = 'spot';
const SPOT_SIZE = 128;
/** What burns, by the kind of its tile: where in its picture the foot of the flame is, how far above the ground it burns, and how wide its light is. */
const FIRES = {
  torch: { foot: { x: 128, y: 123 }, up: 42, light: 110 },
  campfire: { foot: { x: 128, y: 209 }, up: 0, light: 190 },
  brazier: { foot: { x: 128, y: 123 }, up: 31, light: 130 },
};
type Fire = keyof typeof FIRES;
const FLAME_PICTURES = 8;
const LIGHT = { colour: 0xff9a3c, alpha: 0.3 };
/** Banks of mist around the player, faint enough to see everything through all of them. */
const MIST = { banks: 7, alpha: 0.075, width: 620, height: 230, speed: 7 };
/** In fog there are more banks, which are thicker and drift faster. */
const FOG = { banks: 9, alpha: 0.5, speed: 16 };
export const ABOVE_ALL = 1e6;

export const isFire = (kind: string | undefined): kind is Fire => kind !== undefined && kind in FIRES;
const isStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A brazier burns like a torch. */
const pictures = (fire: Fire) => Array.from({ length: FLAME_PICTURES }, (_, i) => `${fire === 'brazier' ? 'torch' : fire}-${i}`);

export function loadFlames(scene: Phaser.Scene): void {
  for (const fire of Object.keys(FIRES) as Fire[]) {
    for (const key of pictures(fire)) scene.load.image(key, `placeholder/flames/${key}.png`);
  }
}

export function createAtmosphere(scene: Phaser.Scene): void {
  if (!scene.textures.exists(SPOT)) {
    const spot = scene.textures.createCanvas(SPOT, SPOT_SIZE, SPOT_SIZE)!;
    const half = SPOT_SIZE / 2;
    const fade = spot.context.createRadialGradient(half, half, 0, half, half, half);
    for (const [at, alpha] of [[0, 1], [0.35, 0.62], [0.7, 0.16], [1, 0]] as const) fade.addColorStop(at, `rgba(255, 255, 255, ${alpha})`);
    spot.context.fillStyle = fade;
    spot.context.fillRect(0, 0, SPOT_SIZE, SPOT_SIZE);
    spot.refresh();
  }
  for (const fire of Object.keys(FIRES) as Fire[]) {
    const frames = pictures(fire).filter((key) => scene.textures.exists(key)).map((key) => ({ key }));
    if (frames.length > 0 && !scene.anims.exists(fire)) scene.anims.create({ key: fire, frames, frameRate: 12, repeat: -1 });
  }
}

/** The flame and the light of a fire at the foot of its tile, perhaps in another colour. */
export function addFire(scene: Phaser.Scene, fire: Fire, { x, y }: Point, scale: number, colour?: number): (Phaser.GameObjects.Image | Phaser.GameObjects.Sprite)[] {
  const { foot, up, light } = FIRES[fire];
  const glow = scene.add.image(x, y - up / 2, SPOT).setDisplaySize(light, light * 0.62).setTint(colour ?? LIGHT.colour).setAlpha(LIGHT.alpha)
    .setBlendMode('ADD').setDepth(-2);
  const [first] = pictures(fire) as [string];
  if (!scene.textures.exists(first)) return [glow];
  const flame = scene.add.sprite(x, y - up, first).setDisplayOrigin(foot.x, foot.y).setScale(scale).setDepth(y + 0.1);
  if (colour !== undefined) flame.setTint(colour).setTintMode(Phaser.TintModes.FILL);
  if (!isStill()) flame.play({ key: fire, startFrame: Math.floor(Math.random() * FLAME_PICTURES) });
  return [glow, flame];
}

/** Mist that drifts past, and comes in again on the other side of the screen. In fog it is thicker. */
export class Mist {
  private readonly banks: Phaser.GameObjects.Image[];
  private readonly still = isStill();
  private placed = false;

  constructor(scene: Phaser.Scene) {
    this.banks = Array.from({ length: MIST.banks + FOG.banks }, (_, i) => {
      const size = 0.7 + ((i * 5) % MIST.banks) / MIST.banks * 0.7;
      return scene.add.image(0, 0, SPOT).setDisplaySize(MIST.width * size, MIST.height * size).setDepth(ABOVE_ALL);
    });
  }

  /** Keeps every bank within reach of the view, whose size is in pixels of the map. `delta` is in milliseconds, and `fog` from 0 to 1. */
  update(delta: number, fog: number, centre: Point, width: number, height: number): void {
    const [across, down] = [width + MIST.width * 1.5, height + MIST.height * 1.5];
    const wrap = (at: number, middle: number, size: number) => at - Math.round((at - middle) / size) * size;
    // These two numbers spread any count of banks evenly, both across and down.
    if (!this.placed) this.banks.forEach((bank, i) => bank.setPosition(i * 0.7548777 * across, i * 0.5698403 * down));
    this.placed = true;
    const drift = this.still ? 0 : ((MIST.speed + (FOG.speed - MIST.speed) * fog) * delta) / 1000;
    for (const [i, bank] of this.banks.entries()) {
      const least = i < MIST.banks ? MIST.alpha : 0;
      bank.setAlpha(least + (FOG.alpha - least) * fog);
      bank.setPosition(wrap(bank.x + drift, centre.x, across), wrap(bank.y, centre.y, down));
    }
  }
}
