import {
  ITEM_SIZE, PACK_SIZE, SLOTS, itemLabel, kindOf, type Destination, type ItemView, type Slot,
} from '../shared/items.ts';
import { toolFor, type Source } from '../shared/gathering.ts';
import type { ClientMessage } from '../shared/protocol.ts';
import {
  ATTRIBUTES, SKILLS, maxHealth, maxStamina, type Attribute, type Sheet, type Skill,
} from '../shared/skills.ts';
import { COMMON_TASKS, templateOf, type Template } from '../shared/templates.ts';
import type { Point } from '../shared/tiles.ts';
import { drawItem } from './item-art.ts';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

/** A press that moves less than this is a click, not a drag. */
const DRAG_PIXELS = 4;
/** How much of a window always stays on the screen. */
const GRAB_PIXELS = 40;

/** What the windows need from the world behind them. Places on the screen are in CSS pixels. */
export interface Ground {
  itemAt(screen: Point): ItemView | null;
  tileAt(screen: Point): Point;
  canReach(item: ItemView): boolean;
  /** Those within reach, the nearest first. */
  itemsAtHand(): ItemView[];
  ownTile(): Point;
  /** The tile of a rock or tree drawn at a point, those within reach first; else the tile there. */
  targetAt(source: Source, screen: Point): Point;
  /** The nearest rock or tree the character can work on. */
  targetAtHand(source: Source): Point | null;
  /** While something is dragged, the mouse must not walk the character. */
  setDragging(dragging: boolean): void;
  /** While an amount is typed, keys must not walk the character. */
  setTyping(typing: boolean): void;
  notice(text: string): void;
}

interface Drag {
  item: ItemView;
  /** From the picture's top left corner to the pointer. */
  grip: Point;
  start: Point;
  moved: boolean;
  split: boolean;
  picture: HTMLElement;
}

/**
 * The windows of the backpack, open bags, what the character wears and its skills, and moving items
 * by mouse and keyboard. Nothing moves here until the server says so: a drag only shows a picture, and
 * dropping it only asks.
 */
export class Inventory {
  private readonly tip = $('#tip');
  private readonly dialog = $<HTMLDialogElement>('#split');
  private readonly amount = $<HTMLInputElement>('#split-amount');
  private readonly root = $('#windows');
  private readonly pack: ItemWindow;
  private readonly worn: ItemWindow;
  private readonly skills: ItemWindow;
  private readonly values = document.createElement('dl');
  private readonly tasks = document.createElement('ul');
  private readonly slots: Record<Slot, HTMLElement>;
  private readonly weight = document.createElement('p');
  private readonly bags = new Map<number, ItemWindow>();
  private readonly items = new Map<number, { item: ItemView; button: HTMLButtonElement }>();
  private readonly listeners = new AbortController();
  private readonly ground: Ground;
  private readonly send: (message: ClientMessage) => void;
  private readonly canvas: HTMLCanvasElement;
  private drag: Drag | null = null;
  /** The item whose name is shown. */
  private described = 0;
  /** What the box that asks for an amount is about. */
  private splitting: { item: ItemView; to: Destination } | null = null;
  /** A tool waiting for the player to click what to use it on. */
  private aiming: { tool: ItemView; source: Source } | null = null;
  private pointer: { at: Point; target: EventTarget | null } | null = null;

