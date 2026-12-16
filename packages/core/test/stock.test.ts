import {describe, expect, it} from 'vitest';
import {coverView, held, needById, shoppingView, stockView, targetAt, tickList, useFirstView} from '../src/index.ts';
import {household, pantry} from './fixture.ts';

describe('targets and days of cover', () => {
  it('targets daily use times the goal, rounded up to a whole unit', () => {
    const need = {id: 1, name: 'x', category: 'food', measure: 'tin', perDay: 3 / 7, fixedTarget: 5, priority: 2 as const, location: null};
    expect(targetAt(need, 7)).toBe(3);
    expect(targetAt(need, 10)).toBe(5); // 4.29 rounds up
    expect(targetAt(need, null)).toBe(5); // no goal: the fixed target
    expect(targetAt({...need, perDay: null}, 28)).toBe(5);
  });

  it('counts every pack size toward the need in its own measure', () => {
    const s = pantry();
    expect(held(s, needById(s, 1)!)).toBe(29); // 2 x 10 L + 6 x 1.5 L
    expect(held(s, needById(s, 4)!)).toBe(4); // three tins of peas and carrots, one of corn
  });

  it('reports the goal beside every shortfall, and a what-if never touches the saved goal', () => {
    const s = pantry();
    const saved = stockView(s);
    expect(saved.days).toBe(7);
    expect(saved.rows.find(r => r.need.name === 'Water')).toMatchObject({target: 42, short: 13});
    const whatIf = stockView(s, 14);
    expect(whatIf.days).toBe(14);
    expect(whatIf.rows.find(r => r.need.name === 'Water')).toMatchObject({target: 84, short: 55});
    expect(s.household.goalDays).toBe(7);
  });

  it('lists days of cover fewest first, and names the needs with no daily use', () => {
    const s = household();
    const {rated, unrated} = coverView(s);
    expect(rated.slice(0, 3).map(r => [r.need.name, Number(r.days.toFixed(3))])).toEqual([
      ['Arepa flour', 0],
      ['Water', 4.462],
      ['Baked beans', 7], // 1590 g at the menu's 1590 g a week
    ]);
    expect(unrated.map(n => n.name)).toEqual(['Butane canister', 'Coffee or tea', 'Honey', 'Staminade', 'Stock cubes', 'Sugar', 'Vegemite']);
  });
});

describe('the sample household', () => {
  it('is short of water, arepa flour and coffee at its 7-day goal', () => {
    const view = shoppingView(household());
    expect(view.days).toBe(7);
    expect(view.rows.map(r => [r.need.name, r.short])).toEqual([
      ['Arepa flour', 800],
      ['Water', 33],
      ['Coffee or tea', 1],
    ]);
    // 33 L to buy: four 10 L containers, or 22 bottles of 1.5 L.
    expect(view.rows[1].options.map(o => [o.product.name, o.packs])).toEqual([
      ['Water 10 L container', 4],
      ['Water 1.5 L bottle', 22],
    ]);
  });

  it('is short of eight needs at 14 days', () => {
    const view = shoppingView(household(), 14);
    expect(view.rows.map(r => [r.need.name, r.short])).toEqual([
      ['Arepa flour', 1600],
      ['Baked beans', 1590],
      ['Cat food', 36],
      ['Tinned fish', 2],
      ['Tinned vegetables', 1],
      ['Water', 124],
      ['Tinned fruit', 2],
      ['Coffee or tea', 1],
    ]);
  });
});

describe('shopping options', () => {
  it('prices each pack size that would cover the shortfall', () => {
    const row = shoppingView(pantry()).rows.find(r => r.need.name === 'Water')!;
    expect(row.short).toBe(13);
    expect(row.options).toMatchObject([
      {packs: 2, cost: 18},
      {packs: 9, cost: 10.8},
    ]);
  });
});

describe('use-first order and the tick list', () => {
  it('orders dated lots by best-before, a month-only date after every day in that month', () => {
    expect(useFirstView(pantry()).map(r => [r.product.name, r.lot.bestBefore])).toEqual([
      ['Corn kernels 400 g', '2027-03-10'],
      ['Peas and carrots 400 g', '2027-03'],
      ['Water 1.5 L bottle', '2027-06'],
    ]);
  });

  it('gives one box per whole pack, named by the product it is, in use order', () => {
    const list = tickList(pantry());
    const veg = list.categories.find(c => c.category === 'food')!.needs[0];
    expect(veg.lines.map(l => [l.product.name, l.lot.bestBefore, l.boxes])).toEqual([
      ['Corn kernels 400 g', '2027-03-10', 1],
      ['Peas and carrots 400 g', '2027-03', 2],
      ['Peas and carrots 400 g', null, 1],
    ]);
    expect(veg).toMatchObject({held: 4, target: 4});
  });
});
