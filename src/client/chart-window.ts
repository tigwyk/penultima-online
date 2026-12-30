import type { Chart } from '../shared/charts.ts';
import type { Point } from '../shared/tiles.ts';
import { contains, type WorldMap } from '../shared/world-map.ts';
import type { ItemWindow } from './item-window.ts';
import { drawLand, type LandColours } from './land-picture.ts';

/** In pixels of the canvas, which the page shows at half that size. */
const SIDE = 800;
const PAPER = '#d9c797';
const INK = '#2b1d10';
const COLOURS: LandColours = {
  ground: { grass: '#b3b075', water: '#6f93a3', gravel: '#b9a987', dirt: '#d2ad74' },
  on: { tree: '#75814a', rock: '#8c8272' },
  paving: '#e4d6b0', building: '#7c4528',
};

/** Shows what is on a map, turned like the world on the screen, so that north is up. */
export class ChartWindow {
  /** Of the item that is shown, if any. */
  shown: number | null = null;
  private readonly window: ItemWindow;
  private readonly map: WorldMap;
  private readonly ownTile: () => Point;
  private readonly canvas = document.createElement('canvas');
  private readonly note = document.createElement('p');
  private readonly digButton = document.createElement('button');
  private chart: Chart | null = null;
  private land = document.createElement('canvas');
  private drawnFor = '';

  constructor(window: ItemWindow, map: WorldMap, ownTile: () => Point, dig: () => void) {
    this.window = window;
    this.map = map;
    this.ownTile = ownTile;
    this.canvas.width = this.canvas.height = SIDE;
    this.canvas.role = 'img';
    this.digButton.type = 'button';
    this.digButton.textContent = 'Dig where you stand';
    this.digButton.addEventListener('click', dig);
    window.content.className = 'chart';
    window.content.append(this.canvas, this.note, this.digButton);
    window.element.hidden = true;
  }

  show(id: number, name: string, chart: Chart): void {
    const isNew = this.shown !== id;
    this.shown = id;
    this.chart = chart;
    this.land = drawLand(this.map, { x: chart.x, y: chart.y, width: chart.size, height: chart.size }, COLOURS);
    this.drawnFor = '';
    this.digButton.hidden = !chart.cross;
    this.window.rename(name[0]!.toUpperCase() + name.slice(1));
    this.window.element.hidden = false;
    if (isNew) {
      this.window.openAt((window.innerWidth - this.window.element.offsetWidth) / 2, 12);
      this.window.raise();
      this.window.close.focus();
    }
    this.update();
  }

  close(): void {
    this.shown = null;
    if (this.window.element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.window.element.hidden = true;
  }

  /** Moves the dot with the character. Called every frame. */
  update(): void {
    if (this.shown === null || !this.chart) return;
    const { x, y, size, cross, of } = this.chart;
    const own = this.ownTile();
    const isInside = !cross && contains({ x, y, width: size, height: size }, own);
    const now = isInside ? `${own.x} ${own.y}` : 'none';
    if (now === this.drawnFor) return;
    this.drawnFor = now;
    this.note.textContent = cross ? `Treasure lies in ${of}. Dig within two tiles of the cross with a pickaxe.`
      : isInside ? 'North is up. The dot is you.' : 'North is up. You are not on this map.';
    this.canvas.ariaLabel = cross ? `A map of ${of} with a red cross` : `A map of ${of}`;

    const context = this.canvas.getContext('2d')!;
    const scale = SIDE / (2 * size);
    context.resetTransform();
    context.fillStyle = PAPER;
    context.fillRect(0, 0, SIDE, SIDE);
    context.setTransform(scale, scale, -scale, scale, SIDE / 2, 0);
    context.imageSmoothingEnabled = false;
    context.drawImage(this.land, 0, 0);
    context.resetTransform();
    const middleOf = (tile: Point) => {
      const [right, down] = [tile.x - x + 0.5, tile.y - y + 0.5];
      return { x: SIDE / 2 + (right - down) * scale, y: (right + down) * scale };
    };
    context.lineCap = 'round';
    if (cross) {
      const at = middleOf(cross);
      for (const [colour, width] of [[INK, 16], ['#d02418', 9]] as const) {
        context.strokeStyle = colour;
        context.lineWidth = width;
        context.beginPath();
        context.moveTo(at.x - 16, at.y - 16);
        context.lineTo(at.x + 16, at.y + 16);
        context.moveTo(at.x + 16, at.y - 16);
        context.lineTo(at.x - 16, at.y + 16);
        context.stroke();
      }
    } else if (isInside) {
      const at = middleOf(own);
      context.beginPath();
      context.arc(at.x, at.y, 11, 0, 2 * Math.PI);
      context.fillStyle = '#d02418';
      context.strokeStyle = INK;
      context.lineWidth = 5;
      context.fill();
      context.stroke();
    }
  }
}
