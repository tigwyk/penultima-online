import { countLabel, itemDetails, itemLabel, type Offer, type Worn } from '../shared/items.ts';
import type { ClientMessage, HouseOffer, ServerMessage } from '../shared/protocol.ts';
import { gearDetails } from '../shared/combat.ts';
import { setDetails } from '../shared/sets.ts';
import { explain } from './explain.ts';
import { drawItem } from './item-art.ts';
import { ItemWindow } from './item-window.ts';

/** What this window needs from the world behind it. */
export interface TradeGround {
  /** What the player wears now. */
  worn(): Worn;
  ownsHouse(): boolean;
  /** Until when the upkeep of a house is paid or since when it is owed, in words. */
  upkeepOf(house: number): string;
  /** Sends the message if the player says yes to this. */
  ask(title: string, text: string, yes: string, message: ClientMessage): void;
}

export type TradeView = Extract<ServerMessage, { type: 'trade' }>;

/** A trade with another player: the question first, then what both sides offer. */
export class TradeWindow {
  private readonly window: ItemWindow;
  private readonly heading = document.createElement('p');
  private readonly answers = document.createElement('div');
  private readonly offers = document.createElement('div');
  private readonly yours = document.createElement('ul');
  private readonly theirs = document.createElement('ul');
  private readonly noneYours = document.createElement('p');
  private readonly noneTheirs = document.createElement('p');
  private readonly theirHeading = document.createElement('h3');
  /** Says what the other side changed, also to a screen reader. */
  private readonly news = document.createElement('p');
  private readonly agree = document.createElement('button');
  private readonly refuse = document.createElement('button');
  private readonly putHouse = document.createElement('button');
  /** The ids of what the other side changed last. */
  private marked = new Set<number>();
  private view: TradeView | null = null;
  private readonly ground: TradeGround;
  private readonly send: (message: ClientMessage) => void;

  constructor(root: HTMLElement, ground: TradeGround, send: (message: ClientMessage) => void, signal: AbortSignal) {
    this.ground = ground;
    this.send = send;
    this.window = new ItemWindow(root, 'Trade', () => send({ type: 'cancel' }), signal);
    const { content, element } = this.window;
    content.className = 'craft trade';
    content.tabIndex = -1;
    const yourHeading = document.createElement('h3');
    yourHeading.textContent = 'You give';
    this.noneYours.textContent = 'Nothing yet. Drag things here; hold Shift to choose how many.';
    this.noneTheirs.textContent = 'Nothing yet.';
    this.news.setAttribute('role', 'status');
    this.news.className = 'news';
    this.agree.type = this.refuse.type = this.putHouse.type = 'button';
    this.putHouse.textContent = 'Put your house in';
    this.putHouse.addEventListener('click', () => send({ type: 'offerHouse', on: true }));
    this.agree.className = 'primary';
    this.agree.addEventListener('click', () => {
      if (!this.view) return;
      if (this.view.state === 'asked') send({ type: 'trade', id: this.view.id });
      else if (!this.view.yours.accepted) {
        const { name, yours: { house }, version } = this.view;
        const accept: ClientMessage = { type: 'accept', version };
        if (house) ground.ask(`Give ${house.name} to ${name}?`, 'This is for good: the house, and all that is fixed in it, will not be yours any more.', 'Give it away', accept);
        else send(accept);
      }
    });
    this.refuse.addEventListener('click', () => send({ type: 'cancel' }));
    this.answers.className = 'answers';
    this.answers.append(this.agree, this.refuse);
    this.offers.append(yourHeading, this.noneYours, this.yours, this.putHouse, this.theirHeading, this.noneTheirs, this.theirs);
    content.append(this.heading, this.offers, this.news, this.answers);
    element.hidden = true;
  }

  /** The trade as the server last told it, or null when there is none. */
  get current(): TradeView | null {
    return this.view;
  }

  contains(target: Element | null): boolean {
    return this.window.element.contains(target);
  }

  show(view: TradeView): void {
    const { state, name, yours, theirs } = view;
    const before = this.view;
    if (before?.id !== view.id || state !== 'open') this.showChanges(null, view);
    else if (before.version !== view.version) this.showChanges(before, view);
    this.view = view;

    this.heading.textContent = state === 'asked' ? `${name} wants to trade with you.`
      : state === 'asking' ? `You ask ${name} to trade. Waiting for an answer.`
      : theirs.accepted ? `${name} accepts these offers.`
      : yours.accepted ? `You accept. Waiting for ${name}.` : `Trading with ${name}`;
    this.theirHeading.textContent = `${name} gives`;
    this.offers.hidden = state !== 'open';
    this.agree.hidden = state === 'asking';
    this.agree.textContent = state !== 'open' ? 'Trade' : yours.house ? 'Give your house away for good' : 'Accept these offers';
    this.agree.ariaDisabled = String(yours.accepted);
    this.refuse.textContent = state === 'asked' ? 'No' : 'Cancel';
    this.putHouse.hidden = yours.house !== undefined || !this.ground.ownsHouse();
    this.fill(this.yours, yours, true);
    this.fill(this.theirs, theirs, false);
    this.noneYours.hidden = yours.offers.length > 0 || yours.house !== undefined;
    this.noneTheirs.hidden = theirs.offers.length > 0 || theirs.house !== undefined;

    if (!this.window.element.hidden) return;
    this.window.element.hidden = false;
    this.window.moveTo(12, 12);
    this.window.raise(); // without the keyboard, which may be in use
  }

