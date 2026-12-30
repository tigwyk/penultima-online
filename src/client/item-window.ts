import type { Point } from '../shared/tiles.ts';

/** How much of a window always stays on the screen. */
const GRAB_PIXELS = 40;

/** A window that can be moved by its title and closed. */
export class ItemWindow {
  readonly element = document.createElement('section');
  readonly content = document.createElement('div');
  readonly heading = document.createElement('h2');
  readonly close = document.createElement('button');

  constructor(root: HTMLElement, title: string, onClose: () => void, signal: AbortSignal) {
    const header = document.createElement('header');
    const { close, heading } = this;
    this.element.className = 'window';
    close.type = 'button';
    close.className = 'close';
    close.textContent = '✕';
    this.rename(title);
    close.addEventListener('click', onClose);
    header.append(heading, close);
    this.element.append(header, this.content);
    root.append(this.element);
    this.raise();
    this.element.addEventListener('pointerdown', () => this.raise());

    let grip: Point | null = null;
    header.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.target === close) return;
      const box = this.element.getBoundingClientRect();
      grip = { x: event.clientX - box.left, y: event.clientY - box.top };
    });
    window.addEventListener('pointermove', (event) => {
      if (grip) this.moveTo(event.clientX - grip.x, event.clientY - grip.y);
    }, { signal });
    for (const end of ['pointerup', 'pointercancel'] as const) {
      window.addEventListener(end, () => { grip = null; }, { signal });
    }

    let { innerWidth: before } = window;
    window.addEventListener('resize', () => {
      const { innerWidth, innerHeight } = window;
      const { offsetWidth, offsetHeight, style } = this.element; // no size while hidden
      const left = parseFloat(style.left) || 0;
      // What was in the right third stays as far from the right edge.
      const moved = left + offsetWidth / 2 > before * 2 / 3 ? left + innerWidth - before : left;
      before = innerWidth;
      this.moveTo(Math.max(0, Math.min(innerWidth - offsetWidth, moved)), Math.min(innerHeight - offsetHeight, parseFloat(style.top) || 0));
    }, { signal });
  }

  rename(title: string): void {
    this.element.ariaLabel = title;
    this.heading.textContent = title;
    this.close.ariaLabel = `Close ${title.toLowerCase()}`;
  }

  /** Moves it there, or as near as it fits on a narrow screen. */
  openAt(x: number, y: number): void {
    this.moveTo(Math.max(0, Math.min(window.innerWidth - this.element.offsetWidth, x)), y);
  }

  moveTo(x: number, y: number): void {
    const { innerWidth, innerHeight } = window;
    const left = Math.max(GRAB_PIXELS - this.element.offsetWidth, Math.min(innerWidth - GRAB_PIXELS, x));
    this.element.style.left = `${left}px`;
    this.element.style.top = `${Math.max(0, Math.min(innerHeight - GRAB_PIXELS, y))}px`;
  }

  raise(): void {
    raise(this.element);
  }
}

/** Puts it over all others. */
export function raise(element: HTMLElement): void {
  const others = [...document.querySelectorAll<HTMLElement>('.window, .radar')].filter((other) => other !== element);
  element.style.zIndex = String(1 + Math.max(0, ...others.map(({ style }) => Number(style.zIndex))));
}
