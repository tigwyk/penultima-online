import { cleanSpeech, MAX_SPEECH } from '../shared/protocol.ts';

const MAX_LINES = 100;
const MAX_OVERHEAD_LINES = 3;

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

/** How long speech stays over the speaker's head. */
export function overheadMs(text: string): number {
  return 4_000 + text.length * 60;
}

/**
 * The box to type in, the log, and the words over characters' heads.
 * Players write all of this text, so it only ever goes into `textContent`.
 */
export class Chat {
  private readonly root = $('#chat');
  private readonly log = $('#log');
  private readonly form = $<HTMLFormElement>('#say');
  private readonly input = $<HTMLInputElement>('#speech');
  private readonly overhead = $('#overhead');
  private readonly bubbles = new Map<number, HTMLElement>();
  private readonly listeners = new AbortController();
  private readonly onTyping: (typing: boolean) => void;

  constructor(onSay: (text: string) => void, onTyping: (typing: boolean) => void) {
    this.onTyping = onTyping;
    this.root.hidden = false;
    this.input.maxLength = MAX_SPEECH;
    const { signal } = this.listeners;
    document.addEventListener('keydown', (event) => {
      // Keys that belong to an input method, for example to pick a Japanese word, are not ours.
      if (event.isComposing) return;
      if (event.key === 'Escape' && !this.form.hidden) this.close();
      if (event.key !== 'Enter') return;
      if (event.target instanceof Element && event.target.closest('dialog, .craft, .menu, .window button:not(.item)')) return;
      if (event.repeat || event.target !== this.input) event.preventDefault();
      if (!event.repeat && event.target !== this.input) this.open();
    }, { signal });
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = cleanSpeech(this.input.value);
      if (text) onSay(text);
      this.close();
    }, { signal });
  }

  /** Shows what a character said, over its head and in the log. */
  speech(id: number, name: string, text: string): void {
    this.addLine(`${name}: ${text}`);
    let bubble = this.bubbles.get(id);
    if (!bubble) {
      bubble = document.createElement('div');
      this.bubbles.set(id, bubble);
      this.overhead.append(bubble);
    }
    const line = paragraph(text);
    bubble.append(line);
    if (bubble.childElementCount > MAX_OVERHEAD_LINES) bubble.firstElementChild!.remove();
    setTimeout(() => {
      line.remove();
      if (bubble.childElementCount === 0) this.forget(id, bubble);
    }, overheadMs(text));
  }

  /** Shows a message from the game itself. */
  notice(text: string): void {
    this.addLine(text).className = 'notice';
  }

  /** Moves each speaker's words to the place on the screen that `find` gives for its head. */
  place(find: (id: number) => { x: number; y: number } | null): void {
    for (const [id, bubble] of this.bubbles) {
      const at = find(id);
      if (!at) this.forget(id, bubble);
      else bubble.style.translate = `calc(${Math.round(at.x)}px - 50%) calc(${Math.round(at.y)}px - 100%)`;
    }
  }

  destroy(): void {
    this.listeners.abort();
    this.close();
    this.root.hidden = true;
    this.log.replaceChildren();
    this.overhead.replaceChildren();
    this.bubbles.clear();
  }

  private open(): void {
    this.form.hidden = false;
    this.input.focus();
    this.onTyping(true);
  }

  private close(): void {
    this.form.hidden = true;
    this.input.value = '';
    this.onTyping(false);
  }

  private forget(id: number, bubble: HTMLElement): void {
    bubble.remove();
    // The same character may have left, returned and spoken again.
    if (this.bubbles.get(id) === bubble) this.bubbles.delete(id);
  }

  private addLine(text: string): HTMLElement {
    const { log } = this;
    const atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 4;
    const line = paragraph(text);
    log.append(line);
    if (log.childElementCount > MAX_LINES) log.firstElementChild!.remove();
    if (atEnd) log.scrollTop = log.scrollHeight; // leave someone reading older lines in peace
    return line;
  }
}

function paragraph(text: string): HTMLElement {
  const element = document.createElement('p');
  element.dir = 'auto';
  element.textContent = text;
  return element;
}
