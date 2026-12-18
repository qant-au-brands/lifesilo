import {describe, expect, it} from 'vitest';
import {
  applyAction,
  buildMenu,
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
    {type: 'addRecipe', recipe: {name: 'Vegetable rice', emergency: true, ingredients: [{needId: 4, amount: 1}, {needId: 12, amount: 150}]}},
    {type: 'addRecipe', recipe: {name: 'Side of vegetables', emergency: true, ingredients: [{needId: 4, amount: 0.5}]}},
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
    expect(state).toMatchObject({version: 4, recipes: [], menu: {days: 7, slots: []}});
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

/**
 * The pantry with rice and recipes for building a menu.
 *
 * Held: 29 L water, 4 tins of vegetables, 1000 g rice. ids: 12 Rice, 13 Rice 1 kg, 14 rice lot,
 * 15 Rice porridge (breakfast; 100 g rice), 16 Vegetable rice (lunch or dinner; 1 tin, 150 g rice),
 * 17 Plain rice (lunch or dinner; 200 g rice), 18 Vegetables (any main meal; half a tin),
 * 19 Water ration (snacks; 1 L), 20 Fancy dinner (dinner, not an emergency meal; 50 g rice).
 */
function forBuilding(): State {
  return run(
    pantry(),
    {type: 'addNeed', need: {name: 'Rice', category: 'food', measure: 'g', perDay: 100}},
    {type: 'addProduct', product: {needId: 12, name: 'Rice 1 kg', size: 1000}},
    {type: 'buy', productId: 13, qty: 1},
    {type: 'addRecipe', recipe: {name: 'Rice porridge', emergency: true, meals: ['breakfast'], ingredients: [{needId: 12, amount: 100}]}},
    {type: 'addRecipe', recipe: {name: 'Vegetable rice', emergency: true, meals: ['dinner', 'lunch'], ingredients: [{needId: 4, amount: 1}, {needId: 12, amount: 150}]}},
    {type: 'addRecipe', recipe: {name: 'Plain rice', emergency: true, meals: ['lunch', 'dinner'], ingredients: [{needId: 12, amount: 200}]}},
    {type: 'addRecipe', recipe: {name: 'Vegetables', emergency: true, ingredients: [{needId: 4, amount: 0.5}]}},
    {type: 'addRecipe', recipe: {name: 'Water ration', emergency: true, meals: ['snacks'], ingredients: [{needId: 1, amount: 1}]}},
    {type: 'addRecipe', recipe: {name: 'Fancy dinner', meals: ['dinner'], ingredients: [{needId: 12, amount: 50}]}},
  );
}

const grid = (slots: {day: number; meal: string; recipeId: number}[]) => slots.map(s => `${s.day} ${s.meal} ${s.recipeId}`);

describe('emergency meals', () => {
  it('keeps a new recipe off the menu unless it is an emergency meal', () => {
    const s = forBuilding();
    const fancy = s.recipes.find(r => r.id === 20)!;
    expect(fancy).toMatchObject({emergency: false, meals: ['dinner']});
    expect(s.recipes.find(r => r.id === 16)!.meals).toEqual(['lunch', 'dinner']); // kept in meal order
    expect(() => applyAction(s, {type: 'setMenu', days: 1, slots: [{day: 1, meal: 'dinner', recipeId: 20}]}, TODAY)).toThrow(
      'Fancy dinner is not an emergency meal',
    );
    const on = run(s, {type: 'setMenu', days: 1, slots: [{day: 1, meal: 'dinner', recipeId: 17}]});
    expect(() => applyAction(on, {type: 'updateRecipe', id: 17, recipe: {emergency: false}}, TODAY)).toThrow(
      'Plain rice is on the menu; take it off first',
    );
    expect(run(on, {type: 'updateRecipe', id: 20, recipe: {emergency: true}}).recipes.find(r => r.id === 20)!.emergency).toBe(true);
    expect(() => applyAction(s, {type: 'updateRecipe', id: 20, recipe: {meals: ['supper' as never]}}, TODAY)).toThrow(
      'meal must be one of breakfast, lunch, dinner, snacks',
    );
  });

  it('upgrades a version 2 record: every recipe an emergency meal, suiting the meals it fills', () => {
    const v2 = structuredClone(withMenu()) as unknown as Record<string, any>;
    v2.version = 2;
    for (const r of v2.recipes) {
      delete r.emergency;
      delete r.meals;
    }
    const s = validateState(v2);
    expect(s.version).toBe(4);
    expect(s.recipes.map(r => [r.name, r.emergency, r.meals, r.after])).toEqual([
      ['Vegetable rice', true, ['dinner'], null],
      ['Side of vegetables', true, ['lunch'], null],
    ]);
  });

  it('refuses a record with an ordinary recipe on the menu', () => {
    const s = structuredClone(withMenu());
    s.recipes[0].emergency = false;
    expect(() => validateState(s)).toThrow('menu.slots[0].recipeId is not an emergency meal');
  });
});

describe('building a menu', () => {
  it('spreads the emergency recipes for variety, ignoring the stock', () => {
    expect(grid(buildMenu(forBuilding(), 3, 'variety'))).toEqual([
      '1 breakfast 15', '1 lunch 18', '1 dinner 17', '1 snacks 19',
      '2 breakfast 15', '2 lunch 16', '2 dinner 17', '2 snacks 19',
      '3 breakfast 18', '3 lunch 16', '3 dinner 17', '3 snacks 19',
    ]);
  });

  it('builds from the stock held, leaving a meal empty once nothing fits', () => {
    const s = forBuilding();
    const slots = buildMenu(s, 3, 'stock');
    expect(grid(slots)).toEqual([
      '1 breakfast 15', '1 lunch 18', '1 dinner 17', '1 snacks 19',
      '2 breakfast 15', '2 lunch 16', '2 dinner 17', '2 snacks 19',
      '3 breakfast 18', '3 lunch 16', '3 snacks 19',
    ]);
    const set = run(s, {type: 'setMenu', days: 3, slots});
    expect(menuView(set).needs.map(r => [r.need.name, r.perCycle, r.runsOut?.day ?? null])).toEqual([
      ['Rice', 900, 4],
      ['Tinned vegetables', 3, 5],
      ['Water', 3, 30],
    ]);
  });
});

/**
 * forBuilding() plus a recipe that leaves leftovers: 21 Rice bake (lunch, 300 g rice) and
 * 22 Rest of the rice bake (lunch, half a tin of vegetables), made from 21.
 */
function withLeftovers(): State {
  return run(
    forBuilding(),
    {type: 'addRecipe', recipe: {name: 'Rice bake', emergency: true, meals: ['lunch'], ingredients: [{needId: 12, amount: 300}]}},
    {type: 'addRecipe', recipe: {name: 'Rest of the rice bake', emergency: true, meals: ['lunch'], after: 21, ingredients: [{needId: 4, amount: 0.5}]}},
  );
}

describe('leftovers', () => {
  it('puts the leftovers in the next meal they suit after the recipe that makes them', () => {
    const s = withLeftovers();
    expect(s.recipes.find(r => r.id === 22)!.after).toBe(21);
    const menu = (days: number, slots: {day: number; meal: 'lunch' | 'dinner'; recipeId: number}[]) =>
      grid(run(s, {type: 'setMenu', days, slots}).menu.slots);
    // Replaces what was in that meal, and drops leftovers placed anywhere else.
    expect(menu(3, [{day: 1, meal: 'lunch', recipeId: 21}, {day: 2, meal: 'lunch', recipeId: 16}, {day: 3, meal: 'lunch', recipeId: 22}])).toEqual([
      '1 lunch 21',
      '2 lunch 22',
    ]);
    // Round the end of the cycle to day 1, which follows day 3.
    expect(menu(3, [{day: 3, meal: 'lunch', recipeId: 21}])).toEqual(['1 lunch 22', '3 lunch 21']);
    // A 1-day cycle has no later lunch.
    expect(menu(1, [{day: 1, meal: 'lunch', recipeId: 21}])).toEqual(['1 lunch 21']);
  });

  it('moves the leftovers into line when a recipe is linked to the one it is made from', () => {
    const s = run(
      forBuilding(),
      {type: 'addRecipe', recipe: {name: 'Rice bake', emergency: true, meals: ['lunch'], ingredients: [{needId: 12, amount: 300}]}},
      {type: 'addRecipe', recipe: {name: 'Rest of the rice bake', emergency: true, meals: ['lunch'], ingredients: [{needId: 4, amount: 0.5}]}},
      {type: 'setMenu', days: 3, slots: [{day: 1, meal: 'lunch', recipeId: 21}, {day: 3, meal: 'lunch', recipeId: 22}]},
    );
    expect(grid(run(s, {type: 'updateRecipe', id: 22, recipe: {after: 21}}).menu.slots)).toEqual(['1 lunch 21', '2 lunch 22']);
  });

  it('refuses leftovers that cannot work', () => {
    const s = withLeftovers();
    const fails = (action: Parameters<typeof applyAction>[1], message: string) => expect(() => applyAction(s, action, TODAY)).toThrow(message);
    fails({type: 'updateRecipe', id: 17, recipe: {after: 17}}, 'Plain rice cannot be made from its own leftovers');
    fails({type: 'updateRecipe', id: 17, recipe: {after: 22}}, 'Rest of the rice bake is itself made from leftovers');
    fails({type: 'updateRecipe', id: 17, recipe: {after: 21}}, 'Rest of the rice bake is already made from what is left of Rice bake');
    fails({type: 'updateRecipe', id: 21, recipe: {after: 17}}, 'Rest of the rice bake is made from what is left of Rice bake');
    fails({type: 'removeRecipe', id: 21}, 'Rest of the rice bake is made from what is left of Rice bake; change that first');
    expect(run(s, {type: 'updateRecipe', id: 22, recipe: {after: null}}).recipes.find(r => r.id === 22)!.after).toBe(null);

    const bad = structuredClone(s) as unknown as Record<string, any>;
    bad.recipes.find((r: {id: number}) => r.id === 17).after = 99;
    expect(() => validateState(bad)).toThrow("recipes[2].after must be null or another recipe's id");
  });

  it('builds the leftovers into the meal after, for variety and from stock', () => {
    expect(grid(buildMenu(withLeftovers(), 3, 'variety'))).toEqual([
      '1 breakfast 15', '1 lunch 18', '1 dinner 17', '1 snacks 19',
      '2 breakfast 15', '2 lunch 21', '2 dinner 16', '2 snacks 19',
      '3 breakfast 18', '3 lunch 22', '3 dinner 17', '3 snacks 19',
    ]);
    expect(grid(buildMenu(withLeftovers(), 3, 'stock'))).toEqual([
      '1 breakfast 15', '1 lunch 18', '1 dinner 17', '1 snacks 19',
      '2 breakfast 15', '2 lunch 21', '2 dinner 16', '2 snacks 19',
      '3 breakfast 18', '3 lunch 22', '3 dinner 16', '3 snacks 19',
    ]);
  });
});
