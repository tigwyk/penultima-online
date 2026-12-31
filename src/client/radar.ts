import { areaOf, type Land } from '../shared/houses.ts';
import type { Point } from '../shared/tiles.ts';
import type { WorldMap } from '../shared/world-map.ts';
import { isLawless } from '../shared/lawless.ts';
import { raise } from './item-window.ts';
import { drawLand, type LandColours } from './land-picture.ts';

/** In pixels of the canvas, which the page shows at half that size. */
const SIDE = 344;
/** How many tiles it reaches in each direction. */
const REACH = [25, 50, 100];
/** Between it and the edge of the screen, or the backpack. */
const GAP = 12;
const KEY = 'radar';
/** Laid over the Lawless Lands. */
const LAWLESS = '#d0301e59';
const COLOURS: LandColours = {
  ground: { grass: '#4c6b2c', water: '#1f4a66', gravel: '#77705f', dirt: '#8a6b41' },
  on: { tree: '#2c4a1e', rock: '#57524a' },
  paving: '#a39a86', building: '#8c4a2b',
};

interface Settings {
  open: boolean;
  /** Which of `REACH`. */
  zoom: number;
  /** Where the player has put it, if anywhere. */
  at: Point | null;
}

export const START = { zoom: 1, at: null };

/** Reads what the browser remembers. Anything may be in there. */
export function settingsFrom(saved: string | null, isPhone: boolean): Settings {
  let read: Partial<Settings> | null = null;
  try {
    read = JSON.parse(saved ?? 'null');
  } catch { /* As if there were nothing. */ }
  const { open, zoom, at } = read ?? {};
  return {
    open: typeof open === 'boolean' ? open : !isPhone,
    zoom: REACH[zoom!] ? zoom! : START.zoom,
    at: Number.isFinite(at?.x) && Number.isFinite(at?.y) ? { x: at!.x, y: at!.y } : START.at,
  };
}

/** Numbers the parts of the map that empty ground keeps apart, such as the land and the crypt. Empty ground is 0. */
export function placesOf(map: WorldMap): Uint8Array {
  const { size } = map;
  const { tiles } = map.layers.find(({ name }) => name === 'ground')!;
  const places = new Uint8Array(size * size);
  let place = 0;
  for (const start of places.keys()) {
    if (!tiles[start] || places[start]) continue;
    places[start] = ++place;
    const waiting = [start];
    for (let at; (at = waiting.pop()) !== undefined;) {
      const x = at % size;
      for (const next of [x > 0 ? at - 1 : -1, x < size - 1 ? at + 1 : -1, at - size, at + size]) {
        if (!tiles[next] || places[next]) continue;
        places[next] = place;
        waiting.push(next);
      }
    }
  }
  return places;
}

/** Whether any of the Lawless Lands is among what the radar shows. Close enough for a word: it looks at every third tile. */
export function showsLawless(map: WorldMap, places: Uint8Array, at: Point, reach: number): boolean {
  const { size } = map;
  const indexOf = ({ x, y }: Point) => y * size + x;
  for (let dy = -reach; dy <= reach; dy += 3) {
    for (let dx = -reach; dx <= reach; dx += 3) {
      const tile = { x: at.x + dx, y: at.y + dy };
      if (Math.hypot(dx, dy) > reach || tile.x < 0 || tile.y < 0 || tile.x >= size || tile.y >= size) continue;
      if (places[indexOf(tile)] === places[indexOf(at)] && isLawless(map, tile)) return true;
    }
  }
  return false;
}

/** The land around the player from above, turned like the world on the screen, so that north is up. */
export class Radar {
  private readonly element = document.createElement('section');
  private readonly canvas = document.createElement('canvas');
  private readonly closer = document.createElement('button');
  private readonly wider = document.createElement('button');
  private readonly caption = document.createElement('p');
  /** For which tile and reach the caption is right. */
  private captioned = '';
  private readonly land: Land<WorldMap>;
  private readonly ownPosition: () => Point;
  /** Where its left upper corner goes until the player moves it. */
  private readonly usual: () => Point;
  private readonly settings = settingsFrom(localStorage.getItem(KEY), window.innerWidth <= 600);
  private readonly places: Uint8Array;
  /** The picture of each place, made on the first visit. */
  private readonly pictures = new Map<number, HTMLCanvasElement>();

