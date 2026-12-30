import type Phaser from 'phaser';
import { MOVES, type Move } from '../shared/moves.ts';
import { SPELLS, type Spell } from '../shared/spells.ts';
import type { Point } from '../shared/tiles.ts';
import { SPOT } from './atmosphere.ts';

/** The light of each spell around whoever casts it, and where it lands. */
const LIGHTS: Record<Spell, number> = {
  heal: 0x8fe07a, firedart: 0xffa040, chill: 0x7fd8ff, fireball: 0xff7a2c, greaterheal: 0xffe58a, lightning: 0xb9a3ff,
  cure: 0xffd75a, poison: 0x6fd040,
};
const MOVE_LIGHTS: Record<Move, number> = {
  rend: 0xff5a4a, doublestrike: 0xfff0b0, crushingblow: 0xffa040, stunningblow: 0xffe25a, aimedshot: 0x9fe0ff,
};
/** The stars that circle over whoever is stunned. */
const STARS = { count: 3, wide: 13, high: 4, turnMs: 900 };
/** Pictures of what flies, pointing right: where its head is, as a share of the picture, and its size here. */
const FLYING: Partial<Record<Spell, { head: number; scale: number }>> = {
  firedart: { head: 0.77, scale: 0.45 }, chill: { head: 0.8, scale: 0.55 }, fireball: { head: 0.82, scale: 0.65 },
};
const FLIGHT_MS = 260;
const FLASH_MS = 380;
const GLOW = { width: 74, height: 46, alpha: 0.55 };
const BOLT = { up: 190, bends: 7, sway: 13 };

type Figure = Point & { depth: number };

/** What spells and special moves look like. Without the purchased art, what flies is a plain ball of light. */
export class Magic {
  private readonly glows = new Map<number, Phaser.GameObjects.Image>();
  private readonly stunned = new Map<number, { stars: Phaser.GameObjects.Star[]; until: number }>();
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly scene: Phaser.Scene;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  /** Someone began to cast. */
  begin(id: number, spell: Spell): void {
    this.end(id);
    this.glows.set(id, this.scene.add.image(0, 0, SPOT).setDisplaySize(GLOW.width, GLOW.height).setTint(LIGHTS[spell]).setBlendMode('ADD').setVisible(false));
  }

  end(id: number): void {
    this.glows.get(id)?.destroy();
    this.glows.delete(id);
  }

  /** Shows a special move that worked. */
  showMove(move: Move, id: number, { x, y, depth }: Figure, up: number, wait: number): void {
    this.scene.time.delayedCall(wait, () => this.flash(MOVE_LIGHTS[move], 68, { x, y: y - up / 2 }, depth + 1));
    if (move !== 'stunningblow') return;
    this.wake(id);
    const stars = Array.from({ length: STARS.count }, () => this.scene.add.star(0, 0, 5, 2, 4.5, MOVE_LIGHTS[move]).setVisible(false));
    this.stunned.set(id, { stars, until: performance.now() + MOVES[move].stunMs });
  }

  /** Someone is no longer stunned, or gone. */
  wake(id: number): void {
    for (const star of this.stunned.get(id)?.stars ?? []) star.destroy();
    this.stunned.delete(id);
  }

  /** Keeps each light at the feet of whoever casts, and the stars over whoever is stunned. `upOf` is how tall one is. */
  update(now: number, figureOf: (id: number) => Figure | undefined, upOf: (id: number) => number): void {
    for (const [id, { stars, until }] of this.stunned) {
      const figure = figureOf(id);
      if (!figure || now >= until) this.wake(id);
      else for (const [i, star] of stars.entries()) {
        const turn = 2 * Math.PI * (i / STARS.count + (this.still.matches ? 0.25 : now / STARS.turnMs));
        star.setPosition(figure.x + STARS.wide * Math.cos(turn), figure.y - upOf(id) - 4 + STARS.high * Math.sin(turn)).setDepth(figure.depth + 1).setVisible(true);
      }
    }
    for (const [id, glow] of this.glows) {
      const figure = figureOf(id);
      if (!figure) continue;
      glow.setPosition(figure.x, figure.y).setDepth(figure.depth - 0.1).setVisible(true)
        .setAlpha(GLOW.alpha * (this.still.matches ? 1 : 0.75 + 0.25 * Math.sin(now / 110)));
    }
  }

