import {describe, expect, it} from 'vitest';
import {type BuyingPlan, buyingPlan} from '../src/index.ts';
import {household, pantry, run} from './fixture.ts';

/** Each shop as [product, packs, cost] lines, for comparing whole plans at a glance. */
const shops = (p: BuyingPlan) => p.plan.map(s => s.lines.map(l => [l.product.name, l.packs, l.cost]));

const BOTTLE = 'Water 1.5 L bottle';
const CORN = 'Corn kernels 400 g';

describe('choosing what to buy', () => {
  it('buys the lowest price per unit of the measure, not the cheapest pack', () => {
    // 13 L short at 7 days: the bottle is 0.80 a litre, the 10 L drum 0.90.
    const plan = buyingPlan(pantry(), {shops: 1});
    expect(plan.choices.map(c => [c.need.name, c.short, c.product.name, c.packs, c.why])).toEqual([['Water', 13, BOTTLE, 9, 'cheapest']]);
    const cheaperDrum = run(pantry(), {type: 'updateProduct', id: 2, product: {price: 7}});
    expect(buyingPlan(cheaperDrum, {shops: 1}).plan[0].lines).toMatchObject([{product: {name: 'Water 10 L drum'}, packs: 2, cost: 14}]);
  });

  it('takes the largest pack when nothing has a price, ties by name', () => {
    const s = run(pantry(), {type: 'updateProduct', id: 6, product: {price: null}});
    const plan = buyingPlan(s, {days: 14, shops: 1});
    expect(plan.choices[1]).toMatchObject({need: {name: 'Tinned vegetables'}, short: 3, product: {name: CORN}, why: 'largest'});
    expect(plan.plan[0]).toMatchObject({total: 44.4, unpriced: [CORN]});
  });

  it('names a short need with no product to buy', () => {
    const s = run(pantry(), {type: 'addNeed', need: {name: 'Candles', category: 'household', measure: 'candle', fixedTarget: 6}});
    expect(buyingPlan(s, {shops: 1}).noProduct.map(n => n.name)).toEqual(['Candles']);
  });
});

describe('spreading it over shops', () => {
  it('splits the packs evenly over the shops asked for, priority 1 first', () => {
    // 14 days: 37 bottles (55 L) then 3 tins of corn, 40 packs over 8 shops of 5.
    const plan = buyingPlan(pantry(), {days: 14, shops: 8});
    expect(plan.days).toBe(14);
    expect(plan.plan).toHaveLength(8);
    expect(shops(plan)[0]).toEqual([[BOTTLE, 5, 6]]);
    expect(shops(plan)[7]).toEqual([
      [BOTTLE, 2, 2.4],
      [CORN, 3, 4.5],
    ]);
    expect(plan.plan[7].total).toBe(6.9);
  });

  it('fills each shop up to a budget and takes as many shops as that needs', () => {
    const plan = buyingPlan(pantry(), {days: 14, shops: 4, budget: 10});
    expect(shops(plan)).toEqual([
      [[BOTTLE, 8, 9.6]],
      [[BOTTLE, 8, 9.6]],
      [[BOTTLE, 8, 9.6]],
      [[BOTTLE, 8, 9.6]],
      [
        [BOTTLE, 5, 6],
        [CORN, 2, 3],
      ],
      [[CORN, 1, 1.5]],
    ]);
    expect([plan.shops, plan.plan.length]).toEqual([4, 6]);
  });

  it('gives a pack dearer than the whole budget a shop to itself', () => {
    const s = run(
      pantry(),
      {type: 'addNeed', need: {name: 'Gas', category: 'household', measure: 'bottle', fixedTarget: 2, priority: 1}},
      {type: 'addProduct', product: {needId: 12, name: 'Gas bottle', size: 1, price: 30}},
    );
    expect(shops(buyingPlan(s, {shops: 8, budget: 20}))).toEqual([[['Gas bottle', 1, 30]], [['Gas bottle', 1, 30]], [[BOTTLE, 9, 10.8]]]);
  });

  it('never saves the what-if goal, and plans nothing when nothing is short', () => {
    const s = pantry();
    buyingPlan(s, {days: 28, shops: 2});
    expect(s.household.goalDays).toBe(7);
    const full = run(s, {type: 'buy', productId: 2, qty: 2});
    expect(buyingPlan(full, {shops: 3}).plan).toEqual([]);
  });

  it('refuses a shop count or budget that makes no sense', () => {
    expect(() => buyingPlan(pantry(), {shops: 0})).toThrow('shops must be a whole number, at least 1');
    expect(() => buyingPlan(pantry(), {shops: 2, budget: 0})).toThrow('a budget must be more than zero');
  });
});

describe('the sample household', () => {
  it('plans its 7-day shortfall over two shops in largest packs, with nothing priced', () => {
    const plan = buyingPlan(household(), {shops: 2});
    expect(shops(plan)).toEqual([
      [
        ['Arepa flour 1 kg', 1, null],
        ['Water 10 L container', 2, null],
      ],
      [
        ['Water 10 L container', 2, null],
        ['Coffee or tea', 1, null],
      ],
    ]);
    expect(plan.plan.map(s => s.total)).toEqual([0, 0]);
  });
});
