import type {Lot, Need, Product, State} from './model.ts';
import {daysOfCover, goalFor, held, lotsOf, packsHeld, productsOf, shortAt, targetAt, useOrder} from './stock.ts';

const byName = (a: {name: string}, b: {name: string}) => a.name.toLowerCase().localeCompare(b.name.toLowerCase());

function byCategoryThenName(a: Need, b: Need): number {
  return a.category.localeCompare(b.category) || byName(a, b);
}

export interface StockRow {
  need: Need;
  held: number;
  target: number;
  short: number;
  /** Days of cover at the need's daily use; null when it has none. */
  cover: number | null;
  earliestBestBefore: string | null;
  products: {product: Product; packs: number}[];
}

export interface StockView {
  /** The goal every target and shortfall in this view is for. Null: fixed targets only. */
  days: number | null;
  rows: StockRow[];
}

/** Every need against its target at a goal: the saved one unless `days` asks for another. */
export function stockView(state: State, days?: number | null): StockView {
  const goal = goalFor(state, days);
  const rows = [...state.needs].sort(byCategoryThenName).map(need => {
    const lots = productsOf(state, need).flatMap(p => lotsOf(state, p)).sort(useOrder);
    return {
      need,
      held: held(state, need),
      target: targetAt(need, goal),
      short: shortAt(state, need, goal),
      cover: daysOfCover(state, need),
      earliestBestBefore: lots.find(l => l.bestBefore)?.bestBefore ?? null,
      products: productsOf(state, need)
        .sort(byName)
        .map(product => ({product, packs: packsHeld(state, product)})),
    };
  });
  return {days: goal, rows};
}

export interface CoverView {
  /** Needs with a daily use, fewest days first. */
  rated: {need: Need; held: number; days: number}[];
  /** Needs with no daily use, so no days figure. */
  unrated: Need[];
}

export function coverView(state: State): CoverView {
  const rated = state.needs
    .filter(n => n.perDay)
    .map(need => ({need, held: held(state, need), days: daysOfCover(state, need)!}))
    .sort((a, b) => a.days - b.days || byName(a.need, b.need));
  const unrated = state.needs.filter(n => !n.perDay).sort(byName);
  return {rated, unrated};
}

export interface UseFirstRow {
  lot: Lot;
  product: Product;
  need: Need;
}

/** Every dated lot, earliest best-before first: the order to eat it in. */
export function useFirstView(state: State): UseFirstRow[] {
  return state.lots
    .filter(l => l.bestBefore)
    .sort(useOrder)
    .map(lot => {
      const product = state.products.find(p => p.id === lot.productId)!;
      const need = state.needs.find(n => n.id === product.needId)!;
      return {lot, product, need};
    });
}

export interface ShoppingRow {
  need: Need;
  short: number;
  /** For each product on record: how many packs alone would cover the shortfall, and their cost. */
  options: {product: Product; packs: number; cost: number | null}[];
}

export interface ShoppingView {
  days: number | null;
  rows: ShoppingRow[];
}

/**
 * What is short at a goal, priority 1 first. The shortfall is in the need's measure, so any
 * product counts toward it; the options show what each pack size would take.
 */
export function shoppingView(state: State, days?: number | null): ShoppingView {
  const goal = goalFor(state, days);
  const rows = [...state.needs]
    .sort((a, b) => a.priority - b.priority || byName(a, b))
    .map(need => ({need, short: shortAt(state, need, goal)}))
    .filter(r => r.short > 0)
    .map(({need, short}) => ({
      need,
      short,
      options: productsOf(state, need)
        .sort((a, b) => b.size - a.size || byName(a, b))
        .map(product => {
          const packs = Math.ceil(short / product.size);
          return {product, packs, cost: product.price === null ? null : Math.round(packs * product.price * 100) / 100};
        }),
    }));
  return {days: goal, rows};
}

export interface TickLine {
  lot: Lot;
  product: Product;
  /** One box per whole pack. */
  boxes: number;
  /** What is left of an opened pack, if any. */
  part: number;
}

export interface TickNeed {
  need: Need;
  held: number;
  target: number;
  lines: TickLine[];
}

export interface TickList {
  days: number | null;
  categories: {category: string; needs: TickNeed[]}[];
}

/**
 * The printable list: one box per pack on hand, grouped by category and need, each lot in the
 * order it should be used and named by the product it actually is.
 */
export function tickList(state: State): TickList {
  const goal = goalFor(state);
  const categories = [...new Set(state.needs.map(n => n.category))].sort();
  return {
    days: goal,
    categories: categories.map(category => ({
      category,
      needs: state.needs
        .filter(n => n.category === category)
        .sort(byName)
        .map(need => {
          const products = new Map(productsOf(state, need).map(p => [p.id, p]));
          const lines = state.lots
            .filter(l => products.has(l.productId))
            .sort(useOrder)
            .map(lot => {
              const boxes = Math.floor(lot.qty);
              return {lot, product: products.get(lot.productId)!, boxes, part: Math.round((lot.qty - boxes) * 1e6) / 1e6};
            });
          return {need, held: held(state, need), target: targetAt(need, goal), lines};
        }),
    })),
  };
}
