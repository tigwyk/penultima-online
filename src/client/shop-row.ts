import { gearDetails } from '../shared/combat.ts';
import { kindOf, type ItemView, type Worn } from '../shared/items.ts';
import { setDetails } from '../shared/sets.ts';
import { explain } from './explain.ts';
import { drawItem } from './item-art.ts';

/** One thing to buy or sell. What stacks has a box for how many. */
export class ShopRow {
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

  constructor(thing: Pick<ItemView, 'kind' | 'material' | 'properties'>, verb: 'Buy' | 'Sell', ground: { setTyping(typing: boolean): void; worn(): Worn }, onDeal: (amount: number) => void, stacks = kindOf(thing).stacks === true) {
    this.verb = verb;
    this.stacks = stacks;
    const { amount, button } = this;
    const text = document.createElement('div');
    this.title.classList.toggle('magic', thing.properties !== undefined);
    text.append(this.title, this.cost);
    explain(this.element, () => [gearDetails(thing), setDetails(thing, ground.worn())]);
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
    this.element.append(drawItem(thing), text);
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
