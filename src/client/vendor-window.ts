import { gearDetails } from '../shared/combat.ts';
import { DAY_MS, FEE, MAX_PRICE, VENDOR_ITEMS, VENDOR_STAYS_MS, costOf, feeOwed, type Vendor, type VendorView } from '../shared/houses.ts';
import { countLabel, itemDetails, itemLabel, kindOf, type ItemView, type Worn } from '../shared/items.ts';
import { parseLooks, type Looks } from '../shared/looks.ts';
import { cleanSpeech, isValidName, type ClientMessage, type ServerMessage } from '../shared/protocol.ts';
import { setDetails } from '../shared/sets.ts';
import { PART_NAMES } from './create.ts';
import { explain } from './explain.ts';
import { button, dateOf, hide } from './house-windows.ts';
import { drawItem } from './item-art.ts';
import { ItemWindow } from './item-window.ts';
import { ShopRow } from './shop-row.ts';

/** What this window needs from the world behind it. */
export interface VendorGround {
  /** A vendor as it is now. */
  vendorOf(id: number): VendorView | null;
  drawLooks(looks: Looks, canvas: HTMLCanvasElement): void;
  setTyping(typing: boolean): void;
  /** What the player wears and holds. */
  worn(): Worn;
  notice(text: string): void;
}

const goldLabel = (amount: number) => itemLabel({ kind: 'gold', amount });

/** What a vendor sells. For its owner, also its gold, its prices, its name and its looks. */
export class VendorWindow {
  private readonly ground: VendorGround;
  /** What is in the backpack and not offered in a trade. */
  private readonly pack: () => ItemView[];
  private readonly send: (message: ClientMessage) => void;
  private readonly window: ItemWindow;
  private id: number | null = null;
  /** The goods, and for its owner the gold. */
  private readonly items = new Map<number, ItemView>();
  /** Until when its fee is paid, on the clock of the page, and what it sold. Only its owner knows. */
  private ledger: { until: number; sales: Extract<ServerMessage, { type: 'ledger' }>['sales'] } | null = null;
  private readonly status = document.createElement('p');
  private readonly purse = document.createElement('p');
  private readonly nothing = document.createElement('p');
  private readonly wares = document.createElement('ul');
  private readonly buyRows = new Map<string, ShopRow>();
  private readonly owner = document.createElement('div');
  private readonly soldHeading = document.createElement('h3');
  private readonly sold = document.createElement('ul');
  private readonly amount = document.createElement('input');
  private readonly goodsHeading = document.createElement('h3');
  private readonly goods = document.createElement('ul');
  private readonly offers = document.createElement('ul');
  private readonly priceRows = new Map<string, PriceRow>();
  private readonly dress = document.createElement('form');
  private readonly name = document.createElement('input');
  private readonly figure = document.createElement('canvas');
  /** The vendor as the form shows it, until the player changes something there. */
  private dressed: Vendor | null = null;

  constructor(root: HTMLElement, ground: VendorGround, pack: () => ItemView[], send: (message: ClientMessage) => void, signal: AbortSignal) {
    this.ground = ground;
    this.pack = pack;
    this.send = send;
    this.window = new ItemWindow(root, 'Vendor', () => this.leave(), signal);
    this.window.content.className = 'craft shop vendor';
    this.nothing.textContent = 'It has nothing to sell.';
    this.window.content.append(this.status, this.purse, this.nothing, this.wares, this.owner);
    this.window.moveTo(12, 12);
    this.window.element.hidden = true;
    this.goods.className = this.offers.className = 'rows';
    this.owner.append(this.soldHeading, this.sold, heading('Its gold'), this.till(), this.goodsHeading, this.goods, heading('Offer from your backpack'), this.offers, heading('Name and looks'), this.wardrobe());
    this.owner.append(button('Send it away', () => {
      if (this.id !== null) this.send({ type: 'dismiss', id: this.id });
    }, 'danger'));
  }

  shows(id: number): boolean {
    return this.id === id;
  }

  open(id: number, items: ItemView[]): void {
    if (this.id !== null && this.id !== id) this.leave();
    const isNew = this.id !== id;
    this.id = id;
    this.items.clear();
    for (const item of items) this.items.set(item.id, item);
    this.window.element.hidden = false;
    this.window.raise();
    this.refresh();
    if (isNew) (this.wares.querySelector('button') ?? this.window.close).focus({ preventScroll: true });
  }

