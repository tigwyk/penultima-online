import { CRAFTS, type Craft } from '../shared/crafting.ts';
import { askedIn, orderTerms, type ItemView } from '../shared/items.ts';
import { ORDER_EVERY_MS, ORDER_FROM, fits, ordersReady } from '../shared/orders.ts';
import type { ClientMessage } from '../shared/protocol.ts';
import { SKILLS, type Skill } from '../shared/skills.ts';
import { drawItem } from './item-art.ts';

/** What the shopkeeper says about orders: whether one waits, and how far those in the backpack are filled. */
export class OrderBoard {
  readonly element = document.createElement('div');
  private readonly waiting = document.createElement('p');
  private readonly craft = document.createElement('select');
  private readonly ask = document.createElement('button');
  private readonly list = document.createElement('ul');
  /** From when orders are counted, by the clock of this computer. */
  private from = Date.now();
  private readonly send: (message: ClientMessage) => void;

  constructor(send: (message: ClientMessage) => void, setTyping: (typing: boolean) => void) {
    this.send = send;
    const heading = document.createElement('h3');
    const row = document.createElement('div');
    heading.textContent = 'Orders';
    row.className = 'lesson';
    this.craft.ariaLabel = 'Craft to get an order for';
    this.craft.append(...CRAFTS.map((skill) => new Option(SKILLS[skill].name, skill)));
    this.craft.addEventListener('focus', () => setTyping(true));
    this.craft.addEventListener('blur', () => setTyping(false));
    this.ask.type = 'button';
    this.ask.textContent = 'Ask for an order';
    this.ask.addEventListener('click', () => send({ type: 'askOrder', skill: this.craft.value as Craft }));
    row.append(this.craft, this.ask);
    this.element.append(heading, this.waiting, row, this.list);
  }

  /** So many milliseconds ago the counting began. */
  count(age: number): void {
    this.from = Date.now() - age;
  }

  /** `pack` is what lies in the backpack and is free to be used. Returns the button that had the keyboard, if it is gone. */
  show(pack: readonly ItemView[], skills: Record<Skill, number>): boolean {
    const ready = ordersReady(this.from, Date.now());
    const known = CRAFTS.some((craft) => skills[craft] >= ORDER_FROM);
    const next = new Date(this.from + ORDER_EVERY_MS).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
    this.waiting.textContent = !known ? `For crafters who know their craft at ${ORDER_FROM / 10} or better.`
      : ready > 0 ? `${ready === 1 ? 'An order is' : `${ready} orders are`} waiting for you.` : `The next order is ready for you at ${next}.`;
    for (const option of this.craft.options) option.disabled = skills[option.value as Craft] < ORDER_FROM;
    if (known && this.craft.selectedOptions[0]?.disabled !== false) this.craft.value = CRAFTS.reduce((best, craft) => (skills[craft] > skills[best] ? craft : best));
    this.ask.ariaDisabled = String(ready === 0 || !known); // still answers, with the reason

    const chosen = this.list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.item : undefined;
    this.list.replaceChildren(...pack.filter(({ wants }) => wants).map((order) => this.row(order, pack)));
    if (chosen === undefined) return false;
    const same = this.list.querySelector<HTMLElement>(`[data-item="${chosen}"]`);
    same?.focus({ preventScroll: true });
    return !same;
  }

  private row({ id, wants }: ItemView, pack: readonly ItemView[]): HTMLElement {
    const order = wants!;
    const left = order.amount - order.filled;
    const row = document.createElement('li');
    const text = document.createElement('div');
    const buttons = document.createElement('div');
    buttons.className = 'handing';
    text.append(...[askedIn(order), `${order.filled} of ${order.amount} handed in`, ...orderTerms(order)].map((line) => {
      const p = document.createElement('p');
      p.textContent = line;
      return p;
    }));
    const count = (how: 'exact' | 'better') => Math.min(left, pack.filter((item) => fits(order, item) === how).length);
    const button = (better: boolean, amount: number) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.dataset.item = `${id} ${better}`;
      element.textContent = better ? `Hand in ${amount} better` : `Hand in ${amount || ''}`.trim();
      element.ariaLabel = `${element.textContent} for the order of ${askedIn(order)}`;
      element.title = better ? 'Pieces that are exceptional or of a better material than this order asks for. They bring no more.' : '';
      element.ariaDisabled = String(amount === 0);
      element.addEventListener('click', () => this.send({ type: 'handIn', id, better }));
      return element;
    };
    const better = count('better');
    buttons.append(button(false, count('exact')), ...(better > 0 ? [button(true, better)] : []));
    row.append(drawItem({ kind: order.kind, material: order.material }), text, buttons);
    return row;
  }
}
