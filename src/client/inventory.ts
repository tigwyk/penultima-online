import { SUITS, dexterityCost } from '../shared/armour.ts';
import { EXCEPTIONAL, SHIELDS, WEAPONS, blockChance, gearDetails, knownMove, percentOf, protectionOf } from '../shared/combat.ts';
import {
  CONTRACT, CRAFTS, RECIPES, choicesFor, craftChances, isCraftable, makesOf, materialsOf, meeting, needsOf, recipeOf, recycled, repairCost, taskOf, whyNotRepair, type Craft, type Craftable, type Need,
} from '../shared/crafting.ts';
import {
  ACCESS, BANK_BOX, EXCEPTIONAL_DURABILITY, ITEM_KINDS, ITEM_SIZE, MAX_STACK, PACK_SIZE, SLOTS, countLabel, effectOf, itemDetails, itemLabel, kindOf, nameOf, stacksWith, type Destination, type ItemKind, type ItemView,
  type Access, type Corpse, type Slot, type Worn,
} from '../shared/items.ts';
import { DRAWN, isTreasureMap, mapDetails, type DrawnSize } from '../shared/charts.ts';
import { useOf, type Workplace } from '../shared/gathering.ts';
import { lockDetails } from '../shared/locks.ts';
import { FISH, fishingDetails } from '../shared/fishing.ts';
import { DOSES, POTIONS, isPotion, potionDetails, takesPoison } from '../shared/potions.ts';
import { addedBy } from '../shared/properties.ts';
import { begunSets, progressOf, setDetails, setOf } from '../shared/sets.ts';
import type { Move } from '../shared/moves.ts';
import { SPELLS, herbsOf, isForPeople, isHerb, isSpell, kindOfSpell, spellDetails, type Spell } from '../shared/spells.ts';
import type { Breakable, WorldMap } from '../shared/world-map.ts';
import { PLAIN, materialsFor, propertiesOf, type Material } from '../shared/materials.ts';
import { DEEDS, type HouseView, type Land, type Vendor } from '../shared/houses.ts';
import type { ClientMessage, ServerMessage } from '../shared/protocol.ts';
import { LOTS, SELLS, offerFor, priceOf, type Ware } from '../shared/shop.ts';
import {
  ATTRIBUTES, ATTRIBUTE_CAP, LESSON_MOST, LOCKS, SKILLS, SKILL_CAP, maxHealth, maxMana, maxStamina, noSkills, successChance, titleOf, total, type Attribute, type Lock, type Sheet, type Skill,
} from '../shared/skills.ts';
import type { Direction, Point } from '../shared/tiles.ts';
import { pressWhileOpen } from './bar.ts';
import { ChartWindow } from './chart-window.ts';
import { cursor, walkCursor, type Cursor } from './cursors.ts';
import { GuildWindow, type GuildGround } from './guild-window.ts';
import { HouseWindows, type HouseGround } from './house-windows.ts';
import { FirstSteps } from './first-steps.ts';
import { drawItem } from './item-art.ts';
import { ItemWindow } from './item-window.ts';
import type { Crime } from '../shared/lawless.ts';
import type { MusicControls } from './music.ts';
import type { SoundControls } from './sounds.ts';
import { Radar } from './radar.ts';
import { OrderBoard } from './order-board.ts';
import { ShopRow } from './shop-row.ts';
import { TradeWindow, type TradeView } from './trade-window.ts';
import { VendorWindow, type VendorGround } from './vendor-window.ts';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

/** A press that moves less than this is a click, not a drag. */
const DRAG_PIXELS = 4;

/** Another player close enough to trade with. */
export interface Person {
  id: number;
  name: string;
  title: string | null;
  ghost: boolean;
  poisoned: boolean;
  crime: Crime | null;
  /** Of its guild. */
  sign: string | null;
  /** Whether it is a fighter of a guild at war with that of the player, who is one too. */
  enemy: boolean;
}

/** Those who are always there and answer a click. */
export type Resident = 'shopkeeper' | 'healer' | 'banker' | 'forester' | 'hermit';

/** Where a dragged item can go: also into a trade, with the person it was dropped on if that is how. */
type Goal = Destination | { in: 'offer'; person?: Person };

/** What the windows need from the world behind them. Places on the screen are in CSS pixels. */
export interface Ground extends HouseGround, VendorGround, Pick<GuildGround, 'confirm'> {
  itemAt(screen: Point): ItemView | null;
  /** The world without players' houses. */
  map: WorldMap;
  /** The world with them. */
  land: Land<WorldMap>;
  /** Between two tiles while walking. */
  ownPosition(): Point;
  /** The nearest tile of the map. */
  tileAt(screen: Point): Point;
  canReach(item: ItemView): boolean;
  /** Those within reach, the nearest first. */
  itemsAtHand(): ItemView[];
  /** Whether an item on the ground, or a person, is in the player's own house. */
  isInOwnHouse(thing: ItemView | Pick<Person, 'id'>): boolean;
  /** Whether a fixed item lets the player in. */
  mayUse(item: ItemView): boolean;
  /** The house whose sign is drawn at a point. */
  signUnder(screen: Point): HouseView | null;
  /** The tile of a workplace drawn at a point, if the character can work there. */
  workplaceUnder(kind: Workplace, screen: Point): Point | null;
  /** The nearest one the character can work at. */
  workplaceAtHand(kind: Workplace): Point | null;
  /** The fishing spot at a point, however far away. */
  spotUnder(screen: Point): Point | null;
  /** The nearest one that a line reaches. */
  spotAtHand(): Point | null;
  /** Where the character's own line is, while it fishes. */
  ownLine(): Point | null;
  /** What can be smashed, or opened if it is a chest, at a point, if the character can reach it. */
  breakableUnder(screen: Point): (Point & { kind: Breakable; locked: boolean }) | null;
  /** The nearest one. */
  breakableAtHand(): Point | null;
  /** The nearest locked chest that is not open. */
  lockAtHand(): Point | null;
  /** The one drawn at a point, if close enough to speak to. */
  residentUnder(screen: Point): Resident | null;
  residentAtHand(who: Resident): boolean;
  /** The vendor drawn at a point, if it is within reach. */
  vendorUnder(screen: Point): Vendor | null;
  /** The nearest one. */
  vendorAtHand(): Vendor | null;
  personUnder(screen: Point): Person | null;
  /** The same, however far away. */
  personInView(screen: Point): Person | null;
  writeTo(name: string): void;
  askReport(name: string): void;
  isOwn(screen: Point): boolean;
  ownId(): number;
  ownName(): string;
  /** Draws a person as it was last seen. Returns what it wears, or null, with nothing drawn, if it is not in view. */
  drawFigure(id: number, canvas: HTMLCanvasElement): Worn | null;
  isGhost(): boolean;
  /** Which way the character would walk to a point, or null if it is there already. */
  wayTo(screen: Point): Direction | null;
  /** Whether the mouse is walking the character. */
  isWalking(): boolean;
  isOverloaded(): boolean;
  /** The monster drawn at a point, or the player whom the character may attack, and how many tiles away it is: far more where something is in the way. */
  foeUnder(screen: Point): { id: number; name: string; away: number; person: Person | null } | null;
  /** Whoever attacked the character last, if it can strike back. */
  attacker(): number | null;
  /** Does it, but asks first if it is the first harm that would make the player a criminal. */
  harm(id: number, act: () => void): void;
  nearestMonster(): number | null;
  /** What the character fights, or else the nearest one. */
  monsterToCastAt(): number | null;
  /** The nearest one. */
  personAtHand(): Person | null;
  /** While something is dragged, the mouse must not walk the character. */
  setDragging(dragging: boolean): void;
  notice(text: string): void;
}

/** What the pointer shows on something that a tool in use, or a bandage, is good for. */
const BREAKABLE_NAMES: Record<Breakable, string> = { barrel: 'Barrels', crate: 'Crates', pot: 'Pots', hay: 'Hay', chest: 'A chest' };
const USES: Record<Workplace | 'person', Cursor> = { rock: 'mine', tree: 'chop', forge: 'smelt', anvil: 'smith', workbench: 'smith', loom: 'smith', alchemytable: 'smith', person: 'heal' };

/** Where things are made. */
const STATIONS = [...new Set(Object.values(RECIPES).map(({ station }) => station))].filter((station) => station !== null);
/** Whether a thing is made or repaired there. What needs no station can also be made at the loom, next to its cloth. */
const isMadeAt = (kind: Craftable, place: Workplace | 'anywhere') => {
  const { station } = recipeOf(kind);
  return station ? station === place : place === 'anywhere' || place === 'loom';
};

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
function nameWithTitle({ name, title, crime, sign, enemy }: Pick<Person, 'name' | 'title' | 'crime' | 'sign' | 'enemy'>): string {
  return [sign ? `${name} [${sign}]` : name, title, crime, enemy && 'at war'].filter(Boolean).join(', ');
}

/** For a person, in the pixels of the pieces. The page shows it larger. */
function figureCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.className = 'figure';
  canvas.width = 44;
  canvas.height = 48;
  canvas.role = 'img';
  return canvas;
}

type Ledger = Extract<ServerMessage, { type: 'ledger' }>;
/** What a menu offers. */
type Choices = [text: string, act: () => void][];
const FOR_WHOM: Record<Access, string> = { owner: 'only for you', friends: 'for friends', everyone: 'for everyone' };

/** Whether nobody can take something as it lies there. */
const stays = (item: ItemView) => kindOf(item).fixed || item.fixed !== undefined;

/** Which of the opened bags something is directly in, if any. */
function bagOf(place: ItemView['place']): number | null {
  return place.in === 'bag' ? place.bag : place.in === 'bank' ? BANK_BOX : null;
}

