import {
  DEEDS, FIXED_ITEMS, HOUSE_NEEDS, HOUSE_SIZES, MAX_FRIENDS, MAX_HOUSE_NAME, NEGLECT_MS, UPKEEP, VENDORS, conditionOf, weeksToPay, type DoorSide, type HouseDesign, type HouseSize, type HouseView, type Site,
} from '../shared/houses.ts';
import { countLabel, type ItemView } from '../shared/items.ts';
import { cleanSpeech, isValidName, type ClientMessage } from '../shared/protocol.ts';
import type { Point } from '../shared/tiles.ts';
import { ItemWindow } from './item-window.ts';

/** What these windows need from the world behind them. */
export interface HouseGround {
  ownTile(): Point;
  /** Why no house can stand there now, in words for the player. */
  whyNotBuild(site: Site): string | null;
  /** Draws the house that is being planned, or none. */
  showPlan(plan: { site: Site; allowed: boolean } | null): void;
  /** One as it is now, if it still stands and the character is at it. */
  houseAtHand(id?: number): HouseView | null;
  /** How much longer the upkeep of a house is paid, in milliseconds. */
  upkeepLeft(house: number): number;
  setTyping(typing: boolean): void;
  notice(text: string): void;
}

const CONDITIONS: Record<ReturnType<typeof conditionOf>, string> = { good: 'In good repair', worn: 'Worn', rundown: 'Run down', falling: 'About to collapse' };
export const dateOf = (time: number) => new Date(time).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' });

const DESIGNS: Record<HouseDesign, string> = { log: 'Logs', stone: 'Stone' };
/** Named by where they are on the screen. */
const DOOR_SIDES: Record<DoorSide, string> = { S: 'Lower left', E: 'Lower right' };
const ARROWS: Record<string, Point> = { ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 } };
const materialsOf = (size: HouseSize, share = 1) => HOUSE_NEEDS[size].map(({ kind, amount }) => countLabel({ kind, amount: amount * share })).join(' and ');

/** Planning a house with a deed, and the sign of a house, where its owner can change it. */
export class HouseWindows {
  private readonly ground: HouseGround;
  private readonly send: (message: ClientMessage) => void;
  private readonly plan: ItemWindow;
  private readonly needs = document.createElement('p');
  private readonly verdict = document.createElement('p');
  private readonly buildButton = button('Build it here', () => this.build());
  private planned: { deed: number; site: Site } | null = null;
  /** Kept for the next plan, as the buttons show it. */
  private readonly chosen: Pick<Site, 'design' | 'door'> = { design: 'log', door: 'S' };
  private readonly sign: ItemWindow;
  private readonly about = document.createElement('p');
  private readonly condition = document.createElement('p');
  private readonly payWeek = button('', () => this.pay(1));
  private readonly payAll = button('', () => this.pay(this.weeks));
  /** How many can be paid now. */
  private weeks = 0;
  private readonly owner = document.createElement('form');
  private readonly name = document.createElement('input');
  private readonly friends = document.createElement('form');
  private readonly friendList = document.createElement('ul');
  private readonly friend = document.createElement('input');
  private readonly doorButton = button('', () => this.send({ type: 'house', open: !this.read?.open }));
  private readonly vendors = document.createElement('p');
  private readonly hire = button('Place a vendor where you stand', () => this.send({ type: 'hire' }));
  private readonly dialog = document.querySelector<HTMLDialogElement>('#demolish')!;
  /** The house whose sign is shown, as it was last seen. */
  private read: HouseView | null = null;

