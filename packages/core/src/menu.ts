import {MEALS, type Meal, type MenuSlot, type Need, type Recipe, type State, suits, tidy} from './model.ts';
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


const slotOrder = (a: MenuSlot, b: MenuSlot) => a.day - b.day || mealOrder(a.meal, b.meal);
const slotKey = (day: number, meal: Meal) => `${day} ${meal}`;

/** The emergency recipe made from this one's leftovers, if there is one. */
export function leftoversOf(state: State, recipeId: number): Recipe | undefined {
  return state.recipes.find(r => r.after === recipeId && r.emergency);
}

/**
 * The first meal after this one, going round the cycle, that the recipe suits; null when the only
 * such meal is this one.
 */
export function nextMeal(days: number, day: number, meal: Meal, recipe: Recipe): {day: number; meal: Meal} | null {
  const total = days * MEALS.length;
  const start = (day - 1) * MEALS.length + MEALS.indexOf(meal);
  for (let step = 1; step < total; step++) {
    const at = (start + step) % total;
    const next = MEALS[at % MEALS.length];
    if (suits(recipe, next)) return {day: Math.floor(at / MEALS.length) + 1, meal: next};
  }
  return null;
}

/**
 * Puts every leftovers recipe in the next meal it suits after the recipe it is made from,
 * replacing whatever was there, and takes it out of every other meal: leftovers only exist after
 * the meal that makes them. Slots come back in day and meal order.
 */
export function placeLeftovers(state: State, days: number, slots: MenuSlot[]): MenuSlot[] {
  const leftovers = new Set(state.recipes.filter(r => r.after !== null).map(r => r.id));
  const at = new Map<string, MenuSlot>();
  for (const s of slots) if (!leftovers.has(s.recipeId)) at.set(slotKey(s.day, s.meal), s);
  for (const s of [...at.values()].sort(slotOrder)) {
    if (at.get(slotKey(s.day, s.meal))?.recipeId !== s.recipeId) continue; // leftovers took this meal
    const rest = leftoversOf(state, s.recipeId);
    const next = rest && nextMeal(days, s.day, s.meal, rest);
    if (rest && next) at.set(slotKey(next.day, next.meal), {...next, recipeId: rest.id});
  }
  return [...at.values()].sort(slotOrder);
}

/** Whether a build keeps to the stock held now, or ignores it for the widest variety. */
export type BuildMode = 'stock' | 'variety';

/**
 * Builds a whole cycle of the given length from the emergency recipes, day 1 first and each day's
 * meals in order. Every slot takes the recipe that suits the meal and is not already on that day,
 * choosing the one used least so far in the cycle, then the one sharing the fewest needs with the
 * meals already placed that day and the day before (so two pasta dinners do not sit side by side),
 * then the one furthest from its nearest use (counted round the cycle, since it repeats), then by
 * name. A meal no recipe suits stays empty.
 *
 * A leftovers recipe is never chosen on its own. It goes in the next meal it suits after the
 * recipe it is made from, and that recipe is only chosen where that meal is still free.
 *
 * In stock mode a recipe is only chosen when what is still held covers all its ingredients (and
 * its leftovers recipe's), and each choice takes its ingredients from what is left; once nothing
 * fits, the slot stays empty. In variety mode the stock is not looked at, so the shopping list
 * shows what the cycle needs.
 */
export function buildMenu(state: State, days: number, mode: BuildMode): MenuSlot[] {
  const recipes = state.recipes.filter(r => r.emergency && r.after === null);
  const left = new Map<number, number>();
  if (mode === 'stock') for (const need of state.needs) left.set(need.id, held(state, need));
  const placed = new Map<number, number[]>();
  const chosen = new Map<string, MenuSlot>();
  const onDay = new Map<number, Set<number>>();
  const dayNeeds = new Map<number, Set<number>>();
  const setOf = (map: Map<number, Set<number>>, day: number) => map.get(day) ?? map.set(day, new Set()).get(day)!;

  const gap = (recipeId: number, day: number) => {
    let nearest = Infinity;
    for (const d of placed.get(recipeId) ?? []) {
      const apart = Math.abs(day - d);
      nearest = Math.min(nearest, apart, days - apart);
    }
    return nearest;
  };
  const shared = (recipe: Recipe, day: number) => {
    const near = [dayNeeds.get(day), dayNeeds.get(day === 1 ? days : day - 1)];
    return recipe.ingredients.filter(i => near.some(set => set?.has(i.needId))).length;
  };
  const covered = (meals: Recipe[]) => {
    const want = new Map<number, number>();
    for (const r of meals) for (const i of r.ingredients) want.set(i.needId, (want.get(i.needId) ?? 0) + i.amount);
    return [...want].every(([id, amount]) => tidy(left.get(id)! - amount) >= 0);
  };
  const place = (day: number, meal: Meal, recipe: Recipe) => {
    chosen.set(slotKey(day, meal), {day, meal, recipeId: recipe.id});
    setOf(onDay, day).add(recipe.id);
    placed.set(recipe.id, [...(placed.get(recipe.id) ?? []), day]);
    for (const i of recipe.ingredients) setOf(dayNeeds, day).add(i.needId);
    if (mode === 'stock') for (const i of recipe.ingredients) left.set(i.needId, tidy(left.get(i.needId)! - i.amount));
  };
  // Where a recipe's leftovers would go: undefined when it makes none, null when that meal is taken.
  const leftoverMeal = (recipe: Recipe, day: number, meal: Meal) => {
    const rest = leftoversOf(state, recipe.id);
    if (!rest) return undefined;
    const next = nextMeal(days, day, meal, rest);
    return next && !chosen.has(slotKey(next.day, next.meal)) && !onDay.get(next.day)?.has(rest.id) ? {...next, rest} : null;
  };

  for (let day = 1; day <= days; day++) {
    for (const meal of MEALS) {
      if (chosen.has(slotKey(day, meal))) continue;
      const choices = recipes
        .filter(r => suits(r, meal) && !onDay.get(day)?.has(r.id))
        .map(r => ({r, then: leftoverMeal(r, day, meal)}))
        .filter(c => c.then !== null && (mode === 'variety' || covered(c.then ? [c.r, c.then.rest] : [c.r])))
        .map(c => ({...c, used: placed.get(c.r.id)?.length ?? 0, shared: shared(c.r, day), gap: gap(c.r.id, day)}))
        .sort((a, b) => a.used - b.used || a.shared - b.shared || b.gap - a.gap || a.r.name.localeCompare(b.r.name));
      const pick = choices[0];
      if (!pick) continue;
      place(day, meal, pick.r);
      if (pick.then) place(pick.then.day, pick.then.meal, pick.then.rest);
    }
  }
  return [...chosen.values()].sort(slotOrder);
}
