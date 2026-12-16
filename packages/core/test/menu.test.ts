import {describe, expect, it} from 'vitest';
import {
  applyAction,
  emptyState,
  held,
  menuView,
  needById,
  RecordError,
  type State,
  syncMenuRates,
  validateState,
} from '../src/index.ts';
import {household, pantry, run, TODAY} from './fixture.ts';

/**
 * The pantry with rice and a 2-day menu.
 *
 * ids: 12 Rice (g), 13 Rice 1 kg, 14 rice lot (undated, 1 pack), 15 Vegetable rice (1 tin of
 * vegetables, 150 g rice), 16 Side of vegetables (half a tin).
 * Menu: day 1 dinner Vegetable rice; day 2 lunch Side of vegetables, dinner Vegetable rice.
 */
function withMenu(): State {
  return run(
    pantry(),
    {type: 'addNeed', need: {name: 'Rice', category: 'food', measure: 'g', perDay: 100}},
    {type: 'addProduct', product: {needId: 12, name: 'Rice 1 kg', size: 1000, price: 2.5}},
    {type: 'buy', productId: 13, qty: 1},
    {type: 'addRecipe', recipe: {name: 'Vegetable rice', ingredients: [{needId: 4, amount: 1}, {needId: 12, amount: 150}]}},
    {type: 'addRecipe', recipe: {name: 'Side of vegetables', ingredients: [{needId: 4, amount: 0.5}]}},
    {
      type: 'setMenu',
      days: 2,
      slots: [
        {day: 1, meal: 'dinner', recipeId: 15},
        {day: 2, meal: 'lunch', recipeId: 16},
        {day: 2, meal: 'dinner', recipeId: 15},
      ],
    },
  );
}

const lot = (s: State, id: number) => s.lots.find(l => l.id === id);

describe('daily use from the menu', () => {
  it('sets the daily use of every need the menu uses, and leaves the others alone', () => {
    const s = withMenu();
    expect(needById(s, 4)!.perDay).toBe(1.25); // 2.5 tins over 2 days
    expect(needById(s, 12)!.perDay).toBe(150); // 300 g over 2 days
    expect(needById(s, 1)!.perDay).toBe(6); // Water is not on the menu
  });

  it('refuses a daily use typed for a need the menu drives', () => {
    const s = withMenu();
    expect(() => applyAction(s, {type: 'updateNeed', id: 4, need: {perDay: 2}}, TODAY)).toThrow(
      'Tinned vegetables: its daily use comes from the menu',
    );
    expect(run(s, {type: 'updateNeed', id: 1, need: {perDay: 5}}).needs[0].perDay).toBe(5);
  });

  it('follows a recipe change', () => {
    const s = run(withMenu(), {type: 'updateRecipe', id: 15, recipe: {ingredients: [{needId: 4, amount: 2}, {needId: 12, amount: 150}]}});
    expect(needById(s, 4)!.perDay).toBe(2.25); // 4.5 tins over 2 days
  });
});

describe('checking the menu against the stock', () => {
  it('finds the first meal each need cannot cover, soonest first', () => {
    const view = menuView(withMenu());
    expect(view.grid.map(d => d.meals.map(m => `${m.meal} ${m.recipe.name}`))).toEqual([
      ['dinner Vegetable rice'],
      ['lunch Side of vegetables', 'dinner Vegetable rice'],
    ]);
    // 4 tins at 2.5 a cycle; 1000 g of rice at 300 g a cycle.
    expect(view.needs.map(r => [r.need.name, r.perCycle, r.held, Number(r.cycles.toFixed(4)), r.runsOut?.day, r.runsOut?.meal])).toEqual([
      ['Tinned vegetables', 2.5, 4, 1.6, 4, 'dinner'],
      ['Rice', 300, 1000, 3.3333, 7, 'dinner'],
    ]);
  });

  it('checks the sample week against the sample stock', () => {
    const view = menuView(household());
    expect(view.grid).toHaveLength(7);
    expect(view.needs.slice(0, 4).map(r => [r.need.name, r.runsOut!.day, r.runsOut!.meal, r.runsOut!.recipe.name])).toEqual([
      ['Arepa flour', 1, 'breakfast', 'Arepas with baked beans'],
      ['Baked beans', 8, 'breakfast', 'Arepas with baked beans'],
      ['Tinned fish', 10, 'breakfast', 'Arepas with tuna'],
      ['Tinned fruit', 11, 'breakfast', 'Porridge with tinned fruit'],
    ]);
    expect(view.needs.at(-1)).toMatchObject({need: {name: 'Rice'}, perCycle: 600, held: 10000, runsOut: {day: 118, meal: 'dinner'}});
  });

  it('holds the sample daily use exactly as the menu sets it', () => {
    const s = household();
    const before = s.needs.map(n => n.perDay);
    syncMenuRates(s);
    expect(s.needs.map(n => n.perDay)).toEqual(before);
    expect(s.needs.find(n => n.name === 'Baked beans')!.perDay).toBe(227.142857); // 1590 g a week
  });
});

