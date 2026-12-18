import {fromMenu, placeLeftovers, recipeById, syncMenuRates} from './menu.ts';
import {
  type Ingredient,
  isBestBefore,
  isDay,
  type Lot,
  type LogKind,
  MEALS,
  type Meal,
  type MenuSlot,
  type Need,
  type Pet,
  type Priority,
  type Product,
  type Recipe,
  type State,
  tidy,
} from './model.ts';
import {held, lotsOf, needById, productById, productsOf, useOrder} from './stock.ts';

/** Every change to the record is one of these. The server applies them; the tests drive them. */
export type Action =
  | {type: 'setHousehold'; name?: string; people?: number; pets?: Pet[]; goalDays?: number | null}
  | {type: 'addNeed'; need: NeedFields}
  | {type: 'updateNeed'; id: number; need: Partial<NeedFields>}
  | {type: 'removeNeed'; id: number}
  | {type: 'addProduct'; product: ProductFields}
  | {type: 'updateProduct'; id: number; product: Partial<Omit<ProductFields, 'needId'>>}
  | {type: 'removeProduct'; id: number}
  | {type: 'buy'; productId: number; qty: number; bestBefore?: string | null; price?: number | null}
  | {type: 'use'; productId: number; qty: number; note?: string}
  | {type: 'useNeed'; needId: number; amount: number; note?: string}
  | {type: 'correct'; lotId: number; qty: number; note: string}
  | {type: 'discard'; lotId: number; qty: number; note?: string}
  | {type: 'applyTicks'; ticks: Record<string, number>}
  | {type: 'addRecipe'; recipe: RecipeFields}
  | {type: 'updateRecipe'; id: number; recipe: Partial<RecipeFields>}
  | {type: 'removeRecipe'; id: number}
  | {type: 'setMenu'; days: number; slots: {day: number; meal: Meal; recipeId: number}[]}
  | {type: 'eatMeal'; recipeId: number; note?: string};

export interface RecipeFields {
  name: string;
  ingredients: Ingredient[];
  /** Off unless given: only an emergency meal can go on the menu. */
  emergency?: boolean;
  /** The meals it suits; empty or left out means breakfast, lunch or dinner. */
  meals?: Meal[];
  /** The recipe this one is made from the leftovers of; null or left out for none. */
  after?: number | null;
}

export interface NeedFields {
  name: string;
  category: string;
  measure: string;
  perDay?: number | null;
  fixedTarget?: number | null;
  priority?: Priority;
  location?: string | null;
}

export interface ProductFields {
  needId: number;
  name: string;
  size: number;
  price?: number | null;
}

/** A change that cannot be made. The record is left exactly as it was. */
export class ActionError extends Error {
  override name = 'ActionError';
}

function fail(message: string): never {
  throw new ActionError(message);
}

/**
 * Applies one action to a copy of the state and returns the copy. The state passed in is never
 * changed, so a failed action leaves nothing half done.
 */
export function applyAction(state: State, action: Action, today: string): State {
  if (!isDay(today)) fail(`today must be YYYY-MM-DD, not ${today}`);
  const next = structuredClone(state);
  switch (action.type) {
    case 'setHousehold':
      setHousehold(next, action);
      break;
    case 'addNeed':
      addNeed(next, action.need);
      break;
    case 'updateNeed':
      updateNeed(next, action.id, action.need);
      break;
    case 'removeNeed':
      removeNeed(next, action.id);
      break;
    case 'addProduct':
      addProduct(next, action.product);
      break;
    case 'updateProduct':
      updateProduct(next, action.id, action.product);
      break;
    case 'removeProduct':
      removeProduct(next, action.id);
      break;
    case 'buy':
      buy(next, action, today);
      break;
    case 'use':
      useProduct(next, action.productId, action.qty, today, action.note ?? '');
      break;
    case 'useNeed':
      useNeed(next, action.needId, action.amount, today, action.note ?? '');
      break;
    case 'correct':
      correct(next, action.lotId, action.qty, action.note, today);
      break;
    case 'discard':
      discard(next, action.lotId, action.qty, action.note ?? '', today);
      break;
    case 'applyTicks':
      applyTicks(next, action.ticks, today);
      break;
    case 'addRecipe':
      addRecipe(next, action.recipe);
      break;
    case 'updateRecipe':
      updateRecipe(next, action.id, action.recipe);
      break;
    case 'removeRecipe':
      removeRecipe(next, action.id);
      break;
    case 'setMenu':
      setMenu(next, action.days, action.slots);
      break;
    case 'eatMeal':
      eatMeal(next, action.recipeId, today, action.note);
      break;
    default:
      fail(`unknown action ${(action as {type: unknown}).type}`);
  }
  return next;
}

