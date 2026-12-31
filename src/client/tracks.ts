import type { ClientMessage, ServerMessage, Track } from '../shared/protocol.ts';
import { ItemWindow } from './item-window.ts';
import { WAYS } from './ghost-panel.ts';

/** What the player found tracks of, to choose from, and an arrow at the edge of the screen to the one it follows. */
export class Tracks {
  private readonly window: ItemWindow;
  private readonly list = document.createElement('ul');
  private readonly trail = document.createElement('button');
  private readonly arrow = document.createElement('i');
  private readonly words = document.createElement('span');
  private readonly send: (message: ClientMessage) => void;

  constructor(root: HTMLElement, send: (message: ClientMessage) => void, signal: AbortSignal) {
    this.send = send;
    this.window = new ItemWindow(root, 'Tracks', () => { this.window.element.hidden = true; }, signal);
    this.window.content.className = 'tracks';
    this.window.content.append(this.list);
    this.window.element.hidden = true;
    this.trail.type = 'button';
    this.trail.className = 'trail';
    this.trail.title = 'Click to stop following';
    this.trail.hidden = true;
    this.arrow.textContent = '➤';
    this.arrow.ariaHidden = 'true';
    this.trail.append(this.arrow, this.words);
    this.trail.addEventListener('click', () => {
      this.trail.hidden = true;
      send({ type: 'follow', id: null });
    }, { signal });
    root.append(this.trail);
  }

  show(near: Track[]): void {
    this.list.replaceChildren(...near.map(({ id, name, away }) => {
      const line = document.createElement('li');
      const button = document.createElement('button');
      const [who, where] = [document.createElement('span'), document.createElement('small')];
      button.type = 'button';
      who.textContent = name;
      where.textContent = `within ${away} steps`;
      button.append(who, where);
      button.addEventListener('click', () => {
        this.window.element.hidden = true;
        this.send({ type: 'follow', id });
      });
      line.append(button);
      return line;
    }));
    this.window.element.hidden = near.length === 0;
    if (near.length === 0) return;
    this.window.openAt((window.innerWidth - this.window.element.offsetWidth) / 2, 120);
    this.window.raise();
  }

  point(message: ServerMessage & { type: 'trail' }): void {
    this.trail.hidden = 'over' in message;
    if ('over' in message) return;
    const { name, direction, away } = message;
    const angle = direction * Math.PI / 4; // clockwise from the right
    this.arrow.style.rotate = `${angle}rad`;
    this.words.textContent = `${name}, ${WAYS[direction]}, within ${away} steps`;
    this.trail.style.left = `clamp(180px, ${50 + 36 * Math.cos(angle)}%, 100% - 180px)`;
    this.trail.style.top = `${40 + 22 * Math.sin(angle)}%`;
  }
}
