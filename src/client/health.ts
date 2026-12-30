import type { Point } from '../shared/tiles.ts';
import { ItemWindow } from './item-window.ts';

/** Words that rise from a spot and fade: the damage of a blow, or health given back. */
export type FloatKind = 'hurt' | 'miss' | 'block' | 'heal' | 'cast' | 'poison';
/** As long as the animation in the page's styles. */
const FLOAT_MS = 1_100;

/** The player's own health, which always shows, its mana if it knows magic, the health of what it fights, and numbers over heads. */
export class HealthBars {
  private readonly own = new Bar();
  private readonly mana = new Bar();
  private readonly foe = new Bar();
  private readonly sated = document.createElement('p');
  private thirst = 0;
  private readonly panel = document.createElement('section');
  private readonly window: ItemWindow;
  private readonly overhead = document.querySelector<HTMLElement>('#overhead')!;
  private readonly floats = new Map<HTMLElement, Point>();
  private readonly timers = new Set<number>();

  constructor(root: HTMLElement, onStop: () => void, signal: AbortSignal) {
    this.panel.className = 'health';
    this.panel.ariaLabel = 'Your health';
    this.own.element.classList.add('own');
    this.mana.element.classList.add('mana');
    this.mana.element.hidden = true;
    this.sated.className = 'sated';
    this.sated.hidden = true;
    this.panel.append(this.own.element, this.mana.element, this.sated);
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
    this.mana.show('Your mana', mana, maximum, 'Mana: ');
  }

  /** Whether the player has any use for mana. */
  setMage(mage: boolean): void {
    this.mana.element.hidden = !mage;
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
