import {isBestBefore, isDay, MEALS, type State, STATE_VERSION} from './model.ts';

const LOG_KINDS = new Set(['buy', 'use', 'correction', 'discard']);

/** A record that cannot be loaded, with every problem found. */
export class RecordError extends Error {
  override name = 'RecordError';
  constructor(readonly problems: string[]) {
    super(`not a LifeSilo record: ${problems.slice(0, 5).join('; ')}${problems.length > 5 ? ` (and ${problems.length - 5} more)` : ''}`);
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isId = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

/**
 * Brings an older record up to the current version. Version 1 had no recipes and no menu; it
 * gains an empty list and an empty 7-day menu. Version 2 recipes had no emergency flag and no
 * meals: each becomes an emergency meal suiting the meals it fills on the menu, or breakfast,
 * lunch and dinner when it is not on the menu. Version 3 recipes gain an empty after (made from
 * no other recipe's leftovers). Anything else is returned unchanged.
 */
export function upgradeRecord(value: unknown): unknown {
  let v = value;
  if (isObj(v) && v.version === 1) v = {...v, version: 2, recipes: [], menu: {days: 7, slots: []}};
  if (isObj(v) && v.version === 2 && Array.isArray(v.recipes) && isObj(v.menu) && Array.isArray(v.menu.slots)) {
    const slots = v.menu.slots as Obj[];
    const recipes = (v.recipes as unknown[]).map(r => {
      if (!isObj(r)) return r;
      const meals = MEALS.filter(m => slots.some(s => isObj(s) && s.recipeId === r.id && s.meal === m));
      return {id: r.id, name: r.name, emergency: true, meals, ingredients: r.ingredients};
    });
    v = {...v, version: 3, recipes};
  }
  if (isObj(v) && v.version === 3 && Array.isArray(v.recipes)) {
    const recipes = (v.recipes as unknown[]).map(r => (isObj(r) ? {...r, after: null} : r));
    v = {...v, version: STATE_VERSION, recipes};
  }
  return v;
}

/**
 * Checks a parsed JSON value is a whole, consistent record: the shape of every field, ids
 * unique and below nextId, and every product, lot and log entry pointing at something real.
 * An older version is upgraded first. Returns it typed, or throws a RecordError listing what is
 * wrong.
 */
export function validateState(input: unknown): State {
  const value = upgradeRecord(input);
  const problems: string[] = [];
  const need = (ok: boolean, message: string) => {
    if (!ok) problems.push(message);
  };
  if (!isObj(value)) throw new RecordError(['the file is not a JSON object']);
  need(value.version === STATE_VERSION, `version must be ${STATE_VERSION}`);

  const h = value.household;
  if (!isObj(h)) problems.push('household is missing');
  else {
    need(isStr(h.name) && h.name.trim() !== '', 'household.name is required');
    need(Number.isInteger(h.people) && (h.people as number) >= 0, 'household.people must be a whole number');
    need(Array.isArray(h.pets) && h.pets.every(p => isObj(p) && isStr(p.kind) && Number.isInteger(p.count) && (p.count as number) > 0), 'household.pets must be a list of {kind, count}');
    need(h.goalDays === null || (Number.isInteger(h.goalDays) && (h.goalDays as number) > 0), 'household.goalDays must be null or a whole number of days');
  }

  const lists = ['needs', 'products', 'lots', 'log', 'recipes'] as const;
  for (const key of lists) need(Array.isArray(value[key]), `${key} must be a list`);
  need(isId(value.nextId), 'nextId must be a whole number above zero');
  const menu = value.menu;
  need(isObj(menu) && Number.isInteger(menu.days) && (menu.days as number) >= 1 && (menu.days as number) <= 366 && Array.isArray(menu.slots), 'menu must be {days: 1 to 366, slots: [...]}');
  if (problems.length) throw new RecordError(problems);

  const ids = new Set<number>();
  const claim = (id: unknown, where: string) => {
    if (!isId(id)) return problems.push(`${where}: id must be a whole number above zero`);
    if (ids.has(id)) problems.push(`${where}: id ${id} is used twice`);
    if (id >= (value.nextId as number)) problems.push(`${where}: id ${id} is not below nextId`);
    ids.add(id);
  };

  const needIds = new Set<number>();
  (value.needs as unknown[]).forEach((n, i) => {
    const at = `needs[${i}]`;
    if (!isObj(n)) return problems.push(`${at} is not an object`);
    claim(n.id, at);
    needIds.add(n.id as number);
    need(isStr(n.name) && n.name.trim() !== '', `${at}.name is required`);
    need(isStr(n.category) && n.category !== '', `${at}.category is required`);
    need(isStr(n.measure) && n.measure !== '', `${at}.measure is required`);
    need(n.perDay === null || (isNum(n.perDay) && n.perDay > 0), `${at}.perDay must be null or more than zero`);
    need(n.fixedTarget === null || (isNum(n.fixedTarget) && n.fixedTarget >= 0), `${at}.fixedTarget must be null or zero or more`);
    need(n.priority === 1 || n.priority === 2 || n.priority === 3, `${at}.priority must be 1, 2 or 3`);
    need(n.location === null || isStr(n.location), `${at}.location must be null or text`);
  });

  const productIds = new Set<number>();
  (value.products as unknown[]).forEach((p, i) => {
    const at = `products[${i}]`;
    if (!isObj(p)) return problems.push(`${at} is not an object`);
    claim(p.id, at);
    productIds.add(p.id as number);
    need(needIds.has(p.needId as number), `${at}.needId does not match a need`);
    need(isStr(p.name) && p.name.trim() !== '', `${at}.name is required`);
    need(isNum(p.size) && p.size > 0, `${at}.size must be more than zero`);
    need(p.price === null || (isNum(p.price) && p.price >= 0), `${at}.price must be null or zero or more`);
  });

  (value.lots as unknown[]).forEach((l, i) => {
    const at = `lots[${i}]`;
    if (!isObj(l)) return problems.push(`${at} is not an object`);
    claim(l.id, at);
    need(productIds.has(l.productId as number), `${at}.productId does not match a product`);
    need(isNum(l.qty) && l.qty > 0, `${at}.qty must be more than zero`);
    need(l.bestBefore === null || (isStr(l.bestBefore) && isBestBefore(l.bestBefore)), `${at}.bestBefore must be null, YYYY-MM or YYYY-MM-DD`);
    need(isStr(l.bought) && isDay(l.bought), `${at}.bought must be YYYY-MM-DD`);
  });

  (value.log as unknown[]).forEach((e, i) => {
    const at = `log[${i}]`;
    if (!isObj(e)) return problems.push(`${at} is not an object`);
    need(isStr(e.date) && isDay(e.date), `${at}.date must be YYYY-MM-DD`);
    need(isStr(e.kind) && LOG_KINDS.has(e.kind), `${at}.kind must be buy, use, correction or discard`);
    need(isId(e.productId), `${at}.productId must be an id`);
    need(isStr(e.product), `${at}.product must be text`);
    need(e.lotId === null || isId(e.lotId), `${at}.lotId must be null or an id`);
    need(isNum(e.qty), `${at}.qty must be a number`);
    need(isStr(e.note), `${at}.note must be text`);
  });

  const recipeIds = new Set<number>();
  const emergencyIds = new Set<number>();
  (value.recipes as unknown[]).forEach((r, i) => {
    const at = `recipes[${i}]`;
    if (!isObj(r)) return problems.push(`${at} is not an object`);
    claim(r.id, at);
    recipeIds.add(r.id as number);
    need(isStr(r.name) && r.name.trim() !== '', `${at}.name is required`);
    need(typeof r.emergency === 'boolean', `${at}.emergency must be true or false`);
    if (r.emergency) emergencyIds.add(r.id as number);
    need(
      Array.isArray(r.meals) && r.meals.every(m => MEALS.includes(m as never)) && new Set(r.meals).size === r.meals.length,
      `${at}.meals must be a list of ${MEALS.join(', ')}, each once`,
    );
    if (!Array.isArray(r.ingredients) || !r.ingredients.length) return problems.push(`${at}.ingredients must be a list of at least one`);
    const seen = new Set<unknown>();
    r.ingredients.forEach((g: unknown, j: number) => {
      const where = `${at}.ingredients[${j}]`;
      if (!isObj(g)) return problems.push(`${where} is not an object`);
      need(needIds.has(g.needId as number), `${where}.needId does not match a need`);
      need(!seen.has(g.needId), `${where}: need ${String(g.needId)} is in the recipe twice`);
      seen.add(g.needId);
      need(isNum(g.amount) && g.amount > 0, `${where}.amount must be more than zero`);
    });
  });

  const recipeList = (value.recipes as unknown[]).filter(isObj);
  const followed = new Set<unknown>();
  (value.recipes as unknown[]).forEach((r, i) => {
    const at = `recipes[${i}].after`;
    if (!isObj(r) || r.after === null) return;
    const leader = recipeList.find(x => x.id === r.after);
    if (!leader) return problems.push(`${at} must be null or another recipe's id`);
    need(leader.id !== r.id, `${at} cannot be the recipe itself`);
    need(leader.after === null, `${at}: ${String(leader.name)} is itself made from leftovers`);
    need(!followed.has(r.after), `${at}: ${String(leader.name)} already has a leftovers recipe`);
    followed.add(r.after);
  });

  const {days, slots} = menu as {days: number; slots: unknown[]};
  const taken = new Set<string>();
  slots.forEach((s, i) => {
    const at = `menu.slots[${i}]`;
    if (!isObj(s)) return problems.push(`${at} is not an object`);
    need(Number.isInteger(s.day) && (s.day as number) >= 1 && (s.day as number) <= days, `${at}.day must be 1 to ${days}`);
    need(MEALS.includes(s.meal as never), `${at}.meal must be one of ${MEALS.join(', ')}`);
    if (!recipeIds.has(s.recipeId as number)) problems.push(`${at}.recipeId does not match a recipe`);
    else need(emergencyIds.has(s.recipeId as number), `${at}.recipeId is not an emergency meal`);
    const key = `${String(s.day)} ${String(s.meal)}`;
    need(!taken.has(key), `${at}: day ${String(s.day)} has more than one ${String(s.meal)}`);
    taken.add(key);
  });

  for (const [key, label] of [['needs', 'need'], ['products', 'product'], ['recipes', 'recipe']] as const) {
    const seen = new Set<string>();
    for (const x of value[key] as Obj[]) {
      const name = isStr(x?.name) ? x.name.toLowerCase() : '';
      if (name && seen.has(name)) problems.push(`two ${label}s are called ${x.name as string}`);
      seen.add(name);
    }
  }

  if (problems.length) throw new RecordError(problems);
  return value as unknown as State;
}
