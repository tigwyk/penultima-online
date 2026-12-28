import {
  RECIPES, craftChances, isCraftable, materialsOf, repairCost, whyNotRepair, type Craftable,
} from '../shared/crafting.ts';
import {
  ITEM_KINDS, ITEM_SIZE, MAX_STACK, PACK_SIZE, SLOTS, itemDetails, itemLabel, kindOf, type Destination, type ItemKind, type ItemView,
  type Corpse, type Slot,
} from '../shared/items.ts';
import { useOf, type Workplace } from '../shared/gathering.ts';
import type { ClientMessage } from '../shared/protocol.ts';
import { LOTS, SELLS, offerFor, priceOf, type Ware } from '../shared/shop.ts';
import {
  ATTRIBUTES, SKILLS, maxHealth, maxStamina, type Attribute, type Sheet, type Skill,
} from '../shared/skills.ts';
import type { Direction, Point } from '../shared/tiles.ts';
import { cursor, walkCursor, type Cursor } from './cursors.ts';
import { FirstSteps } from './first-steps.ts';
import { drawItem } from './item-art.ts';
import { ItemWindow } from './item-window.ts';
import { TradeWindow, type TradeView } from './trade-window.ts';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

/** A press that moves less than this is a click, not a drag. */
const DRAG_PIXELS = 4;

/** Another player close enough to trade with. */
export interface Person {
  id: number;
  name: string;
  ghost: boolean;
}

/** Those who are always there and answer a click. */
export type Resident = 'shopkeeper' | 'healer';

/** Where a dragged item can go: also into a trade, with the person it was dropped on if that is how. */
type Goal = Destination | { in: 'offer'; person?: Person };

/** What the windows need from the world behind them. Places on the screen are in CSS pixels. */
export interface Ground {
  itemAt(screen: Point): ItemView | null;
  /** The nearest tile of the map. */
  tileAt(screen: Point): Point;
  canReach(item: ItemView): boolean;
  /** Those within reach, the nearest first. */
  itemsAtHand(): ItemView[];
  ownTile(): Point;
  /** The tile of a workplace drawn at a point, if the character can work there. */
  workplaceUnder(kind: Workplace, screen: Point): Point | null;
  /** The nearest one the character can work at. */
  workplaceAtHand(kind: Workplace): Point | null;
  /** The one drawn at a point, if close enough to speak to. */
  residentUnder(screen: Point): Resident | null;
  residentAtHand(who: Resident): boolean;
  personUnder(screen: Point): Person | null;
  /** The same, however far away. */
  personInView(screen: Point): Person | null;
  writeTo(name: string): void;
  askReport(name: string): void;
  isOwn(screen: Point): boolean;
  ownId(): number;
  isGhost(): boolean;
  /** Which way the character would walk to a point, or null if it is there already. */
  wayTo(screen: Point): Direction | null;
  /** Whether the mouse is walking the character. */
  isWalking(): boolean;
  isOverloaded(): boolean;
  /** The monster drawn at a point, however far away. */
  monsterUnder(screen: Point): { id: number; name: string } | null;
  nearestMonster(): number | null;
  /** The nearest one. */
  personAtHand(): Person | null;
  /** While something is dragged, the mouse must not walk the character. */
  setDragging(dragging: boolean): void;
  /** While an amount is typed, keys must not walk the character. */
  setTyping(typing: boolean): void;
  notice(text: string): void;
}

