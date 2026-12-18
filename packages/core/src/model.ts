/**
 * The household record: one JSON document holding everything LifeSilo knows.
 *
 * A need is what the household has to hold, counted in one measure (litres of water, grams of
 * rice, tins of vegetables). A product is something you can buy that counts toward a need, with
 * its size in the need's measure: a 1.5 L bottle is worth 1.5 of Water. A lot is one purchase of
 * a product, counted in packs, with an optional best-before date. Needs never hold stock
 * themselves; what a need holds is the sum of its products' lots.
 *
 * A recipe is a meal made from needs, each in the need's own measure (half a tin is 0.5). The menu
 * places emergency recipes in a cycle of days that repeats, a leftovers recipe straight after the
 * one it is made from. A need the menu uses takes its daily use from the menu, so the two cannot
 * disagree.
 */

export const STATE_VERSION = 4;

export type Priority = 1 | 2 | 3;

export interface Pet {
  kind: string;
  count: number;
}

export interface Household {
  name: string;
  people: number;
  pets: Pet[];
  /** Days of cover to hold. Every need with a daily use is targeted at this many days. */
  goalDays: number | null;
}

export interface Need {
  id: number;
  name: string;
  /** Free text; the sample uses food, water, pets and household. */
  category: string;
  /** The measure the need is counted in: L, g, tin, roll. */
  measure: string;
  /** How much of the measure the whole household uses a day when living on the stock. */
  perDay: number | null;
  /** The target for a need with no daily use, or when no goal is set. */
  fixedTarget: number | null;
  /** 1 is bought first, 3 last. */
  priority: Priority;
  location: string | null;
}

export interface Product {
  id: number;
  needId: number;
  /** What is on the shelf, with its size: "Spring water 1.5 L bottle". */
  name: string;
  /** How much of the need's measure one pack holds. */
  size: number;
  /** Price of one pack. */
  price: number | null;
}

export interface Lot {
  id: number;
  productId: number;
  /** Packs held; may be fractional once a pack has been opened. */
  qty: number;
  /** YYYY-MM or YYYY-MM-DD. A month-only date is good to the end of that month. */
  bestBefore: string | null;
  /** The date the lot was bought, YYYY-MM-DD. */
  bought: string;
}

/**
 * buy: packs bought. use: packs eaten or drunk. correction: a fix to the record, signed, never
 * counted as use. discard: packs thrown out or given away.
 */
export type LogKind = 'buy' | 'use' | 'correction' | 'discard';

export interface LogEntry {
  date: string;
  kind: LogKind;
  productId: number;
  /** The product's name when the entry was written, so the log still reads after a removal. */
  product: string;
  lotId: number | null;
  /** Packs. Signed for a correction, positive otherwise. */
  qty: number;
  note: string;
}

export interface Ingredient {
  needId: number;
  /** How much of the need's measure the recipe takes. */
  amount: number;
}

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'] as const;
export type Meal = (typeof MEALS)[number];

export interface Recipe {
  id: number;
  name: string;
  /**
   * An emergency meal can go on the menu, which is the cycle eaten from the store. Other recipes
   * are ordinary meals, kept for reference and never placed in the cycle.
   */
  emergency: boolean;
  /** The meals the recipe suits. Empty means breakfast, lunch or dinner, never snacks. */
  meals: Meal[];
  /**
   * The recipe this one is made from the leftovers of, or null. On the menu it always takes the
   * next meal it suits after that recipe, so nothing is left to go stale.
   */
  after: number | null;
  ingredients: Ingredient[];
}

/** True when the recipe can fill this meal. */
export function suits(recipe: Recipe, meal: Meal): boolean {
  return recipe.meals.length ? recipe.meals.includes(meal) : meal !== 'snacks';
}

export interface MenuSlot {
  /** 1 to the menu's days. */
  day: number;
  meal: Meal;
  recipeId: number;
}

export interface Menu {
  /** Length of the cycle in days; the cycle repeats. */
  days: number;
  slots: MenuSlot[];
}

export interface State {
  version: typeof STATE_VERSION;
  household: Household;
  needs: Need[];
  products: Product[];
  lots: Lot[];
  log: LogEntry[];
  recipes: Recipe[];
  menu: Menu;
  nextId: number;
}

export function emptyState(name = 'My household'): State {
  return {
    version: STATE_VERSION,
    household: {name, people: 1, pets: [], goalDays: null},
    needs: [],
    products: [],
    lots: [],
    log: [],
    recipes: [],
    menu: {days: 7, slots: []},
    nextId: 1,
  };
}

/** Rounds away float noise from repeated pack arithmetic (0.1 + 0.2 and the like). */
export function tidy(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/** Today as YYYY-MM-DD in the local time zone. */
export function localDate(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const DATE = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/;

export function isBestBefore(value: string): boolean {
  const m = DATE.exec(value);
  if (!m) return false;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return false;
  if (m[3] === undefined) return true;
  const day = Number(m[3]);
  const last = new Date(Date.UTC(Number(m[1]), month, 0)).getUTCDate();
  return day >= 1 && day <= last;
}

export function isDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && isBestBefore(value);
}

/** A sort key for a best-before date: a month-only date sorts after every day in that month. */
export function bestBeforeKey(value: string | null): string {
  if (value === null) return '9999-99-99';
  return value.length === 7 ? `${value}-99` : value;
}
