import { MOVES, MOVE_MANA, effectOf, type Move } from '../shared/moves.ts';
import type { Point } from '../shared/tiles.ts';
import { ItemWindow } from './item-window.ts';

/** Words that rise from a spot and fade: the damage of a blow, or health given back. */
export type FloatKind = 'hurt' | 'miss' | 'block' | 'heal' | 'cast' | 'poison' | 'move';
/** As long as the animation in the page's styles. */
const FLOAT_MS = 1_100;

/** The player's own health, which always shows, its mana and special move if it has any use for them, the health of what it fights, and numbers over heads. */
export class HealthBars {
  private readonly own = new Bar();
  private readonly mana = new Bar();
  private readonly foe = new Bar();
  private readonly move = document.createElement('button');
  private moveText = '';
  private manaNow = 0;
  private readied = false;
  /** When the next move can be readied. */
  private restsUntil = 0;
  private readonly sated = document.createElement('p');
  private readonly lawless = document.createElement('p');
  private readonly altar = document.createElement('p');
  private readonly hidden = document.createElement('p');
  private thirst = 0;
  private readonly panel = document.createElement('section');
  private readonly window: ItemWindow;
  private readonly overhead = document.querySelector<HTMLElement>('#overhead')!;
  private readonly floats = new Map<HTMLElement, Point>();
  private readonly timers = new Set<number>();

  constructor(root: HTMLElement, onStop: () => void, onMove: () => void, signal: AbortSignal) {
    this.panel.className = 'health';
    this.panel.ariaLabel = 'Your health';
    this.own.element.classList.add('own');
    this.mana.element.classList.add('mana');
    this.mana.element.hidden = true;
    this.sated.className = 'sated';
    this.sated.hidden = true;
    this.lawless.className = 'lawless';
    this.lawless.textContent = 'Lawless Lands';
    this.lawless.hidden = true;
    this.altar.className = 'altar';
    this.altar.hidden = true;
    this.hidden.className = 'unseen';
    this.hidden.hidden = true;
    this.move.type = 'button';
    this.move.className = 'special';
    this.move.hidden = true;
    this.move.addEventListener('click', onMove, { signal });
    this.panel.append(this.lawless, this.altar, this.hidden, this.own.element, this.mana.element, this.move, this.sated);
    this.window = new ItemWindow(root, 'Target', onStop, signal);
    this.window.element.classList.add('foe');
    this.window.close.ariaLabel = 'Stop fighting';
    this.window.content.append(this.foe.element);
    this.window.element.hidden = true;
    root.append(this.panel);
    this.window.moveTo(window.innerWidth / 2 - 110, 184);
  }

  showOwn(health: number, maximum: number, low: boolean, poisoned: boolean): void {
    this.own.show('Your health', health, maximum, poisoned ? 'Poisoned: ' : low ? 'Badly hurt: ' : 'You: ');
    this.own.element.classList.toggle('poisoned', poisoned);
    this.own.element.classList.toggle('low', low);
  }

  showMana(mana: number, maximum: number): void {
    this.manaNow = mana;
    this.mana.show('Your mana', mana, maximum, 'Mana: ');
  }

  /** Whether the player is where anyone may attack it. */
  setLawless(on: boolean): void {
    this.lawless.hidden = !on;
  }

  /** How the altar stands that the player is near, or null away from it. */
  setAltar(text: string | null): void {
    this.altar.hidden = text === null;
    this.altar.textContent = text;
  }

  /** How many steps the player can walk unseen while nobody sees it, or null while others do. */
  setHidden(steps: number | null): void {
    this.hidden.hidden = steps === null;
    this.hidden.textContent = steps ? `Hidden: ${steps} ${steps === 1 ? 'step' : 'steps'}` : 'Hidden: stand still';
  }

  /** Whether the player has any use for mana. */
  setMage(mage: boolean): void {
    this.mana.element.hidden = !mage;
  }