export class Inventory {
  private readonly tip = $('#tip');
  private readonly dialog = $<HTMLDialogElement>('#split');
  private readonly amount = $<HTMLInputElement>('#split-amount');
  private readonly root = $('#windows');
  private readonly pack: ItemWindow;
  private readonly worn: ItemWindow;
  private readonly ownFigure = figureCanvas();
  /** Shows the person that was last looked at. */
  private readonly other: ItemWindow;
  private readonly otherFigure = figureCanvas();
  private readonly otherName = document.createElement('p');
  private lookedAt: number | null = null;
  private readonly skills: ItemWindow;
  private readonly help: ItemWindow;
  private readonly sound: ItemWindow;
  /** What a newcomer could try, ticked off from here and from the world. */
  readonly firstSteps: FirstSteps;
  /** What can be made and repaired at a station, shown while the character is at it, or anywhere. */
  private readonly craft: ItemWindow;
  private station: Workplace | 'anywhere' | null = null;
  /** What to make things of, by the first ingredient. The plain one where nothing is listed. */
  private readonly chosen = new Map<ItemKind, Material | undefined>();
  private readonly choices = document.createElement('div');
  private readonly recipeList = document.createElement('ul');
  private readonly recipes = new Map<Craftable, CraftRow>();
  private readonly repairs = document.createElement('ul');
  /** Repairs, contracts and recycling, which potions have none of. */
  private readonly upkeep = document.createElement('div');
  private readonly noRepairs = document.createElement('p');
  /** For each craft of the station, a contract that the player could write. */
  private readonly contracts = document.createElement('ul');
  private writing = new Map<Craft, CraftRow>();
  private readonly recyclables = document.createElement('ul');
  private readonly noRecyclables = document.createElement('p');
  private readonly recycleDialog = $<HTMLDialogElement>('#recycle');
  /** What the box that asks whether to recycle is about. */
  private recycling: ItemView | null = null;
  private skillsNow = noSkills();
  private attributesNow: Sheet['attributes'] = { strength: 0, dexterity: 0, intelligence: 0 };
  /** The spells, each with what it takes. */
  private readonly book: ItemWindow;
  private readonly spells = new Map<Spell, CraftRow>();
  private mana = 0;
  /** What a map shows. */
  private readonly chart: ChartWindow;
  private readonly radar: Radar;
  /** Where the player chooses what to draw, and on what. */
  private readonly drawing: ItemWindow;
  private readonly sheet = document.createElement('select');
  private readonly sizes = new Map<DrawnSize, CraftRow>();
  /** Shown while the character is close to the shopkeeper. */
  private readonly shop: ItemWindow;
  private readonly gold = document.createElement('p');
  private readonly wares = new Map<Ware, ShopRow>();
  /** By the id of the item. */
  private readonly sales = new Map<number, ShopRow>();
  private readonly subject = document.createElement('select');
  private readonly upTo = document.createElement('input');
  private readonly lessonPrice = document.createElement('p');
  private readonly lessonButton = document.createElement('button');
  private readonly saleList = document.createElement('ul');
  private readonly noSales = document.createElement('p');
  private readonly orders: OrderBoard;
  /** Whom a button was pressed on that is not yet let go. */
  private hailing: Resident | Vendor | null = null;
  private readonly values = document.createElement('dl');
  /** One for each skill, attribute and other number, by its key. */
  private readonly rows = new Map<string, SheetRow>();
  private readonly caps = document.createElement('p');
  private readonly skillTitle = document.createElement('p');
  private readonly slots: Record<Slot, HTMLElement>;
  private readonly weight = document.createElement('p');
  private readonly protection = document.createElement('p');
  /** Sets that are complete or begun. */
  private readonly sets = document.createElement('p');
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
  readonly houses: HouseWindows;
  readonly guild: GuildWindow;
  private readonly vendor: VendorWindow;
  /** To be offered once the person it was dropped on agrees to trade. */
  private gift: { item: number; amount: number; person: number } | null = null;
  /** What can be done with a person who was clicked with the right button. */
  private readonly menu = document.createElement('div');
  /** A tool, bandage, spell or potion of poison waiting for the player to click what to use it on. */
  private aiming: { tool: ItemView; at: Workplace | 'person' } | { spell: Spell } | { poison: ItemView } | { pick: ItemView } | { rod: ItemView } | null = null;
  /** Whether the character is, which the scene is told. */
  poisoned = false;
  /** Whether its next hit is a special move. */
  readied = false;
  private pointer: { at: Point; target: EventTarget | null } | null = null;