// ---- checks -----------------------------------------------------------------

function positive(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) fail(`${what} must be more than zero`);
  return value;
}

function nonNegativeOrNull(value: unknown, what: string): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) fail(`${what} must be zero or more`);
  return value;
}

function text(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(`${what} is required`);
  return value.trim();
}

function priority(value: unknown): Priority {
  if (value === undefined) return 2;
  if (value !== 1 && value !== 2 && value !== 3) fail('priority must be 1, 2 or 3');
  return value;
}

function bestBefore(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !isBestBefore(value)) fail(`best-before must be YYYY-MM or YYYY-MM-DD, not ${String(value)}`);
  return value;
}

function needOf(state: State, id: number): Need {
  return needById(state, id) ?? fail(`no need with id ${id}`);
}

function productOf(state: State, id: number): Product {
  return productById(state, id) ?? fail(`no product with id ${id}`);
}

function lotOf(state: State, id: number): Lot {
  return state.lots.find(l => l.id === id) ?? fail(`no lot with id ${id}`);
}

function uniqueName(list: {id: number; name: string}[], name: string, kind: string, except?: number): void {
  const key = name.toLowerCase();
  if (list.some(x => x.id !== except && x.name.toLowerCase() === key)) fail(`there is already a ${kind} called ${name}`);
}

function takeId(state: State): number {
  return state.nextId++;
}

function log(state: State, kind: LogKind, product: Product, qty: number, lotId: number | null, today: string, note: string): void {
  state.log.push({date: today, kind, productId: product.id, product: product.name, lotId, qty: tidy(qty), note});
}

function dropEmptyLots(state: State): void {
  state.lots = state.lots.filter(l => l.qty > 0);
}

// ---- household, needs and products ------------------------------------------

function setHousehold(state: State, a: Extract<Action, {type: 'setHousehold'}>): void {
  const h = state.household;
  if (a.name !== undefined) h.name = text(a.name, 'household name');
  if (a.people !== undefined) {
    if (!Number.isInteger(a.people) || a.people < 0) fail('people must be a whole number, zero or more');
    h.people = a.people;
  }
  if (a.pets !== undefined) {
    h.pets = a.pets.map(p => {
      if (!Number.isInteger(p.count) || p.count < 1) fail('each pet line needs a count of at least 1');
      return {kind: text(p.kind, 'pet kind'), count: p.count};
    });
  }
  if (a.goalDays !== undefined) {
    if (a.goalDays !== null && (!Number.isInteger(a.goalDays) || a.goalDays < 1)) fail('goal must be a whole number of days, at least 1');
    h.goalDays = a.goalDays;
  }
}

function addNeed(state: State, f: NeedFields): void {
  const name = text(f.name, 'need name');
  uniqueName(state.needs, name, 'need');
  const perDay = f.perDay === null || f.perDay === undefined ? null : positive(f.perDay, 'daily use');
  state.needs.push({
    id: takeId(state),
    name,
    category: text(f.category, 'category').toLowerCase(),
    measure: text(f.measure, 'measure'),
    perDay,
    fixedTarget: nonNegativeOrNull(f.fixedTarget, 'fixed target'),
    priority: priority(f.priority),
    location: f.location?.trim() || null,
  });
}

function updateNeed(state: State, id: number, f: Partial<NeedFields>): void {
  const need = needOf(state, id);
  if (f.name !== undefined) {
    const name = text(f.name, 'need name');
    uniqueName(state.needs, name, 'need', id);
    need.name = name;
  }
  if (f.category !== undefined) need.category = text(f.category, 'category').toLowerCase();
  if (f.measure !== undefined) need.measure = text(f.measure, 'measure');
  if (f.perDay !== undefined) {
    if (fromMenu(state, need)) fail(`${need.name}: its daily use comes from the menu`);
    need.perDay = f.perDay === null ? null : positive(f.perDay, 'daily use');
  }
  if (f.fixedTarget !== undefined) need.fixedTarget = nonNegativeOrNull(f.fixedTarget, 'fixed target');
  if (f.priority !== undefined) need.priority = priority(f.priority);
  if (f.location !== undefined) need.location = f.location?.trim() || null;
}

