import { directionToward, tileToScreen, type Direction, type Point } from '../shared/tiles.ts';
import { distance } from '../shared/world.ts';

/** On the screen, not on the map: the first direction is to the right. */
const WAYS: Record<Direction, string> = {
  0: 'right', 1: 'down and right', 2: 'down', 3: 'down and left', 4: 'left', 5: 'up and left', 6: 'up', 7: 'up and right',
};

/** Tells a ghost where to find life, and anyone who died where their belongings lie and for how long. */
export class GhostPanel {
  private readonly element = document.createElement('section');
  private readonly death = document.createElement('p');
  private readonly corpse = document.createElement('p');
  private remains: { at: Point; until: number } | null = null;
  private ghost = false;

  constructor(root: HTMLElement) {
    this.element.className = 'ghost';
    this.element.ariaLabel = 'What to do now';
    this.element.hidden = true;
    this.element.append(this.death, this.corpse);
    root.append(this.element);
  }

  setGhost(ghost: boolean): void {
    this.ghost = ghost;
  }

  /** `left` is in milliseconds. */
  setRemains(at: Point | null, left: number): void {
    this.remains = at && { at, until: performance.now() + left };
  }

  /** Called every frame, so it only touches the page when the words change. */
  update(from: Point, healer: Point | null): void {
    const { remains, ghost } = this;
    const left = remains ? Math.max(0, Math.ceil((remains.until - performance.now()) / 1000)) : 0;
    this.element.hidden = !ghost && left === 0;
    if (this.element.hidden) return;
    write(this.death, !ghost ? '' : 'You are dead. '
      + (healer ? `The healer, ${way(from, healer)}, can bring you back: go inside and click them.` : ''));
    write(this.corpse, left === 0 ? (ghost ? 'Your belongings are gone.' : '')
      : `Your belongings lie in your corpse, ${way(from, remains!.at)}, for ${clock(left)} more. Only you can open it.`);
  }
}

export function way(from: Point, to: Point): string {
  const direction = directionToward(tileToScreen({ x: to.x - from.x, y: to.y - from.y }));
  const steps = distance(from, to);
  if (direction === null) return 'right here';
  return `${steps} ${steps === 1 ? 'step' : 'steps'} ${WAYS[direction]}`;
}

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function write(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}