  constructor(root: HTMLElement, ground: HouseGround, send: (message: ClientMessage) => void, signal: AbortSignal) {
    this.ground = ground;
    this.send = send;
    this.plan = new ItemWindow(root, 'Build a house', () => this.stopPlanning(), signal);
    this.plan.content.className = 'house';
    const help = document.createElement('p');
    help.textContent = 'Click the ground, or press the arrow keys, to choose the place.';
    this.verdict.role = 'status';
    this.buildButton.className = 'primary';
    this.plan.content.append(help, this.choice('Walls', 'design', DESIGNS), this.choice('Door', 'door', DOOR_SIDES), this.needs, this.verdict, this.buildButton);
    this.plan.moveTo(12, 12);
    this.plan.element.hidden = true;

    this.sign = new ItemWindow(root, 'House', () => this.stopReading(), signal);
    this.sign.content.className = 'house';
    const label = document.createElement('label');
    this.name.maxLength = MAX_HOUSE_NAME;
    this.name.required = true;
    this.name.autocomplete = 'off';
    label.append('Name of the house', this.name);
    this.owner.append(label, button('Change the name', null), this.doorButton, button('Take the house down', () => this.askDemolish(), 'danger'));
    this.owner.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = cleanSpeech(this.name.value);
      if (name) this.send({ type: 'house', name });
      this.name.blur(); // or the keys would not walk
    });
    const friendLabel = document.createElement('label');
    this.friend.maxLength = 16;
    this.friend.required = true;
    this.friend.autocomplete = 'off';
    friendLabel.append(`Friends, who may enter (up to ${MAX_FRIENDS})`, this.friend);
    this.friends.append(this.friendList, friendLabel, button('Add a friend by name', null));
    this.friends.addEventListener('submit', (event) => {
      event.preventDefault();
      const befriend = cleanSpeech(this.friend.value);
      if (isValidName(befriend)) this.send({ type: 'house', befriend });
      else this.ground.notice('That is not a name.');
      this.friend.value = '';
      this.friend.blur();
    });
    for (const input of [this.name, this.friend]) {
      input.addEventListener('focus', () => ground.setTyping(true));
      input.addEventListener('blur', () => ground.setTyping(false));
    }
    this.sign.content.append(this.about, this.vendors, this.hire, this.condition, this.payWeek, this.payAll, this.friends, this.owner);
    this.sign.moveTo(12, 12);
    this.sign.element.hidden = true;
    this.dialog.querySelector('form')!.addEventListener('submit', (event) => {
      if (((event as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'demolish') this.send({ type: 'demolish' });
    }, { signal });
    this.dialog.addEventListener('close', () => ground.setTyping(this.dialog.open), { signal });
  }

  get planning(): boolean {
    return this.planned !== null;
  }

  startPlanning({ id, kind }: ItemView): void {
    const size = DEEDS[kind as keyof typeof DEEDS];
    const { x, y } = this.ground.ownTile();
    // Behind the character, as close as it may stand.
    this.planned = { deed: id, site: { size, ...this.chosen, x: Math.max(0, x - HOUSE_SIZES[size] / 2), y: Math.max(0, y - HOUSE_SIZES[size] - 2) } };
    this.needs.textContent = `Takes the deed and ${materialsOf(size)} from your backpack.`;
    this.plan.element.hidden = false;
    this.plan.raise();
    this.update();
    this.buildButton.focus({ preventScroll: true });
  }

  stopPlanning(): void {
    this.planned = null;
    this.ground.showPlan(null);
    hide(this.plan);
  }

  /** Puts the middle of the planned house on a tile. */
  placeAt({ x, y }: Point): void {
    if (!this.planned) return;
    const half = HOUSE_SIZES[this.planned.site.size] / 2;
    this.change({ x: Math.max(0, x - half), y: Math.max(0, y - half) });
  }

  /** Whether a key moved the planned house. */
  press(key: string): boolean {
    const way = ARROWS[key];
    if (!way || !this.planned) return false;
    const { x, y } = this.planned.site;
    this.change({ x: Math.max(0, x + way.x), y: Math.max(0, y + way.y) });
    return true;
  }

  /** Keeps the windows true. Called every frame, because everyone moves. */
  update(): void {
    if (this.planned) {
      const { site } = this.planned;
      const reason = this.ground.whyNotBuild(site);
      const verdict = reason ?? 'The house can stand here.';
      if (this.verdict.textContent !== verdict) this.verdict.textContent = verdict;
      this.verdict.classList.toggle('lacking', reason !== null);
      this.buildButton.ariaDisabled = String(reason !== null); // still answers, with the reason
      this.ground.showPlan({ site, allowed: reason === null });
    }
    if (!this.read) return;
    const now = this.ground.houseAtHand(this.read.id);
    if (!now) this.stopReading();
    else if (now !== this.read) this.show(now);
    else this.showUpkeep(now);
  }

  open(house: HouseView): void {
    this.name.value = house.name;
    this.show(house);
    this.sign.element.hidden = false;
    this.sign.raise();
  }

  close(): void {
    this.stopPlanning();
    this.dialog.close();
  }

  private show(house: HouseView): void {
    if (this.read?.id === house.id && this.read.name !== house.name) this.name.value = house.name;
    this.read = house;
    this.sign.rename(house.name);
    this.about.textContent = `Built by ${house.builder}. ${house.open ? 'Everyone may enter.' : house.yours ? 'Only you and your friends may enter.' : house.friend ? 'It is private, but you are a friend and may enter.' : 'It is private.'}${
      house.yours ? ` Right-click something on its floor, or press X next to it, to fix it there. It holds ${FIXED_ITEMS[house.size]} fixed things.` : ''}`;
    this.showUpkeep(house);
    const count = house.vendors?.length ?? 0;
    this.vendors.textContent = house.yours ? `Vendors: ${count} of ${VENDORS[house.size]}. They sell your things while you are away. Go inside to place one.`
      : count ? 'Vendors sell things inside.' : 'No vendors inside.';
    this.hire.hidden = !house.yours || count >= VENDORS[house.size];
    this.owner.hidden = this.friends.hidden = !house.yours;
    this.friendList.replaceChildren(...(house.friends ?? []).map((name) => {
      const row = document.createElement('li');
      const remove = button('Remove', () => this.send({ type: 'house', unfriend: name }));
      remove.ariaLabel = `Remove ${name}`;
      row.append(name, remove);
      return row;
    }));
    this.doorButton.textContent = house.open ? 'Close it to others' : 'Open it to everyone';
  }

  private showUpkeep({ id, size, yours }: HouseView): void {
    const left = this.ground.upkeepLeft(id);
    const condition = conditionOf(left);
    const day = Date.now() + left;
    this.weeks = weeksToPay(left);
    const text = `${CONDITIONS[condition]}. ${left >= 0 ? `Its upkeep is paid until ${dateOf(day)}.` : `Its upkeep is owed since ${dateOf(day)}.`}${
      left < 0 && (yours || condition === 'falling') ? ` Unless someone pays, it collapses on ${dateOf(day + NEGLECT_MS)}.` : ''}`;
    if (this.condition.textContent === text && this.payWeek.hidden === (this.weeks < 1)) return;
    this.condition.textContent = text;
    this.condition.classList.toggle('lacking', left < 0);
    this.payWeek.hidden = this.weeks < 1;
    this.payAll.hidden = this.weeks < 2;
    this.payWeek.textContent = `Pay a week (${UPKEEP[size]} gold)`;
    this.payAll.textContent = `Pay ${this.weeks} weeks (${this.weeks * UPKEEP[size]} gold)`;
  }

  private pay(weeks: number): void {
    if (this.read) this.send({ type: 'upkeep', id: this.read.id, weeks });
  }

  private stopReading(): void {
    this.read = null;
    this.dialog.close();
    hide(this.sign);
  }

  private build(): void {
    if (!this.planned) return;
    const { deed, site: { x, y, design, door } } = this.planned;
    this.send({ type: 'build', id: deed, x, y, design, door });
  }

  private askDemolish(): void {
    if (!this.read) return;
    this.dialog.querySelector('h2')!.textContent = `Take down ${this.read.name}?`;
    this.dialog.querySelector('p')!.textContent = `The house and its deed are gone for good. You get back ${materialsOf(this.read.size, 1 / 2)}. What lies on its floor, fixed or not, stays there for an hour, for anyone to take.`;
    this.ground.setTyping(true);
    this.dialog.showModal();
  }

  private change(change: Partial<Site>): void {
    if (!this.planned) return;
    Object.assign(this.planned.site, change);
    this.update();
  }

  private choice<K extends 'design' | 'door'>(title: string, key: K, names: Record<Site[K], string>): HTMLElement {
    const group = document.createElement('div');
    group.className = 'choices';
    group.role = 'group';
    group.ariaLabel = title;
    const row = document.createElement('div');
    const options = (Object.entries(names) as [Site[K], string][]).map(([value, name], i) => {
      const option = button(name, () => {
        this.chosen[key] = value;
        this.change(this.chosen);
        for (const other of options) other.ariaPressed = String(other === option);
      });
      option.ariaPressed = String(i === 0);
      return option;
    });
    row.append(`${title}:`, ...options);
    group.append(row);
    return group;
  }
}

/** Hiding a box does not always tell it that it lost the keyboard. */
export function hide({ element }: ItemWindow): void {
  if (element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  element.hidden = true;
}

/** Without something to do, it submits its form. */
export function button(text: string, onClick: (() => void) | null, look = ''): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = onClick ? 'button' : 'submit';
  element.className = look;
  element.textContent = text;
  if (onClick) element.addEventListener('click', onClick);
  return element;
}
