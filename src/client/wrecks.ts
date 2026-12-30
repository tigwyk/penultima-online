import Phaser from 'phaser';
import type { Point } from '../shared/tiles.ts';
import type { Tile } from '../shared/world-map.ts';
import { ANCHOR, gather } from './tile-atlas.ts';

const WRECKS = 'wrecks';
/** How each thing goes to pieces, and which picture of that shows what is left. After a tree that is a stump, and after a house nothing. */
const EFFECTS = {
  tree: null, autumn: null, rock: 7, barrel: 7, crate: 7, pot: 7, hay: 5, wall: null, logs: null, roof: null,
} satisfies Record<string, number | null>;
export type Effect = keyof typeof EFFECTS;
/** Straw is dark and flies up in the pictures, so it is lightened to the colour of the bales, and lies flat afterwards. */
const STRAW = 0x9a7a3c;
const FLAT = 0.5;
/** Where the ground is in the pictures, while it flies and as it lies. Those of the others match the tiles. */
const STRAW_GROUND = { flying: 178, lying: 170 };
const PICTURES = 8;
const FRAME_RATE = 12;
const FADE_MS = 1_200;
const names = Object.keys(EFFECTS) as Effect[];
const pictures = (effect: Effect) => Array.from({ length: PICTURES }, (_, i) => `${effect}-${i}`);

export function loadWrecks(scene: Phaser.Scene): void {
  for (const name of names.flatMap(pictures)) scene.load.image(`wreck-${name}`, `placeholder/wrecks/${name}.png`);
}

export function createWrecks(scene: Phaser.Scene): void {
  gather(scene, WRECKS, names.flatMap(pictures).map((id) => ({ id, key: `wreck-${id}`, noSmoke: id.endsWith(`-${PICTURES - 1}`) })));
  const texture = scene.textures.get(WRECKS);
  for (const effect of names) {
    const frames = pictures(effect).filter((frame) => texture.has(frame)).map((frame) => ({ key: WRECKS, frame }));
    if (frames.length > 0) scene.anims.create({ key: `wreck-${effect}`, frames, frameRate: FRAME_RATE });
  }
}

/** False without the purchased art. */
export const hasWrecks = (scene: Phaser.Scene) => scene.anims.exists('wreck-tree');

/** How a tile that can break does so. Chests never do. */
export function effectOf({ kind, breaks, image }: Tile): Effect {
  if (breaks && breaks !== 'chest') return breaks;
  if (kind === 'rock') return 'rock';
  return image.includes('Tree C') ? 'autumn' : image.includes('Tree E') ? 'crate' : 'tree'; // a bare one is only wood
}

/** What lies there once it is broken, or null when its picture is missing or it leaves none. */
export function addRemains(scene: Phaser.Scene, effect: Effect, { x, y }: Point, scale: number): Phaser.GameObjects.Image | null {
  const left = EFFECTS[effect];
  if (left === null || !scene.textures.get(WRECKS).has(`${effect}-${left}`)) return null;
  const image = scene.add.image(x, y, WRECKS, `${effect}-${left}`).setDisplayOrigin(ANCHOR.x, ANCHOR.y).setScale(scale);
  return effect === 'hay' ? image.setDisplayOrigin(ANCHOR.x, STRAW_GROUND.lying).setScale(scale, scale * FLAT).setTint(STRAW).setTintMode(Phaser.TintModes.SCREEN) : image;
}

/** Shows something go to pieces once, which then fade. */
export function playWreck(scene: Phaser.Scene, effect: Effect, { x, y }: Point, scale: number, depth: number, delay = 0): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !scene.anims.exists(`wreck-${effect}`)) return;
  const sprite = scene.add.sprite(x, y, WRECKS, `${effect}-0`).setDisplayOrigin(ANCHOR.x, ANCHOR.y).setScale(scale).setDepth(depth);
  if (effect === 'hay') sprite.setDisplayOrigin(ANCHOR.x, STRAW_GROUND.flying).setTint(STRAW).setTintMode(Phaser.TintModes.SCREEN);
  sprite.playAfterDelay(`wreck-${effect}`, delay);
  scene.tweens.add({
    targets: sprite, alpha: 0, delay: delay + PICTURES * 1_000 / FRAME_RATE, duration: FADE_MS, onComplete: () => sprite.destroy(),
  });
}