  /** `rest` is how many milliseconds must pass before the player can ready the next move. */
  setReady(on: boolean, rest: number): void {
    this.readied = on;
    this.restsUntil = performance.now() + rest;
  }

  /** The move of the weapon in hand, or null without one that the player can use. Called every frame, because the pause counts down. */
  showMove(move: Move | null): void {
    this.move.hidden = move === null;
    if (move === null) return;
    const seconds = Math.ceil((this.restsUntil - performance.now()) / 1_000);
    const state = this.readied ? 'ready' : seconds > 0 ? `in ${seconds} s` : this.manaNow < MOVE_MANA ? 'lacks mana' : '';
    const text = `${MOVES[move].name}${state && `: ${state}`}`;
    if (this.moveText === text) return;
    this.moveText = text;
    const waits = !this.readied && state !== '';
    this.move.innerHTML = `<span></span>${waits ? '' : ' <kbd>V</kbd>'}`;
    this.move.firstElementChild!.textContent = text;
    this.move.ariaPressed = String(this.readied);
    this.move.classList.toggle('waits', waits);
    this.move.title = `Press V to let your next hit be a ${MOVES[move].name}: ${effectOf(move)}. It takes ${MOVE_MANA} mana.`;
  }

  /** `name` is what the player fights. */
  showFoe(name: string, health: number, maximum: number, poisoned: boolean): void {
    this.window.element.hidden = false;
    this.window.heading.textContent = name;
    this.foe.show(name, health, maximum, poisoned ? 'Poisoned: ' : '');
    this.foe.element.classList.toggle('poisoned', poisoned);
  }

  /** Counts down to when the player can drink the next potion. */
  showThirst(ms: number): void {
    clearInterval(this.thirst);
    const until = performance.now() + ms;
    const tell = () => {
      const seconds = Math.ceil((until - performance.now()) / 1_000);
      this.sated.hidden = seconds <= 0;
      this.sated.textContent = `Next potion in ${seconds} s`;
      if (seconds <= 0) clearInterval(this.thirst);
    };
    tell();
    this.thirst = window.setInterval(tell, 250);
  }

  hideFoe(): void {
    this.window.element.hidden = true;
  }

  /** `at` is a place in the world. */
  float(text: string, kind: FloatKind, at: Point, delay: number): void {
    const timer = window.setTimeout(() => {
      this.timers.delete(timer);
      const element = document.createElement('div');
      const words = document.createElement('p');
      element.className = `float ${kind}`;
      words.textContent = text;
      element.append(words);
      this.floats.set(element, at);
      this.overhead.append(element);
      setTimeout(() => {
        element.remove();
        this.floats.delete(element);
      }, FLOAT_MS);
    }, delay);
    this.timers.add(timer);
  }

  /** Keeps the numbers where they began while the camera moves. */
  place(toScreen: (at: Point) => Point): void {
    for (const [element, at] of this.floats) {
      const { x, y } = toScreen(at);
      element.style.translate = `calc(${Math.round(x)}px - 50%) calc(${Math.round(y)}px - 100%)`;
    }
  }

  destroy(): void {
    clearInterval(this.thirst);
    for (const timer of this.timers) clearTimeout(timer);
    for (const element of this.floats.keys()) element.remove();
  }
}

class Bar {
  readonly element = document.createElement('div');
  private readonly fill = document.createElement('div');
  private readonly text = document.createElement('span');

  constructor() {
    this.element.className = 'bar';
    this.element.setAttribute('role', 'meter');
    this.element.ariaValueMin = '0';
    this.element.append(this.fill, this.text);
  }

  show(name: string, health: number, maximum: number, label = ''): void {
    this.element.ariaLabel = name;
    this.element.ariaValueNow = String(health);
    this.element.ariaValueMax = String(maximum);
    this.fill.style.width = `${100 * health / maximum}%`;
    this.text.textContent = `${label}${health} / ${maximum}`;
  }
}
