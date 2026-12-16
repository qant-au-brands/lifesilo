import {MEALS, type Meal, type Need, type Recipe, type State, tidy} from './model.ts';
import {held, needById} from './stock.ts';

export function recipeById(state: State, id: number): Recipe | undefined {
  return state.recipes.find(r => r.id === id);
}

/** How much of each need one pass through the menu's cycle uses, by need id. */
export function menuUse(state: State): Map<number, number> {
  const use = new Map<number, number>();
  for (const slot of state.menu.slots) {
    const recipe = recipeById(state, slot.recipeId);
    for (const i of recipe?.ingredients ?? []) use.set(i.needId, (use.get(i.needId) ?? 0) + i.amount);
  }
  for (const [id, amount] of use) use.set(id, tidy(amount));
  return use;
}

/** True when the menu sets this need's daily use. */
export function fromMenu(state: State, need: Need): boolean {
  return menuUse(state).has(need.id);
}

/**
 * Sets the daily use of every need the menu uses: its use over the cycle divided by the cycle's
 * days. Needs the menu does not use keep the daily use they were given.
 */
export function syncMenuRates(state: State): void {
  for (const [needId, amount] of menuUse(state)) {
    const need = needById(state, needId);
    if (need) need.perDay = tidy(amount / state.menu.days);
  }
}

const mealOrder = (a: Meal, b: Meal) => MEALS.indexOf(a) - MEALS.indexOf(b);

export interface MenuDay {
  day: number;
  meals: {meal: Meal; recipe: Recipe}[];
}

export interface MenuNeedRow {
  need: Need;
  /** Used by one pass through the cycle, in the need's measure. */
  perCycle: number;
  held: number;
  /** Whole and part cycles the held stock covers. */
  cycles: number;
  /**
   * The first meal the stock cannot cover, walking the menu from day 1 with what is held now and
   * repeating the cycle; null when it lasts the whole horizon.
   */
  runsOut: {day: number; meal: Meal; recipe: Recipe} | null;
}

export interface MenuView {
  days: number;
  grid: MenuDay[];
  needs: MenuNeedRow[];
  /** Days the walk looks ahead before it stops: a year. */
  horizon: number;
}

export const MENU_HORIZON = 366;

/**
 * The menu as a grid of days, and every need it uses checked against the stock: how many cycles
 * the stock covers and the first meal that would go short. Needs are listed soonest to run out
 * first, then by name.
 */
export function menuView(state: State): MenuView {
  const days = state.menu.days;
  const grid: MenuDay[] = [];
  for (let day = 1; day <= days; day++) {
    const meals = state.menu.slots
      .filter(s => s.day === day)
      .sort((a, b) => mealOrder(a.meal, b.meal))
      .map(s => ({meal: s.meal, recipe: recipeById(state, s.recipeId)!}));
    grid.push({day, meals});
  }

  const use = menuUse(state);
  const left = new Map<number, number>();
  const runsOut = new Map<number, MenuNeedRow['runsOut']>();
  for (const id of use.keys()) left.set(id, held(state, needById(state, id)!));
  for (let day = 1; day <= MENU_HORIZON && runsOut.size < use.size; day++) {
    for (const {meal, recipe} of grid[(day - 1) % days].meals) {
      for (const i of recipe.ingredients) {
        if (runsOut.has(i.needId)) continue;
        const remaining = tidy(left.get(i.needId)! - i.amount);
        if (remaining < 0) runsOut.set(i.needId, {day, meal, recipe});
        else left.set(i.needId, remaining);
      }
    }
  }

  const needs = [...use]
    .map(([id, perCycle]) => {
      const need = needById(state, id)!;
      const have = held(state, need);
      return {need, perCycle, held: have, cycles: have / perCycle, runsOut: runsOut.get(id) ?? null};
    })
    .sort((a, b) => {
      const da = a.runsOut ? a.runsOut.day * 10 + MEALS.indexOf(a.runsOut.meal) : Infinity;
      const db = b.runsOut ? b.runsOut.day * 10 + MEALS.indexOf(b.runsOut.meal) : Infinity;
      return da - db || a.need.name.toLowerCase().localeCompare(b.need.name.toLowerCase());
    });
  return {days, grid, needs, horizon: MENU_HORIZON};
}