/** What the pointer shows on something that a tool in use, or a bandage, is good for. */
const USES: Record<Workplace | 'person', Cursor> = { rock: 'mine', tree: 'chop', forge: 'smelt', anvil: 'smith', person: 'heal' };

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
  private readonly help: ItemWindow;
  /** What a newcomer could try, ticked off from here and from the world. */
  readonly firstSteps: FirstSteps;
  /** What can be made at an anvil; shown while the character is at one. */
  private readonly craft: ItemWindow;
  private readonly recipes = new Map<Craftable, CraftRow>();
  private readonly repairs = document.createElement('ul');
  private readonly noRepairs = document.createElement('p');
  private blacksmithing = 0;
  /** Shown while the character is close to the shopkeeper. */
  private readonly shop: ItemWindow;
  private readonly gold = document.createElement('p');
  private readonly wares = new Map<Ware, ShopRow>();
  /** By the id of the item. */
  private readonly sales = new Map<number, ShopRow>();
  private readonly saleList = document.createElement('ul');
  private readonly noSales = document.createElement('p');
  /** Whom a button was pressed on that is not yet let go. */
  private hailing: Resident | null = null;
  private readonly values = document.createElement('dl');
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
  private splitting: { item: ItemView; to: Goal } | null = null;
  private readonly trade: TradeWindow;
  /** To be offered once the person it was dropped on agrees to trade. */
  private gift: { item: number; amount: number; person: number } | null = null;
  /** What can be done with a person who was clicked with the right button. */
  private readonly menu = document.createElement('div');
  /** A tool or bandage waiting for the player to click what to use it on. */
  private aiming: { tool: ItemView; at: Workplace | 'person' } | null = null;
  private pointer: { at: Point; target: EventTarget | null } | null = null;

  constructor(canvas: HTMLCanvasElement, ground: Ground, send: (message: ClientMessage) => void) {
    this.canvas = canvas;
    this.ground = ground;
    this.send = send;
    this.root.hidden = false;
    this.pack = this.addContainer('Backpack', () => this.toggle(this.pack));
    this.pack.element.classList.add('bag');
    this.pack.moveTo(window.innerWidth - this.pack.element.offsetWidth - 12, 12);
    this.worn = this.addWindow('Worn', () => this.toggle(this.worn));
    this.slots = this.fillWorn();
    this.worn.moveTo(window.innerWidth - this.worn.element.offsetWidth - 12, 12 + this.pack.element.offsetHeight + 8);
    this.skills = this.addWindow('Skills', () => this.toggle(this.skills));
    this.fillSkills();
    this.skills.moveTo(334, 12); // beside the things to try
    this.skills.element.hidden = true;
    const steps = this.addWindow('Things to try', () => this.firstSteps.close());
    steps.moveTo(12, 12);
    this.firstSteps = new FirstSteps(steps, ground.ownId());
    this.help = this.addWindow('Help', () => this.toggle(this.help));
    this.fillHelp();
    this.craft = this.addWindow('Blacksmithing', () => this.closeCraft());
    this.craft.content.className = 'craft';
    this.craft.moveTo(12, 12);
    this.fillCraft();
    this.craft.element.hidden = true;

    this.shop = this.addWindow('Shopkeeper', () => this.closeShop());
    this.shop.content.className = 'craft shop';
    this.shop.moveTo(12, 12);
    this.fillShop();
    this.shop.element.hidden = true;

    const { signal } = this.listeners;
    const panels = $('#panels');
    panels.hidden = false;
    for (const [id, panel] of [['pack', this.pack], ['worn', this.worn], ['skills', this.skills], ['help', this.help]] as const) {
      $(`#show-${id}`).addEventListener('click', () => this.toggle(panel), { signal });
    }
    // Or the button would keep the keyboard, and Enter would press it again instead of opening the chat.
    panels.addEventListener('mousedown', (event) => event.preventDefault(), { signal });
    this.trade = new TradeWindow(this.root, send, signal);
    this.menu.className = 'menu';
    this.menu.hidden = true;
    this.root.append(this.menu);

    // A press that begins on a window belongs to it, also when the pointer then moves over the world.
    window.addEventListener('pointerdown', (event) => {
      if (event.target !== canvas) ground.setDragging(true);
    }, { signal });
    canvas.addEventListener('pointerdown', (event) => {
      this.hailing = null;
      if (this.aiming) {
        ground.setDragging(true); // this press must not walk
        const { tool, at: kind } = this.aiming;
        this.aiming = null;
        if (event.button !== 0) return;
        if (kind !== 'person') this.work(tool, ground.workplaceUnder(kind, at(event)) ?? ground.tileAt(at(event)));
        else this.bandage(ground.personUnder(at(event))?.id ?? (ground.isOwn(at(event)) ? ground.ownId() : null));
        return;
      }
      const resident = event.button === 0 && ground.residentUnder(at(event));
      const item = event.button === 0 && ground.itemAt(at(event));
      if (event.button === 0 && ground.monsterUnder(at(event))) {
        ground.setDragging(true); // or the first of two clicks would walk away
      } else if (item && ground.canReach(item) && kindOf(item).fixed) ground.setDragging(true);
      else if (item && ground.canReach(item)) {
        this.begin(item, event, { x: ITEM_SIZE / 2, y: ITEM_SIZE / 2 });
      } else if (event.button === 0 && ground.workplaceUnder('anvil', at(event))) {
        ground.setDragging(true);
      } else if (resident) {
        ground.setDragging(true);
        this.hailing = resident;
      } else if (event.button === 2 && ground.personInView(at(event))) ground.setDragging(true);
    }, { signal });
    canvas.addEventListener('click', () => {
      if (this.hailing === 'shopkeeper') this.openShop();
      else if (this.hailing) this.send({ type: 'healer' });
      this.hailing = null;
    }, { signal });
    canvas.addEventListener('contextmenu', (event) => {
      const person = ground.personInView(at(event));
      if (!person) return;
      event.preventDefault();
      this.openMenu(person, at(event));
    }, { signal });
    canvas.addEventListener('dblclick', (event) => {
      const monster = ground.monsterUnder(at(event));
      const item = ground.itemAt(at(event));
      if (monster) this.send({ type: 'attack', id: monster.id });
      else if (item && ground.canReach(item)) this.use(item);
      else if (ground.workplaceUnder('anvil', at(event))) this.openCraft();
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
    this.markOffered(item, button);
    button.lastElementChild!.textContent = item.amount > 1 ? item.amount.toLocaleString('en') : '';
    if (this.described === item.id) this.tip.textContent = itemDetails(item);
    this.showHands();
    this.showCraft();
    this.showShop();
    if (item.kind === 'ore' && place.in === 'pack') this.firstSteps.did('mine');
    if (item.kind === 'log' && place.in === 'pack') this.firstSteps.did('chop');
    if (this.holds('bow')) this.firstSteps.did('holdBow');
    if (this.holds('sword') && this.holds('shield')) this.firstSteps.did('holdSword');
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
    this.showCraft();
    this.showShop();
  }

  /** Bags and corpses that had nothing in them when they were closed. */
  private readonly emptied = new Set<number>();

  /** Shows the inside of a bag, or of a corpse. */
  opened(id: number, items: ItemView[], corpse?: Corpse): void {
    this.forgetInside(id);
    let bag = this.bags.get(id);
    if (!bag) {
      bag = this.addContainer(corpse ? `Corpse of ${corpse.name}` : 'Bag', () => {
        this.closed(id);
        this.send({ type: 'close', id });
      });
      if (!corpse) bag.element.classList.add('bag');
      const step = this.bags.size % 6;
      bag.moveTo(300 + step * 28, 130 + step * 28);
      this.bags.set(id, bag);
      if (corpse) {
        const all = document.createElement('button');
        all.type = 'button';
        all.className = 'all';
        all.textContent = 'Take all';
        all.addEventListener('click', () => this.send({ type: 'takeAll', id }));
        bag.element.append(all);
        all.focus({ preventScroll: true });
      }
    }
    bag.raise();
    for (const item of items) this.show(item);
  }

  closed(id: number): void {
    const bag = this.bags.get(id);
    if (!bag) return;
    if (!bag.element.querySelector('.item')) this.emptied.add(id);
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

  showSheet({ skills, attributes }: Sheet, arrived = false): void {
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
    this.blacksmithing = skills.blacksmithing;
    this.showCraft();
    if (arrived) this.firstSteps.choose(skills);
  }

  /** Names what the pointer is on. Called every frame, because the world moves under the pointer. */
  hover(): void {
    const { pointer } = this;
    const item = pointer && !this.drag && pointer.target === this.canvas
      ? this.ground.itemAt(pointer.at) : null;
    if (!this.craft.element.hidden && !this.ground.workplaceAtHand('anvil')) this.closeCraft();
    if (!this.shop.element.hidden && !this.ground.residentAtHand('shopkeeper')) this.closeShop();
    const monster = pointer?.target === this.canvas && !this.drag && this.ground.monsterUnder(pointer.at);
    const free = pointer?.target === this.canvas && !item && !monster;
    const resident = free && this.ground.residentUnder(pointer.at);
    const onAnvil = free && this.ground.workplaceUnder('anvil', pointer.at);
    const person = free && !this.drag && !resident && !onAnvil && this.ground.personUnder(pointer.at);
    if (pointer?.target === this.canvas) {
      this.setCursor(this.aiming ? cursor(this.fits(this.aiming.at, pointer.at) ? USES[this.aiming.at] : 'aim')
        : this.ground.isWalking() ? this.wayCursor(pointer.at)
        : resident === 'healer' ? cursor('heal')
        : this.ground.isGhost() ? this.wayCursor(pointer.at) // nothing else answers the dead
        : monster ? cursor(this.holds('bow') ? 'shoot' : 'attack')
        : item && this.ground.canReach(item) ? cursor(kindOf(item).fixed ? 'look' : 'grab')
        : onAnvil ? cursor('smith') : resident ? cursor('shop') : person ? cursor('trade')
        : this.wayCursor(pointer.at));
    }
    if (monster) this.showText(`${monster.name}. Double-click to attack.`, pointer!.at);
    else if (item) this.showTip(item, pointer!.at);
    else if (person) this.showText(person.ghost ? `The ghost of ${person.name}` : `${person.name}. Right-click to trade.`, pointer!.at);
    else if (resident === 'healer') this.showText('The healer. Click to be brought back to life.', pointer!.at);
    else if (this.drag || pointer?.target === this.canvas) this.tip.hidden = true;
  }

  private shownCursor = '';

  private setCursor(value: string): void {
    if (value === this.shownCursor) return; // this runs every frame, and the values are long
    this.shownCursor = value;
    this.canvas.style.cursor = value;
  }

  private wayCursor(screen: Point): string {
    const way = this.ground.wayTo(screen);
    if (way === null) return cursor('arrow');
    return this.ground.isOverloaded() ? cursor('heavy') : walkCursor(way, this.ground.isGhost() ? 'bones' : 'point');
  }

  private holds(kind: ItemKind): boolean {
    return [...this.items.values()].some(({ item }) => item.kind === kind && item.place.in === 'worn');
  }

  /** Whether what is being used is good for something drawn at a point and within reach. */
  private fits(use: Workplace | 'person', screen: Point): boolean {
    return use === 'person' ? this.ground.personUnder(screen) !== null || this.ground.isOwn(screen)
      : this.ground.workplaceUnder(use, screen) !== null;
  }

  destroy(): void {
    this.listeners.abort();
    this.endDrag();
    this.dialog.close();
    this.root.hidden = true;
    $('#panels').hidden = true;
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
    content.append(this.values);
  }

  private fillHelp(): void {
    const { content, element } = this.help;
    content.className = 'help';
    content.append($<HTMLTemplateElement>('#help').content.cloneNode(true));
    content.querySelector('button')!.addEventListener('click', () => this.firstSteps.open());
    this.help.moveTo((window.innerWidth - element.offsetWidth) / 2, 12);
    element.hidden = true;
  }

  private fillCraft(): void {
    const list = document.createElement('ul');
    const heading = document.createElement('h3');
    for (const kind of Object.keys(RECIPES) as Craftable[]) {
      const row = new CraftRow(kind, ITEM_KINDS[kind].one, 'Make', () => {
        const anvil = this.ground.workplaceAtHand('anvil');
        if (anvil) this.send({ type: 'craft', kind, x: anvil.x, y: anvil.y });
      });
      this.recipes.set(kind, row);
      list.append(row.element);
    }
    heading.textContent = 'Repair';
    this.noRepairs.textContent = 'Nothing you carry or wear needs it.';
    this.craft.content.append(list, heading, this.noRepairs, this.repairs);
  }

  /** Compares every recipe and repair with the skill and with what is directly in the backpack, as the server does. */
  private showCraft(): void {
    if (this.craft.element.hidden) return;
    const percent = (chance: number) => `${Math.round(chance * 100)}%`;
    const show = (row: CraftRow, kind: Craftable, materials: [ItemKind, number][], odds: string) => {
      const needs = materials.map(([material, amount]) => ({ material, amount, has: this.held(material) }));
      const { from } = RECIPES[kind].task;
      const skilled = this.blacksmithing >= from * 10;
      row.show(
        `${needs.map(({ material, amount }) => (amount === 1 ? '1 ' : '') + itemLabel({ kind: material, amount })).join(', ')}`
          + ` (you have ${needs.map(({ has }) => has).join(', ')})`,
        needs.every(({ amount, has }) => has >= amount),
        skilled ? odds : `Needs Blacksmithing ${from}`, skilled,
      );
    };
    for (const [kind, row] of this.recipes) {
      const { success, exceptional } = craftChances(this.blacksmithing, kind);
      show(row, kind, materialsOf(kind), `Success ${percent(success)}, exceptional ${percent(exceptional)}`);
    }

    const focused = this.repairs.contains(document.activeElement);
    const chosen = (document.activeElement as HTMLElement | null)?.dataset.item;
    this.repairs.replaceChildren();
    for (const { item } of this.items.values()) {
      const { id, kind, place, durability, maximum } = item;
      const state = whyNotRepair(item);
      if (!isCraftable(kind) || place.in === 'bag' || durability === maximum || state === 'whole' || this.isOffered(id)) continue;
      const row = new CraftRow(kind, `${itemLabel(item)}, ${durability} of ${maximum}`, 'Repair', () => {
        const anvil = this.ground.workplaceAtHand('anvil');
        if (anvil) this.send({ type: 'repair', id, x: anvil.x, y: anvil.y });
      });
      const { ingots, loss } = repairCost(kind);
      if (state === 'spent') row.show('Too worn to be repaired again', false, '', true);
      else {
        const failed = maximum! - 2 * loss;
        const { success } = craftChances(this.blacksmithing, kind);
        const risk = failed > 0 ? `. Failure: at most ${failed}` : '. Failure destroys it';
        show(row, kind, [['ingot', ingots]],
          `Success ${percent(success)}: ${maximum! - loss} of ${maximum! - loss}${success < 1 ? risk : ''}`);
      }
      row.button.dataset.item = String(id);
      this.repairs.append(row.element);
      if (focused && chosen === String(id)) row.button.focus({ preventScroll: true });
    }
    this.noRepairs.hidden = this.repairs.childElementCount > 0;
    // Not to a recipe, or pressing Enter once too often would spend materials.
    if (focused && !this.repairs.contains(document.activeElement)) {
      this.craft.close.focus();
    }
  }

  /** How much of a material is directly in the backpack. */
  private held(material: ItemKind): number {
    return [...this.items.values()].reduce(
      (sum, { item }) => sum + (item.kind === material && item.place.in === 'pack' && !this.isOffered(item.id) ? item.amount : 0), 0,
    );
  }

  private openCraft(): void {
    this.craft.element.hidden = false;
    this.craft.raise();
    this.showCraft();
    this.recipes.get('pickaxe')!.button.focus();
  }

  private closeCraft(): void {
    this.craft.element.hidden = true;
  }

  private fillShop(): void {
    const buying = document.createElement('h3');
    const selling = document.createElement('h3');
    const list = document.createElement('ul');
    buying.textContent = 'Buy';
    selling.textContent = 'Sell from your backpack';
    this.noSales.textContent = 'You have nothing the shopkeeper wants.';
    for (const kind of Object.keys(SELLS) as Ware[]) {
      const row = new ShopRow(kind, 'Buy', this.ground, (amount) => this.send({ type: 'buy', kind, amount }));
      this.wares.set(kind, row);
      list.append(row.element);
    }
    this.shop.content.append(this.gold, buying, list, selling, this.noSales, this.saleList);
  }

  private showShop(): void {
    if (this.shop.element.hidden) return;
    const gold = this.held('gold');
    this.gold.textContent = `You have ${itemLabel({ kind: 'gold', amount: gold })}`;
    for (const [kind, row] of this.wares) {
      row.show(ITEM_KINDS[kind].one, (amount) => priceOf(kind, amount), MAX_STACK, gold, LOTS[kind]);
    }

    const wanted = new Set<number>();
    for (const { item } of this.items.values()) {
      const { id, kind, place, amount } = item;
      const offer = offerFor(item);
      if (place.in !== 'pack' || offer === null || this.isOffered(id)) continue;
      wanted.add(id);
      let row = this.sales.get(id);
      if (!row) {
        row = new ShopRow(kind, 'Sell', this.ground, (some) => this.send({ type: 'sell', id, amount: some }));
        this.sales.set(id, row);
        this.saleList.append(row.element);
      }
      row.show(itemDetails(item), (some) => offer * some, amount);
    }
    for (const [id, { element }] of this.sales) {
      if (wanted.has(id)) continue;
      // Not to the next thing, or pressing Enter once too often would sell it.
      if (element.contains(document.activeElement)) this.shop.close.focus();
      element.remove();
      this.sales.delete(id);
    }
    this.noSales.hidden = this.sales.size > 0;
  }

  private openShop(): void {
    this.shop.element.hidden = false;
    this.shop.raise();
    this.showShop();
    this.firstSteps.did('shop');
    this.wares.get('pickaxe')!.button.focus();
  }

  private closeShop(): void {
    // Hiding a box does not always tell it that it lost the keyboard.
    if (this.shop.element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.shop.element.hidden = true;
  }

  /** Marks the left hand while a bow keeps it busy. */
  private showHands(): void {
    const held = [...this.items.values()].find(({ item }) => item.place.in === 'worn' && kindOf(item).bothHands);
    this.slots.left.classList.toggle('busy', held !== undefined);
    this.slots.left.nextElementSibling!.textContent = held
      ? `${SLOTS.left} (holds the ${itemLabel(held.item)})` : SLOTS.left;
  }

  private toggle(panel: ItemWindow): void {
    panel.element.hidden = !panel.element.hidden;
    if (!panel.element.hidden) panel.raise();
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
    this.showText(itemDetails(item), { x, y });
    this.described = item.id;
  }

  private showText(text: string, { x, y }: Point): void {
    this.described = 0;
    this.tip.textContent = text;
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
      document.documentElement.classList.add('holding');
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
    document.documentElement.classList.remove('holding');
    this.drag = null;
    this.ground.setDragging(false);
  }

  private destination({ item, grip }: Drag, screen: Point): Goal | null {
    const target = document.elementFromPoint(screen.x, screen.y);
    if (target === this.canvas) {
      const under = this.ground.itemAt(screen);
      if (under && under.id !== item.id && kindOf(under).bag && !kindOf(under).fixed) return { in: 'bag', id: under.id, at: null };
      const person = this.ground.personUnder(screen);
      if (person) return { in: 'offer', person };
      return { in: 'ground', ...this.ground.tileAt(screen) };
    }
    if (this.trade.contains(target)) return { in: 'offer' };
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
  private ask(item: ItemView, to: Goal, split: boolean): void {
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

  private move(item: ItemView, amount: number, to: Goal): void {
    if (to.in === 'offer') {
      this.offer(item, amount, to.person);
      return;
    }
    this.send({ type: 'move', id: item.id, amount, to });
  }

  private offer(item: ItemView, amount: number, person?: Person): void {
    const { current } = this.trade;
    if (item.place.in === 'ground') this.ground.notice('Pick it up first.');
    else if (current?.state === 'open' && (!person || person.id === current.id)) {
      this.send({ type: 'offer', id: item.id, amount });
    } else if (person) {
      this.gift = { item: item.id, amount, person: person.id };
      this.send({ type: 'trade', id: person.id }); // which also says yes, if that person has asked
    } else this.ground.notice('The trade has not begun yet.');
  }

  showTrade(view: TradeView): void {
    const { gift } = this;
    if (view.state === 'asked' && this.trade.current?.id !== view.id) {
      this.ground.notice(`${view.name} wants to trade with you. Press T to say yes.`);
    }
    this.trade.show(view);
    this.markAll();
    if (view.state !== 'open' || !gift) return;
    if (gift.person === view.id) this.send({ type: 'offer', id: gift.item, amount: gift.amount });
    this.gift = null;
  }

  endTrade(): void {
    this.gift = null;
    this.trade.end();
    this.markAll();
  }

  /** The server refused something, perhaps the trade in which the item was to be offered. */
  forgetGift(): void {
    this.gift = null;
  }

  private isOffered(id: number): boolean {
    return this.trade.current?.yours.offers.some((offer) => offer.id === id) ?? false;
  }

  private markOffered(item: ItemView, button: HTMLButtonElement): void {
    const offered = this.isOffered(item.id);
    button.classList.toggle('offered', offered);
    button.ariaLabel = itemDetails(item) + (offered ? ', offered in the trade' : '');
  }

  private markAll(): void {
    for (const { item, button } of this.items.values()) this.markOffered(item, button);
    this.showCraft();
    this.showShop();
  }

  private openMenu({ id, name }: Person, { x, y }: Point): void {
    const choices: [string, () => void][] = [
      [`Trade with ${name}`, () => this.send({ type: 'trade', id })],
      [`Message ${name}`, () => this.ground.writeTo(name)],
      [`Mute ${name}`, () => this.send({ type: 'mute', name })],
      [`Report ${name}`, () => this.ground.askReport(name)],
    ];
    const buttons = choices.map(([text, act]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.addEventListener('click', () => {
        this.menu.hidden = true;
        act();
      });
      button.addEventListener('blur', ({ relatedTarget }) => {
        if (!(relatedTarget instanceof Node && this.menu.contains(relatedTarget))) this.menu.hidden = true;
      });
      return button;
    });
    this.menu.replaceChildren(...buttons);
    this.menu.hidden = false;
    this.menu.style.left = `${Math.min(x, window.innerWidth - this.menu.offsetWidth - 4)}px`;
    this.menu.style.top = `${Math.min(y, window.innerHeight - this.menu.offsetHeight - 4)}px`;
    buttons[0]!.focus();
  }

  /** With the keyboard: says yes, offers the chosen item, or asks the nearest person. */
  private pressTrade(chosen: ItemView | undefined, split: boolean): void {
    const { current } = this.trade;
    const person = this.ground.personAtHand();
    if (current?.state === 'asked') this.send({ type: 'trade', id: current.id });
    else if (current?.state === 'asking') this.ground.notice(`${current.name} has not answered yet.`);
    else if (current && chosen) this.ask(chosen, { in: 'offer' }, split);
    else if (current) this.ground.notice('Choose an item in your backpack to offer, by clicking it or with Tab.');
    else if (person) this.send({ type: 'trade', id: person.id });
    else this.ground.notice('Stand next to someone to trade with them.');
  }

  /**
   * Opens a bag; puts on or takes off what can be worn; uses a tool or ore, on whatever the player clicks
   * next or, by keyboard, on the nearest suitable thing or person.
   */
  private use(item: ItemView, byKeyboard = false): void {
    const place = item.kind === 'bandage' ? 'person' : useOf(item)?.at;
    this.aiming = null;
    if (place && item.place.in === 'ground') this.ground.notice('Pick it up first.');
    else if (place === 'person' && byKeyboard) this.bandage(this.ground.personAtHand()?.id ?? this.ground.ownId());
    else if (place === 'person') {
      this.aiming = { tool: item, at: place };
      this.ground.notice('Click whom to bandage: yourself or someone next to you. Escape cancels.');
    } else if (place && byKeyboard) {
      const target = this.ground.workplaceAtHand(place);
      if (target) this.work(item, target);
      else this.ground.notice(`Stand next to a ${place} first.`);
    } else if (place) {
      this.aiming = { tool: item, at: place };
      this.ground.notice(`Click a ${place} next to you. Escape cancels.`);
    } else if (kindOf(item).bag) this.send({ type: 'open', id: item.id });
    else if (item.place.in === 'worn') this.move(item, 1, { in: 'pack', at: null });
    else if (kindOf(item).slot) this.move(item, 1, { in: 'worn' });
    else this.ground.notice(`Nothing happens. A ${itemLabel({ ...item, amount: 1 })} cannot be opened, worn or used.`);
  }

  private bandage(id: number | null): void {
    if (id === null) this.ground.notice('There is nobody within reach there.');
    else this.send({ type: 'bandage', id });
  }

  private work(tool: ItemView, { x, y }: Point): void {
    this.send({ type: 'use', id: tool.id, x, y });
  }

  private press(event: KeyboardEvent): void {
    const typing = event.target instanceof Element && event.target.closest('input, dialog');
    if (event.key === 'Escape') {
      if (!this.aiming && !this.drag && !typing) this.send({ type: 'stop' });
      this.aiming = null;
      this.menu.hidden = true;
      if (!typing) this.help.element.hidden = true;
      this.endDrag();
    }
    if (typing || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (!'ickefqtrh?'.includes(key)) return;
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
      case '?':
        this.toggle(this.help);
        break;
      case 'e': {
        const item = this.ground.itemsAtHand().find((near) => !kindOf(near).fixed);
        if (item) this.ask(item, { in: 'pack', at: null }, event.shiftKey);
        else this.ground.notice('There is nothing within reach to take.');
        break;
      }
      case 'f': {
        // What is left to open first, then what may still be closed to this player, and what was empty last.
        const rank = ({ id, corpse }: ItemView) => (this.emptied.has(id) ? 2 : corpse && corpse.owner !== this.ground.ownId() ? 1 : 0);
        const item = chosen ?? this.ground.itemsAtHand().filter((near) => kindOf(near).bag && !this.bags.has(near.id))
          .sort((a, b) => rank(a) - rank(b))[0];
        if (this.ground.isGhost() && this.ground.residentAtHand('healer')) this.send({ type: 'healer' });
        else if (item) this.use(item, true);
        else if (this.ground.workplaceAtHand('anvil')) this.openCraft();
        else if (this.ground.residentAtHand('shopkeeper')) this.openShop();
        else if (this.ground.residentAtHand('healer')) this.send({ type: 'healer' });
        else this.ground.notice('Choose an item first, or stand near a bag, a corpse, an anvil, the shopkeeper or the healer.');
        break;
      }
      case 'r': {
        const id = this.ground.nearestMonster();
        if (id === null) this.ground.notice('There is nothing to fight in sight.');
        else this.send({ type: 'attack', id });
        break;
      }
      case 'h':
        this.bandage(this.ground.ownId());
        break;
      case 't':
        this.pressTrade(chosen, event.shiftKey);
        break;
      case 'q':
        if (chosen) this.ask(chosen, { in: 'ground', ...this.ground.ownTile() }, event.shiftKey);
        else this.ground.notice('Choose an item in your backpack first, by clicking it or with Tab.');
        break;
    }
  }
}

/** One thing to make or repair, with what it takes. */
class CraftRow {
  readonly element = document.createElement('li');
  readonly button = document.createElement('button');
  private readonly materials = document.createElement('p');
  private readonly odds = document.createElement('p');

  constructor(kind: ItemKind, name: string, verb: string, onClick: () => void) {
    const text = document.createElement('div');
    const title = document.createElement('p');
    title.textContent = name;
    this.button.type = 'button';
    this.button.textContent = verb;
    this.button.ariaLabel = `${verb} ${name}`;
    this.button.addEventListener('click', onClick);
    text.append(title, this.materials, this.odds);
    this.element.append(drawItem(kind), text, this.button);
  }

  show(materials: string, enough: boolean, odds: string, skilled: boolean): void {
    this.materials.textContent = materials;
    this.materials.classList.toggle('lacking', !enough);
    this.odds.textContent = odds;
    this.odds.classList.toggle('lacking', !skilled);
    this.button.ariaDisabled = String(!enough || !skilled); // still answers, with the reason
  }
}

/** One thing to buy or sell. What stacks has a box for how many. */
class ShopRow {
  readonly element = document.createElement('li');
  readonly button = document.createElement('button');
  private readonly title = document.createElement('p');
  private readonly cost = document.createElement('p');
  private readonly amount = document.createElement('input');
  private readonly verb: 'Buy' | 'Sell';
  private readonly stacks: boolean;
  private priceOf = (_amount: number) => 0;
  private lot = 1;
  private gold = Infinity;

  constructor(kind: ItemKind, verb: 'Buy' | 'Sell', ground: Ground, onDeal: (amount: number) => void) {
    this.verb = verb;
    this.stacks = kindOf({ kind }).stacks === true;
    const { amount, button } = this;
    const text = document.createElement('div');
    text.append(this.title, this.cost);
    button.type = 'button';
    button.textContent = verb;
    button.addEventListener('click', () => {
      if (amount.reportValidity()) onDeal(amount.valueAsNumber);
    });
    amount.type = 'number';
    amount.min = amount.value = '1';
    amount.required = true;
    amount.addEventListener('input', () => this.showCost());
    amount.addEventListener('focus', () => ground.setTyping(true));
    amount.addEventListener('blur', () => ground.setTyping(false));
    amount.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.repeat) button.click();
    });
    this.element.append(drawItem(kind), text);
    if (this.stacks) this.element.append(amount);
    else button.style.gridColumn = '3 / 5';
    this.element.append(button);
  }

  /** `gold` is what a customer has to spend, `lot` how many the price is given for. */
  show(name: string, priceOf: (amount: number) => number, most: number, gold = Infinity, lot = 1): void {
    const { amount } = this;
    // Selling offers everything, until another amount is typed.
    if (this.verb === 'Sell' && (amount.value === amount.max || !amount.max || amount.valueAsNumber > most)) {
      amount.value = String(most);
    }
    amount.max = String(most);
    this.title.textContent = name;
    this.button.ariaLabel = `${this.verb} ${name}`;
    amount.ariaLabel = `How many: ${name}`;
    this.priceOf = priceOf;
    this.lot = lot;
    this.gold = gold;
    this.showCost();
  }

  private showCost(): void {
    const price = this.priceOf(this.lot);
    const total = this.priceOf(this.amount.validity.valid ? this.amount.valueAsNumber : 1);
    this.cost.textContent = `${price} gold`
      + (this.stacks ? ` ${this.lot > 1 ? `for ${this.lot}` : 'each'}${total === price ? '' : `, ${total.toLocaleString('en')} gold in all`}` : '');
    this.cost.classList.toggle('lacking', total > this.gold);
    this.button.ariaDisabled = String(total > this.gold); // still answers, with the reason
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