  /** The server shows no more of it. */
  closed(id: number): void {
    if (this.id !== id) return;
    this.id = this.ledger = this.dressed = null;
    this.items.clear();
    this.refresh();
    hide(this.window);
  }

  private leave(): void {
    if (this.id === null) return;
    this.send({ type: 'close', id: -this.id });
    this.closed(this.id);
  }

  show(item: ItemView): void {
    if (item.place.in !== 'vendor' || item.place.vendor !== this.id) return;
    this.items.set(item.id, item);
    this.refresh();
  }

  remove(id: number): void {
    if (this.items.delete(id)) this.refresh();
  }

  showLedger({ id, left, sales }: Extract<ServerMessage, { type: 'ledger' }>): void {
    if (this.id !== id) return;
    this.ledger = { until: Date.now() + left, sales };
    this.refresh();
  }

  /** Called every frame, because others can change the vendor, and time passes. */
  update(): void {
    const now = this.id !== null && this.ground.vendorOf(this.id);
    if (now && now !== this.dressed) this.refresh();
  }

  /** Shows everything as it is now. */
  refresh(): void {
    const { id } = this;
    const vendor = id === null ? null : this.ground.vendorOf(id);
    if (id === null || !vendor) {
      this.keep(this.buyRows, new Set());
      this.keep(this.priceRows, new Set());
      return;
    }
    const { yours } = vendor;
    const mine = this.pack();
    const goods = [...this.items.values()].filter(({ kind }) => kind !== 'gold').sort((a, b) => a.id - b.id);
    const gold = sumOfGold(mine);
    this.window.rename(vendor.name);
    this.owner.hidden = !yours;
    this.wares.hidden = this.purse.hidden = yours;
    this.nothing.hidden = yours || goods.length > 0;
    this.status.hidden = !yours && !vendor.idle;
    this.status.classList.toggle('lacking', vendor.idle);
    this.purse.textContent = `You have ${goldLabel(gold)}`;
    this.status.textContent = yours ? this.account(vendor) : 'It does not sell anything at the moment, because its fee is not paid.';
    if (vendor !== this.dressed) this.fillDress(vendor);
    if (yours) this.showOwner(id, goods, mine);
    else this.showBuyer(goods, gold);
  }

  private showBuyer(goods: ItemView[], gold: number): void {
    const wanted = new Set<string>();
    for (const item of goods) {
      const { place, id, amount } = item;
      if (place.in !== 'vendor' || place.price === null) continue;
      const { price, each } = place;
      const offer = { price, each };
      // A row keeps the price it shows, so a price that changes while the player clicks buys nothing.
      const key = `${id} ${price} ${each}`;
      wanted.add(key);
      let row = this.buyRows.get(key);
      if (!row) {
        row = new ShopRow(item, 'Buy', this.ground, (some) => this.send({ type: 'purchase', item: id, amount: each ? some : this.items.get(id)?.amount ?? amount, ...offer }), each && kindOf(item).stacks === true);
        this.buyRows.set(key, row);
        this.wares.append(row.element);
      }
      row.show(itemDetails(item), (some) => costOf(offer, some), amount, gold);
    }
    this.keep(this.buyRows, wanted);
  }

  private showOwner(id: number, goods: ItemView[], mine: ItemView[]): void {
    const { sales } = this.ledger ?? { sales: [] };
    this.soldHeading.textContent = sales.length > 0 ? `Sold since your last visit, for ${goldLabel(sales.reduce((sum, { gold }) => sum + gold, 0))}` : 'Nothing sold since your last visit';
    this.sold.replaceChildren(...sales.map((sale) => {
      const line = document.createElement('p');
      line.textContent = `${countLabel(sale)}: ${goldLabel(sale.gold)}`;
      const row = document.createElement('li');
      row.style.display = 'block';
      row.append(line);
      return row;
    }));
    this.goodsHeading.textContent = `It sells (${goods.length} of ${VENDOR_ITEMS} things)`;
    const wanted = new Set<string>();
    for (const [items, list] of [[goods, this.goods], [mine.filter(({ kind }) => kind !== 'gold'), this.offers]] as const) {
      for (const item of items) {
        const key = `${item.place.in} ${item.id}`;
        wanted.add(key);
        let row = this.priceRows.get(key);
        if (!row) {
          row = new PriceRow(item, this.ground, (amount, price, each) => this.send({ type: 'stock', id, item: item.id, amount, price, each }), (amount) => this.send({ type: 'unstock', item: item.id, amount }));
          this.priceRows.set(key, row);
          list.append(row.element);
        }
        row.show(item);
      }
    }
    this.keep(this.priceRows, wanted);
  }