function removeNeed(state: State, id: number): void {
  const need = needOf(state, id);
  const products = productsOf(state, need);
  if (products.length) fail(`${need.name} still has products: ${products.map(p => p.name).join(', ')}`);
  const recipes = state.recipes.filter(r => r.ingredients.some(i => i.needId === id));
  if (recipes.length) fail(`${need.name} is in recipes: ${recipes.map(r => r.name).join(', ')}`);
  state.needs = state.needs.filter(n => n.id !== id);
}

function addProduct(state: State, f: ProductFields): void {
  needOf(state, f.needId);
  const name = text(f.name, 'product name');
  uniqueName(state.products, name, 'product');
  state.products.push({
    id: takeId(state),
    needId: f.needId,
    name,
    size: positive(f.size, 'size'),
    price: nonNegativeOrNull(f.price, 'price'),
  });
}

function updateProduct(state: State, id: number, f: Partial<Omit<ProductFields, 'needId'>>): void {
  const product = productOf(state, id);
  if (f.name !== undefined) {
    const name = text(f.name, 'product name');
    uniqueName(state.products, name, 'product', id);
    product.name = name;
  }
  if (f.size !== undefined) product.size = positive(f.size, 'size');
  if (f.price !== undefined) product.price = nonNegativeOrNull(f.price, 'price');
}

function removeProduct(state: State, id: number): void {
  const product = productOf(state, id);
  if (lotsOf(state, product).length) fail(`${product.name} is still held; use, discard or correct it to zero first`);
  state.products = state.products.filter(p => p.id !== id);
}

// ---- stock movements --------------------------------------------------------

function buy(state: State, a: Extract<Action, {type: 'buy'}>, today: string): void {
  const product = productOf(state, a.productId);
  const qty = positive(a.qty, 'quantity');
  const date = bestBefore(a.bestBefore);
  if (a.price !== undefined) product.price = nonNegativeOrNull(a.price, 'price');
  const lot: Lot = {id: takeId(state), productId: product.id, qty, bestBefore: date, bought: today};
  state.lots.push(lot);
  log(state, 'buy', product, qty, lot.id, today, date ? `best before ${date}` : '');
}

/** Packs of one product, taken from its lots earliest best-before first. */
function useProduct(state: State, productId: number, qty: number, today: string, note: string): void {
  const product = productOf(state, productId);
  positive(qty, 'quantity');
  const lots = lotsOf(state, product).sort(useOrder);
  const onHand = tidy(lots.reduce((s, l) => s + l.qty, 0));
  if (qty > onHand) fail(`only ${onHand} of ${product.name} on hand`);
  let left = qty;
  for (const lot of lots) {
    if (left <= 0) break;
    const taken = Math.min(lot.qty, left);
    lot.qty = tidy(lot.qty - taken);
    left = tidy(left - taken);
    log(state, 'use', product, taken, lot.id, today, note);
  }
  dropEmptyLots(state);
}

/**
 * An amount of a need in its own measure ("13 L of water"), taken across every product that
 * counts toward it, earliest best-before first. Packs are opened as needed, so a lot can be left
 * holding part of a pack.
 */
function useNeed(state: State, needId: number, amount: number, today: string, note: string): void {
  const need = needOf(state, needId);
  positive(amount, 'amount');
  const sizes = new Map(productsOf(state, need).map(p => [p.id, p]));
  const lots = state.lots.filter(l => sizes.has(l.productId)).sort(useOrder);
  const onHand = tidy(lots.reduce((s, l) => s + l.qty * sizes.get(l.productId)!.size, 0));
  if (amount > onHand) fail(`only ${onHand} ${need.measure} of ${need.name} on hand`);
  let left = amount;
  for (const lot of lots) {
    if (left <= 0) break;
    const product = sizes.get(lot.productId)!;
    const taken = Math.min(lot.qty * product.size, left);
    const packs = tidy(taken / product.size);
    lot.qty = tidy(lot.qty - packs);
    left = tidy(left - taken);
    log(state, 'use', product, packs, lot.id, today, note);
  }
  dropEmptyLots(state);
}