  constructor(canvas: HTMLCanvasElement, ground: Ground, send: (message: ClientMessage) => void) {
    this.canvas = canvas;
    this.ground = ground;
    this.send = send;
    this.root.hidden = false;
    this.pack = this.addContainer('Backpack', () => this.toggle(this.pack));
    this.pack.moveTo(window.innerWidth - this.pack.element.offsetWidth - 12, 12);
    this.worn = this.addWindow('Worn', () => this.toggle(this.worn));
    this.slots = this.fillWorn();
    this.worn.moveTo(window.innerWidth - this.worn.element.offsetWidth - 12, 12 + this.pack.element.offsetHeight + 8);
    this.skills = this.addWindow('Skills', () => this.toggle(this.skills));
    this.fillSkills();
    this.skills.moveTo(12, 130);

    const { signal } = this.listeners;
    // A press that begins on a window belongs to it, also when the pointer then moves over the world.
    window.addEventListener('pointerdown', (event) => {
      if (event.target !== canvas) ground.setDragging(true);
    }, { signal });
    canvas.addEventListener('pointerdown', (event) => {
      if (this.aiming) {
        ground.setDragging(true); // this press must not walk
        const { tool, source } = this.aiming;
        this.aiming = null;
        if (event.button === 0) this.work(tool, ground.targetAt(source, at(event)));
        return;
      }
      const item = event.button === 0 && ground.itemAt(at(event));
      if (item && ground.canReach(item)) {
        this.begin(item, event, { x: ITEM_SIZE / 2, y: ITEM_SIZE / 2 });
      }
    }, { signal });
    canvas.addEventListener('dblclick', (event) => {
      const item = ground.itemAt(at(event));
      if (item && ground.canReach(item)) this.use(item);
    }, { signal });
    window.addEventListener('pointermove', (event) => this.moveTo(event), { signal });
    window.addEventListener('pointerup', (event) => this.drop(event), { signal });
    window.addEventListener('pointercancel', () => this.endDrag(), { signal });
    document.documentElement.addEventListener('pointerleave', () => { this.pointer = null; }, { signal });
    document.addEventListener('keydown', (event) => this.press(event), { signal });
    // Not the close event: one that is still on its way could arrive after the box was opened again.
    $('#split form').addEventListener('submit', (event) => {
      const { submitter } = event as SubmitEvent;
      if ((submitter as HTMLButtonElement | null)?.value !== 'move' || !this.splitting) return;
      this.move(this.splitting.item, this.amount.valueAsNumber, this.splitting.to);
      this.splitting = null;
    }, { signal });
    this.dialog.addEventListener('close', () => ground.setTyping(this.dialog.open), { signal });
  }

  /** Shows an item as it is now, wherever that is in these windows. */
  show(item: ItemView): void {
    const { place } = item;
    const parent = this.parentOf(item);
    if (!parent) {
      this.remove(item.id); // news from a bag that was just closed
      return;
    }
    const { button } = this.items.get(item.id) ?? { button: this.addButton(item) };
    this.items.set(item.id, { item, button });
    button.style.left = place.in === 'worn' ? '' : `${place.x}px`;
    button.style.top = place.in === 'worn' ? '' : `${place.y}px`;
    if (button.parentElement !== parent) {
      const focused = button === document.activeElement;
      parent.append(button);
      if (focused) button.focus({ preventScroll: true });
    }
    button.ariaLabel = itemLabel(item);
    button.lastElementChild!.textContent = item.amount > 1 ? item.amount.toLocaleString('en') : '';
    if (this.described === item.id) this.tip.textContent = itemLabel(item);
    this.showHands();
  }

  get(id: number): ItemView | undefined {
    return this.items.get(id)?.item;
  }

  /** Forgets an item, if it was in one of the windows. */
  remove(id: number): void {
    const button = this.items.get(id)?.button;
    if (!button) return;
    this.items.delete(id);
    if (button === document.activeElement) {
      const next = button.nextElementSibling ?? button.previousElementSibling;
      (next as HTMLElement | null)?.focus(); // so that several can be dropped with the keyboard
    }
    button.remove();
    this.tip.hidden = true;
    this.showHands();
  }

  /** Shows the inside of a bag. */
  opened(id: number, items: ItemView[]): void {
    this.forgetInside(id);
    let bag = this.bags.get(id);
    if (!bag) {
      bag = this.addContainer('Bag', () => {
        this.closed(id);
        this.send({ type: 'close', id });
      });
      const step = this.bags.size % 6;
      bag.moveTo(300 + step * 28, 130 + step * 28);
      this.bags.set(id, bag);
    }
    bag.raise();
    for (const item of items) this.show(item);
  }

  closed(id: number): void {
    const bag = this.bags.get(id);
    if (!bag) return;
    this.forgetInside(id);
    this.bags.delete(id);
    bag.element.remove();
    this.tip.hidden = true;
  }

  showLoad(weight: number, limit: number): void {
    const stones = (hundredths: number) => Math.round(hundredths / 100).toLocaleString('en');
    const heavy = weight > limit;
    // Rounded, both could look the same although one is more.
    this.weight.textContent = `Weight: ${heavy ? Math.ceil(weight / 100) : stones(weight)} of ${stones(limit)} stones`
      + (heavy ? '. Too heavy to walk!' : '');
    this.weight.classList.toggle('heavy', heavy);
  }