  /** Says how the fee stands. */
  private account({ idle, rental }: VendorView): string {
    const gold = sumOfGold(this.items.values());
    if (!this.ledger) return '';
    const { until } = this.ledger;
    const { rent = 0, ends = null } = rental ?? {};
    const cost = rent ? 'fee and rent are' : 'fee is';
    const notice = ends === null ? '' : ` The owner of the house has given notice: it must leave on ${dateOf(ends)}, and what it still has then lies on the floor for anyone to take.`;
    if (idle) {
      return `It has ${goldLabel(gold)} and does not sell: its ${cost} not paid. Leave gold with it, so that it has at least ${feeOwed(until - Date.now(), rent)}. `
        + `Otherwise it leaves on ${dateOf(until + VENDOR_STAYS_MS)}, and what it has lies on the floor for anyone to take.${notice}`;
    }
    return `It has ${goldLabel(gold)}. It costs ${rent ? `${FEE + rent} gold a day, ${FEE} for the fee and ${rent} for the rent` : `a fee of ${FEE} gold a day`}, whether it sells or not. That is paid until ${dateOf(until + Math.floor(gold / (FEE + rent)) * DAY_MS)}.${notice}`;
  }

  /** Removes the rows of what is no longer there. */
  private keep(rows: Map<string, { element: HTMLElement }>, wanted: Set<string>): void {
    for (const [key, { element }] of rows) {
      if (wanted.has(key)) continue;
      // Not to the next thing, or pressing Enter once too often would buy it.
      if (element.contains(document.activeElement)) this.window.close.focus();
      element.remove();
      rows.delete(key);
    }
  }

  private till(): HTMLElement {
    const form = document.createElement('form');
    const { amount } = this;
    Object.assign(amount, { type: 'number', min: '1', step: '1', value: '100', required: true, ariaLabel: 'Amount of gold' });
    noticeTyping(amount, this.ground);
    const move = (type: 'leaveGold' | 'collectGold', some: number) => {
      if (this.id !== null) this.send({ type, id: this.id, amount: some });
    };
    form.append(
      amount, button('Leave with it', () => { if (amount.reportValidity()) move('leaveGold', amount.valueAsNumber); }),
      button('Collect', () => { if (amount.reportValidity()) move('collectGold', amount.valueAsNumber); }),
      button('Collect all', () => {
        const gold = sumOfGold(this.items.values());
        if (gold > 0) move('collectGold', gold);
        else this.ground.notice('It has no gold.');
      }),
    );
    form.addEventListener('submit', (event) => event.preventDefault());
    return form;
  }

  private wardrobe(): HTMLElement {
    const { dress, name, figure } = this;
    dress.className = 'dress';
    figure.className = 'figure';
    figure.width = 44;
    figure.height = 48;
    figure.ariaHidden = 'true';
    Object.assign(name, { maxLength: 16, required: true, autocomplete: 'off' });
    noticeTyping(name, this.ground);
    dress.append(labelled('Name', name), ...Object.entries(PART_NAMES).map(([part, [title, options]]) => {
      const select = document.createElement('select');
      select.name = part;
      // A colour has no other name than its own.
      select.append(...Object.entries<string | number>(options).map(([value, shown]) => new Option(typeof shown === 'number' ? value[0]!.toUpperCase() + value.slice(1) : shown, value)));
      noticeTyping(select, this.ground);
      return labelled(title, select);
    }), figure, button('Change name and looks', null));
    dress.addEventListener('change', () => this.drawDress());
    dress.addEventListener('submit', (event) => {
      event.preventDefault();
      const chosen = cleanSpeech(name.value);
      if (!isValidName(chosen)) this.ground.notice('That is not a name. It takes 2 to 16 letters.');
      else if (this.id !== null) this.send({ type: 'dress', id: this.id, name: chosen, looks: this.chosenLooks() });
    });
    return dress;
  }

