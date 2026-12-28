import Phaser from 'phaser';
import { ITEM_KINDS, kindOf, type ItemKind, type ItemView, type Place } from '../shared/items.ts';
import { canWorkOn, type Source } from '../shared/gathering.ts';
import type { ClientMessage, Hindrance, Refusal, ServerMessage } from '../shared/protocol.ts';
import { ATTRIBUTES, SKILLS, type Attribute, type Sheet } from '../shared/skills.ts';
import {
  TILE_HEIGHT, TILE_WIDTH, directionToward, screenToTile, tileToScreen, type Direction, type Point,
} from '../shared/tiles.ts';
import { tilesIn, type WorldMap } from '../shared/world-map.ts';
import { canReach, canStep } from '../shared/world.ts';
import type { Chat } from './chat.ts';
import type { Connection } from './connection.ts';
import { Inventory } from './inventory.ts';
import { ART_SIZE, drawItem } from './item-art.ts';
import { MapView } from './map-view.ts';
import { buildAtlas, loadTiles } from './tile-atlas.ts';
import { Follower, Walker, type Step } from './walker.ts';

const FRAME_SIZE = 128;
const FRAMES_PER_ROW = 15;
/** Where a character's feet meet the ground inside a frame. */
const FEET = { x: 64, y: 83 };
const SHEETS = { idle: 'Idle', walk: 'Walk', run: 'Run', work: 'Attack1' };
const FRAME_RATES = { idle: 8, walk: 19, run: 25, work: 9 };
/** The later frames of this sheet have a large white slash drawn in. */
const WORK_FRAMES = 7;
const WORK_PAUSE_MS = 220;
/** A longer gap between frames, as in a hidden tab, does not count as walking time. */
const MAX_FRAME_MS = 250;
/** Characters are drawn about 43 pixels tall, which is small on a modern screen. */
const ZOOM = 2;
/** Where words appear above a character's feet, just over the head. */
const HEAD_HEIGHT = 48;
const REFUSALS: Record<Refusal, string> = {
  gone: 'That is no longer there.',
  far: 'That is too far away.',
  full: 'There is no room for that.',
  busy: 'You are moving things too fast.',
  inside: 'A bag cannot go inside itself.',
  deep: 'There are too many bags inside each other already.',
  worn: 'You must take off what you wear or hold there first.',
  unwearable: 'You cannot wear that.',
};
const HINDRANCES: Record<Hindrance, string> = {
  tool: 'You no longer have the tool for that.',
  target: 'That tool does not work on that.',
  far: 'That is too far away. Stand next to it.',
  empty: 'There is nothing left here for now. Try somewhere else; it grows back.',
  heavy: 'You are carrying too much to go on. Drop something first.',
};
/** How far rocks and trees reach around the centre of their tile, for clicking on them. */
const SOURCE_SIZES: Record<Source, { side: number; up: number; down: number }> = {
  rock: { side: 30, up: 40, down: 16 }, tree: { side: 30, up: 95, down: 12 },
};
type Action = keyof typeof SHEETS;
type OnGround = Extract<Place, { in: 'ground' }>;
interface GroundItem {
  item: ItemView & { place: OnGround };
  image: Phaser.GameObjects.Image;
}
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
  /** Which way those who work are facing, by their id. */
  private readonly working = new Map<number, Direction>();
  /** What lies on the ground in view. */
  private readonly items = new Map<number, GroundItem>();
  private readonly tint: number;
  private early: ServerMessage[] | null = [];
  private epoch = 0;
  private typing = false;
  private dragging = false;
  /** Sent on arrival, before anything that changes it. */
  private sheet!: Sheet;
  private burden = { weight: 0, limit: Infinity };
  /** Set from asking for something that may be too heavy until the server has answered. */
  private maybeHeavy = false;
  private stuck = false;
  private lastFrameAt = 0;
  private avatar!: Phaser.GameObjects.Sprite;
  private marker!: Phaser.GameObjects.Image;
  private mapView!: MapView;
  private inventory!: Inventory;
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
        if (message.working) this.working.set(message.id, message.direction);
        break;
      case 'leave':
        this.others.get(message.id)?.sprite.destroy();
        this.others.delete(message.id);
        this.working.delete(message.id);
        break;
      case 'work':
        this.working.set(message.id, message.direction);
        break;
      case 'rest':
        this.working.delete(message.id);
        if (message.reason) this.chat.notice(HINDRANCES[message.reason]);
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
      case 'items':
        for (const item of message.items) this.showItem(item);
        break;
      case 'gone':
        for (const id of message.ids) this.removeItem(id);
        break;
      case 'opened':
        this.inventory.opened(message.id, message.items);
        break;
      case 'closed':
        for (const id of message.ids) this.inventory.closed(id);
        break;
      case 'sheet':
        this.sheet = message;
        this.inventory.showSheet(message, message.template);
        break;
      case 'risen': {
        const { skills, attributes } = this.sheet;
        const { what, value } = message;
        if (what in SKILLS) {
          const skill = what as keyof typeof SKILLS;
          skills[skill] = value;
          this.chat.notice(`Your ${SKILLS[skill].name} rises to ${(value / 10).toFixed(1)}.`);
        } else {
          attributes[what as Attribute] = value;
          this.chat.notice(`Your ${ATTRIBUTES[what as Attribute]} rises to ${value}.`);
        }
        this.inventory.showSheet(this.sheet);
        break;
      }
      case 'load':
        this.burden = message;
        this.maybeHeavy = false;
        this.inventory.showLoad(message.weight, message.limit);
        break;
      case 'refused':
        this.maybeHeavy = false;
        this.chat.notice(REFUSALS[message.reason]);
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
    this.inventory = this.addInventory();
    this.events.once(Phaser.Scenes.Events.DESTROY, () => this.inventory.destroy());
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
    this.show(this.avatar, this.walker, this.id);
    const tile = tileToScreen(this.walker.tile);
    this.marker.setPosition(tile.x, tile.y);

    for (const [id, { mover, sprite }] of this.others) {
      mover.update(delta);
      this.show(sprite, mover, id);
    }

    this.mapView.update(this.avatar, this.scale.width / ZOOM, this.scale.height / ZOOM, this.walker.tile);
    this.inventory.hover();
  }

  private addInventory(): Inventory {
    const worldAt = ({ x, y }: Point) => {
      const box = this.game.canvas.getBoundingClientRect();
      return this.cameras.main.getWorldPoint(x - box.left, y - box.top);
    };
    const reachable = ({ place }: ItemView) =>
      place.in === 'ground' && canReach(this.map, this.walker.tile, place);
    return new Inventory(this.game.canvas, {
      itemAt: (screen) => this.itemAt(worldAt(screen)),
      tileAt: (screen) => {
        const { x, y } = screenToTile(worldAt(screen));
        return { x: Math.round(x), y: Math.round(y) };
      },
      canReach: reachable,
      itemsAtHand: () => {
        const { x, y } = this.walker.tile;
        const away = ({ item: { place } }: GroundItem) => Math.hypot(place.x - x, place.y - y);
        return [...this.items.values()].filter(({ item }) => reachable(item))
          .sort((a, b) => away(a) - away(b)).map(({ item }) => item);
      },
      ownTile: () => this.walker.tile,
      targetAt: (source, screen) => {
        const point = worldAt(screen);
        const { side, up, down } = SOURCE_SIZES[source];
        const found = this.sourcesAtHand(source).find((tile) => {
          const at = tileToScreen(tile);
          return Math.abs(point.x - at.x) <= side && point.y >= at.y - up && point.y <= at.y + down;
        });
        const { x, y } = screenToTile(point);
        const { size } = this.map;
        const within = (value: number) => Math.max(0, Math.min(size - 1, Math.round(value)));
        return found ?? { x: within(x), y: within(y) };
      },
      targetAtHand: (source) => {
        const { x, y } = this.walker.tile;
        const away = (tile: Point) => Math.hypot(tile.x - x, tile.y - y);
        return this.sourcesAtHand(source).sort((a, b) => away(a) - away(b))[0] ?? null;
      },
      setDragging: (dragging) => { this.dragging = dragging; },
      setTyping: (typing) => this.setTyping(typing),
      notice: (text) => this.chat.notice(text),
    }, (message) => {
      if (message.type === 'move') this.maybeHeavy ||= this.mayOverload(message);
      this.connection.send(message);
    });
  }

  /** Every rock or tree the character can work on from here, the frontmost first. */
  private sourcesAtHand(source: Source): Point[] {
    const { x, y } = this.walker.tile;
    return tilesIn({ x: x - 2, y: y - 2, width: 5, height: 5 })
      .filter((tile) => this.map.sourceAt(tile) === source && canWorkOn(this.map, this.walker.tile, tile))
      .sort((a, b) => (b.x + b.y) - (a.x + a.y));
  }

  /** Whether the character may be unable to walk after a move, so that walking on must wait for the answer. */
  private mayOverload({ id, amount, to }: ClientMessage & { type: 'move' }): boolean {
    if (to.in === 'ground') return false;
    const item = this.items.get(id)?.item ?? this.inventory.get(id);
    // What is in a bag, and so its weight, is not known here.
    return !item || kindOf(item).bag === true
      || this.burden.weight + amount * kindOf(item).weight > this.burden.limit;
  }

  private showItem(item: ItemView): void {
    const { place } = item;
    if (place.in !== 'ground') {
      this.removeFromGround(item.id);
      this.inventory.show(item);
      return;
    }
    this.removeItem(item.id);
    const at = tileToScreen(place);
    // Spread a little by id, so that several items on one tile can be told apart.
    const image = this.add.image(
      at.x + ((item.id * 7) % 5 - 2) * 4, at.y + ((item.id * 3) % 5 - 2) * 2, `item-${item.kind}`,
    ).setDepth(at.y - 0.5);
    this.items.set(item.id, { item: { ...item, place }, image });
  }

  private removeItem(id: number): void {
    this.inventory.remove(id);
    this.removeFromGround(id);
  }

  private removeFromGround(id: number): void {
    this.items.get(id)?.image.destroy();
    this.items.delete(id);
  }

  /** The item drawn at a point of the world, the frontmost first. Those under a roof cannot be seen. */
  private itemAt({ x, y }: Point): ItemView | null {
    const building = this.map.buildingAt(this.walker.tile);
    let found: GroundItem | null = null;
    for (const entry of this.items.values()) {
      const { item, image } = entry;
      if (Math.abs(image.x - x) > ART_SIZE / 2 || Math.abs(image.y - y) > ART_SIZE / 2) continue;
      const roof = this.map.buildingAt(item.place);
      if (roof && roof !== building) continue;
      if (!found || image.depth >= found.image.depth) found = entry;
    }
    return found?.item ?? null;
  }

  private headOf(id: number) {
    const sprite = id === this.id ? this.avatar : this.others.get(id)?.sprite;
    if (!sprite) return null;
    const view = this.cameras.main.worldView;
    return { x: (sprite.x - view.x) * ZOOM, y: (sprite.y - HEAD_HEIGHT - view.y) * ZOOM };
  }

  private show(sprite: Phaser.GameObjects.Sprite, mover: Walker | Follower, id: number) {
    const at = tileToScreen(mover.position);
    sprite.setPosition(at.x, at.y).setDepth(at.y);
    if (this.hasArt) {
      const facing = this.working.get(id);
      const works = facing !== undefined && !mover.moving;
      if (works) mover.direction = facing;
      const action: Action = works ? 'work' : !mover.moving ? 'idle' : mover.running ? 'run' : 'walk';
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
    const heavy = this.burden.weight > this.burden.limit;
    const stuck = direction !== null && heavy;
    if (stuck && !this.stuck) {
      this.chat.notice('You are carrying too much to walk. Drop something first.');
    }
    this.stuck = stuck;
    if (direction === null || heavy || this.maybeHeavy) return null;
    return { direction, run: this.keys.SHIFT.isDown };
  }

  private keyboardDirection(): Direction | null {
    const { W, A, S, D } = this.keys;
    const right = Number(D.isDown) - Number(A.isDown);
    const down = Number(S.isDown) - Number(W.isDown);
    return directionToward({ x: right * TILE_WIDTH, y: down * TILE_HEIGHT });
  }

  private pointerDirection(): Direction | null {
    const pointer = this.input.activePointer;
    if (!pointer.isDown || this.dragging) return null;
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
            start: row * FRAMES_PER_ROW,
            end: row * FRAMES_PER_ROW + (action === 'work' ? WORK_FRAMES : FRAMES_PER_ROW) - 1,
          }),
          frameRate: FRAME_RATES[action],
          repeatDelay: action === 'work' ? WORK_PAUSE_MS : 0,
          repeat: -1,
        });
      }
    }
  }

  private drawTextures() {
    for (const kind of Object.keys(ITEM_KINDS) as ItemKind[]) {
      this.textures.addCanvas(`item-${kind}`, drawItem(kind));
    }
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