  /** The tasks only follow from the template, so they are left alone without one. */
  showSheet({ skills, attributes }: Sheet, template?: Template): void {
    const rows = [
      ...Object.entries(SKILLS).map(([skill, { name }]) => [name, (skills[skill as Skill] / 10).toFixed(1)]),
      ...Object.entries(ATTRIBUTES).map(([attribute, name]) => [name, attributes[attribute as Attribute]]),
      ['Health', maxHealth(attributes)], ['Stamina', maxStamina(attributes)],
    ];
    this.values.replaceChildren(...rows.map(([name, value]) => {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      const detail = document.createElement('dd');
      term.textContent = String(name);
      detail.textContent = String(value);
      row.append(term, detail);
      return row;
    }));
    if (!template) return;
    this.tasks.replaceChildren(...[...templateOf(template).tasks, ...COMMON_TASKS].map((task) => {
      const line = document.createElement('li');
      line.textContent = task;
      return line;
    }));
  }

  /** Names what the pointer is on. Called every frame, because the world moves under the pointer. */
  hover(): void {
    const { pointer } = this;
    const item = pointer && !this.drag && pointer.target === this.canvas
      ? this.ground.itemAt(pointer.at) : null;
    this.canvas.style.cursor = this.aiming ? 'crosshair' : item && this.ground.canReach(item) ? 'grab' : '';
    if (item) this.showTip(item, pointer!.at);
    else if (this.drag || pointer?.target === this.canvas) this.tip.hidden = true;
  }

  destroy(): void {
    this.listeners.abort();
    this.endDrag();
    this.dialog.close();
    this.root.hidden = true;
    this.tip.hidden = true;
    this.root.replaceChildren();
  }

  private parentOf({ place }: ItemView): HTMLElement | null {
    if (place.in === 'worn') return this.slots[place.slot];
    if (place.in === 'pack') return this.pack.content;
    return place.in === 'bag' ? this.bags.get(place.bag)?.content ?? null : null;
  }

  private forgetInside(bag: number): void {
    for (const { item } of [...this.items.values()]) {
      if (item.place.in === 'bag' && item.place.bag === bag) this.remove(item.id);
    }
  }

  private addWindow(title: string, onClose: () => void): ItemWindow {
    return new ItemWindow(this.root, title, onClose, this.listeners.signal);
  }

  private addContainer(title: string, onClose: () => void): ItemWindow {
    const container = this.addWindow(title, onClose);
    container.content.className = 'container';
    container.content.style.width = `${PACK_SIZE.width}px`;
    container.content.style.height = `${PACK_SIZE.height}px`;
    return container;
  }

  private fillWorn(): Record<Slot, HTMLElement> {
    const { content } = this.worn;
    content.className = 'worn';
    const slots = Object.entries(SLOTS).map(([slot, name]) => {
      const row = document.createElement('div');
      const label = document.createElement('span');
      const place = document.createElement('div');
      label.textContent = name;
      place.className = 'slot';
      row.append(place, label);
      content.append(row);
      return [slot, place];
    });
    content.append(this.weight);
    return Object.fromEntries(slots) as Record<Slot, HTMLElement>;
  }

  private fillSkills(): void {
    const { content } = this.skills;
    content.className = 'skills';
    const heading = document.createElement('h3');
    heading.textContent = 'Things to try';
    content.append(this.values, heading, this.tasks);
  }

  /** Marks the left hand while a bow keeps it busy. */
  private showHands(): void {
    const held = [...this.items.values()].find(({ item }) => item.place.in === 'worn' && kindOf(item).bothHands);
    this.slots.left.classList.toggle('busy', held !== undefined);
    this.slots.left.nextElementSibling!.textContent = held
      ? `${SLOTS.left} (holds the ${itemLabel(held.item)})` : SLOTS.left;
  }

  private toggle({ element }: ItemWindow): void {
    element.hidden = !element.hidden;
    this.tip.hidden = true;
  }