  private chosenLooks(): Looks {
    return parseLooks(Object.fromEntries(new FormData(this.dress)))!;
  }

  private drawDress(): void {
    this.ground.drawLooks(this.chosenLooks(), this.figure);
  }

  private fillDress(vendor: Vendor): void {
    // What the player is about to change stays, also when a fee is paid meanwhile.
    const before = this.dressed;
    this.dressed = vendor;
    if (before?.id === vendor.id && before.name === vendor.name && JSON.stringify(before.looks) === JSON.stringify(vendor.looks)) return;
    this.name.value = vendor.name;
    for (const [part, value] of Object.entries(vendor.looks)) this.dress.querySelector<HTMLSelectElement>(`select[name=${part}]`)!.value = value;
    this.drawDress();
  }
}

/** Something that the owner gives a price: in the backpack, or already with the vendor. */
class PriceRow {
  readonly element = document.createElement('li');
  private readonly title = document.createElement('p');
  private readonly amount = document.createElement('input');
  private readonly price = document.createElement('input');
  private readonly each = document.createElement('select');
  private readonly isOffered: boolean;
  private shown = '';
  private most = 1;

  constructor(item: ItemView, ground: VendorGround, onPrice: (amount: number, price: number, each: boolean) => void, onTake: (amount: number) => void) {
    const { amount, price, each } = this;
    const stacks = kindOf(item).stacks === true;
    this.isOffered = item.place.in === 'vendor';
    const form = document.createElement('form');
    Object.assign(amount, { type: 'number', min: '1', step: '1', required: true, value: String(item.amount) });
    Object.assign(price, { type: 'number', min: '1', max: String(MAX_PRICE), step: '1', required: true, placeholder: 'Price' });
    each.append(new Option('gold each', 'each'), new Option('gold for all', 'all'));
    for (const input of [amount, price, each]) noticeTyping(input, ground);
    if (stacks && !this.isOffered) form.append(amount, 'for');
    form.append(price, stacks ? each : 'gold', button(this.isOffered ? 'Change' : 'Offer', null));
    if (this.isOffered) form.append(button('Take back', () => onTake(this.most)));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      onPrice(this.isOffered ? this.most : amount.valueAsNumber, price.valueAsNumber, stacks && each.value === 'each');
    });
    explain(this.element, () => [gearDetails(item), setDetails(item, ground.worn())]);
    this.element.append(drawItem(item), this.title, form);
  }

  show(item: ItemView): void {
    const { place } = item;
    const name = itemDetails(item);
    this.title.textContent = name;
    this.title.classList.toggle('magic', item.properties !== undefined);
    this.price.ariaLabel = `Price in gold: ${name}`;
    this.amount.ariaLabel = `How many: ${name}`;
    this.each.ariaLabel = `What the price is for: ${name}`;
    // All of it, until another amount is typed.
    if (this.amount.valueAsNumber === this.most || this.amount.valueAsNumber > item.amount) this.amount.value = String(item.amount);
    this.most = item.amount;
    this.amount.max = String(item.amount);
    if (place.in !== 'vendor') return;
    const now = `${place.price} ${place.each}`;
    if (now === this.shown) return;
    this.shown = now;
    this.price.value = String(place.price);
    this.each.value = place.each ? 'each' : 'all';
  }
}

function sumOfGold(items: Iterable<ItemView>): number {
  return [...items].reduce((sum, { kind, amount }) => sum + (kind === 'gold' ? amount : 0), 0);
}

function heading(text: string): HTMLElement {
  const element = document.createElement('h3');
  element.textContent = text;
  return element;
}

function labelled(text: string, control: HTMLElement): HTMLElement {
  const label = document.createElement('label');
  label.append(text, control);
  return label;
}

/** While one of these has the keyboard, letters must not walk the character. */
function noticeTyping(control: HTMLElement, ground: VendorGround): void {
  control.addEventListener('focus', () => ground.setTyping(true));
  control.addEventListener('blur', () => ground.setTyping(false));
}
