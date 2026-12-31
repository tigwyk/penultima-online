import { isLawless } from '../shared/lawless.ts';
import { directionToward, tileToScreen, type Direction, type Point } from '../shared/tiles.ts';
import type { WorldMap } from '../shared/world-map.ts';
import { distance, distancesTo } from '../shared/world.ts';

/** On the screen, not on the map: the first direction is to the right. */
export const WAYS: Record<Direction, string> = {
  0: 'right', 1: 'down and right', 2: 'down', 3: 'down and left', 4: 'left', 5: 'up and left', 6: 'up', 7: 'up and right',
};

/** Tells a ghost where to find life, and anyone who died where their belongings lie and for how long. */
export class GhostPanel {
  private readonly element = document.createElement('section');
  private readonly death = document.createElement('p');
  private readonly corpse = document.createElement('p');
  private remains: { at: Point; until: number } | null = null;
  private ghost = false;
  private readonly guide: (from: Point, to: Point) => string;
  private readonly map: WorldMap;

  constructor(root: HTMLElement, map: WorldMap) {
    this.map = map;
    this.guide = guideOver(map);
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
  update(from: Point, isMurderer: boolean): void {
    const { remains, ghost, map } = this;
    const left = remains ? Math.max(0, Math.ceil((remains.until - performance.now()) / 1000)) : 0;
    this.element.hidden = !ghost && left === 0;
    if (this.element.hidden) return;
    const help = helperFor(map, from, isMurderer);
    write(this.death, !ghost ? '' : 'You are dead. '
      + (help === null ? '' : help === map.hermit ? `The hermit, ${this.guide(from, help)}, can bring you back: click them.`
        : `The healer, ${this.guide(from, help)}, can bring you back: go inside and click them.`));
    write(this.corpse, left === 0 ? (ghost ? 'Your belongings are gone.' : '')
      : `Your belongings lie in your corpse, ${this.guide(from, remains!.at)}, for ${clock(left)} more. ${isLawless(map, remains!.at) ? 'Anyone can open it.' : 'Only you can open it.'}`);
  }
}

/** Who brings a ghost back to life with the shortest walk. The healer does not serve murderers. */
export function helperFor({ healer, hermit }: Pick<WorldMap, 'healer' | 'hermit'>, from: Point, isMurderer: boolean): Point | null {
  if (!healer || !hermit) return isMurderer ? hermit : healer ?? hermit;
  return isMurderer || distance(from, hermit) < distance(from, healer) ? hermit : healer;
}

/** Like `way`, but to the stairs if there is no getting to the place without them. */
export function guideOver(map: WorldMap): (from: Point, to: Point) => string {
  const onFoot = { isOpen: (tile: Point) => map.isOpen(tile), wallsAt: (tile: Point) => map.wallsAt(tile) };
  const stairs = map.areas.filter(({ kind }) => kind === 'stairs');
  // One search for each place, since this is asked every frame.
  // shortcut: never forgotten, about half a megabyte for each death of a session; keep only the latest if that adds up.
  const known = new Map<number, Int32Array>();
  return (from, to) => {
    const indexOf = ({ x, y }: Point) => y * map.size + x;
    if (stairs.length > 0 && !known.has(indexOf(to))) known.set(indexOf(to), distancesTo(onFoot, map.size, to));
    const steps = known.get(indexOf(to));
    const door = steps && steps[indexOf(from)]! < 0 && stairs.find((at) => steps[indexOf(map.stairsAt(at)!)]! >= 0);
    return door ? `beyond the stairs ${way(from, door)}` : way(from, to);
  };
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