  private addButton(item: ItemView): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'item';
    const amount = document.createElement('span');
    button.append(drawItem(item.kind), amount);
    const current = () => this.items.get(item.id)!.item;
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      const box = button.getBoundingClientRect();
      this.begin(current(), event, { x: event.clientX - box.left, y: event.clientY - box.top });
    });
    button.addEventListener('dblclick', () => this.use(current()));
    const tell = () => {
      const box = button.getBoundingClientRect();
      if (!this.drag) this.showTip(current(), { x: box.left, y: box.top });
    };
    const hide = () => { this.tip.hidden = true; };
    button.addEventListener('pointerenter', tell);
    button.addEventListener('focus', tell);
    button.addEventListener('pointerleave', hide);
    button.addEventListener('blur', hide);
    return button;
  }

  private showTip(item: ItemView, { x, y }: Point): void {
    this.described = item.id;
    this.tip.textContent = itemLabel(item);
    this.tip.hidden = false;
    const left = Math.min(x + 14, window.innerWidth - this.tip.offsetWidth - 4);
    this.tip.style.translate = `${Math.max(4, left)}px ${Math.max(4, y - 30)}px`;
  }

  private begin(item: ItemView, event: PointerEvent, grip: Point): void {
    this.endDrag();
    const picture = drawItem(item.kind);
    picture.id = 'dragged';
    this.drag = { item, grip, start: at(event), moved: false, split: event.shiftKey, picture };
    this.ground.setDragging(true);
  }

  private moveTo(event: PointerEvent): void {
    this.pointer = { at: at(event), target: event.target };
    const { drag } = this;
    if (!drag) return;
    const { x, y } = at(event);
    if (!drag.moved) {
      if (Math.hypot(x - drag.start.x, y - drag.start.y) < DRAG_PIXELS) return;
      drag.moved = true;
      document.body.append(drag.picture);
    }
    drag.picture.style.translate = `${x - drag.grip.x}px ${y - drag.grip.y}px`;
  }

  private drop(event: PointerEvent): void {
    const { drag } = this;
    this.endDrag();
    if (!drag) return;
    const to = drag.moved && this.destination(drag, at(event));
    if (to) this.ask(drag.item, to, drag.split);
  }

  private endDrag(): void {
    this.drag?.picture.remove();
    this.drag = null;
    this.ground.setDragging(false);
  }

  private destination({ item, grip }: Drag, screen: Point): Destination | null {
    const target = document.elementFromPoint(screen.x, screen.y);
    if (target === this.canvas) {
      const under = this.ground.itemAt(screen);
      if (under && under.id !== item.id && kindOf(under).bag) return { in: 'bag', id: under.id, at: null };
      return { in: 'ground', ...this.ground.tileAt(screen) };
    }
    for (const { item: other, button } of this.items.values()) {
      if (!button.contains(target) || other.id === item.id) continue;
      if (kindOf(other).bag) return { in: 'bag', id: other.id, at: null };
      if (other.kind === item.kind && kindOf(item).stacks) return { in: 'stack', id: other.id };
    }
    if (this.worn.element.contains(target)) return { in: 'worn' };
    if (this.pack.content.contains(target)) return { in: 'pack', at: spotIn(this.pack.content, screen, grip) };
    for (const [id, { content }] of this.bags) {
      if (content.contains(target)) return { in: 'bag', id, at: spotIn(content, screen, grip) };
    }
    return null;
  }

  /** Asks the server to move the item, after asking the player how many if it is to be split. */
  private ask(item: ItemView, to: Destination, split: boolean): void {
    if (!split || item.amount === 1) {
      this.move(item, item.amount, to);
      return;
    }
    $('#split-label').textContent = `How many of ${itemLabel(item)}?`;
    this.amount.max = String(item.amount);
    this.amount.value = String(Math.floor(item.amount / 2));
    this.splitting = { item, to };
    this.ground.setTyping(true);
    this.dialog.showModal();
    this.amount.select();
  }

  private move(item: ItemView, amount: number, to: Destination): void {
    this.send({ type: 'move', id: item.id, amount, to });
  }

  /**
   * Opens a bag; puts on or takes off what can be worn; uses a tool, on whatever the player clicks
   * next or, by keyboard, on the nearest suitable thing.
   */
  private use(item: ItemView, byKeyboard = false): void {
    const source = toolFor(item)?.source;
    this.aiming = null;
    if (source && item.place.in === 'ground') this.ground.notice('Pick it up first.');
    else if (source && byKeyboard) {
      const target = this.ground.targetAtHand(source);
      if (target) this.work(item, target);
      else this.ground.notice(`Stand next to a ${source} first.`);
    } else if (source) {
      this.aiming = { tool: item, source };
      this.ground.notice(`Click a ${source} next to you. Escape cancels.`);
    } else if (kindOf(item).bag) this.send({ type: 'open', id: item.id });
    else if (item.place.in === 'worn') this.move(item, 1, { in: 'pack', at: null });
    else if (kindOf(item).slot) this.move(item, 1, { in: 'worn' });
    else this.ground.notice(`Nothing happens. A ${itemLabel({ ...item, amount: 1 })} cannot be opened, worn or used.`);
  }

  private work(tool: ItemView, { x, y }: Point): void {
    this.send({ type: 'use', id: tool.id, x, y });
  }

  private press(event: KeyboardEvent): void {
    const typing = event.target instanceof Element && event.target.closest('input, dialog');
    if (event.key === 'Escape') {
      if (!this.aiming && !this.drag && !typing) this.send({ type: 'stop' });
      this.aiming = null;
      this.endDrag();
    }
    if (typing || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (!'ickefq'.includes(key)) return;
    event.preventDefault(); // or the letter would be typed into the box that asks for an amount
    const chosen = [...this.items.values()].find(({ button }) => button === document.activeElement)?.item;
    switch (key) {
      case 'i':
        this.toggle(this.pack);
        break;
      case 'c':
        this.toggle(this.worn);
        break;
      case 'k':
        this.toggle(this.skills);
        break;
      case 'e': {
        const [item] = this.ground.itemsAtHand();
        if (item) this.ask(item, { in: 'pack', at: null }, event.shiftKey);
        else this.ground.notice('There is nothing within reach to take.');
        break;
      }
      case 'f': {
        const item = chosen ?? this.ground.itemsAtHand().find((near) => kindOf(near).bag);
        if (item) this.use(item, true);
        else this.ground.notice('Choose an item first, or stand near a bag to open it.');
        break;
      }
      case 'q':
        if (chosen) this.ask(chosen, { in: 'ground', ...this.ground.ownTile() }, event.shiftKey);
        else this.ground.notice('Choose an item in your backpack first, by clicking it or with Tab.');
        break;
    }
  }
}

