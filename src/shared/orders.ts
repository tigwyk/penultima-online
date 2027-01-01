import { CRAFTS, RECIPES, choicesFor, craftChances, type Craft, type Craftable } from './crafting.ts';
import { kindOf, newDurability, type ItemView, type Order } from './items.ts';
import type { Material } from './materials.ts';
import { offerFor } from './shop.ts';
import type { Skill } from './skills.ts';

const HOUR_MS = 3_600_000;
/** How often the shopkeeper has an order for a character, and how many wait at most. */
export const ORDER_EVERY_MS = 6 * HOUR_MS;
export const ORDERS_KEPT = 3;
/** What an order takes of its craft, in tenths of a point, and one for exceptional work. */
export const ORDER_FROM = 300;
const FINE_FROM = 700;
/** The share of orders for exceptional work, and that of those for a better material. */
const HARDER = 0.25;
/** How often an attempt must give what is asked. Orders are for what someone can make, not for what might happen once in a lifetime. */
const LEAST_SUCCESS = 0.25;
const LEAST_FINE = 0.1;
const AMOUNTS = [10, 15, 20];
/** Found only where others may attack, so nobody is sent there. */
const LAWLESS: Material[] = ['starmetal', 'scaled'];
/** An order for one of these pays more than one for the other better materials. */
const RARE: Material[] = ['silver', 'steelstone', 'yew'];

/** What each craft can be asked for: what the shopkeeper buys too, and what wears out. */
export const ORDERED = Object.fromEntries(CRAFTS.map((craft) => [craft, (Object.keys(RECIPES) as Craftable[]).filter((kind) =>
  RECIPES[kind].skill === craft && kindOf({ kind }).durability && offerFor({ kind }) !== null)])) as Record<Craft, Craftable[]>;

/** How many orders wait, if they are counted from this time. */
export function ordersReady(from: number, now: number): number {
  return Math.min(ORDERS_KEPT, Math.max(0, Math.floor((now - from) / ORDER_EVERY_MS)));
}

/** From when they are counted once one was taken. */
export function afterOrder(from: number, now: number): number {
  return Math.max(from, now - ORDERS_KEPT * ORDER_EVERY_MS) + ORDER_EVERY_MS;
}

/** Something that someone with these skills can make, drawn at random. They must be enough for an order of this craft. */
export function drawOrder(skills: Record<Skill, number>, craft: Craft, random: () => number): Order {
  const skill = skills[craft];
  const fine = skill >= FINE_FROM && random() < HARDER;
  const better = random() < HARDER;
  const all = ORDERED[craft].flatMap((kind) => [undefined, ...choicesFor(kind)].map((material) => ({ kind, material })))
    .filter(({ kind, material }) => {
      const { success, exceptional } = craftChances(skill, kind, material);
      return !(material && LAWLESS.includes(material)) && success >= LEAST_SUCCESS && (!fine || exceptional >= LEAST_FINE);
    });
  const fitting = all.filter(({ material }) => better === (material !== undefined));
  const from = fitting.length > 0 ? fitting : all;
  const { kind, material } = from[Math.floor(random() * from.length)]!;
  const amount = fine || material ? AMOUNTS[0]! : AMOUNTS[Math.floor(random() * AMOUNTS.length)]!;
  const asked = { kind, amount, ...(fine && { exceptional: true as const }), ...(material && { material }) };
  return { ...asked, filled: 0, pays: payFor(asked) };
}

/** Whether a thing counts for an order: 'exact' is what it asks for, and 'better' is more than that. */
export function fits({ kind, exceptional, material }: Order, item: Pick<ItemView, 'kind' | 'material' | 'maker' | 'properties' | 'durability' | 'maximum'>): 'exact' | 'better' | null {
  const isNew = item.durability === item.maximum && item.maximum === newDurability(item.kind, item.maker !== undefined, item.material);
  if (item.kind !== kind || item.properties || !isNew || (exceptional && !item.maker) || (material && item.material !== material)) return null;
  return (!exceptional && item.maker) || item.material !== material ? 'better' : 'exact';
}

/** Gold for all of it: so many times what the shopkeeper pays for ordinary ones. */
export function payFor({ kind, amount, exceptional, material }: Omit<Order, 'filled' | 'pays'>): number {
  const times = 1.5 + (exceptional ? 1.5 : 0) + (!material ? 0 : RARE.includes(material) ? 2.5 : 1);
  return Math.round(offerFor({ kind })! * amount * times);
}

/** How many times as long as an ordinary tool a sturdy one lasts. */
export const STURDY = 5;