describe('eating a meal', () => {
  it('takes each ingredient earliest best-before first and logs it under the recipe', () => {
    const s = run(withMenu(), {type: 'eatMeal', recipeId: 15});
    expect(lot(s, 10)).toBeUndefined(); // the corn dated 2027-03-10 goes first
    expect(lot(s, 14)!.qty).toBe(0.85);
    expect(s.log.slice(-2).map(e => [e.kind, e.product, e.lotId, e.qty, e.note])).toEqual([
      ['use', 'Corn kernels 400 g', 10, 1, 'Vegetable rice'],
      ['use', 'Rice 1 kg', 14, 0.15, 'Vegetable rice'],
    ]);
  });

  it('changes nothing when any ingredient is short', () => {
    const s = run(withMenu(), {type: 'correct', lotId: 14, qty: 0.1, note: 'weighed it'});
    expect(() => applyAction(s, {type: 'eatMeal', recipeId: 15}, TODAY)).toThrow('nothing changed: Rice needs 150 g, 100 held');
    expect(held(s, needById(s, 4)!)).toBe(4);
  });
});

describe('recipe and menu rules', () => {
  it('refuses bad recipes and menus', () => {
    const s = withMenu();
    const bad = (action: Parameters<typeof applyAction>[1], message: string) => expect(() => applyAction(s, action, TODAY)).toThrow(message);
    bad({type: 'addRecipe', recipe: {name: 'vegetable RICE', ingredients: [{needId: 4, amount: 1}]}}, 'there is already a recipe called vegetable RICE');
    bad({type: 'addRecipe', recipe: {name: 'Nothing', ingredients: []}}, 'a recipe needs at least one ingredient');
    bad({type: 'addRecipe', recipe: {name: 'Twice', ingredients: [{needId: 4, amount: 1}, {needId: 4, amount: 1}]}}, 'Tinned vegetables is in the recipe twice');
    bad({type: 'addRecipe', recipe: {name: 'None', ingredients: [{needId: 4, amount: 0}]}}, 'the amount of Tinned vegetables must be more than zero');
    bad({type: 'removeRecipe', id: 15}, 'Vegetable rice is on the menu; take it off first');
    bad({type: 'setMenu', days: 2, slots: [{day: 3, meal: 'lunch', recipeId: 15}]}, 'day 3 is not in a 2-day menu');
    bad({type: 'setMenu', days: 2, slots: [{day: 1, meal: 'lunch', recipeId: 15}, {day: 1, meal: 'lunch', recipeId: 16}]}, 'day 1 already has a lunch');
    bad({type: 'setMenu', days: 2, slots: [{day: 1, meal: 'lunch', recipeId: 99}]}, 'no recipe with id 99');
  });

  it('keeps a need that a recipe uses', () => {
    const s = run(
      emptyState(),
      {type: 'addNeed', need: {name: 'Salt', category: 'food', measure: 'g'}},
      {type: 'addRecipe', recipe: {name: 'Salted water', ingredients: [{needId: 1, amount: 2}]}},
    );
    expect(() => applyAction(s, {type: 'removeNeed', id: 1}, TODAY)).toThrow('Salt is in recipes: Salted water');
  });
});

describe('older records', () => {
  it('upgrades a version 1 record with an empty recipe list and a 7-day menu', () => {
    const {recipes: _r, menu: _m, ...rest} = pantry();
    const state = validateState({...rest, version: 1});
    expect(state).toMatchObject({version: 2, recipes: [], menu: {days: 7, slots: []}});
  });

  it('lists every recipe and menu problem', () => {
    const s = structuredClone(withMenu()) as unknown as Record<string, any>;
    s.recipes[0].ingredients[1].needId = 99;
    s.recipes[1].ingredients[0].amount = -1;
    s.menu.slots[1].day = 5;
    s.menu.slots[2].recipeId = 98;
    try {
      validateState(s);
      expect.unreachable();
    } catch (e) {
      expect((e as RecordError).problems).toEqual([
        'recipes[0].ingredients[1].needId does not match a need',
        'recipes[1].ingredients[0].amount must be more than zero',
        'menu.slots[1].day must be 1 to 2',
        'menu.slots[2].recipeId does not match a recipe',
      ]);
    }
  });
});