/** Sets a lot to what is really there. Logged as a correction, never as use. */
function correct(state: State, lotId: number, qty: number, note: string, today: string): void {
  const lot = lotOf(state, lotId);
  if (typeof qty !== 'number' || !Number.isFinite(qty) || qty < 0) fail('a corrected quantity must be zero or more');
  const reason = text(note, 'a correction note');
  const delta = tidy(qty - lot.qty);
  if (delta === 0) fail('that is already the quantity on record');
  lot.qty = tidy(qty);
  log(state, 'correction', productOf(state, lot.productId), delta, lot.id, today, reason);
  dropEmptyLots(state);
}

/** Packs thrown out, given away or fed to the animals: they leave the stock but were not eaten. */
function discard(state: State, lotId: number, qty: number, note: string, today: string): void {
  const lot = lotOf(state, lotId);
  positive(qty, 'quantity');
  if (qty > lot.qty) fail(`lot ${lotId} only holds ${lot.qty}`);
  lot.qty = tidy(lot.qty - qty);
  log(state, 'discard', productOf(state, lot.productId), qty, lot.id, today, note);
  dropEmptyLots(state);
}

/**
 * Boxes ticked on the printed list: lot id to the number of boxes ticked for it. Every tick is
 * checked before any is applied, so one bad tick changes nothing.
 */
function applyTicks(state: State, ticks: Record<string, number>, today: string): void {
  const entries = Object.entries(ticks).filter(([, count]) => count !== 0);
  if (!entries.length) fail('no boxes ticked');
  const problems: string[] = [];
  for (const [key, count] of entries) {
    const lot = state.lots.find(l => String(l.id) === key);
    if (!Number.isInteger(count) || count < 0) problems.push(`lot ${key}: ${count} is not a count of boxes`);
    else if (!lot) problems.push(`lot ${key} is not in the record`);
    else if (lot.qty < count) problems.push(`lot ${key}: ${count} ticked but only ${lot.qty} held`);
  }
  if (problems.length) fail(`nothing changed: ${problems.join('; ')}`);
  for (const [key, count] of entries.sort(([a], [b]) => Number(a) - Number(b))) {
    const lot = state.lots.find(l => String(l.id) === key)!;
    lot.qty = tidy(lot.qty - count);
    log(state, 'use', productOf(state, lot.productId), count, lot.id, today, 'ticked');
  }
  dropEmptyLots(state);
}

// ---- recipes and the menu ---------------------------------------------------

function recipeOf(state: State, id: number): Recipe {
  return recipeById(state, id) ?? fail(`no recipe with id ${id}`);
}

function ingredients(state: State, list: unknown): Ingredient[] {
  if (!Array.isArray(list) || !list.length) fail('a recipe needs at least one ingredient');
  const seen = new Set<number>();
  return list.map((i: Partial<Ingredient>) => {
    const need = needOf(state, i?.needId as number);
    if (seen.has(need.id)) fail(`${need.name} is in the recipe twice`);
    seen.add(need.id);
    return {needId: need.id, amount: positive(i.amount, `the amount of ${need.name}`)};
  });
}

function addRecipe(state: State, f: RecipeFields): void {
  const name = text(f.name, 'recipe name');
  uniqueName(state.recipes, name, 'recipe');
  state.recipes.push({
    id: takeId(state),
    name,
    emergency: flag(f.emergency ?? false, 'emergency'),
    meals: mealList(f.meals ?? []),
    after: null,
    ingredients: ingredients(state, f.ingredients),
  });
  const recipe = state.recipes[state.recipes.length - 1];
  recipe.after = leftoversFrom(state, recipe, f.after ?? null);
  keepMenuInLine(state);
}

/**
 * Checks the recipe a leftovers recipe is made from: another recipe, not itself made from
 * leftovers, with no other leftovers recipe. A recipe that others are made from cannot be one.
 */
function leftoversFrom(state: State, recipe: Recipe, after: unknown): number | null {
  if (after === null) return null;
  if (typeof after !== 'number') fail('after must be a recipe id or nothing');
  const from = recipeOf(state, after);
  if (from.id === recipe.id) fail(`${recipe.name} cannot be made from its own leftovers`);
  if (from.after !== null) fail(`${from.name} is itself made from leftovers`);
  const other = state.recipes.find(r => r.after === from.id && r.id !== recipe.id);
  if (other) fail(`${other.name} is already made from what is left of ${from.name}`);
  const mine = state.recipes.find(r => r.after === recipe.id);
  if (mine) fail(`${mine.name} is made from what is left of ${recipe.name}`);
  return from.id;
}

