import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ItemKind } from '../shared/items.ts';
import { ART_SIZE, drawItem, EDGE } from './item-art.ts';

/** A canvas that remembers the colour of each pixel. */
class Canvas {
  width = 0;
  height = 0;
  className = '';
  fillStyle = '';
  readonly pixels = new Map<string, string>();
  getContext() { return this; }
  fillRect(x: number, y: number) { this.pixels.set(`${x},${y}`, this.fillStyle); }
  drawImage(from: Canvas, left: number, top: number) {
    for (const [at, colour] of from.pixels) {
      const [x, y] = at.split(',').map(Number) as [number, number];
      this.pixels.set(`${x + left},${y + top}`, colour);
    }
  }
}
beforeEach(() => { vi.stubGlobal('document', { createElement: () => new Canvas() }); });
afterEach(() => { vi.unstubAllGlobals(); });

const draw = (kind: ItemKind, magic: boolean) => drawItem({ kind, ...(magic && { properties: { damage: 1 } }) }) as unknown as Canvas;
const SIDE = ART_SIZE + 2;

test('a plain item has no edge', () => {
  const { width, height, className, pixels } = draw('sword', false);
  expect([width, height, className]).toEqual([ART_SIZE, ART_SIZE, '']);
  expect([...pixels.values()].filter((colour) => EDGE.includes(colour))).toEqual([]);
});

test.each<ItemKind>(['sword', 'heater', 'platetunic'])('a magic %s has an edge right around it in every picture', (kind) => {
  const plain = draw(kind, false).pixels;
  const magic = draw(kind, true);
  expect([magic.width, magic.height]).toEqual([SIDE * EDGE.length, SIDE]);
  const has = (x: number, y: number) => plain.has(`${x},${y}`);
  for (let step = 0; step < EDGE.length; step++) {
    for (let y = -1; y <= ART_SIZE; y++) {
      for (let x = -1; x <= ART_SIZE; x++) {
        const colour = magic.pixels.get(`${step * SIDE + x + 1},${y + 1}`);
        if (has(x, y)) expect(colour).toBe(plain.get(`${x},${y}`));
        else if (has(x - 1, y) || has(x + 1, y) || has(x, y - 1) || has(x, y + 1)) expect(EDGE).toContain(colour);
        else expect(colour).toBeUndefined();
      }
    }
  }
});

test('the colours of the edge move along it, and come round again', () => {
  const { pixels } = draw('platetunic', true);
  const first = [...pixels].filter(([at, colour]) => Number(at.split(',')[0]) < SIDE && EDGE.includes(colour));
  expect(first.length).toBeGreaterThan(20);
  for (const [at, colour] of first) {
    const [x, y] = at.split(',').map(Number) as [number, number];
    const seen = EDGE.map((_, step) => pixels.get(`${step * SIDE + x},${y}`));
    expect(seen[0]).toBe(colour);
    expect([...seen].sort()).toEqual([...EDGE].sort());
    for (const [step, now] of seen.entries()) expect(now).not.toBe(seen[(step + 1) % EDGE.length]);
  }
});
