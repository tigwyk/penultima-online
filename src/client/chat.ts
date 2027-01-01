import { itemLabel } from '../shared/items.ts';
import type { Crime } from '../shared/lawless.ts';
import { cleanSpeech, GIFTS, isGift, isValidName, MAX_SPEECH, type ClientMessage, type ServerMessage } from '../shared/protocol.ts';

const MAX_LINES = 100;
const MAX_OVERHEAD_LINES = 3;
/** In pixels, so that what someone says stands above its name. */
const MARK_HEIGHT = 22;

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const COMMANDS = 'Commands: /w Name text (to one player), /r text (answers the last one), /g text (to your guild), /mute Name, /unmute Name, /muted, /report Name. For everything else, press ?.';
const OUTCOMES = {
  reported: 'Thank you. An admin will read your report.',
  tooManyReports: 'You have sent many reports. Wait an hour before the next one.',
  tooManyMutes: 'You have muted too many players. Let some of them back first.',
  failed: 'That did not work. Try again in a moment.',
  noCommand: COMMANDS,
};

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
  /** The names of criminals, murderers and enemies in view, which always show over their heads, and what they are. */
  private readonly marks = new Map<number, { what: string; style: string; element: HTMLElement }>();
  private readonly listeners = new AbortController();
  private readonly onTyping: (typing: boolean) => void;
  private readonly send: (message: ClientMessage) => void;
  private readonly muted = $<HTMLDialogElement>('#muted');
  private readonly report = $<HTMLDialogElement>('#report');
  /** Who last wrote to this player alone. */
  private lastWriter: string | null = null;

  constructor(send: (message: ClientMessage) => void, onTyping: (typing: boolean) => void) {
    this.send = send;
    this.onTyping = onTyping;
    this.root.hidden = false;
    this.input.maxLength = MAX_SPEECH;
    const { signal } = this.listeners;
    document.addEventListener('keydown', (event) => {
      // Keys that belong to an input method, for example to pick a Japanese word, are not ours.
      if (event.isComposing) return;
      if (event.key === 'Escape' && !this.form.hidden) this.close();
      if (event.key !== 'Enter') return;
      if (event.target instanceof Element && event.target.closest('dialog, #bar, .craft, .house, .menu, .window button:not(.item)')) return;
      if (event.repeat || event.target !== this.input) event.preventDefault();
      if (!event.repeat && event.target !== this.input) this.open();
    }, { signal });
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = cleanSpeech(this.input.value);
      this.close();
      if (text) this.say(text);
    }, { signal });
    // A phone has no Enter key until there is something to type in.
    this.log.addEventListener('click', (event) => {
      if ((event as PointerEvent).pointerType === 'touch') this.open();
    }, { signal });
    this.showMuted([]);
    $('#show-muted').addEventListener('click', () => this.openDialog(this.muted), { signal });
    for (const dialog of [this.muted, this.report]) dialog.addEventListener('close', () => this.onTyping(false), { signal });
    this.report.querySelector('[type=button]')!.addEventListener('click', () => this.report.close(), { signal });
    this.report.addEventListener('submit', () => {
      const [name, reason] = [...this.report.querySelectorAll('input')].map(({ value }) => cleanSpeech(value));
      if (isValidName(name!) && reason) this.send({ type: 'report', name: name!, reason });
      else this.notice('Nothing was reported: give a name and a reason.');
    }, { signal });
    this.notice('What you say is logged for 30 days, so that reports can be checked. Type /help for commands.');
  }

  private say(text: string): void {
    if (!text.startsWith('/')) {
      this.send({ type: 'say', text });
      return;
    }
    const [, command, rest = ''] = /^\/(\w*) ?(.*)$/.exec(text) ?? [];
    if (command === 'w' && rest.includes(' ')) this.send({ type: 'tell', text: rest });
    else if (command === 'r' && rest) {
      if (this.lastWriter) this.send({ type: 'tell', to: this.lastWriter, text: rest });
      else this.notice('Nobody has written to you yet.');
    } else if (command === 'g' && rest) this.send({ type: 'guildSay', text: rest });
    else if ((command === 'mute' || command === 'unmute') && isValidName(rest)) this.send({ type: command, name: rest });
    else if (command === 'muted') this.openDialog(this.muted);
    else if (command === 'report') this.askReport(rest);
    else if (command === 'give') this.give(rest);
    else this.notice(COMMANDS);
  }

  /** Only does something for admins. */
  private give(what: string): void {
    const [kind, amount = '1', ...more] = what.toLowerCase().split(' ');
    const gift = { kind, amount: Number(amount) };
    if (more.length === 0 && isGift(gift)) this.send({ type: 'give', ...gift });
    else this.notice(`For admins: /give item amount, such as /give gold 5000. Things that do not stack go one at a time. Items: ${GIFTS.join(', ')}.`);
  }

  /** Lets the player write to someone. */
  writeTo(name: string): void {
    this.open(`/w ${name} `);
  }

  askReport(name: string): void {
    const [who, why] = this.report.querySelectorAll('input');
    who!.value = name;
    why!.value = '';
    this.openDialog(this.report);
    if (name) why!.focus();
  }

  private openDialog(dialog: HTMLDialogElement): void {
    this.onTyping(true);
    dialog.showModal();
  }

  /** Shows whatever has to do with talking. Returns false for any other message. */
  receive(message: ServerMessage): boolean {
    if (message.type === 'tell') {
      this.lastWriter = message.name;
      this.addLine(`${message.name} to you: ${message.text}`).className = 'private';
    } else if (message.type === 'told') this.addLine(`You to ${message.name}: ${message.text}`).className = 'private';
    else if (message.type === 'absent') this.notice(`${message.name} is not in the world.`);
    else if (message.type === 'unknown') this.notice(`You know nobody called ${message.name}.`);
    else if (message.type === 'guildSay') this.addLine(`[Guild] ${message.name}: ${message.text}`).className = 'guild-talk';
    else if (message.type === 'announce') this.addLine(`From the admins: ${message.text}`).className = 'announcement';
    else if (message.type === 'outcome') this.notice(OUTCOMES[message.of]);
    else if (message.type === 'given') this.notice(`You give yourself ${itemLabel(message)}.`);
    else if (message.type === 'mutes') this.showMuted(message.names);
    else return false;
    return true;
  }

  private showMuted(names: string[]): void {
    const button = $('#show-muted');
    button.ariaLabel = button.querySelector('.tip-name')!.textContent = `Muted: ${names.length}`;
    button.querySelector('.count')!.textContent = names.length > 0 ? String(names.length) : '';
    this.muted.querySelector('p')!.hidden = names.length > 0;
    this.muted.querySelector('ul')!.replaceChildren(...names.map((name) => {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Hear again';
      button.ariaLabel = `Hear ${name} again`;
      button.addEventListener('click', () => this.send({ type: 'unmute', name }));
      row.append(name, button);
      return row;
    }));
  }

  /** Shows what a character said, over its head and in the log. */
  speech(id: number, name: string, text: string): void {
    const mark = this.marks.get(id);
    const said = this.addLine(`${name}: ${text}`);
    if (mark) {
      const who = document.createElement('span');
      who.className = mark.style;
      who.textContent = `${name} (${mark.what})`;
      said.replaceChildren(who, `: ${text}`);
    }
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

  /** Shows over someone's head that it is a criminal, a murderer or at war with the player, or no longer. */
  mark(id: number, name: string, crime: Crime | null, enemy: boolean): void {
    this.marks.get(id)?.element.remove();
    this.marks.delete(id);
    if (!crime && !enemy) return;
    const what = [crime, enemy && 'at war'].filter(Boolean).join(', ');
    const style = enemy ? 'enemy' : crime!;
    const element = document.createElement('div');
    element.className = `mark ${style}`;
    element.append(paragraph(`${name}, ${what}`));
    this.overhead.append(element);
    this.marks.set(id, { what, style, element });
  }

  /** Shows a message from the game itself. */
  notice(text: string): void {
    this.addLine(text).className = 'notice';
  }

  /** Moves each speaker's words, and each mark, to the place on the screen that `find` gives for its head. */
  place(find: (id: number) => { x: number; y: number } | null): void {
    const move = (element: HTMLElement, { x, y }: { x: number; y: number }) => {
      element.style.translate = `calc(${Math.round(x)}px - 50%) calc(${Math.round(y)}px - 100%)`;
    };
    for (const [id, bubble] of this.bubbles) {
      const at = find(id);
      if (!at) this.forget(id, bubble);
      else move(bubble, this.marks.has(id) ? { x: at.x, y: at.y - MARK_HEIGHT } : at);
    }
    for (const [id, { element }] of this.marks) {
      const at = find(id);
      if (at) move(element, at);
    }
  }

  destroy(): void {
    this.listeners.abort();
    this.muted.close();
    this.report.close();
    this.close();
    this.root.hidden = true;
    this.log.replaceChildren();
    this.overhead.replaceChildren();
    this.bubbles.clear();
    this.marks.clear();
  }

  private open(text = ''): void {
    this.form.hidden = false;
    this.input.value = text;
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