/** Puts every leftovers recipe straight after the recipe it is made from, then resets daily use. */
function keepMenuInLine(state: State): void {
  state.menu.slots = placeLeftovers(state, state.menu.days, state.menu.slots);
  syncMenuRates(state);
}

function flag(value: unknown, what: string): boolean {
  if (typeof value !== 'boolean') fail(`${what} must be true or false`);
  return value;
}

function mealList(list: unknown): Meal[] {
  if (!Array.isArray(list)) fail(`meals must be a list of ${MEALS.join(', ')}`);
  for (const m of list) if (!MEALS.includes(m)) fail(`meal must be one of ${MEALS.join(', ')}`);
  return MEALS.filter(m => list.includes(m));
}

function updateRecipe(state: State, id: number, f: Partial<RecipeFields>): void {
  const recipe = recipeOf(state, id);
  if (f.name !== undefined) {
    const name = text(f.name, 'recipe name');
    uniqueName(state.recipes, name, 'recipe', id);
    recipe.name = name;
  }
  if (f.ingredients !== undefined) recipe.ingredients = ingredients(state, f.ingredients);
  if (f.meals !== undefined) recipe.meals = mealList(f.meals);
  if (f.emergency !== undefined) {
    recipe.emergency = flag(f.emergency, 'emergency');
    if (!recipe.emergency && state.menu.slots.some(s => s.recipeId === id)) fail(`${recipe.name} is on the menu; take it off first`);
  }
  if (f.after !== undefined) recipe.after = leftoversFrom(state, recipe, f.after);
  keepMenuInLine(state);
}

function removeRecipe(state: State, id: number): void {
  const recipe = recipeOf(state, id);
  if (state.menu.slots.some(s => s.recipeId === id)) fail(`${recipe.name} is on the menu; take it off first`);
  const rest = state.recipes.find(r => r.after === id);
  if (rest) fail(`${rest.name} is made from what is left of ${recipe.name}; change that first`);
  state.recipes = state.recipes.filter(r => r.id !== id);
}

/** Replaces the menu: the cycle's length and every meal in it. Daily use follows from it. */
function setMenu(state: State, days: number, slots: MenuSlot[]): void {
  if (!Number.isInteger(days) || days < 1 || days > 366) fail('the menu must be 1 to 366 days long');
  if (!Array.isArray(slots)) fail('the menu needs a list of meals');
  const taken = new Set<string>();
  state.menu = {
    days,
    slots: slots.map(s => {
      if (!Number.isInteger(s?.day) || s.day < 1 || s.day > days) fail(`day ${String(s?.day)} is not in a ${days}-day menu`);
      if (!MEALS.includes(s.meal)) fail(`meal must be one of ${MEALS.join(', ')}`);
      const key = `${s.day} ${s.meal}`;
      if (taken.has(key)) fail(`day ${s.day} already has a ${s.meal}`);
      taken.add(key);
      const recipe = recipeOf(state, s.recipeId);
      if (!recipe.emergency) fail(`${recipe.name} is not an emergency meal`);
      return {day: s.day, meal: s.meal, recipeId: recipe.id};
    }),
  };
  keepMenuInLine(state);
}

/**
 * Cooks a recipe: each ingredient is taken from the stock earliest best-before first, logged as
 * use with the recipe's name. Every ingredient is checked first, so a short one changes nothing.
 */
function eatMeal(state: State, recipeId: number, today: string, note?: string): void {
  const recipe = recipeOf(state, recipeId);
  const short = recipe.ingredients
    .map(i => ({need: needOf(state, i.needId), amount: i.amount}))
    .filter(({need, amount}) => held(state, need) < amount)
    .map(({need, amount}) => `${need.name} needs ${tidy(amount)} ${need.measure}, ${held(state, need)} held`);
  if (short.length) fail(`nothing changed: ${short.join('; ')}`);
  const why = note?.trim() ? `${recipe.name}: ${note.trim()}` : recipe.name;
  for (const i of recipe.ingredients) useNeed(state, i.needId, i.amount, today, why);
}
