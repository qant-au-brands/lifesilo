import {bestBeforeKey, type Lot, type Need, type Product, type State, tidy} from './model.ts';

export function needById(state: State, id: number): Need | undefined {
  return state.needs.find(n => n.id === id);
}

export function productById(state: State, id: number): Product | undefined {
  return state.products.find(p => p.id === id);
}

export function productsOf(state: State, need: Need): Product[] {
  return state.products.filter(p => p.needId === need.id);
}

export function lotsOf(state: State, product: Product): Lot[] {
  return state.lots.filter(l => l.productId === product.id);
}

/** Packs of one product on hand. */
export function packsHeld(state: State, product: Product): number {
  return tidy(lotsOf(state, product).reduce((sum, lot) => sum + lot.qty, 0));
}

/** What a need holds, in its own measure: every product's packs times its size. */
export function held(state: State, need: Need): number {
  return tidy(productsOf(state, need).reduce((sum, p) => sum + packsHeld(state, p) * p.size, 0));
}

/**
 * The days of cover a view is about: the one asked for, else the household goal. A view never
 * changes the saved goal, so "what would 28 days need?" is just a view at 28.
 */
export function goalFor(state: State, days?: number | null): number | null {
  return days ?? state.household.goalDays;
}

/**
 * The target at a goal of `days`: the daily use times the days, rounded up to a whole unit of
 * the measure. A need with no daily use, or a view with no goal, falls back to its fixed target.
 */
export function targetAt(need: Need, days: number | null): number {
  if (need.perDay !== null && days !== null) {
    return Math.ceil(Math.round(need.perDay * days * 100) / 100);
  }
  return need.fixedTarget ?? 0;
}

export function shortAt(state: State, need: Need, days: number | null): number {
  return Math.max(0, tidy(targetAt(need, days) - held(state, need)));
}

/** Days the held stock lasts at the daily use, or null when the need has no daily use. */
export function daysOfCover(state: State, need: Need): number | null {
  if (!need.perDay) return null;
  return held(state, need) / need.perDay;
}

/** Earliest best-before first, undated last, then the order bought. */
export function useOrder(a: Lot, b: Lot): number {
  const ka = bestBeforeKey(a.bestBefore);
  const kb = bestBeforeKey(b.bestBefore);
  return ka < kb ? -1 : ka > kb ? 1 : a.id - b.id;
}