  end(): void {
    this.view = null;
    const { element } = this.window;
    // Hiding a box does not always tell it that it lost the keyboard.
    if (element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    element.hidden = true;
  }

  /** What the other side did with its house, or what happened in either. */
  private houseNews(before: TradeView | null, { name, yours, theirs }: TradeView): string[] {
    const [old, own] = [before?.theirs.house, before?.yours.house];
    const isOther = (one: HouseOffer, other: HouseOffer) => JSON.stringify(one) !== JSON.stringify(other);
    return [
      ...(theirs.house && !old ? [`${name} now gives the house "${theirs.house.name}".`] : []),
      ...(old && !theirs.house ? [`${name} gives no house any more!`] : []),
      ...(old && theirs.house && isOther(old, theirs.house) ? [`Something about "${theirs.house.name}" has changed!`] : []),
      ...(own && yours.house && isOther(own, yours.house) ? ['Something about your house has changed.'] : []),
    ];
  }

  private showChanges(before: TradeView | null, view: TradeView): void {
    const { name, theirs } = view;
    const houses = this.houseNews(before, view);
    const old = new Map(before?.theirs.offers.map((offer) => [offer.id, offer]));
    const now = new Map(theirs.offers.map((offer) => [offer.id, offer]));
    const changed = theirs.offers.filter(({ id, amount }) => old.get(id)?.amount !== amount);
    const gone = [...old.values()].filter(({ id }) => !now.has(id));
    if (before && changed.length + gone.length + houses.length === 0) return; // it was you
    this.marked = new Set(changed.map(({ id }) => id));
    this.news.textContent = [
      ...houses,
      ...changed.map((offer) => `${name} now gives ${itemLabel(offer)}.`),
      ...gone.map((offer) => `${name} took back ${itemLabel(offer)}!`),
    ].join(' ');
  }

  private houseRow(house: HouseOffer, own: boolean): HTMLElement {
    const row = document.createElement('li');
    const text = document.createElement('div');
    const { rents, earned } = house;
    const total = rents.reduce((sum, rent) => sum + rent, 0);
    text.append(...[
      `${house.name}, a ${house.size} house`,
      this.ground.upkeepOf(house.id),
      house.inside.length === 0 ? 'Nothing is fixed in it.' : `Fixed in it, with what is inside: ${house.inside.map(countLabel).join(', ')}`,
      ...(rents.length > 0 ? [`${rents.length} rented ${rents.length === 1 ? 'spot' : 'spots'} for vendors, ${total.toLocaleString('en')} gold a day`] : []),
      ...(earned > 0 ? [`Rent waiting: ${earned.toLocaleString('en')} gold`] : []),
    ].map((line) => {
      const p = document.createElement('p');
      p.textContent = line;
      return p;
    }));
    row.append(drawItem({ kind: house.size === 'small' ? 'smalldeed' : 'mediumdeed' }), text);
    if (own) {
      const back = document.createElement('button');
      back.type = 'button';
      back.textContent = 'Take back';
      back.ariaLabel = `Take back ${house.name}`;
      back.dataset.item = 'house';
      back.addEventListener('click', () => this.send({ type: 'offerHouse', on: false }));
      row.append(back);
    }
    return row;
  }

  private fill(list: HTMLElement, { offers, house }: TradeView['yours'], own: boolean): void {
    const focused = own && list.contains(document.activeElement);
    const chosen = (document.activeElement as HTMLElement | null)?.dataset.item;
    list.replaceChildren(...(house ? [this.houseRow(house, own)] : []), ...offers.map((offer) => {
      const row = document.createElement('li');
      const text = document.createElement('div');
      const title = document.createElement('p');
      title.textContent = itemDetails(offer);
      title.classList.toggle('magic', offer.properties !== undefined);
      text.append(title);
      if (offer.inside) {
        const inside = document.createElement('p');
        inside.textContent = offer.inside.length === 0 ? 'Empty'
          : `Holds ${offer.inside.map((held) => (held.amount === 1 ? '1 ' : '') + itemLabel(held)).join(', ')}`;
        text.append(inside);
      }
      explain(row, () => [gearDetails(offer), setDetails(offer, this.ground.worn())]);
      row.append(drawItem(offer), text);
      if (own) {
        const back = document.createElement('button');
        back.type = 'button';
        back.textContent = 'Take back';
        back.ariaLabel = `Take back ${itemDetails(offer)}`;
        back.dataset.item = String(offer.id);
        back.addEventListener('click', () => this.send({ type: 'offer', id: offer.id, amount: 0 }));
        row.append(back);
      } else if (this.marked.has(offer.id)) {
        const mark = document.createElement('span');
        mark.textContent = 'Changed';
        row.className = 'changed';
        row.append(mark);
      }
      return row;
    }));
    if (!focused) return;
    // Not to a button, or pressing Enter once too often would do something else.
    (list.querySelector<HTMLElement>(`[data-item="${chosen}"]`) ?? this.window.content).focus({ preventScroll: true });
  }
}
