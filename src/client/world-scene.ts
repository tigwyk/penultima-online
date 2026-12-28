import Phaser from 'phaser';
import type { ServerMessage } from '../shared/protocol.ts';
import {
  TILE_HEIGHT, TILE_WIDTH, directionToward, tileToScreen, type Direction,
} from '../shared/tiles.ts';
import type { WorldMap } from '../shared/world-map.ts';
import { canStep } from '../shared/world.ts';
import type { Chat } from './chat.ts';
import type { Connection } from './connection.ts';
import { MapView } from './map-view.ts';
import { buildAtlas, loadTiles } from './tile-atlas.ts';
import { Follower, Walker, type Step } from './walker.ts';

const FRAME_SIZE = 128;
const FRAMES_PER_ROW = 15;
/** Where a character's feet meet the ground inside a frame. */
const FEET = { x: 64, y: 83 };
const SHEETS = { idle: 'Idle', walk: 'Walk', run: 'Run' };
const FRAME_RATES = { idle: 8, walk: 19, run: 25 };
/** A longer gap between frames, as in a hidden tab, does not count as walking time. */
const MAX_FRAME_MS = 250;
/** Characters are drawn about 43 pixels tall, which is small on a modern screen. */
const ZOOM = 2;
/** Where words appear above a character's feet, just over the head. */
const HEAD_HEIGHT = 48;
type Action = keyof typeof SHEETS;
type Welcome = Extract<ServerMessage, { type: 'welcome' }>;

export class WorldScene extends Phaser.Scene {
  private readonly connection: Connection;
  private readonly map: WorldMap;
  private readonly chat: Chat;
  private readonly id: number;
  private readonly name: string;
  private readonly walker: Walker;
  private readonly others = new Map<
    number, { name: string; mover: Follower; sprite: Phaser.GameObjects.Sprite }
  >();
  private readonly tint: number;
  private early: ServerMessage[] | null = [];
  private epoch = 0;
  private typing = false;
  private lastFrameAt = 0;
  private avatar!: Phaser.GameObjects.Sprite;
  private marker!: Phaser.GameObjects.Image;
  private mapView!: MapView;
  private keys!: Record<'W' | 'A' | 'S' | 'D' | 'SHIFT', Phaser.Input.Keyboard.Key>;
  private hasArt = false;

  constructor(connection: Connection, map: WorldMap, chat: Chat, welcome: Welcome) {
    super('world');
    const { id, name, tint, x, y, direction } = welcome;
    this.connection = connection;
    this.map = map;
    this.chat = chat;
    this.id = id;
    this.name = name;
    this.tint = tint;
    this.walker = new Walker({ x, y }, direction, (step) => {
      connection.send({ type: 'step', direction: step.direction, run: step.run, epoch: this.epoch });
    }, (tile, towards) => canStep(map, tile, towards));
  }

  /** Takes a message from the server; those that arrive while loading wait their turn. */
  receive(message: ServerMessage): void {
    if (this.early) {
      this.early.push(message);
      return;
    }
    switch (message.type) {
      case 'enter':
        this.others.set(message.id, {
          name: message.name,
          mover: new Follower({ x: message.x, y: message.y }, message.direction),
          sprite: this.addCharacter(message.tint),
        });
        break;
      case 'leave':
        this.others.get(message.id)?.sprite.destroy();
        this.others.delete(message.id);
        break;
      case 'step':
        this.others.get(message.id)?.mover.follow({ x: message.x, y: message.y }, message);
        break;
      case 'say': {
        const name = message.id === this.id ? this.name : this.others.get(message.id)?.name;
        if (name) this.chat.speech(message.id, name, message.text);
        break;
      }
      case 'unheard':
        this.chat.notice('You are talking too fast. Nobody heard that; wait a moment.');
        break;
      case 'correct':
        this.epoch = message.epoch;
        this.walker.correct({ x: message.x, y: message.y }, message.direction);
        break;
    }
  }

  /** While the player types, letters must not walk the character. */
  setTyping(typing: boolean): void {
    this.typing = typing;
    const keyboard = this.input?.keyboard; // missing until the scene has started, which calls this again
    if (!keyboard) return;
    keyboard.resetKeys();
    keyboard.enabled = !typing;
  }

  preload() {
    loadTiles(this, this.map);
    for (const [action, file] of Object.entries(SHEETS)) {
      this.load.spritesheet(action, `placeholder/player/${file}.png`, {
        frameWidth: FRAME_SIZE, frameHeight: FRAME_SIZE,
      });
    }
  }