/** A window that can be moved by its title and closed. */
class ItemWindow {
  readonly element = document.createElement('section');
  readonly content = document.createElement('div');

  constructor(root: HTMLElement, title: string, onClose: () => void, signal: AbortSignal) {
    const header = document.createElement('header');
    const heading = document.createElement('h2');
    const close = document.createElement('button');
    this.element.className = 'window';
    this.element.ariaLabel = title;
    heading.textContent = title;
    close.type = 'button';
    close.className = 'close';
    close.ariaLabel = `Close ${title.toLowerCase()}`;
    close.textContent = '✕';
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
  }

  moveTo(x: number, y: number): void {
    const { innerWidth, innerHeight } = window;
    const left = Math.max(GRAB_PIXELS - this.element.offsetWidth, Math.min(innerWidth - GRAB_PIXELS, x));
    this.element.style.left = `${left}px`;
    this.element.style.top = `${Math.max(0, Math.min(innerHeight - GRAB_PIXELS, y))}px`;
  }

  raise(): void {
    const others = [...document.querySelectorAll<HTMLElement>('.window')].filter((other) => other !== this.element);
    this.element.style.zIndex = String(1 + Math.max(0, ...others.map(({ style }) => Number(style.zIndex))));
  }
}

function at({ clientX, clientY }: MouseEvent): Point {
  return { x: clientX, y: clientY };
}

/** Where the picture's corner is inside a container, kept within it. */
function spotIn(content: HTMLElement, screen: Point, grip: Point): Point {
  const box = content.getBoundingClientRect();
  const within = (value: number, size: number) =>
    Math.round(Math.max(0, Math.min(size - ITEM_SIZE, value)));
  return {
    x: within(screen.x - grip.x - box.left - content.clientLeft, PACK_SIZE.width),
    y: within(screen.y - grip.y - box.top - content.clientTop, PACK_SIZE.height),
  };
}
