import Phaser from 'phaser';
import { LOOKS, type Looks } from '../shared/looks.ts';
import type { Direction, Point } from '../shared/tiles.ts';

/** The pieces that people are drawn from, gathered by scripts/copy-figures.ts. */
export const PIECES = { picture: 'placeholder/player/pieces.png', places: 'placeholder/player/pieces.json' };
/** For each piece and sheet, its frames: x, y, width and height in the picture, and left and top in a frame of 128 pixels. */
export type Places = Record<string, Record<string, [x: number, y: number, width: number, height: number, left: number, top: number][]>>;
export interface Layer {
  piece: string;
  /** The pieces are grey and multiplied by this. */
  colour: number;
}
export const FRAMES_PER_ROW = 15;
/** The texture with all pieces. Frame 3 of standing still is called `NakedBody/Idle/3`. */
export const PEOPLE = 'player-pieces';
export const BODY = 'NakedBody';
const FRAME = 128;

const HAIR: Record<Looks['hair'], string | null> = { bald: null, short: 'Head10', swept: 'Head9', shoulder: 'Head23', long: 'Head12', wild: 'Head24' };
const TOPS: Record<Looks['top'], string> = { tunic: 'Chest10', shirt: 'Chest9', coat: 'Chest13', robe: 'Chest14' };
const LEGS: Record<Looks['legs'], string> = { trousers: 'Legs1', wide: 'Legs3' };
const WEAPON = { piece: 'Melee5', colour: 0xb0a078 };
const SHIELD = { piece: 'Shield1', colour: 0xa87858 };
/** Only has frames for shooting, in which the other two have none. */
const BOW = { piece: 'Ranged7', colour: 0x8a5a38 };
/** The directions in which the shield is nearer to the viewer than the weapon. */
const SHIELD_IN_FRONT: readonly Direction[] = [3, 4, 5, 6];

/** What to draw for someone, from the back to the front, in the order that the pack was made for. */
export function layersOf(looks: Looks, direction: Direction): Layer[] {
  const hairColour = LOOKS.hairColour[looks.hairColour];
  const hair = HAIR[looks.hair];
  return [
    { piece: 'Shadow', colour: 0xffffff },
    { piece: BODY, colour: LOOKS.skin[looks.skin] },
    { piece: 'Shoes2', colour: 0x9a6844 },
    { piece: LEGS[looks.legs], colour: LOOKS.dye[looks.legsDye] },
    { piece: TOPS[looks.top], colour: LOOKS.dye[looks.topDye] },
    ...(SHIELD_IN_FRONT.includes(direction) ? [WEAPON, SHIELD] : [SHIELD, WEAPON]),
    BOW,
    ...(looks.beard === 'full' ? [{ piece: 'Head2', colour: hairColour }] : []),
    ...(hair ? [{ piece: hair, colour: hairColour }] : []),
  ];
}

/** Cuts the loaded picture into the frames of all pieces. */
export function cutPieces(scene: Phaser.Scene, places: Places): void {
  const texture = scene.textures.get(PEOPLE);
  for (const [piece, sheets] of Object.entries(places)) {
    for (const [sheet, frames] of Object.entries(sheets)) {
      frames.forEach(([x, y, width, height, left, top], i) => {
        if (width > 0) texture.add(`${piece}/${sheet}/${i}`, 0, x, y, width, height)!.setTrim(FRAME, FRAME, left, top, width, height);
      });
    }
  }
}

/** Phaser calls these with the sprite as an argument, not as `this`. */
type Draw = (renderer: unknown, sprite: PersonSprite, ...rest: unknown[]) => void;
const base = Phaser.GameObjects.Sprite.prototype as unknown as { renderWebGL: Draw; renderCanvas: Draw };

/** A person. It is animated as its body, and draws its other layers in the same frame and at the same place. */
export class PersonSprite extends Phaser.GameObjects.Sprite {
  private readonly layers: Layer[][];

  constructor(scene: Phaser.Scene, looks: Looks) {
    super(scene, 0, 0, PEOPLE, `${BODY}/Idle/0`);
    this.layers = Array.from({ length: 8 }, (_, direction) => layersOf(looks, direction as Direction));
    scene.add.existing(this);
  }

  renderWebGL(...given: Parameters<Draw>): void {
    given[1].drawLayers(base.renderWebGL, given);
  }

  renderCanvas(...given: Parameters<Draw>): void {
    given[1].drawLayers(base.renderCanvas, given);
  }

  private drawLayers(draw: Draw, given: Parameters<Draw>): void {
    const { frame, tintTopLeft: tint } = this;
    const [, sheet, index] = frame.name.split('/');
    for (const { piece, colour } of this.layers[Math.floor(Number(index) / FRAMES_PER_ROW)]!) {
      const name = `${piece}/${sheet}/${index}`;
      if (!this.texture.has(name)) continue; // nothing of this piece is to be seen in this frame
      this.frame = this.texture.get(name);
      this.setTint(multiply(colour, tint));
      draw(...given);
    }
    this.frame = frame;
    this.setTint(tint);
  }
}

function multiply(one: number, other: number): number {
  const channel = (shift: number) => Math.round((((one >> shift) & 0xff) * ((other >> shift) & 0xff)) / 0xff) << shift;
  return channel(16) | channel(8) | channel(0);
}

/** Draws someone who stands still on a canvas, as the world does. `corner` is the point of the frame to begin at. */
export function drawPerson(
  context: CanvasRenderingContext2D, picture: CanvasImageSource, places: Places, looks: Looks, direction: Direction, corner: Point,
): void {
  const { width, height } = context.canvas;
  const scratch = new OffscreenCanvas(width, height);
  const pen = scratch.getContext('2d')!;
  context.clearRect(0, 0, width, height);
  for (const { piece, colour } of layersOf(looks, direction)) {
    const place = places[piece]?.Idle?.[direction * FRAMES_PER_ROW];
    if (!place?.[2]) continue; // nothing of this piece is to be seen
    const [x, y, w, h, left, top] = place;
    const drawPiece = () => pen.drawImage(picture, x, y, w, h, left - corner.x, top - corner.y, w, h);
    pen.globalCompositeOperation = 'source-over';
    pen.clearRect(0, 0, width, height);
    drawPiece();
    pen.globalCompositeOperation = 'multiply';
    pen.fillStyle = cssOf(colour);
    pen.fillRect(0, 0, width, height);
    pen.globalCompositeOperation = 'destination-in';
    drawPiece();
    context.drawImage(scratch, 0, 0);
  }
}

export function cssOf(colour: number): string {
  return `#${colour.toString(16).padStart(6, '0')}`;
}