  /** Shows a spell that did not fail, and returns after how many milliseconds it arrives. `up` is how tall its target is. */
  show(spell: Spell, from: Figure | undefined, to: Figure, up: number): number {
    const at = { x: to.x, y: to.y - up / 2 };
    const depth = Math.max(from?.depth ?? 0, to.depth) + 1;
    const flying = FLYING[spell];
    if (!flying || !from) {
      if (spell === 'lightning') this.strike(to, depth);
      this.flashOf(spell, at, depth);
      return 0;
    }
    const chest = { x: from.x, y: from.y - 24 };
    const key = `spell-${spell}`;
    const flier = this.scene.textures.exists(key)
      ? this.scene.add.image(chest.x, chest.y, key).setOrigin(flying.head, 0.5).setScale(flying.scale)
      : this.scene.add.image(chest.x, chest.y, SPOT).setDisplaySize(26, 26).setTint(LIGHTS[spell]).setBlendMode('ADD');
    // The tail must not reach out behind the caster when the target is close.
    const way = Math.hypot(at.x - chest.x, at.y - chest.y);
    if (this.scene.textures.exists(key)) flier.scaleX = Math.max(flying.scale / 3, Math.min(flying.scale, way / (flying.head * flier.width)));
    flier.setDepth(depth).setRotation(Math.atan2(at.y - chest.y, at.x - chest.x));
    this.scene.tweens.add({
      targets: flier, ...at, duration: FLIGHT_MS,
      onComplete: () => {
        flier.destroy();
        this.flashOf(spell, at, depth);
      },
    });
    return FLIGHT_MS;
  }

  private flashOf(spell: Spell, at: Point, depth: number): void {
    this.flash(LIGHTS[spell], SPELLS[spell].mana > 8 ? 96 : 68, at, depth);
  }

  /** A light that spreads where something lands. */
  private flash(colour: number, size: number, { x, y }: Point, depth: number): void {
    const light = this.scene.add.image(x, y, SPOT).setDisplaySize(size, size).setTint(colour).setBlendMode('ADD').setDepth(depth);
    this.scene.tweens.add({ targets: light, alpha: 0, ...(!this.still.matches && { scale: light.scale * 1.5 }), duration: FLASH_MS, onComplete: () => light.destroy() });
  }

  private strike({ x, y }: Point, depth: number): void {
    const bolt = this.scene.add.graphics().setDepth(depth).setBlendMode('ADD');
    const points = Array.from({ length: BOLT.bends + 1 }, (_, i) => ({
      x: x + (i === BOLT.bends ? 0 : (Math.random() * 2 - 1) * BOLT.sway), y: y - BOLT.up * (1 - i / BOLT.bends),
    }));
    for (const [width, colour, alpha] of [[7, LIGHTS.lightning, 0.45], [2, 0xffffff, 1]] as const) {
      bolt.lineStyle(width, colour, alpha).beginPath().moveTo(points[0]!.x, points[0]!.y);
      for (const point of points.slice(1)) bolt.lineTo(point.x, point.y);
      bolt.strokePath();
    }
    this.scene.tweens.add({ targets: bolt, alpha: 0, duration: FLASH_MS, ease: 'Quad.easeIn', onComplete: () => bolt.destroy() });
  }
}

export function loadSpells(scene: Phaser.Scene): void {
  for (const spell of Object.keys(FLYING)) scene.load.image(`spell-${spell}`, `placeholder/spells/${spell}.png`);
}