  constructor(canvas: HTMLCanvasElement, ground: Ground, send: (message: ClientMessage) => void, music: MusicControls, sounds: SoundControls) {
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
    this.other = this.addWindow('Person', () => this.toggle(this.other));
    this.other.content.className = 'other';
    this.other.content.append(this.otherFigure, this.otherName);
    this.other.openAt(334, 12);
    this.other.element.hidden = true;
    this.skills = this.addWindow('Skills', () => this.toggle(this.skills));
    this.fillSkills();
    this.skills.openAt(334, 12); // beside the things to try
    this.skills.element.hidden = true;
    const steps = this.addWindow('Things to try', () => this.firstSteps.close());
    steps.moveTo(12, 12);
    this.firstSteps = new FirstSteps(steps, ground.ownId());
    this.help = this.addWindow('Help', () => this.toggle(this.help));
    this.fillHelp();
    this.sound = this.addWindow('Sound', () => this.toggle(this.sound));
    this.sound.content.className = 'sound';
    this.sound.content.append($<HTMLTemplateElement>('#sound').content.cloneNode(true));
    for (const [i, part] of [...this.sound.content.querySelectorAll('div')].entries()) [music, sounds][i]!.fill(part, this.listeners.signal);
    this.sound.openAt(334, 12);
    this.sound.element.hidden = true;
    this.craft = this.addWindow('Crafting', () => this.closeCraft());
    this.craft.content.className = 'craft';
    this.craft.moveTo(12, 12);
    this.fillCraft();
    this.craft.element.hidden = true;

    this.book = this.addWindow('Spellbook', () => this.toggle(this.book));
    this.book.content.className = 'craft';
    this.book.moveTo(12, 12);
    this.fillBook();
    this.book.element.hidden = true;

    this.chart = new ChartWindow(this.addWindow('Map', () => this.chart.close()), ground.map, () => ground.ownTile(), () => this.digHere());
    this.drawing = this.addWindow('Draw a map', () => this.toggle(this.drawing));
    this.fillDrawing();

    this.orders = new OrderBoard(send, (typing) => ground.setTyping(typing));
    this.shop = this.addWindow('Shopkeeper', () => this.closeShop());
    this.shop.content.className = 'craft shop';
    this.shop.moveTo(12, 12);
    this.fillShop();
    this.shop.element.hidden = true;

    const { signal } = this.listeners;
    const panels = $('#panels');
    panels.hidden = false;
    for (const [id, panel] of [['pack', this.pack], ['worn', this.worn], ['skills', this.skills], ['sound', this.sound], ['help', this.help]] as const) {
      $(`#show-${id}`).addEventListener('click', () => this.toggle(panel), { signal });
      pressWhileOpen(id, panel.element, signal);
    }
    $('#show-radar').addEventListener('click', () => this.radar.toggle(), { signal });
    // Or the button would keep the keyboard, and Enter would press it again instead of opening the chat.
    panels.addEventListener('mousedown', (event) => event.preventDefault(), { signal });
    if (window.innerWidth <= 600) this.pack.element.hidden = this.worn.element.hidden = true; // they would cover the whole world
    // Beside the backpack, or in the corner where that is not open.
    this.radar = new Radar(this.root, ground.land, () => ground.ownPosition(), (width) => ({ x: window.innerWidth - width - (this.pack.element.offsetWidth && this.pack.element.offsetWidth + 12), y: 12 }), signal);
    pressWhileOpen('radar', this.radar.element, signal);
    this.houses = new HouseWindows(this.root, ground, send, signal);
    this.trade = new TradeWindow(this.root, {
      worn: () => ground.worn(), ownsHouse: () => ground.ownsHouse(), upkeepOf: (house) => this.houses.upkeepOf(house),
      ask: (...question) => this.houses.ask(...question),
    }, send, signal);
    this.guild = new GuildWindow(this.root, {
      ...ground,
      openMenu: (choices, under) => {
        const { left, bottom } = under.getBoundingClientRect();
        this.openMenu(choices, { x: left, y: bottom });
      },
    }, send, signal);
    $('#show-guild').addEventListener('click', () => this.guild.toggle(), { signal });
    pressWhileOpen('guild', this.guild.window.element, signal);
    this.vendor = new VendorWindow(this.root, ground, () => [...this.items.values()].flatMap(({ item }) => (item.place.in === 'pack' && !this.isOffered(item.id) ? [item] : [])), send, signal);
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
        const { aiming } = this;
        this.aiming = null;
        if (event.button !== 0) return;
        if ('spell' in aiming) {
          this.cast(aiming.spell, this.castableUnder(aiming.spell, at(event)));
          return;
        }
        if ('poison' in aiming) {
          ground.notice('Poison only goes on a dagger or rapier that you carry or hold.');
          return;
        }
        if ('pick' in aiming) {
          const chest = ground.breakableUnder(at(event));
          const treasure = ground.itemAt(at(event));
          if (treasure?.kind === 'treasurechest') this.send({ type: 'pick', id: aiming.pick.id, lock: treasure.id });
          else if (chest?.locked) this.send({ type: 'pick', id: aiming.pick.id, x: chest.x, y: chest.y });
          else ground.notice('A lockpick only works on a practice lock in your backpack or on a locked chest next to you.');
          return;
        }
        if ('rod' in aiming) {
          this.work(aiming.rod, ground.spotUnder(at(event)) ?? ground.tileAt(at(event)));
          return;
        }
        const { tool, at: kind } = aiming;
        if (kind !== 'person') this.work(tool, ground.workplaceUnder(kind, at(event)) ?? ground.tileAt(at(event)));
        else this.bandage(ground.personUnder(at(event))?.id ?? (ground.isOwn(at(event)) ? ground.ownId() : null));
        return;
      }
      if (event.button === 0 && this.isOwnFloat(at(event))) {
        ground.setDragging(true);
        this.send({ type: 'pull' });
        return;
      }
      if (this.houses.planning && event.button === 0) {
        ground.setDragging(true);
        this.houses.placeAt(ground.tileAt(at(event)));
        return;
      }
      const sign = event.button === 0 && this.signAtHand(at(event));
      const resident = event.button === 0 && (ground.residentUnder(at(event)) ?? ground.vendorUnder(at(event)));
      const item = event.button === 0 && ground.itemAt(at(event));
      if (event.button === 0 && ground.foeUnder(at(event))) {
        ground.setDragging(true); // or the first of two clicks would walk away
      } else if (item && ground.canReach(item) && stays(item)) ground.setDragging(true);
      else if (item && ground.canReach(item)) {
        this.begin(item, event, { x: ITEM_SIZE / 2, y: ITEM_SIZE / 2 });
      } else if (event.button === 0 && (this.stationUnder(at(event)) || ground.breakableUnder(at(event)))) {
        ground.setDragging(true);
      } else if (resident) {
        ground.setDragging(true);
        this.hailing = resident;
      } else if (sign) {
        ground.setDragging(true);
        this.houses.open(sign);
      } else if (event.button === 2 && (ground.personInView(at(event)) || this.fixable(at(event)))) ground.setDragging(true);
    }, { signal });
    canvas.addEventListener('click', () => {
      if (this.hailing === 'shopkeeper') this.openShop();
      else if (this.hailing === 'banker') this.send({ type: 'open', id: BANK_BOX });
      else if (this.hailing && typeof this.hailing !== 'string') this.send({ type: 'open', id: -this.hailing.id });
      else if (this.hailing) this.send({ type: this.hailing === 'hermit' ? 'healer' : this.hailing });
      this.hailing = null;
    }, { signal });
    canvas.addEventListener('contextmenu', (event) => {
      const person = ground.personInView(at(event));
      const item = this.fixable(at(event));
      if (!person && !item) return;
      event.preventDefault();
      if (person) this.openMenu(this.choicesWith(person), at(event));
      else this.openMenu(this.waysToFix(item!), at(event));
    }, { signal });
    canvas.addEventListener('dblclick', (event) => {
      const monster = ground.foeUnder(at(event));
      const item = ground.itemAt(at(event));
      const breakable = ground.breakableUnder(at(event));
      if (monster) this.attack(monster.id);
      else if (item && ground.canReach(item)) this.use(item);
      else if (breakable && !ground.personInView(at(event))) this.smash(breakable);
      else this.openCraft(this.stationUnder(at(event)));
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
    $('#recycle form').addEventListener('submit', (event) => {
      const { recycling } = this;
      const { submitter } = event as SubmitEvent;
      const tile = recycling && this.spotFor(recycling.kind as Craftable);
      if ((submitter as HTMLButtonElement | null)?.value === 'recycle' && tile) this.send({ type: 'recycle', id: recycling.id, x: tile.x, y: tile.y });
      this.recycling = null;
    }, { signal });
    this.recycleDialog.addEventListener('close', () => ground.setTyping(this.recycleDialog.open), { signal });
  }

  /** Shows an item as it is now, wherever that is in these windows. */
  show(item: ItemView): void {
    const { place } = item;
    if (place.in === 'vendor') {
      if (this.items.has(item.id)) this.remove(item.id);
      this.vendor.show(item);
      return;
    }
    this.vendor.remove(item.id);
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
    if (this.described === item.id) this.tip.textContent = this.tipOf(item);
    this.showWorn();
    this.showCraft();
    this.showBook();
    this.showShop();
    this.showDrawing();
    if (this.chart.shown === item.id) this.send({ type: 'look', id: item.id }); // it may have been drawn over
    if (item.kind === 'ore' && place.in === 'pack') this.firstSteps.did('mine');
    if (item.kind === 'log' && place.in === 'pack') this.firstSteps.did('chop');
    if (item.kind in FISH && place.in === 'pack') this.firstSteps.did('fish');
    if (this.shootingRange) this.firstSteps.did('holdBow');
    if ((Object.keys(SHIELDS) as ItemKind[]).some((kind) => this.holds(kind))) {
      if (this.holds('sword')) this.firstSteps.did('holdSword');
      if (this.holds('dagger')) this.firstSteps.did('holdDagger');
      if (this.holds('mace')) this.firstSteps.did('holdMace');
    }
  }

  get(id: number): ItemView | undefined {
    return this.items.get(id)?.item;
  }

  /** Forgets an item, if it was in one of the windows. */
  remove(id: number): void {
    this.vendor.remove(id);
    const button = this.items.get(id)?.button;
    if (!button) return;
    this.items.delete(id);
    if (button === document.activeElement) {
      const next = button.nextElementSibling ?? button.previousElementSibling;
      (next as HTMLElement | null)?.focus(); // so that several can be dropped with the keyboard
    }
    button.remove();
    this.tip.hidden = true;
    this.showWorn();
    this.showCraft();
    this.showBook();
    this.showShop();
    this.showDrawing();
    if (this.chart.shown === id) this.chart.close();
  }

  /** Bags and corpses that had nothing in them when they were closed. */
  private readonly emptied = new Set<number>();

  /** Shows the inside of a bag, of a corpse or of the bank box. */
  opened(id: number, items: ItemView[], corpse?: Corpse): void {
    if (id < 0) {
      this.vendor.open(-id, items);
      return;
    }
    this.forgetInside(id);
    let bag = this.bags.get(id);
    if (!bag) {
      const item = this.items.get(id)?.item ?? this.ground.itemsAtHand().find((near) => near.id === id);
      const { one, holds } = kindOf(item ?? { kind: 'bag' });
      bag = this.addContainer(corpse ? `Corpse of ${corpse.name}` : id === BANK_BOX ? 'Bank box' : one[0]!.toUpperCase() + one.slice(1), () => {
        this.closed(id);
        this.send({ type: 'close', id });
      });
      if (!corpse && !holds && id !== BANK_BOX) bag.element.classList.add('bag');
      const step = this.bags.size % 6;
      bag.openAt(300 + step * 28, 130 + step * 28);
      this.bags.set(id, bag);
      if (corpse) {
        const all = document.createElement('button');
        all.type = 'button';
        all.className = 'all';
        all.textContent = 'Take all';
        all.addEventListener('click', () => this.send({ type: 'takeAll', id }));
        if (corpse.innocent && corpse.owner !== this.ground.ownId() && !this.guild.isSpoil(corpse)) {
          const warning = document.createElement('p');
          warning.className = 'warning';
          warning.textContent = `${corpse.name} died innocent. To take from here is a crime.`;
          bag.element.append(warning);
        }
        bag.element.append(all);
        all.focus({ preventScroll: true });
      }
    }
    bag.raise();
    for (const item of items) this.show(item);
    if (id === BANK_BOX) this.firstSteps.did('bank');
  }

  closed(id: number): void {
    if (id < 0) this.vendor.closed(-id);
    const bag = this.bags.get(id);
    if (!bag) return;
    if (!bag.element.querySelector('.item')) this.emptied.add(id);
    this.forgetInside(id);
    this.bags.delete(id);
    bag.element.remove();
    this.tip.hidden = true;
  }

  /** For how long the orders have been counted that wait at the shopkeeper. */
  countOrders(age: number): void {
    this.orders.count(age);
    this.showShop();
  }

  showLedger(ledger: Ledger): void {
    this.vendor.showLedger(ledger);
  }

  showLoad(weight: number, limit: number): void {
    const stones = (hundredths: number) => Math.round(hundredths / 100).toLocaleString('en');
    const heavy = weight > limit;
    // Rounded, both could look the same although one is more.
    this.weight.textContent = `Weight: ${heavy ? Math.ceil(weight / 100) : stones(weight)} of ${stones(limit)} stones`
      + (heavy ? '. Too heavy to walk!' : '');
    this.weight.classList.toggle('heavy', heavy);
  }

  showSheet({ skills, attributes, locks }: Sheet, arrived = false): void {
    for (const skill of Object.keys(SKILLS) as Skill[]) this.rows.get(skill)!.show((skills[skill] / 10).toFixed(1), locks[skill]);
    for (const attribute of Object.keys(ATTRIBUTES) as Attribute[]) {
      this.rows.get(attribute)!.show(String(attributes[attribute]), locks[attribute]);
    }
    this.rows.get('stamina')!.show(String(maxStamina(attributes)));
    this.caps.textContent = `Your skills add up to ${(total(skills) / 10).toFixed(1)} of ${SKILL_CAP / 10}, your attributes to ${total(attributes)} of ${ATTRIBUTE_CAP}. `
      + `At the limit, one marked ${MARKS.rise} only rises when another marked ${MARKS.fall} falls. ${MARKS.stay} stays. Click a mark to change it.`;
    this.skillsNow = skills;
    this.attributesNow = attributes;
    this.showShop();
    this.skillTitle.textContent = titleOf(skills) ? `Others see you as ${titleOf(skills)}.` : '';
    this.showWorn();
    this.showCraft();
    this.showBook();
    this.showDrawing();
    if (arrived) this.firstSteps.choose(skills);
  }

  /** Whether a click there pulls in the character's own line. */
  private isOwnFloat(screen: Point): boolean {
    const [own, under] = [this.ground.ownLine(), this.ground.spotUnder(screen)];
    return own !== null && under !== null && own.x === under.x && own.y === under.y;
  }

  private signAtHand(screen: Point): HouseView | null {
    const house = this.ground.signUnder(screen);
    return house && this.ground.houseAtHand(house.id);
  }

  /** Names what the pointer is on. Called every frame, because the world moves under the pointer. */
  hover(): void {
    const { pointer } = this;
    this.houses.update();
    this.vendor.update();
    this.chart.update();
    this.radar.update();
    const item = pointer && !this.drag && pointer.target === this.canvas
      ? this.ground.itemAt(pointer.at) : null;
    if (this.station && this.station !== 'anywhere' && !this.ground.workplaceAtHand(this.station)) this.closeCraft();
    if (!this.shop.element.hidden && !this.ground.residentAtHand('shopkeeper')) this.closeShop();
    const monster = pointer?.target === this.canvas && !this.drag && this.ground.foeUnder(pointer.at);
    const free = pointer?.target === this.canvas && !item && !monster;
    const resident = free && this.ground.residentUnder(pointer.at);
    const vendor = free && !resident && this.ground.vendorUnder(pointer.at);
    const station = free && this.stationUnder(pointer.at);
    const person = free && !this.drag && !resident && !vendor && !station && this.ground.personUnder(pointer.at);
    const seen = person || (free && !this.drag && !resident && !vendor && !station && this.ground.personInView(pointer.at));
    const breakable = free && !this.drag && !resident && !vendor && !station && !seen && this.ground.breakableUnder(pointer.at);
    const sign = free && !this.drag && !resident && !vendor && !seen && this.ground.signUnder(pointer.at);
    const ripples = free && !this.drag && !resident && !vendor && !station && !seen && !breakable && this.ground.spotUnder(pointer.at);
    if (pointer?.target === this.canvas) {
      this.setCursor(this.houses.planning ? cursor('aim') : this.aiming ? cursor(this.aimed(this.aiming, pointer.at))
        : this.ground.isWalking() ? this.wayCursor(pointer.at)
        : resident === 'healer' || resident === 'hermit' ? cursor('heal')
        : resident === 'forester' ? cursor('look')
        : this.ground.isGhost() ? this.wayCursor(pointer.at) // nothing else answers the dead
        : monster ? cursor(!this.shootingRange ? 'attack' : monster.away > this.shootingRange ? 'aim' : 'shoot')
        : item && this.ground.canReach(item) ? cursor(stays(item) ? 'look' : 'grab')
        : breakable ? cursor(breakable.kind === 'chest' ? 'grab' : 'attack') : station ? cursor(USES[station]) : resident || vendor ? cursor('shop') : person ? cursor('trade')
        : sign && this.ground.houseAtHand(sign.id) ? cursor('look')
        : ripples && this.isOwnFloat(pointer.at) ? cursor('grab')
        : this.wayCursor(pointer.at));
    }
    if (monster) {
      const { person: foe } = monster;
      this.showText(`${foe ? `${nameWithTitle(foe)}${foe.poisoned ? ', poisoned' : ''}` : monster.name}. ${monster.away > (this.shootingRange ?? Infinity) ? 'You cannot hit it from here.' : 'Double-click to attack.'}${foe ? ' Right-click for more.' : ''}`, pointer!.at);
    }
    else if (item) this.showTip(item, pointer!.at);
    else if (seen) this.showText(`${seen.ghost ? 'The ghost of ' : ''}${nameWithTitle(seen)}${seen.poisoned ? ', poisoned' : ''}${person && !person.ghost ? '. Right-click to trade.' : ''}`, pointer!.at);
    else if (breakable && !this.ground.isGhost()) this.showText(breakable.locked ? 'A locked chest. Double-click a lockpick, then click it.' : `${BREAKABLE_NAMES[breakable.kind]}. Double-click to ${breakable.kind === 'chest' ? 'open' : 'smash'}.`, pointer!.at);
    else if (resident === 'healer' || resident === 'hermit') this.showText(`The ${resident}. Click to be ${this.ground.isGhost() ? 'brought back to life' : 'cured of poison'}.`, pointer!.at);
    else if (resident === 'banker') this.showText('The banker. Click to open your bank box.', pointer!.at);
    else if (resident === 'forester') this.showText('The forester. Click to ask how the deer are.', pointer!.at);
    else if (vendor) this.showText(`${vendor.name}, a vendor. ${vendor.idle ? 'It does not sell at the moment.' : 'Click to see what it sells.'}`, pointer!.at);
    else if (sign) this.showText(`${sign.name}, built by ${sign.builder}.${this.ground.houseAtHand(sign.id) ? ' Click to read the sign.' : ''}`, pointer!.at);
    else if (ripples) this.showText(this.isOwnFloat(pointer!.at) ? 'Your line. Click when the float goes under.' : 'A fishing spot. Double-click a fishing rod, then click here.', pointer!.at);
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

  /** How far the bow or crossbow in hand shoots, or null without one. */
  get shootingRange(): number | null {
    const held = [...this.items.values()].find(({ item }) => item.place.in === 'worn' && (WEAPONS[item.kind]?.range ?? 1) > 1);
    return held ? WEAPONS[held.item.kind]!.range : null;
  }

  /** The special move of the weapon in hand, if the player is good enough for it. */
  get special(): Move | null {
    const held = [...this.items.values()].find(({ item }) => item.place.in === 'worn' && WEAPONS[item.kind]);
    return held ? knownMove(held.item.kind, this.skillsNow) : null;
  }

  /** Readies that move, or takes it back. The server says why not. */
  toggleMove(): void {
    this.send({ type: 'ready', on: !this.readied });
  }

  private holds(kind: ItemKind): boolean {
    return [...this.items.values()].some(({ item }) => item.kind === kind && item.place.in === 'worn');
  }

  /** What the pointer looks like while the player chooses what to use something on. */
  private aimed(aiming: NonNullable<typeof this.aiming>, screen: Point): Cursor {
    if ('spell' in aiming) return this.castableUnder(aiming.spell, screen) === null ? 'aim' : 'cast';
    if ('pick' in aiming) return this.ground.breakableUnder(screen)?.locked || this.ground.itemAt(screen)?.kind === 'treasurechest' ? 'grab' : 'aim';
    if ('poison' in aiming) return 'aim';
    if ('rod' in aiming) return this.ground.spotUnder(screen) ? 'grab' : 'aim';
    return this.fits(aiming.at, screen) ? USES[aiming.at] : 'aim';
  }

  /** Whether the player has any use for mana. */
  get isMage(): boolean {
    return this.skillsNow.magery > 0 || this.hasSpellbook || this.special !== null;
  }

  private get hasSpellbook(): boolean {
    return this.held({ kind: 'spellbook' }) > 0;
  }

  showMana(mana: number): void {
    this.mana = mana;
    this.showBook();
  }

  private fillBook(): void {
    const note = document.createElement('p');
    const list = document.createElement('ul');
    note.textContent = 'Stand still while you cast: a step or a wound ends the spell. The numbers are keys that cast without the mouse, healing and curing yourself.';
    note.style.marginBottom = '12px';
    for (const [i, spell] of (Object.keys(SPELLS) as Spell[]).entries()) {
      const { name, herbs } = SPELLS[spell];
      const row = new CraftRow({ kind: herbs[0] }, `${i + 1}. ${name}`, 'Cast', () => this.aimSpell(spell));
      this.spells.set(spell, row);
      list.append(row.element);
    }
    this.book.content.append(note, list);
  }

  /** Compares every spell with the skill, the mana and the herbs directly in the backpack, as the server does. */
  private showBook(): void {
    if (this.book.element.hidden) return;
    for (const [spell, row] of this.spells) {
      const { mana, herbs, task } = kindOfSpell(spell);
      const has = herbs.map((kind) => this.held({ kind }));
      const skilled = this.skillsNow.magery >= task.from * 10;
      row.show(
        `${mana} mana, ${herbsOf(spell)} (you have ${has.join(', ')})`, this.mana >= mana && has.every((amount) => amount > 0),
        `${spellDetails(spell)}. ${skilled ? `Success ${Math.round(successChance(this.skillsNow.magery, task) * 100)}%` : `Needs Magery ${task.from}`}`, skilled,
      );
    }
  }

  private openBook(): void {
    this.book.element.hidden = false;
    this.book.raise();
    this.showBook();
  }

  private aimSpell(spell: Spell): void {
    this.aiming = { spell };
    this.ground.notice(`Click ${isForPeople(spell) ? `whom to ${kindOfSpell(spell).cures ? 'cure' : 'heal'}: yourself or someone in sight` : 'whom to harm, in sight'}. Escape cancels.`);
  }

  /** Whoever a spell could be for, drawn at a point. */
  private castableUnder(spell: Spell, screen: Point): number | null {
    if (!isForPeople(spell)) return this.ground.foeUnder(screen)?.id ?? null;
    return this.ground.personInView(screen)?.id ?? (this.ground.isOwn(screen) ? this.ground.ownId() : null);
  }

  private cast(spell: Spell, id: number | null): void {
    if (id === null) this.ground.notice(isForPeople(spell) ? 'There is nobody there.' : 'There is nothing to cast that at.');
    else if (isForPeople(spell)) this.send({ type: 'cast', spell, id });
    else this.ground.harm(id, () => this.send({ type: 'cast', spell, id }));
  }

  private attack(id: number): void {
    this.ground.harm(id, () => this.send({ type: 'attack', id }));
  }

  private fillDrawing(): void {
    const { content, element } = this.drawing;
    const label = document.createElement('label');
    const list = document.createElement('ul');
    const note = document.createElement('p');
    label.append('Draw on ', this.sheet);
    note.textContent = 'It shows the land around you, but no houses of players. Drawing over a map takes no paper and goes on until you stop, which is good practice. A failure spoils the paper or map.';
    for (const size of Object.keys(DRAWN) as DrawnSize[]) {
      const row = new CraftRow({ kind: 'map' }, DRAWN[size].name, 'Draw', () => {
        const pen = this.inPack('pen')[0];
        const on = this.sheet.value ? Number(this.sheet.value) : this.inPack('paper')[0]?.id;
        if (!pen) this.ground.notice('You have no pen in your backpack.');
        else if (!on) this.ground.notice('You have no paper in your backpack. The shopkeeper sells it.');
        else this.send({ type: 'draw', id: pen.id, on, size });
      });
      this.sizes.set(size, row);
      list.append(row.element);
    }
    content.className = 'craft drawing';
    content.append(label, list, note);
    this.drawing.moveTo(12, 12);
    element.hidden = true;
  }

  /** Offers paper, and every map in the backpack that can be drawn over. */
  private showDrawing(): void {
    if (this.drawing.element.hidden) return;
    const paper = this.held({ kind: 'paper' });
    const chosen = this.sheet.value;
    const maps = this.inPack('map');
    this.sheet.replaceChildren(new Option(`new paper (you have ${paper})`, ''), ...maps.map((map) => new Option(`the ${itemLabel(map)}`, String(map.id))));
    this.sheet.value = maps.some(({ id }) => String(id) === chosen) ? chosen : '';
    for (const [size, row] of this.sizes) {
      const { task, size: tiles } = DRAWN[size];
      const skilled = this.skillsNow.cartography >= task.from * 10;
      row.show(`Shows ${tiles} by ${tiles} steps`, true, skilled ? `Success ${Math.round(100 * successChance(this.skillsNow.cartography, task))}%` : `Needs Cartography ${task.from}`, skilled);
    }
  }

  private inPack(kind: ItemKind): ItemView[] {
    return [...this.items.values()].flatMap(({ item }) => (item.kind === kind && item.place.in === 'pack' && !this.isOffered(item.id) ? [item] : []));
  }

  /** Shows what is on a map that the player looks at. */
  showChart({ id, kind, chart }: Extract<ServerMessage, { type: 'chart' }>): void {
    this.chart.show(id, itemLabel({ kind, amount: 1, chart: chart.cross ? undefined : chart }), chart);
  }

  private digHere(): void {
    const [pickaxe] = [...this.items.values()].flatMap(({ item }) => (item.kind === 'pickaxe' && (item.place.in === 'pack' || item.place.in === 'worn') ? [item] : []));
    if (pickaxe) this.work(pickaxe, this.ground.ownTile());
    else this.ground.notice('You have no pickaxe. The shopkeeper sells them.');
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
    this.recycleDialog.close();
    this.houses.close();
    this.root.hidden = true;
    $('#panels').hidden = true;
    this.tip.hidden = true;
    this.root.replaceChildren();
  }

  private parentOf({ place }: ItemView): HTMLElement | null {
    if (place.in === 'worn') return this.slots[place.slot];
    if (place.in === 'pack') return this.pack.content;
    const bag = bagOf(place);
    return bag === null ? null : this.bags.get(bag)?.content ?? null;
  }

  private forgetInside(bag: number): void {
    for (const { item } of [...this.items.values()]) {
      if (bagOf(item.place) === bag) this.remove(item.id);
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
      row.style.gridArea = slot;
      content.append(row);
      return [slot, place];
    });
    const name = document.createElement('p');
    name.className = 'nameplate';
    name.textContent = this.ground.ownName();
    this.otherName.className = 'nameplate';
    this.ownFigure.ariaHidden = 'true'; // the slots say the same
    this.showFigure(this.ground.ownId());
    const about = document.createElement('div');
    about.style.gridArea = 'about';
    this.sets.style.whiteSpace = 'pre-line';
    about.append(name, this.protection, this.sets, this.weight);
    content.append(this.ownFigure, about);
    return Object.fromEntries(slots) as Record<Slot, HTMLElement>;
  }

  /** Draws a person again, if one of the windows shows it. */
  showFigure(id: number): void {
    if (id === this.ground.ownId()) this.ground.drawFigure(id, this.ownFigure);
    if (id !== this.lookedAt) return;
    const worn = this.ground.drawFigure(id, this.otherFigure);
    if (worn) this.otherFigure.ariaLabel = `Wears and holds: ${worn.map((item) => itemLabel({ ...item, amount: 1 })).join(', ') || 'no gear'}`;
  }

  private lookAt({ id, name }: Person): void {
    this.lookedAt = id;
    this.otherFigure.getContext('2d')!.clearRect(0, 0, this.otherFigure.width, this.otherFigure.height); // they may just have left
    this.otherFigure.ariaLabel = `${name} is out of view`;
    this.showFigure(id);
    this.other.rename(`What ${name} wears`);
    this.otherName.textContent = name;
    this.other.element.hidden = false;
    this.other.raise();
  }

  private fillSkills(): void {
    const { content } = this.skills;
    content.className = 'skills';
    for (const [key, name] of [
      ...Object.entries(SKILLS).map(([skill, { name }]) => [skill, name] as const), ...Object.entries(ATTRIBUTES),
      ['health', 'Health'], ['mana', 'Mana'], ['stamina', 'Stamina'],
    ] as const) {
      const row = new SheetRow(name, (lock) => this.send({ type: 'lock', what: key as Skill | Attribute, lock }));
      this.rows.set(key, row);
      this.values.append(row.element);
    }
    const actions = document.createElement('div');
    actions.className = 'actions';
    for (const [type, name, key] of [['hide', 'Hide', 'Z'], ['track', 'Find tracks', 'U'], ['search', 'Find the hidden', 'J']] as const) {
      const button = document.createElement('button');
      button.type = 'button';
      button.innerHTML = `${name} <kbd>${key}</kbd>`;
      button.addEventListener('click', () => this.send({ type }));
      actions.append(button);
    }
    content.append(this.skillTitle, actions, this.values, this.caps);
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
    const heading = document.createElement('h3');
    const note = document.createElement('p');
    const percent = (share: number) => `${Math.round(share * 100)}%`;
    note.textContent = 'Every attempt wears your tool a little.';
    const exceptional = document.createElement('p');
    exceptional.textContent = `Exceptional things last ${percent(EXCEPTIONAL_DURABILITY - 1)} longer. Weapons then also do `
      + `${percent(EXCEPTIONAL.damage)} more damage, and armour protects ${percent(EXCEPTIONAL.protection)} more.`;
    heading.textContent = 'Repair';
    const recycleHeading = document.createElement('h3');
    const recycleNote = document.createElement('p');
    recycleHeading.textContent = 'Recycle';
    recycleNote.textContent = 'Gives back half of the main material, however worn a thing is. Take off first what you wear.';
    this.noRecyclables.textContent = 'Nothing in your backpack can be recycled here.';
    this.choices.className = 'choices';
    this.noRepairs.textContent = 'Nothing you carry or wear needs it.';
    const contractHeading = document.createElement('h3');
    const contractNote = document.createElement('p');
    contractHeading.textContent = 'Repair contracts';
    contractNote.textContent = 'Whoever holds one can have one thing repaired as well as you could when you wrote it, without a tool, but brings the material.';
    this.upkeep.append(exceptional, heading, this.noRepairs, this.repairs, contractHeading, contractNote, this.contracts,
      recycleHeading, recycleNote, this.noRecyclables, this.recyclables);
    this.craft.content.append(this.choices, this.recipeList, note, this.upkeep);
  }

  /** Compares every recipe, repair and recycling with the skill and with what is directly in the backpack, as the server does. */
  private showCraft(): void {
    if (!this.station) return;
    const percent = (chance: number) => `${Math.round(chance * 100)}%`;
    /** What is missing to work on a thing, which cannot be its own tool. */
    const missing = (kind: Craftable, worked?: number) => {
      const { tool } = recipeOf(kind);
      const equipped = [...this.items.values()].some(({ item: { id, kind: other, place } }) =>
        other === tool && place.in === 'pack' && id !== worked && !this.isOffered(id));
      return equipped ? null : `Needs ${tool === kind && worked ? 'another' : 'a'} ${ITEM_KINDS[tool].one}`;
    };
    const show = (row: CraftRow, thing: { kind: Craftable; material?: Material }, wanted: Need[], odds: string, repaired?: number) => {
      const { kind, material } = thing;
      const needs = wanted.map((need) => ({ ...need, has: this.held(need) }));
      const { skill } = recipeOf(kind);
      const { from } = taskOf(kind, material);
      const unequipped = missing(kind, repaired);
      const skilled = this.skillsNow[skill] >= from * 10;
      row.show(
        `${needs.map((need) => countLabel({ ...need, material: need.material === 'any' ? undefined : need.material })).join(', ')}`
          + ` (you have ${needs.map(({ has }) => has).join(', ')})`,
        needs.every(({ amount, has }) => has >= amount),
        !skilled ? `Needs ${SKILLS[skill].name} ${from}`
          : unequipped ?? odds,
        skilled && !unequipped,
      );
    };
    /** What a repair would come to with so much skill. */
    const outlook = (skill: number, kind: Craftable, material: Material | undefined, maximum: number) => {
      const { loss } = repairCost(kind);
      const { success } = craftChances(skill, kind, material);
      const risk = maximum > 2 * loss ? `. Failure: at most ${maximum - 2 * loss}` : '. Failure destroys it';
      return `Success ${percent(success)}: ${maximum - loss} of ${maximum - loss}${success < 1 ? risk : ''}`;
    };
    for (const button of this.choices.querySelectorAll('button')) {
      const { raw, material } = button.dataset as { raw: ItemKind; material?: Material };
      button.lastElementChild!.textContent = `${propertiesOf(material).name ?? PLAIN[raw]} ${this.held({ kind: raw, material })}`;
      button.ariaPressed = String(this.chosen.get(raw) === material);
    }
    for (const [kind, row] of this.recipes) {
      const thing = { kind, material: this.chosenFor(kind) };
      const { success, exceptional } = craftChances(this.skillsNow[recipeOf(kind).skill], kind, thing.material);
      row.look(thing, setDetails(thing, this.wornNow()));
      show(row, thing, needsOf(kind, thing.material), `Success ${percent(success)}${kindOf({ kind }).durability ? `, exceptional ${percent(exceptional)}` : ''}${potionDetails(kind) ? `. ${potionDetails(kind)}` : ''}`);
    }

    const focused = [this.repairs, this.recyclables].find((list) => list.contains(document.activeElement));
    const chosen = (document.activeElement as HTMLElement | null)?.dataset.item;
    this.repairs.replaceChildren();
    this.recyclables.replaceChildren();
    for (const { item } of this.items.values()) {
      const { id, kind, place, durability, maximum, material: own } = item;
      const state = whyNotRepair(item);
      if (!isCraftable(kind) || !isMadeAt(kind, this.station) || place.in === 'bag' || durability === maximum || state === 'whole' || this.isOffered(id)) continue;
      const row = new CraftRow(item, `${itemLabel(item)}, ${durability} of ${maximum}`, 'Repair', () => {
        const tile = this.spotFor(kind);
        if (tile) this.send({ type: 'repair', id, x: tile.x, y: tile.y });
      });
      const { material, amount } = repairCost(kind);
      if (state === 'spent') row.show('Too worn to be repaired again', false, '', true);
      else {
        show(row, { kind, material: own }, [{ kind: material, amount, material: own }],
          outlook(this.skillsNow[recipeOf(kind).skill], kind, own, maximum!), id);
      }
      row.button.dataset.item = String(id);
      this.repairs.append(row.element);
      if (focused === this.repairs && chosen === String(id)) row.button.focus({ preventScroll: true });
      const contract = this.contractFor(recipeOf(kind).skill);
      if (state === 'spent' || !contract) continue;
      const { level } = contract.repairs!;
      const { from } = taskOf(kind, own);
      const has = this.held({ kind: material, material: own });
      const byContract = new CraftRow(contract, `${itemLabel(item)}, with the ${itemLabel(contract)}`, 'Use contract', () => {
        const tile = this.spotFor(kind);
        if (tile) this.send({ type: 'repair', id, x: tile.x, y: tile.y, contract: contract.id });
      });
      byContract.show(`${countLabel({ kind: material, amount, material: own })} (you have ${has})`, has >= amount,
        level < from * 10 ? `Needs a contract for ${from} or more` : outlook(level, kind, own, maximum!), level >= from * 10);
      byContract.button.dataset.item = `${id} by contract`;
      this.repairs.append(byContract.element);
      if (focused === this.repairs && chosen === `${id} by contract`) byContract.button.focus({ preventScroll: true });
    }
    for (const [skill, row] of this.writing) {
      const level = this.skillsNow[skill];
      const has = this.held({ kind: 'cloth' });
      row.show(`${countLabel({ kind: 'cloth', amount: CONTRACT.cloth })} (you have ${has})`, has >= CONTRACT.cloth,
        `${level < CONTRACT.from ? `Needs ${SKILLS[skill].name} ${CONTRACT.from / 10}` : `For repairs as with ${(level / 10).toFixed(1)}`}`, level >= CONTRACT.from);
    }
    this.noRepairs.hidden = this.repairs.childElementCount > 0;
    for (const { item } of this.items.values()) {
      const { id, kind, place, durability, maximum } = item;
      const back = recycled(item);
      if (!back || !isCraftable(kind) || !isMadeAt(kind, this.station) || place.in !== 'pack' || this.isOffered(id)) continue;
      const row = new CraftRow(item, `${itemLabel(item)}, ${durability} of ${maximum}`, 'Recycle', () => this.askRecycling(item));
      const unequipped = missing(kind, id);
      row.show(`Gives ${countLabel(back)}`, true, unequipped ?? '', !unequipped);
      row.button.dataset.item = String(id);
      this.recyclables.append(row.element);
      if (focused === this.recyclables && chosen === String(id)) row.button.focus({ preventScroll: true });
    }
    this.noRecyclables.hidden = this.recyclables.childElementCount > 0;
    // Not to a recipe, or pressing Enter once too often would spend materials.
    if (focused && !focused.contains(document.activeElement)) {
      this.craft.close.focus();
    }
  }

  private askRecycling(item: ItemView): void {
    $('#recycle-question').textContent = `Recycle the ${itemLabel(item)}?`;
    $('#recycle p').textContent = `You get ${countLabel(recycled(item)!)}. The ${nameOf(item)} is gone for good.`;
    this.recycling = item;
    this.ground.setTyping(true);
    this.recycleDialog.showModal();
  }

  /** The best contract for a craft directly in the backpack. */
  private contractFor(skill: Skill): ItemView | undefined {
    return [...this.items.values()].map(({ item }) => item)
      .filter(({ id, place, repairs }) => repairs?.skill === skill && place.in === 'pack' && !this.isOffered(id))
      .sort((a, b) => b.repairs!.level - a.repairs!.level)[0];
  }

  /** How much there is directly in the backpack of what work needs. */
  private held(need: Omit<Need, 'amount'>): number {
    const free = [...this.items.values()].map(({ item }) => item).filter(({ id, place }) => place.in === 'pack' && !this.isOffered(id));
    return meeting({ ...need, amount: 0 }, free).reduce((sum, { amount }) => sum + amount, 0);
  }

  private chosenFor(kind: Craftable): Material | undefined {
    const chosen = this.chosen.get(materialsOf(kind)[0]![0]);
    return chosen && choicesFor(kind).includes(chosen) ? chosen : undefined;
  }

  /** A row of buttons for each raw thing that comes in several materials. */
  private offerMaterials(kinds: Craftable[]): void {
    const raws = new Set(kinds.map((kind) => materialsOf(kind)[0]![0]).filter((raw) => materialsFor(raw).length > 0));
    this.choices.replaceChildren(...[...raws].map((raw) => {
      const group = document.createElement('div');
      group.role = 'group';
      group.ariaLabel = `Which ${ITEM_KINDS[raw].many} to use`;
      group.append(...[undefined, ...materialsFor(raw)].map((material) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.raw = raw;
        if (material) button.dataset.material = material;
        button.append(drawItem({ kind: raw, material }), document.createElement('span'));
        button.addEventListener('click', () => {
          this.chosen.set(raw, material);
          this.showCraft();
        });
        return button;
      }));
      return group;
    }));
  }

  /** The tile on which something is made, if the character can work there. */
  private spotFor(kind: Craftable): Point | null {
    const { station } = recipeOf(kind);
    return station ? this.ground.workplaceAtHand(station) : this.ground.ownTile();
  }

  private openCraft(station: Workplace | 'anywhere' | null): void {
    if (!station) return;
    const kinds = (Object.keys(RECIPES) as Craftable[]).filter((kind) => isMadeAt(kind, station));
    this.station = station;
    this.craft.rename([...new Set(kinds.map((kind) => SKILLS[recipeOf(kind).skill].name))].join(' and '));
    this.upkeep.hidden = kinds.every((kind) => recipeOf(kind).skill === 'alchemy');
    this.offerMaterials(kinds);
    this.recipes.clear();
    for (const kind of kinds) {
      this.recipes.set(kind, new CraftRow({ kind }, itemLabel({ kind, amount: makesOf(kind) }), 'Make', () => {
        const tile = this.spotFor(kind);
        if (tile) this.send({ type: 'craft', kind, material: this.chosenFor(kind), x: tile.x, y: tile.y });
      }));
    }
    this.writing = new Map(CRAFTS.filter((skill) => kinds.some((kind) => recipeOf(kind).skill === skill))
      .map((skill) => [skill, new CraftRow({ kind: 'contract' }, `contract for ${SKILLS[skill].name}`, 'Write', () => this.send({ type: 'write', skill }))]));
    this.contracts.replaceChildren(...[...this.writing.values()].map(({ element }) => element));
    const rows = [...this.recipes.values()];
    this.recipeList.replaceChildren();
    let group = '';
    for (const [kind, { element }] of this.recipes) {
      if (groupOf(kind) !== group) {
        const heading = document.createElement('li');
        const name = document.createElement('h3');
        name.textContent = group = groupOf(kind);
        heading.append(name);
        this.recipeList.append(heading);
      }
      this.recipeList.append(element);
    }
    this.craft.element.hidden = false;
    this.craft.raise();
    this.showCraft();
    rows[0]!.button.focus();
  }

  private stationUnder(screen: Point): Workplace | null {
    return STATIONS.find((station) => this.ground.workplaceUnder(station, screen)) ?? null;
  }

  private closeCraft(): void {
    this.station = null;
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
      const row = new ShopRow({ kind }, 'Buy', this.ground, (amount) => this.send({ type: 'buy', kind, amount }));
      this.wares.set(kind, row);
      list.append(row.element);
    }
    this.shop.content.append(this.gold, ...this.fillLessons(), this.orders.element, buying, list, selling, this.noSales, this.saleList);
  }

  private fillLessons(): HTMLElement[] {
    const { subject, upTo, lessonButton, ground } = this;
    const heading = document.createElement('h3');
    const row = document.createElement('div');
    heading.textContent = 'Learn';
    row.className = 'lesson';
    subject.ariaLabel = 'Skill to learn';
    subject.append(...Object.entries(SKILLS).map(([skill, { name }]) => new Option(name, skill)));
    upTo.type = 'number';
    upTo.min = upTo.step = '0.1';
    upTo.max = upTo.value = String(LESSON_MOST / 10);
    upTo.required = true;
    upTo.ariaLabel = 'Learn it up to';
    lessonButton.type = 'button';
    lessonButton.textContent = 'Learn';
    for (const input of [subject, upTo]) {
      input.addEventListener('input', () => this.showLesson());
      input.addEventListener('focus', () => ground.setTyping(true));
      input.addEventListener('blur', () => ground.setTyping(false));
    }
    upTo.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.repeat) lessonButton.click();
    });
    lessonButton.addEventListener('click', () => {
      if (upTo.reportValidity()) this.send({ type: 'learn', skill: subject.value as Skill, to: Math.round(upTo.valueAsNumber * 10) });
    });
    row.append(subject, 'up to', upTo, lessonButton);
    return [heading, row, this.lessonPrice];
  }

  /** Says the price of the lesson before it is taken. */
  private showLesson(): void {
    const skill = this.subject.value as Skill;
    const now = this.skillsNow[skill];
    const price = this.upTo.validity.valid ? Math.round(this.upTo.valueAsNumber * 10) - now : 0;
    const lacking = price > this.held({ kind: 'gold' });
    this.lessonPrice.textContent = `You have ${(now / 10).toFixed(1)}. ${price > 0 ? `That costs ${itemLabel({ kind: 'gold', amount: price })}.`
      : now >= LESSON_MOST ? 'The shopkeeper cannot teach you more.' : `Choose more, up to ${LESSON_MOST / 10}.`}`;
    this.lessonPrice.classList.toggle('lacking', lacking);
    this.lessonButton.ariaDisabled = String(lacking || price <= 0); // still answers, with the reason
  }

  private showShop(): void {
    this.vendor.refresh();
    if (this.shop.element.hidden) return;
    const gold = this.held({ kind: 'gold' });
    this.gold.textContent = `You have ${itemLabel({ kind: 'gold', amount: gold })}`;
    this.showLesson();
    for (const [kind, row] of this.wares) {
      row.show(ITEM_KINDS[kind].one, (amount) => priceOf(kind, amount), MAX_STACK, gold, LOTS[kind]);
    }

    const pack = [...this.items.values()].flatMap(({ item }) => (item.place.in === 'pack' && !this.isOffered(item.id) ? [item] : []));
    if (this.orders.show(pack, this.skillsNow)) this.shop.close.focus();

    const wanted = new Set<number>();
    for (const { item } of this.items.values()) {
      const { id, kind, place, amount } = item;
      const offer = offerFor(item);
      if (place.in !== 'pack' || offer === null || this.isOffered(id)) continue;
      wanted.add(id);
      let row = this.sales.get(id);
      if (!row) {
        row = new ShopRow(item, 'Sell', this.ground, (some) => this.send({ type: 'sell', id, amount: some }));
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

  private openShop(at: 'wares' | 'orders' = 'wares'): void {
    this.shop.element.hidden = false;
    this.shop.raise();
    this.showShop();
    this.firstSteps.did('shop');
    if (at === 'orders') this.orders.element.querySelector<HTMLButtonElement>('li button')?.focus();
    else this.wares.get('pickaxe')!.button.focus();
  }

  private closeShop(): void {
    // Hiding a box does not always tell it that it lost the keyboard.
    if (this.shop.element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.shop.element.hidden = true;
  }

  private wornNow(): ItemView[] {
    return [...this.items.values()].flatMap(({ item }) => (item.place.in === 'worn' ? [item] : []));
  }

  /** All about an item, with lines of their own for what it does when worn. */
  private tipOf(item: ItemView): string {
    const fixed = item.fixed && (kindOf(item).bag ? `Fixed here, ${{ ...FOR_WHOM, owner: 'only for the owner' }[item.fixed]}` : 'Fixed here');
    const { holds } = kindOf(item);
    return [itemDetails(item), gearDetails(item), setDetails(item, this.wornNow()), potionDetails(item.kind), lockDetails(item.kind), fishingDetails(item.kind), mapDetails(item.kind, item.chart !== undefined), holds && `Holds ${holds} things while fixed in a house`, fixed].filter(Boolean).join('\n');
  }

  /** Adds up the armour, and marks the left hand while something in the right one keeps it busy. */
  private showWorn(): void {
    const all = this.wornNow();
    const cost = Number(dexterityCost(all).toFixed(1));
    this.protection.textContent = `Protection: ${percentOf(all.reduce((sum, item) => sum + protectionOf(item), 0))}`
      + (cost ? `, Dexterity -${cost}` : '');
    for (const [what, own] of [['health', maxHealth(this.attributesNow)], ['mana', maxMana(this.attributesNow)]] as const) {
      const more = addedBy(all, what);
      this.rows.get(what)!.show(more ? `${own + more} (${own} + ${more})` : String(own));
      if (more) this.protection.textContent += `, ${what} +${more}`;
    }
    this.sets.textContent = begunSets(all).map((set) => progressOf(set, all)).join('\n');
    // What they say counts what is worn.
    for (const { item, button } of this.items.values()) if (setOf(item)) this.markOffered(item, button);
    const held = all.find((item) => kindOf(item).bothHands);
    this.slots.left.classList.toggle('busy', held !== undefined);
    const shield = all.find(({ kind }) => SHIELDS[kind]);
    this.slots.left.nextElementSibling!.textContent = SLOTS.left + (held ? ` (holds the ${ITEM_KINDS[held.kind].one})`
      : shield ? ` (blocks ${Math.round(100 * blockChance(shield, this.skillsNow.parrying))}%)` : '');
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
    button.append(drawItem(item), amount);
    const current = () => this.items.get(item.id)!.item;
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      if (this.aiming && 'poison' in this.aiming) {
        const { poison } = this.aiming;
        this.aiming = null;
        this.send({ type: 'envenom', id: poison.id, weapon: item.id });
        return;
      }
      if (this.aiming && 'pick' in this.aiming) {
        const { pick } = this.aiming;
        this.aiming = null;
        this.send({ type: 'pick', id: pick.id, lock: item.id });
        return;
      }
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
    this.showText(this.tipOf(item), { x, y });
    this.tip.classList.toggle('magic', item.properties !== undefined);
    this.described = item.id;
  }

  private showText(text: string, { x, y }: Point): void {
    this.described = 0;
    this.tip.classList.remove('magic');
    this.tip.textContent = text;
    this.tip.hidden = false;
    const left = Math.min(x + 14, window.innerWidth - this.tip.offsetWidth - 4);
    this.tip.style.translate = `${Math.max(4, left)}px ${Math.max(4, y - 30)}px`;
  }

  private begin(item: ItemView, event: PointerEvent, grip: Point): void {
    this.endDrag();
    const picture = drawItem(item);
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
      if (stacksWith(other, item)) return { in: 'stack', id: other.id };
    }
    if (this.worn.element.contains(target)) return { in: 'worn' };
    if (this.pack.content.contains(target)) return { in: 'pack', at: spotIn(this.pack.content, screen, grip) };
    for (const [id, { content }] of this.bags) {
      if (!content.contains(target)) continue;
      const spot = spotIn(content, screen, grip);
      return id === BANK_BOX ? { in: 'bank', at: spot } : { in: 'bag', id, at: spot };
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
    if (isHerb(item.kind) && item.place.in === 'ground' && to.in !== 'ground') this.firstSteps.did('herb');
  }

  private offer(item: ItemView, amount: number, person?: Person): void {
    const { current } = this.trade;
    if (item.place.in === 'ground' || item.place.in === 'bank') this.ground.notice('Take it into your backpack first.');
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

  /** Whether the other side of the present trade gives a house. */
  get isGettingHouse(): boolean {
    return this.trade.current?.theirs.house !== undefined;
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
    button.ariaLabel = this.tipOf(item) + (offered ? ', offered in the trade' : '');
  }

  private markAll(): void {
    for (const { item, button } of this.items.values()) this.markOffered(item, button);
    this.showCraft();
    this.showShop();
  }

  /** What is drawn at a point, if the player can fix or release it. */
  private fixable(screen: Point): ItemView | null {
    const item = this.ground.itemAt(screen);
    return item && this.canFix(item) ? item : null;
  }

  private canFix(item: ItemView): boolean {
    return !kindOf(item).fixed && this.ground.canReach(item) && this.ground.isInOwnHouse(item);
  }

  private waysToFix(item: ItemView): Choices {
    const { id, fixed } = item;
    const fix = (access: Access | null) => () => this.send({ type: 'fix', id, access });
    const name = itemLabel(item);
    const ways: Choices = kindOf(item).bag
      ? ACCESS.filter((access) => access !== fixed).map((access) => [`${fixed ? 'Change' : `Fix the ${name} here`}: ${FOR_WHOM[access]}`, fix(access)])
      : fixed ? [] : [[`Fix the ${name} here`, fix('owner')]];
    if (fixed) return [...ways, [`Release the ${name}`, fix(null)]];
    return kindOf(item).furniture ? [...ways, [`Turn the ${name}`, () => this.send({ type: 'turn', id })]] : ways;
  }

  private choicesWith(person: Person): Choices {
    const { id, name } = person;
    return [
      [`Look at ${name}`, () => this.lookAt(person)],
      [`Trade with ${name}`, () => this.send({ type: 'trade', id })],
      [`Message ${name}`, () => this.ground.writeTo(name)],
      ...(this.guild.mayInvite && !person.sign ? [[`Invite ${name} to your guild`, () => this.guild.invite(name)] satisfies Choices[number]] : []),
      [`Mute ${name}`, () => this.send({ type: 'mute', name })],
      [`Report ${name}`, () => this.ground.askReport(name)],
      ...(this.ground.isInOwnHouse(person) ? [[`Put ${name} out of your house`, () => this.send({ type: 'evict', id })] satisfies Choices[number]] : []),
    ];
  }

  private openMenu(choices: Choices, { x, y }: Point): void {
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
    if (place && (item.place.in === 'ground' || item.place.in === 'bank')) this.ground.notice('Take it into your backpack first.');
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
      const orCross = item.kind === 'pickaxe' && [...this.items.values()].some((one) => isTreasureMap(one.item.kind) && one.item.chart);
      this.ground.notice(`Click a ${place} next to you${orCross ? ', or the ground where your map has its cross' : ''}. Escape cancels.`);
    } else if (item.kind === 'pen') {
      if (item.place.in !== 'pack') this.ground.notice('Take it into your backpack first.');
      else {
        this.drawing.element.hidden = false;
        this.drawing.raise();
        this.showDrawing();
        this.sheet.focus();
      }
    } else if (item.kind === 'map' || isTreasureMap(item.kind)) {
      if (item.place.in === 'ground' || item.place.in === 'bank') this.ground.notice('Take it into your backpack first.');
      else this.send({ type: 'look', id: item.id });
    } else if (item.kind === 'paper') this.ground.notice('Double-click a pen to draw on it.');
    else if (item.kind === 'treasurechest') this.ground.notice('It is locked. Double-click a lockpick, then the chest.');
    else if (item.kind in DEEDS) {
      if (item.place.in === 'pack') this.houses.startPlanning(item);
      else this.ground.notice('Take it into your backpack first.');
    } else if (item.kind === 'spellbook') {
      if (item.place.in !== 'pack') this.ground.notice('Take it into your backpack first.');
      else this.openBook();
    } else if ((isPotion(item.kind) || item.kind === 'poisonpotion') && item.place.in !== 'pack') this.ground.notice('Take it into your backpack first.');
    else if (isPotion(item.kind)) this.send({ type: 'drink', id: item.id });
    else if (item.kind === 'poisonpotion' && byKeyboard) {
      const blades = [...this.items.values()].map((one) => one.item).filter(({ kind, place: { in: where } }) => takesPoison(kind) && (where === 'worn' || where === 'pack'))
        .sort((a, b) => Number(a.doses === DOSES) - Number(b.doses === DOSES) || Number(b.place.in === 'worn') - Number(a.place.in === 'worn'));
      const blade = blades[0];
      if (blade) this.send({ type: 'envenom', id: item.id, weapon: blade.id });
      else this.ground.notice('You have no dagger or rapier to put it on.');
    } else if (item.kind === 'poisonpotion') {
      this.aiming = { poison: item };
      this.ground.notice('Click a dagger or rapier in your backpack or in your hand. Escape cancels.');
    } else if (item.kind === 'lockpick') {
      const lock = [...this.items.values()].find((one) => one.item.kind === 'practicelock' && one.item.place.in === 'pack');
      const chest = this.ground.lockAtHand();
      const treasure = this.ground.itemsAtHand().find(({ kind }) => kind === 'treasurechest');
      if (item.place.in === 'ground' || item.place.in === 'bank') this.ground.notice('Take it into your backpack first.');
      else if (!byKeyboard) {
        this.aiming = { pick: item };
        this.ground.notice('Click a practice lock in your backpack, or a locked chest next to you. Escape cancels.');
      } else if (treasure) this.send({ type: 'pick', id: item.id, lock: treasure.id });
      else if (chest) this.send({ type: 'pick', id: item.id, x: chest.x, y: chest.y });
      else if (lock) this.send({ type: 'pick', id: item.id, lock: lock.item.id });
      else this.ground.notice('You have no practice lock in your backpack, and no locked chest is next to you.');
    } else if (item.kind === 'fishingrod') {
      const spot = this.ground.spotAtHand();
      if (item.place.in === 'ground' || item.place.in === 'bank') this.ground.notice('Take it into your backpack first.');
      else if (!byKeyboard) {
        this.aiming = { rod: item };
        this.ground.notice('Click ripples on the water, up to four steps away. Escape cancels.');
      } else if (spot) this.work(item, spot);
      else this.ground.notice('No fish within four steps of you. Look for ripples along the shore.');
    } else if (item.kind === 'practicelock') this.ground.notice('Double-click a lockpick, then this lock.');
    else if (isHerb(item.kind) && item.place.in === 'ground') this.move(item, item.amount, { in: 'pack', at: null });
    else if (item.kind === 'sewingkit') {
      if (item.place.in === 'ground' || item.place.in === 'bank') this.ground.notice('Take it into your backpack first.');
      else this.openCraft('anywhere');
    } else if (item.repairs) {
      const { skill } = item.repairs;
      const { station } = Object.values(RECIPES).find((recipe) => recipe.skill === skill)!;
      if (item.place.in !== 'pack') this.ground.notice('Take it into your backpack first.');
      else if (skill !== 'tailoring' && !(station && this.ground.workplaceAtHand(station))) this.ground.notice(`Stand next to the ${station} first.`);
      else {
        this.openCraft(skill === 'tailoring' ? 'anywhere' : station);
        const row = this.repairs.querySelector<HTMLButtonElement>('button[data-item$="by contract"]');
        if (row) row.focus();
        else this.ground.notice('You have nothing that this contract could repair.');
      }
    } else if (item.wants) {
      if (this.ground.residentAtHand('shopkeeper')) this.openShop('orders');
      else this.ground.notice(`This is an ${itemDetails(item).replaceAll(',\n', '. ')}. Hand them in at the shopkeeper.`);
    } else if (kindOf(item).bag) this.send({ type: 'open', id: item.id });
    else if (item.place.in === 'worn') this.move(item, 1, { in: 'pack', at: null });
    else if (kindOf(item).slot) this.move(item, 1, { in: 'worn' });
    else this.ground.notice(`Nothing happens. A ${itemLabel({ ...item, amount: 1 })} cannot be opened, worn or used.`);
  }

  /** Drinks what helps most: against poison, or else for health. */
  private drinkBest(): void {
    const kind = this.poisoned ? 'curepotion' : 'healingpotion';
    const potion = [...this.items.values()].find(({ item }) => item.kind === kind && item.place.in === 'pack' && !this.isOffered(item.id));
    if (potion) this.send({ type: 'drink', id: potion.item.id });
    else this.ground.notice(`You have no ${ITEM_KINDS[kind].one} in your backpack.`);
  }

  private smash({ x, y }: Point): void {
    this.send({ type: 'smash', x, y });
  }

  private bandage(id: number | null): void {
    if (id === null) this.ground.notice('There is nobody within reach there.');
    else this.send({ type: 'bandage', id });
  }

  private work(tool: ItemView, { x, y }: Point): void {
    this.send({ type: 'use', id: tool.id, x, y });
  }

  private press(event: KeyboardEvent): void {
    const typing = event.target instanceof Element && event.target.closest('input, select, dialog');
    if (event.key === 'Escape') {
      if (!this.aiming && !this.drag && !typing && !this.houses.planning) this.send({ type: 'stop' });
      this.aiming = null;
      if (!typing) this.houses.stopPlanning();
      this.menu.hidden = true;
      if (!typing) this.help.element.hidden = true;
      this.endDrag();
    }
    if (!typing && this.houses.press(event.key)) event.preventDefault();
    if (typing || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    const spell = Object.keys(SPELLS)[Number(key) - 1];
    if (isSpell(spell)) {
      event.preventDefault();
      this.aiming = null;
      this.cast(spell, isForPeople(spell) ? this.ground.ownId() : this.ground.monsterToCastAt());
      return;
    }
    if (!'ickefqtrhxbgmvyzujp?'.includes(key)) return;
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
      case 'b':
        if (!this.book.element.hidden) this.toggle(this.book);
        else if (this.hasSpellbook) this.openBook();
        else this.ground.notice('You have no spellbook in your backpack. The shopkeeper sells them.');
        break;
      case '?':
        this.toggle(this.help);
        break;
      case 'm':
        this.radar.toggle();
        break;
      case 'p':
        this.guild.toggle();
        break;
      case 'e': {
        const item = this.ground.itemsAtHand().find((near) => !stays(near));
        if (item) this.ask(item, { in: 'pack', at: null }, event.shiftKey);
        else this.ground.notice('There is nothing within reach to take.');
        break;
      }
      case 'f': {
        // What is left to open first, then what may still be closed to this player, and what was empty last.
        const rank = ({ id, corpse }: ItemView) => (this.emptied.has(id) ? 2 : corpse && corpse.owner !== this.ground.ownId() ? 1 : 0);
        const station = STATIONS.find((one) => this.ground.workplaceAtHand(one));
        const item = chosen ?? this.ground.itemsAtHand().filter((near) => kindOf(near).bag && !this.bags.has(near.id) && this.ground.mayUse(near))
          .sort((a, b) => rank(a) - rank(b))[0];
        const house = this.ground.houseAtHand();
        const vendor = this.ground.vendorAtHand();
        const breakable = this.ground.breakableAtHand();
        const canHeal = this.ground.residentAtHand('healer') || this.ground.residentAtHand('hermit');
        if (this.ground.ownLine()) this.send({ type: 'pull' });
        else if (this.ground.isGhost() && canHeal) this.send({ type: 'healer' });
        else if (!chosen && vendor && !this.vendor.shows(vendor.id)) this.send({ type: 'open', id: -vendor.id });
        else if (item) this.use(item, true);
        else if (station) this.openCraft(station);
        else if (this.ground.residentAtHand('shopkeeper')) this.openShop();
        else if (canHeal) this.send({ type: 'healer' });
        else if (this.ground.residentAtHand('banker')) this.send({ type: 'open', id: BANK_BOX });
        else if (this.ground.residentAtHand('forester')) this.send({ type: 'forester' });
        else if (house) this.houses.open(house);
        else if (breakable) this.smash(breakable);
        else this.ground.notice('Choose an item first, or stand near a bag, a corpse, a place to craft, the shopkeeper, the healer, the hermit, the banker, the forester, a vendor or the sign of a house.');
        break;
      }
      case 'x': {
        const item = this.ground.itemsAtHand().find((near) => this.canFix(near));
        if (item) this.openMenu(this.waysToFix(item), { x: window.innerWidth / 2, y: window.innerHeight / 2 });
        else this.ground.notice('Stand next to something that lies in your own house to fix it there.');
        break;
      }
      case 'r': {
        const id = this.ground.nearestMonster();
        if (id === null) this.ground.notice('There is nothing to fight in sight.');
        else this.attack(id);
        break;
      }
      case 'y': {
        const id = this.ground.attacker();
        if (id === null) this.ground.notice('No player in sight has attacked you.');
        else this.attack(id);
        break;
      }
      case 'h':
        this.bandage(this.ground.ownId());
        break;
      case 'g':
        this.drinkBest();
        break;
      case 'v':
        this.toggleMove();
        break;
      case 't':
        this.pressTrade(chosen, event.shiftKey);
        break;
      case 'z':
        this.send({ type: 'hide' });
        break;
      case 'u':
        this.send({ type: 'track' });
        break;
      case 'j':
        this.send({ type: 'search' });
        break;
      case 'q':
        if (chosen) this.ask(chosen, { in: 'ground', ...this.ground.ownTile() }, event.shiftKey);
        else this.ground.notice('Choose an item in your backpack first, by clicking it or with Tab.');
        break;
    }
  }
}

const MARKS: Record<Lock, string> = { rise: '▲', fall: '▼', stay: '■' };
const MEANINGS: Record<Lock, string> = { rise: 'may rise', fall: 'falls for others', stay: 'stays' };

/** One number of the character. A button changes what may happen to it, if anything can. */
class SheetRow {
  readonly element = document.createElement('div');
  private readonly value = document.createElement('dd');
  private readonly number = document.createElement('span');
  private readonly button = document.createElement('button');
  private readonly name: string;
  private lock: Lock = 'rise';

  constructor(name: string, onChange: (lock: Lock) => void) {
    this.name = name;
    const term = document.createElement('dt');
    term.textContent = name;
    this.button.type = 'button';
    this.button.addEventListener('click', () => onChange(LOCKS[(LOCKS.indexOf(this.lock) + 1) % LOCKS.length]!));
    this.value.append(this.number);
    this.element.append(term, this.value);
  }

  show(value: string, lock?: Lock): void {
    this.number.textContent = value;
    if (!lock) return;
    this.lock = lock;
    this.button.textContent = MARKS[lock];
    this.button.ariaLabel = this.button.title = `${this.name}: ${MEANINGS[lock]}`;
    if (!this.button.isConnected) this.value.append(this.button);
  }
}

/** Under which heading a recipe stands. */
function groupOf(kind: ItemKind): string {
  const { suit, slot } = kindOf({ kind });
  return kind in POTIONS || kind === 'poisonpotion' ? 'Potions' : suit ? SUITS[suit].name : WEAPONS[kind] ? 'Weapons' : slot ? 'Shields' : kind === 'arrow' ? 'Arrows' : ['cloth', 'bandage', 'bag'].includes(kind) ? 'Cloth' : kindOf({ kind }).furniture ? 'Furniture' : 'Tools';
}

/** One thing to make or repair, with what it takes. */
class CraftRow {
  readonly element = document.createElement('li');
  readonly button = document.createElement('button');
  private readonly materials = document.createElement('p');
  private readonly odds = document.createElement('p');
  private readonly title = document.createElement('p');
  private readonly effect = document.createElement('p');
  private readonly verb: string;

  constructor(thing: Pick<ItemView, 'kind' | 'material'>, name: string, verb: string, onClick: () => void) {
    this.verb = verb;
    const text = document.createElement('div');
    this.title.textContent = name;
    this.effect.hidden = true;
    this.button.type = 'button';
    this.button.textContent = verb;
    this.button.ariaLabel = `${verb} ${name}`;
    this.button.addEventListener('click', onClick);
    text.append(this.title, this.effect, this.materials, this.odds);
    this.element.title = gearDetails(thing) ?? potionDetails(thing.kind) ?? '';
    this.element.append(drawItem(thing), text, this.button);
  }

  /** Names and draws it as it would be of another material, and says what that does for it. */
  look(thing: Pick<ItemView, 'kind' | 'material'>, set: string | null): void {
    const name = itemLabel({ ...thing, amount: isCraftable(thing.kind) ? makesOf(thing.kind) : 1 });
    const effect = [effectOf(thing), set].filter(Boolean).join('. ') || 'no better than a plain one';
    this.effect.textContent = effect[0]!.toUpperCase() + effect.slice(1);
    if (name === this.title.textContent) return;
    this.title.textContent = name;
    this.button.ariaLabel = `${this.verb} ${name}`;
    this.effect.hidden = !thing.material;
    this.element.title = gearDetails(thing) ?? '';
    this.element.firstElementChild!.replaceWith(drawItem(thing));
  }

  show(materials: string, enough: boolean, odds: string, skilled: boolean): void {
    this.materials.textContent = materials;
    this.materials.classList.toggle('lacking', !enough);
    this.odds.textContent = odds;
    this.odds.classList.toggle('lacking', !skilled);
    this.button.ariaDisabled = String(!enough || !skilled); // still answers, with the reason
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
