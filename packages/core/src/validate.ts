import {isBestBefore, isDay, type State, STATE_VERSION} from './model.ts';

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
 * Checks a parsed JSON value is a whole, consistent record: the shape of every field, ids
 * unique and below nextId, and every product, lot and log entry pointing at something real.
 * Returns it typed, or throws a RecordError listing what is wrong.
 */
export function validateState(value: unknown): State {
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

  const lists = ['needs', 'products', 'lots', 'log'] as const;
  for (const key of lists) need(Array.isArray(value[key]), `${key} must be a list`);
  need(isId(value.nextId), 'nextId must be a whole number above zero');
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

  for (const [key, label] of [['needs', 'need'], ['products', 'product']] as const) {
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
