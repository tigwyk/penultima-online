/** The pointers of the mouse. Each says what a click would do; without the purchased art the browser's own are shown. */
import { STEPS, tileToScreen, type Direction } from '../shared/tiles.ts';

/** The spot in each picture that clicks, and what the browser shows if there is no picture. */
const CURSORS = {
  arrow: [0, 0, 'default'],
  point: [5, 1, 'pointer'],
  bones: [5, 1, 'pointer'],
  grab: [16, 16, 'grab'],
  hold: [16, 16, 'grabbing'],
  look: [10, 10, 'pointer'],
  heavy: [16, 16, 'not-allowed'],
  attack: [1, 1, 'pointer'],
  shoot: [4, 4, 'pointer'],
  aim: [16, 16, 'crosshair'],
  mine: [4, 4, 'crosshair'],
  chop: [4, 4, 'crosshair'],
  smelt: [16, 16, 'crosshair'],
  heal: [16, 16, 'crosshair'],
  cast: [2, 2, 'crosshair'],
  smith: [4, 4, 'pointer'],
  shop: [16, 16, 'pointer'],
  trade: [16, 16, 'default'],
} as const satisfies Record<string, [x: number, y: number, fallback: string]>;
export type Cursor = keyof typeof CURSORS;
type Hand = 'point' | 'bones';

const SIZE = 32;
/** Turned at this many times the size, so that the slanted ones do not get ragged. */
const FINE = 8;

const turned: Record<Hand, string[]> = { point: [], bones: [] };

/** As the value of a CSS `cursor`. */
export function cursor(name: Cursor): string {
  const [x, y, fallback] = CURSORS[name];
  return `url("${pictureOf(name)}") ${x} ${y}, ${fallback}`;
}

/** A hand that points the way the character would walk. */
export function walkCursor(direction: Direction, hand: Hand): string {
  return turned[hand][direction] ?? 'default';
}

/** Gives the page's own styles their pointers and prepares the turned hands. */
export function loadCursors(): void {
  for (const name of ['arrow', 'point', 'grab', 'hold'] as const) {
    document.documentElement.style.setProperty(`--${name}`, cursor(name));
  }
  for (const hand of ['point', 'bones'] as const) {
    turn(hand).catch(() => {}); // no purchased art: the browser's own pointer stays
  }
}

function pictureOf(name: Cursor): string {
  return new URL(`placeholder/cursors/${name}.png`, document.baseURI).href;
}

/** The picture points up and to the left. Draws it pointing each of the eight ways, its fingertip at the edge. */
async function turn(hand: Hand): Promise<void> {
  const picture = new Image();
  picture.src = pictureOf(hand);
  await picture.decode();
  const [tipX, tipY] = CURSORS[hand];
  turned[hand] = STEPS.map((step) => {
    const way = tileToScreen(step);
    const [right, down] = [Math.sign(way.x), Math.sign(way.y)];
    const [x, y] = [right, down].map((side) => Math.round((SIZE - 1) / 2 * (1 + side))) as [number, number];

    const [fine, paint] = canvas(SIZE * FINE);
    paint.imageSmoothingEnabled = false;
    paint.scale(FINE, FINE);
    paint.translate(x + 0.5, y + 0.5);
    paint.rotate(Math.atan2(down, right) + Math.PI * 3 / 4);
    paint.drawImage(picture, -tipX - 0.5, -tipY - 0.5);

    const [small, finish] = canvas(SIZE);
    finish.imageSmoothingQuality = 'high';
    finish.drawImage(fine, 0, 0, SIZE, SIZE);
    return `url("${small.toDataURL()}") ${x} ${y}, default`;
  });
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = element.height = size;
  return [element, element.getContext('2d')!];
}
