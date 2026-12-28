import type { Sheet } from '../shared/skills.ts';
import { FIRST_STEPS, firstStepsFor, type FirstStep } from '../shared/templates.ts';
import type { ItemWindow } from './item-window.ts';

/** How many are suggested at once. */
const SHOWN = 3;
/** Kept among the steps that were done, once the player has closed the window. */
const CLOSED = 'closed';

/** Suggests a few things to a newcomer at a time and ticks them off. This browser remembers which, per character. */
export class FirstSteps {
  private readonly window: ItemWindow;
  private readonly key: string;
  private readonly done: Set<string>;
  private steps: FirstStep[] = [];
  private readonly latest = document.createElement('p');
  private readonly list = document.createElement('ul');
  private readonly progress = document.createElement('p');

  constructor(window: ItemWindow, character: number) {
    this.window = window;
    this.key = `first-steps:${character}`;
    this.done = new Set(localStorage.getItem(this.key)?.split(' '));
    this.latest.className = 'done';
    this.latest.role = 'status';
    this.progress.className = 'progress';
    window.content.className = 'steps';
    window.content.append(this.latest, this.list, this.progress);
    window.element.hidden = true;
  }

  /** On arrival only, or the steps would change while the player follows them. */
  choose(skills: Sheet['skills']): void {
    this.steps = firstStepsFor(skills);
    this.show();
    this.window.element.hidden = this.done.has(CLOSED) || this.left.length === 0;
  }

  did(step: FirstStep): void {
    if (this.done.has(step)) return;
    this.done.add(step);
    this.save();
    if (!this.steps.includes(step)) return;
    this.latest.textContent = `Done: ${FIRST_STEPS[step].what}`;
    this.show();
  }

  open(): void {
    this.done.delete(CLOSED);
    this.save();
    this.window.element.hidden = false;
    this.window.raise();
  }

  close(): void {
    this.done.add(CLOSED);
    this.save();
    this.window.element.hidden = true;
  }

  private get left(): FirstStep[] {
    return this.steps.filter((step) => !this.done.has(step));
  }

  private show(): void {
    const { left, steps } = this;
    this.list.replaceChildren(...left.slice(0, SHOWN).map((step) => {
      const line = document.createElement('li');
      const what = document.createElement('strong');
      what.textContent = FIRST_STEPS[step].what;
      line.append(what, FIRST_STEPS[step].how);
      return line;
    }));
    this.progress.textContent = left.length > 0 ? `${steps.length - left.length} of ${steps.length} done`
      : 'You have tried it all. What you do next is up to you.';
  }

  private save(): void {
    localStorage.setItem(this.key, [...this.done].join(' '));
  }
}