  constructor(root: HTMLElement, land: Land<WorldMap>, ownPosition: () => Point, usual: (width: number) => Point, signal: AbortSignal) {
    this.land = land;
    this.ownPosition = ownPosition;
    this.places = placesOf(land.map);
    const { element, canvas, closer, wider } = this;
    this.usual = () => usual(element.offsetWidth + GAP);
    element.className = 'radar';
    element.ariaLabel = 'Radar';
    canvas.width = canvas.height = SIDE;
    canvas.role = 'img';
    canvas.ariaLabel = 'The land around you, with north up';
    for (const [button, sign, label, change] of [[closer, '+', 'Closer', -1], [wider, '−', 'Wider', 1]] as const) {
      button.type = 'button';
      button.textContent = sign;
      button.ariaLabel = label;
      button.className = label.toLowerCase();
      // Or the button would keep the keyboard, and Enter would press it again instead of opening the chat.
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => {
        this.settings.zoom = Math.max(0, Math.min(REACH.length - 1, this.settings.zoom + change));
        this.changed();
      });
    }
    this.caption.textContent = 'Red: Lawless Lands';
    this.caption.hidden = true;
    element.append(canvas, closer, wider, this.caption);
    root.append(element);
    this.letDrag();
    window.addEventListener('resize', () => this.place(), { signal });
    this.changed();
  }

  toggle(): void {
    this.settings.open = !this.settings.open;
    this.changed();
    if (this.settings.open) raise(this.element);
  }

  /** Called every frame. */
  update(): void {
    if (!this.settings.open) return;
    const own = this.ownPosition();
    const { size } = this.land;
    const placeAt = ({ x, y }: Point) => this.places[Math.round(y) * size + Math.round(x)]!;
    const place = placeAt(own);
    if (!this.pictures.has(place)) {
      const picture = drawLand(this.land.map, { x: 0, y: 0, width: size, height: size }, COLOURS, (at) => this.places[at] === place);
      const pen = picture.getContext('2d')!;
      pen.fillStyle = LAWLESS;
      this.places.forEach((one, at) => {
        const tile = { x: at % size, y: Math.floor(at / size) };
        if (one === place && isLawless(this.land.map, tile)) pen.fillRect(tile.x, tile.y, 1, 1);
      });
      this.pictures.set(place, picture);
    }
    const tile = { x: Math.round(own.x), y: Math.round(own.y) };
    const reach = REACH[this.settings.zoom]!;
    if (this.captioned !== (this.captioned = `${tile.x} ${tile.y} ${reach}`)) this.caption.hidden = !showsLawless(this.land.map, this.places, tile, reach);
    const context = this.canvas.getContext('2d')!;
    const half = SIDE / 2;
    context.resetTransform();
    context.clearRect(0, 0, SIDE, SIDE);
    // The middle of a tile is half a tile further than its corner.
    const [x, y] = [own.x + 0.5, own.y + 0.5];
    const scale = half / REACH[this.settings.zoom]! / Math.SQRT2;
    context.setTransform(scale, scale, -scale, scale, half - (x - y) * scale, half - (x + y) * scale);
    context.imageSmoothingEnabled = false;
    context.drawImage(this.pictures.get(place)!, 0, 0);
    context.fillStyle = COLOURS.building;
    for (const house of this.land.houses.values()) {
      if (placeAt(house) !== place) continue;
      const { x: left, y: top, width, height } = areaOf(house);
      context.fillRect(left, top, width, height);
    }
    context.resetTransform();
    context.beginPath();
    context.arc(half, half, 8, 0, 2 * Math.PI);
    context.fillStyle = '#3fe04a';
    context.strokeStyle = '#0c2a0d';
    context.lineWidth = 3;
    context.fill();
    context.stroke();
  }

  private changed(): void {
    const { zoom, open } = this.settings;
    this.closer.ariaDisabled = String(zoom === 0);
    this.wider.ariaDisabled = String(zoom === REACH.length - 1);
    this.element.hidden = !open;
    this.place();
    localStorage.setItem(KEY, JSON.stringify(this.settings));
  }

  /** All of it stays on the screen. What the player chose is kept for when there is room again. */
  private place(): void {
    if (!this.settings.open) return; // it has no size then
    const { x, y } = this.settings.at ?? this.usual();
    const { offsetWidth, offsetHeight, style } = this.element;
    style.left = `${Math.max(0, Math.min(window.innerWidth - offsetWidth, x))}px`;
    style.top = `${Math.max(0, Math.min(window.innerHeight - offsetHeight, y))}px`;
  }

  private letDrag(): void {
    const { canvas, element } = this;
    let grip: Point | null = null;
    canvas.addEventListener('pointerdown', (event) => {
      raise(element);
      if (event.button !== 0) return;
      const box = element.getBoundingClientRect();
      grip = { x: event.clientX - box.left, y: event.clientY - box.top };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!grip) return;
      this.settings.at = { x: event.clientX - grip.x, y: event.clientY - grip.y };
      this.place();
    });
    canvas.addEventListener('lostpointercapture', () => {
      grip = null;
      this.changed();
    });
  }
}
