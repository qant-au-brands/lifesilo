import {readFileSync} from 'node:fs';
import {type Action, applyAction, emptyState, type State, validateState} from '../src/index.ts';

export const TODAY = '2026-12-15';

export function household(): State {
  const raw = readFileSync(new URL('../../../fixtures/household.json', import.meta.url), 'utf8');
  return validateState(JSON.parse(raw));
}

export function run(state: State, ...actions: Action[]): State {
  return actions.reduce((s, a) => applyAction(s, a, TODAY), state);
}

/**
 * A small pantry built through actions, with dated lots: Water in litres held as a 10 L drum
 * and 1.5 L bottles, and Tinned vegetables pooled from two kinds of tin.
 *
 * ids: 1 Water, 2 drum, 3 bottle, 4 Tinned vegetables, 5 peas and carrots, 6 corn,
 * 7 drum lot (undated), 8 bottle lot (2027-06), 9 peas lot (2027-03), 10 corn lot (2027-03-10),
 * 11 peas lot (undated).
 */
export function pantry(): State {
  return run(
    emptyState('Test house'),
    {type: 'setHousehold', people: 2, goalDays: 7},
    {type: 'addNeed', need: {name: 'Water', category: 'water', measure: 'L', perDay: 6, priority: 1}},
    {type: 'addProduct', product: {needId: 1, name: 'Water 10 L drum', size: 10, price: 9}},
    {type: 'addProduct', product: {needId: 1, name: 'Water 1.5 L bottle', size: 1.5, price: 1.2}},
    {type: 'addNeed', need: {name: 'Tinned vegetables', category: 'food', measure: 'tin', perDay: 0.5}},
    {type: 'addProduct', product: {needId: 4, name: 'Peas and carrots 400 g', size: 1}},
    {type: 'addProduct', product: {needId: 4, name: 'Corn kernels 400 g', size: 1, price: 1.5}},
    {type: 'buy', productId: 2, qty: 2},
    {type: 'buy', productId: 3, qty: 6, bestBefore: '2027-06'},
    {type: 'buy', productId: 5, qty: 2, bestBefore: '2027-03'},
    {type: 'buy', productId: 6, qty: 1, bestBefore: '2027-03-10'},
    {type: 'buy', productId: 5, qty: 1},
  );
}
