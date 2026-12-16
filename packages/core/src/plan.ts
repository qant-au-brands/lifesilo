import type {Need, Product, State} from './model.ts';
import {goalFor, productsOf, shortAt} from './stock.ts';

export interface PlanChoice {
  need: Need;
  /** Short at the plan's goal, in the need's measure. */
  short: number;
  product: Product;
  packs: number;
  /** cheapest: the lowest price per unit of the measure. largest: no product has a price. */
  why: 'cheapest' | 'largest';
}

export interface PlanLine {
  need: Need;
  product: Product;
  packs: number;
  /** Null when the product has no price. */
  cost: number | null;
}

export interface PlanShop {
  /** 1 for the first shop. */
  n: number;
  lines: PlanLine[];
  /** What the priced lines cost. */
  total: number;
  /** Products in this shop with no price, left out of the total. */
  unpriced: string[];
}

export interface BuyingPlan {
  /** The goal every shortfall in the plan is for. */
  days: number | null;
  shops: number;
  budget: number | null;
  /** The product chosen for each short need, in buying order. */
  choices: PlanChoice[];
  /** Short needs with no product on record, so nothing to buy for them yet. */
  noProduct: Need[];
  plan: PlanShop[];
}

export interface PlanOptions {
  /** A what-if goal; the saved goal when left out. Never saved. */
  days?: number | null;
  /** How many shops to spread the buying over when there is no budget. */
  shops: number;
  /** The most to spend in one shop. */
  budget?: number | null;
}

const byName = (a: {name: string}, b: {name: string}) => a.name.toLowerCase().localeCompare(b.name.toLowerCase());

/**
 * The product to buy for a need: the lowest price per unit of its measure among the priced
 * products, else the largest pack. Ties go to the larger pack, then by name.
 */
export function chooseProduct(state: State, need: Need): {product: Product; why: PlanChoice['why']} | null {
  const products = productsOf(state, need);
  const priced = products.filter(p => p.price !== null);
  if (priced.length) {
    const [product] = priced.sort((a, b) => a.price! / a.size - b.price! / b.size || b.size - a.size || byName(a, b));
    return {product, why: 'cheapest'};
  }
  const [product] = products.sort((a, b) => b.size - a.size || byName(a, b));
  return product ? {product, why: 'largest'} : null;
}

/**
 * Spreads what is short over future shops, priority 1 first, then by category and need name.
 * Each short need is bought as whole packs of one product (see chooseProduct).
 *
 * With a budget, each shop is filled until the next pack would take it over; a pack dearer than
 * the whole budget still gets a shop to itself, and packs with no price cost nothing in the sum.
 * The plan then takes as many shops as it needs, which may be more than asked. Without a budget,
 * the packs are split evenly over the shops asked for.
 */
export function buyingPlan(state: State, options: PlanOptions): BuyingPlan {
  const {shops} = options;
  if (!Number.isInteger(shops) || shops < 1) throw new RangeError('shops must be a whole number, at least 1');
  const budget = options.budget ?? null;
  if (budget !== null && !(budget > 0)) throw new RangeError('a budget must be more than zero');
  const days = goalFor(state, options.days);

  const choices: PlanChoice[] = [];
  const noProduct: Need[] = [];
  const needs = [...state.needs].sort((a, b) => a.priority - b.priority || a.category.localeCompare(b.category) || byName(a, b));
  for (const need of needs) {
    const short = shortAt(state, need, days);
    if (short <= 0) continue;
    const choice = chooseProduct(state, need);
    if (!choice) noProduct.push(need);
    else choices.push({need, short, ...choice, packs: Math.ceil(short / choice.product.size)});
  }

  const units = choices.flatMap(c => Array.from({length: c.packs}, () => c));
  const baskets: PlanChoice[][] = [];
  if (budget !== null) {
    const cap = Math.round(budget * 100);
    let current: PlanChoice[] = [];
    let spent = 0;
    for (const unit of units) {
      const cost = Math.round((unit.product.price ?? 0) * 100);
      if (current.length && spent + cost > cap) {
        baskets.push(current);
        current = [];
        spent = 0;
      }
      current.push(unit);
      spent += cost;
    }
    if (current.length) baskets.push(current);
  } else if (units.length) {
    const per = Math.ceil(units.length / shops);
    for (let i = 0; i < units.length; i += per) baskets.push(units.slice(i, i + per));
  }

  const plan = baskets.map((basket, i) => {
    const lines: PlanLine[] = [];
    for (const unit of basket) {
      const last = lines.at(-1);
      if (last && last.product.id === unit.product.id) last.packs++;
      else lines.push({need: unit.need, product: unit.product, packs: 1, cost: null});
    }
    for (const line of lines) line.cost = line.product.price === null ? null : Math.round(line.packs * line.product.price * 100) / 100;
    const total = Math.round(lines.reduce((sum, l) => sum + (l.cost ?? 0) * 100, 0)) / 100;
    const unpriced = lines.filter(l => l.cost === null).map(l => l.product.name);
    return {n: i + 1, lines, total, unpriced};
  });

  return {days, shops, budget, choices, noProduct, plan};
}
