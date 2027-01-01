import type Phaser from 'phaser';
import { canWorkOn, type Workplace } from '../shared/gathering.ts';
import type { ItemKind } from '../shared/items.ts';
import { directionToward, tileToScreen, type Direction, type Point } from '../shared/tiles.ts';
import { tilesIn, type WorldMap } from '../shared/world-map.ts';

/** What flies off, and how far above the foot of the place it is hit. Nothing flies off cloth. */
const BURSTS = {
  rock: { up: 14, count: 9, colours: [0xf2eee2, 0xd0cbbf, 0xa8a398], gravityY: 300 },
  tree: { up: 10, count: 9, colours: [0xf0cf98, 0xd9b27c, 0xb98a52, 0x86b04e], gravityY: 240 },
  forge: { up: 20, count: 7, colours: [0xffe08a, 0xffa23a, 0xf0662c], gravityY: 60 },
  anvil: { up: 16, count: 9, colours: [0xfff3b8, 0xffc24a, 0xf07a24], gravityY: 240 },
  workbench: { up: 18, count: 6, colours: [0xf5dfb2, 0xdcb27a], gravityY: 160 },
};
export type Struck = keyof typeof BURSTS;

/** Where each tool strikes. Smelting takes none, and neither does repairing with a contract. */
const STRUCK_WITH: Partial<Record<ItemKind, Workplace[]>> = {
  pickaxe: ['rock'], axe: ['tree'], hammer: ['anvil'], saw: ['workbench'], tinkertools: ['workbench'],
};
const STRUCK_WITHOUT: Workplace[] = ['forge', 'anvil', 'workbench'];

/** More of a kind at once than this are left out, so that a crowd at work costs no more than a few do. */
const MOST = 16;

type Ground = Pick<WorldMap, 'workplaceAt' | 'isOpen' | 'wallsAt'>;

/** The nearest place that someone who faces this way can be working at. The server does not say which it is. */
export function struckBy(
  map: Ground, from: Point, direction: Direction, tool?: ItemKind,
): Point | null {
  const kinds = tool ? STRUCK_WITH[tool] ?? [] : STRUCK_WITHOUT;
  const foot = tileToScreen(from);
  const away = (tile: Point) => Math.hypot(tile.x - from.x, tile.y - from.y);
  return tilesIn({ x: from.x - 2, y: from.y - 2, width: 5, height: 5 })
    .filter((tile) => {
      const kind = map.workplaceAt(tile);
      const at = tileToScreen(tile);
      return kind && kinds.includes(kind) && directionToward({ x: at.x - foot.x, y: at.y - foot.y }) === direction && canWorkOn(map, from, tile);
    })
    .sort((a, b) => away(a) - away(b))[0] ?? null;
}

/** Chips and sparks that fly off what is worked on. */
export class Bursts {
  private readonly emitters: Record<Struck, Phaser.GameObjects.Particles.ParticleEmitter[]> = { rock: [], tree: [], forge: [], anvil: [], workbench: [] };
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly scene: Phaser.Scene;
  private readonly map: Ground;

  constructor(scene: Phaser.Scene, map: Ground) {
    this.scene = scene;
    this.map = map;
  }

  /** Shows one blow of someone who stands on this tile. Returns what it strikes, if anything. */
  strike(from: Point, direction: Direction, tool?: ItemKind): Struck | null {
    const tile = struckBy(this.map, from, direction, tool);
    if (!tile) return null;
    const kind = this.map.workplaceAt(tile) as Struck;
    const emitter = this.still.matches ? null : this.idle(kind);
    if (!emitter) return kind;
    const [foot, at] = [tileToScreen(from), tileToScreen(tile)];
    // On the side that is struck, and in front of both.
    const x = at.x + Math.sign(foot.x - at.x) * 14;
    emitter.setDepth(Math.max(foot.y, at.y) + 0.1).explode(BURSTS[kind].count, x, at.y - BURSTS[kind].up);
    return kind;
  }

  /** One whose last chips are gone. A burst needs one to itself, because all its chips share a depth. */
  private idle(kind: Struck): Phaser.GameObjects.Particles.ParticleEmitter | null {
    const free = this.emitters[kind].find((emitter) => emitter.getAliveParticleCount() === 0);
    if (free || this.emitters[kind].length >= MOST) return free ?? null;
    const { colours, gravityY } = BURSTS[kind];
    const emitter = this.scene.add.particles(0, 0, 'chip', {
      emitting: false, lifespan: { min: 300, max: 600 }, speed: { min: 40, max: 105 }, angle: { min: 200, max: 340 },
      scale: [1, 1, 2], alpha: { start: 1, end: 0, ease: 'Expo.easeIn' }, tint: colours, gravityY,
    });
    this.emitters[kind].push(emitter);
    return emitter;
  }
}