  create() {
    this.drawTextures();
    buildAtlas(this, this.map);
    this.mapView = new MapView(this, this.map);
    this.marker = this.add.image(0, 0, 'marker').setDepth(-1);
    this.createAnimations();
    this.avatar = this.addCharacter(this.tint);

    this.keys = this.input.keyboard!.addKeys('W,A,S,D,SHIFT', false) as typeof this.keys;
    this.setTyping(this.typing);
    this.cameras.main.setZoom(ZOOM).startFollow(this.avatar, true);
    this.lastFrameAt = performance.now();
    // Once drawn, the camera's place is final for this frame, so the words cannot trail behind.
    this.events.on(Phaser.Scenes.Events.RENDER, () => this.chat.place((id) => this.headOf(id)));

    const early = this.early!;
    this.early = null;
    for (const message of early) this.receive(message);
  }

  override update() {
    // Real time, not Phaser's smoothed delta, or the client would drift from the server's clock.
    const now = performance.now();
    const delta = Math.min(now - this.lastFrameAt, MAX_FRAME_MS);
    this.lastFrameAt = now;

    this.walker.update(delta, this.readIntent());
    this.show(this.avatar, this.walker);
    const tile = tileToScreen(this.walker.tile);
    this.marker.setPosition(tile.x, tile.y);

    for (const { mover, sprite } of this.others.values()) {
      mover.update(delta);
      this.show(sprite, mover);
    }

    this.mapView.update(this.avatar, this.scale.width / ZOOM, this.scale.height / ZOOM, this.walker.tile);
  }

  private headOf(id: number) {
    const sprite = id === this.id ? this.avatar : this.others.get(id)?.sprite;
    if (!sprite) return null;
    const view = this.cameras.main.worldView;
    return { x: (sprite.x - view.x) * ZOOM, y: (sprite.y - HEAD_HEIGHT - view.y) * ZOOM };
  }

  private show(sprite: Phaser.GameObjects.Sprite, mover: Walker | Follower) {
    const at = tileToScreen(mover.position);
    sprite.setPosition(at.x, at.y).setDepth(at.y);
    if (this.hasArt) {
      const action: Action = !mover.moving ? 'idle' : mover.running ? 'run' : 'walk';
      sprite.play(`${action}-${mover.direction}`, true);
    }
  }

  private addCharacter(tint: number): Phaser.GameObjects.Sprite {
    const sprite = this.hasArt
      ? this.add.sprite(0, 0, 'idle').setDisplayOrigin(FEET.x, FEET.y)
      : this.add.sprite(0, 0, 'stand-in').setOrigin(0.5, 1);
    return sprite.setTint(Phaser.Display.Color.HSLToColor(tint / 360, 1, 0.85).color);
  }

  private readIntent(): Step | null {
    const direction = this.keyboardDirection() ?? this.pointerDirection();
    return direction === null ? null : { direction, run: this.keys.SHIFT.isDown };
  }

  private keyboardDirection(): Direction | null {
    const { W, A, S, D } = this.keys;
    const right = Number(D.isDown) - Number(A.isDown);
    const down = Number(S.isDown) - Number(W.isDown);
    return directionToward({ x: right * TILE_WIDTH, y: down * TILE_HEIGHT });
  }

  private pointerDirection(): Direction | null {
    const pointer = this.input.activePointer;
    if (!pointer.isDown) return null;
    const target = pointer.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
    const offset = { x: target.x - this.avatar.x, y: target.y - this.avatar.y };
    const onOwnTile =
      Math.abs(offset.x) / TILE_WIDTH + Math.abs(offset.y) / TILE_HEIGHT < 0.5;
    return onOwnTile ? null : directionToward(offset);
  }

  private createAnimations() {
    const actions = Object.keys(SHEETS) as Action[];
    this.hasArt = actions.every((action) => this.textures.exists(action));
    if (!this.hasArt) return;
    for (const action of actions) {
      for (let row = 0; row < 8; row++) {
        this.anims.create({
          key: `${action}-${row}`,
          frames: this.anims.generateFrameNumbers(action, {
            start: row * FRAMES_PER_ROW, end: (row + 1) * FRAMES_PER_ROW - 1,
          }),
          frameRate: FRAME_RATES[action],
          repeat: -1,
        });
      }
    }
  }

  private drawTextures() {
    const w = TILE_WIDTH;
    const h = TILE_HEIGHT;
    const bake = (key: string, height: number, draw: (g: Phaser.GameObjects.Graphics) => void) => {
      const g = this.make.graphics({}, false);
      draw(g);
      g.generateTexture(key, w, height);
      g.destroy();
    };
    bake('marker', h, (g) => g.lineStyle(2, 0xffe28a).strokePoints([
      new Phaser.Math.Vector2(w / 2, 0), new Phaser.Math.Vector2(w, h / 2),
      new Phaser.Math.Vector2(w / 2, h), new Phaser.Math.Vector2(0, h / 2),
    ], true, true));
    bake('stand-in', 44, (g) => g.fillStyle(0xffffff).fillEllipse(w / 2, 22, 20, 44));
  }
}
