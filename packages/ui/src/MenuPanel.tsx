import {type BuildMode, buildMenu, type Ingredient, MEALS, type Meal, type Menu, type MenuSlot, menuView, placeLeftovers, type Recipe, suits} from '@lifesilo/core';
import {type FormEvent, useEffect, useState} from 'react';
import type {PanelProps} from './App.tsx';
import {qty} from './format.ts';

const slotKey = (s: MenuSlot) => `${s.day} ${MEALS.indexOf(s.meal)} ${s.recipeId}`;
const sameMenu = (a: Menu, b: Menu) => a.days === b.days && a.slots.map(slotKey).sort().join() === b.slots.map(slotKey).sort().join();

/** The menu: the cycle of emergency meals, the recipes they are made from, and the check against stock. */
export function MenuPanel(props: PanelProps) {
  const {state, act} = props;
  const view = menuView(state);
  const recipes = [...state.recipes].sort((a, b) => a.name.localeCompare(b.name));

  // The cycle is edited as a draft. Calculate Inventory saves it, which sets every daily use the
  // menu drives and refreshes the check above.
  const [draft, setDraft] = useState<Menu>(state.menu);
  useEffect(() => setDraft(state.menu), [state.menu]);
  const changed = !sameMenu(draft, state.menu);

  // Every change puts each leftovers recipe straight after the recipe it is made from.
  const setSlot = (day: number, meal: Meal, recipeId: string) => {
    const slots = draft.slots.filter(s => !(s.day === day && s.meal === meal));
    if (recipeId) slots.push({day, meal, recipeId: Number(recipeId)});
    setDraft({days: draft.days, slots: placeLeftovers(state, draft.days, slots)});
  };

  const setDays = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const days = Number(new FormData(e.currentTarget).get('days'));
    if (!Number.isInteger(days) || days < 1 || days > 366) return;
    setDraft({days, slots: placeLeftovers(state, days, draft.slots.filter(s => s.day <= days))});
  };

  const build = (mode: BuildMode) => setDraft({days: draft.days, slots: buildMenu(state, draft.days, mode)});

  return (
    <section>
      <h2>Menu</h2>
      <p className="meta">
        A {view.days}-day cycle of emergency meals that repeats. Every need the menu uses takes its daily use from it.
      </p>

      <h3>Will the stock cover it?</h3>
      {!view.needs.length ? (
        <p>Nothing on the menu yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Need</th>
              <th className="num">One cycle uses</th>
              <th className="num">Held</th>
              <th className="num">Cycles</th>
              <th>First meal it cannot cover</th>
            </tr>
          </thead>
          <tbody>
            {view.needs.map(r => (
              <tr key={r.need.id} className={r.runsOut && r.runsOut.day <= view.days ? 'short' : ''}>
                <td>{r.need.name}</td>
                <td className="num">
                  {qty(r.perCycle)} {r.need.measure}
                </td>
                <td className="num">{qty(r.held)}</td>
                <td className="num">{r.cycles.toFixed(1)}</td>
                <td>{r.runsOut ? `Day ${r.runsOut.day} ${r.runsOut.meal}: ${r.runsOut.recipe.name}` : `Lasts past ${view.horizon} days`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3>The cycle</h3>
      <form onSubmit={setDays} className="row-form no-print">
        <label>
          Days in the cycle <input name="days" type="number" min={1} max={366} step={1} defaultValue={draft.days} key={draft.days} />
        </label>
        <button type="submit">Set</button>
        <button type="button" disabled={!changed} onClick={() => void act({type: 'setMenu', days: draft.days, slots: draft.slots})}>
          Calculate Inventory
        </button>
        <button type="button" onClick={() => build('stock')}>
          Build Menu from Stock
        </button>
        <button type="button" onClick={() => build('variety')}>
          Build with Best Variety
        </button>
        {changed && (
          <button type="button" className="link" onClick={() => setDraft(state.menu)}>
            undo changes
          </button>
        )}
      </form>
      {changed && (
        <p className="meta no-print" role="status">
          The cycle has changes. Calculate Inventory saves them and updates the daily use and the check above.
        </p>
      )}
      <div className="scroll">
        <table className="menu-grid">
          <thead>
            <tr>
              <th>Day</th>
              {MEALS.map(m => (
                <th key={m}>{m}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({length: draft.days}, (_, i) => i + 1).map(day => (
              <tr key={day}>
                <td>{day}</td>
                {MEALS.map(meal => {
                  const current = draft.slots.find(s => s.day === day && s.meal === meal)?.recipeId;
                  const leftovers = recipes.find(r => r.id === current && r.after !== null);
                  const choices = recipes.filter(r => r.id === current || (r.emergency && r.after === null && suits(r, meal)));
                  return (
                    <td key={meal}>
                      <select
                        value={current ?? ''}
                        onChange={e => setSlot(day, meal, e.target.value)}
                        disabled={!!leftovers}
                        title={leftovers ? `Follows ${recipes.find(r => r.id === leftovers.after)?.name}; change that meal to move it` : undefined}
                        aria-label={`Day ${day} ${meal}`}
                      >
                        <option value="">(none)</option>
                        {choices.map(r => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Recipes</h3>
      <RecipeForm {...props} />
      <h4>Emergency meals</h4>
      {recipes
        .filter(r => r.emergency)
        .map(r => (
          <RecipeBlock key={r.id} recipe={r} {...props} />
        ))}
      {recipes.some(r => !r.emergency) && <h4>Other meals</h4>}
      {recipes
        .filter(r => !r.emergency)
        .map(r => (
          <RecipeBlock key={r.id} recipe={r} {...props} />
        ))}
    </section>
  );
}

function RecipeBlock({recipe, state, act, ...rest}: PanelProps & {recipe: Recipe}) {
  const [editing, setEditing] = useState(false);
  const onMenu = state.menu.slots.filter(s => s.recipeId === recipe.id).length;
  if (editing) return <RecipeForm recipe={recipe} state={state} act={act} {...rest} done={() => setEditing(false)} />;
  const remove = () => {
    if (confirm(`Remove the recipe ${recipe.name}?`)) void act({type: 'removeRecipe', id: recipe.id});
  };
  const meals = recipe.meals.length ? recipe.meals.join(', ') : 'breakfast, lunch, dinner';
  const from = state.recipes.find(r => r.id === recipe.after);
  return (
    <article className="need-block">
      <h4>
        {recipe.name} <span className="meta">({recipe.emergency ? (onMenu ? `${onMenu} on the menu` : 'not on the menu') : 'not an emergency meal'}; {meals}
          {from && `; made from what is left of ${from.name}`})</span>
      </h4>
      <ul className="options">
        {recipe.ingredients.map(i => {
          const need = state.needs.find(n => n.id === i.needId)!;
          return (
            <li key={i.needId}>
              {qty(i.amount)} {need.measure} {need.name}
            </li>
          );
        })}
      </ul>
      <p className="no-print">
        <button type="button" onClick={() => void act({type: 'eatMeal', recipeId: recipe.id})}>
          Eat this meal
        </button>{' '}
        <button type="button" className="link" onClick={() => setEditing(true)}>
          edit
        </button>
        {!onMenu && (
          <button type="button" className="link" onClick={remove}>
            remove
          </button>
        )}
      </p>
    </article>
  );
}

interface Row {
  needId: string;
  amount: string;
}

function RecipeForm({state, act, recipe, done}: PanelProps & {recipe?: Recipe; done?: () => void}) {
  const blank: Row = {needId: '', amount: ''};
  const [name, setName] = useState(recipe?.name ?? '');
  const [emergency, setEmergency] = useState(recipe?.emergency ?? false);
  const [meals, setMeals] = useState<Meal[]>(recipe?.meals ?? []);
  const [after, setAfter] = useState(recipe?.after ? String(recipe.after) : '');
  const sources = [...state.recipes].filter(r => r.id !== recipe?.id && r.after === null).sort((a, b) => a.name.localeCompare(b.name));
  const [rows, setRows] = useState<Row[]>(recipe ? recipe.ingredients.map(i => ({needId: String(i.needId), amount: String(i.amount)})) : [blank]);
  const needs = [...state.needs].sort((a, b) => a.name.localeCompare(b.name));

  const change = (index: number, patch: Partial<Row>) => setRows(rows.map((r, i) => (i === index ? {...r, ...patch} : r)));
  const toggleMeal = (meal: Meal, on: boolean) => setMeals(MEALS.filter(m => (m === meal ? on : meals.includes(m))));

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const ingredients: Ingredient[] = rows.filter(r => r.needId).map(r => ({needId: Number(r.needId), amount: Number(r.amount)}));
    const fields = {name, emergency, meals, after: after ? Number(after) : null, ingredients};
    const ok = recipe ? await act({type: 'updateRecipe', id: recipe.id, recipe: fields}) : await act({type: 'addRecipe', recipe: fields});
    if (!ok) return;
    if (done) done();
    else {
      setName('');
      setEmergency(false);
      setMeals([]);
      setAfter('');
      setRows([blank]);
    }
  };

  const form = (
    <form onSubmit={submit} className="recipe-form">
      <input value={name} onChange={e => setName(e.target.value)} placeholder="Recipe, e.g. Rice with vegetables" required aria-label="Recipe name" />
      <div className="row-form">
        <label>
          <input type="checkbox" checked={emergency} onChange={e => setEmergency(e.target.checked)} /> Emergency Meal
        </label>
        <span className="meta">Suits:</span>
        {MEALS.map(m => (
          <label key={m}>
            <input type="checkbox" checked={meals.includes(m)} onChange={e => toggleMeal(m, e.target.checked)} /> {m}
          </label>
        ))}
      </div>
      <p className="meta">Only an emergency meal can go in the cycle. With no meal ticked it suits breakfast, lunch or dinner.</p>
      <div className="row-form">
        <label>
          Made from what is left of{' '}
          <select value={after} onChange={e => setAfter(e.target.value)}>
            <option value="">(nothing)</option>
            {sources.map(r => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {after && <p className="meta">In the cycle it always takes the next meal it suits after that recipe, so nothing goes stale.</p>}
      {rows.map((row, i) => {
        const measure = state.needs.find(n => String(n.id) === row.needId)?.measure;
        return (
          <div className="row-form" key={i}>
            <select value={row.needId} onChange={e => change(i, {needId: e.target.value})} aria-label={`Ingredient ${i + 1}`}>
              <option value="">(need)</option>
              {needs.map(n => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              step="any"
              min="0"
              value={row.amount}
              onChange={e => change(i, {amount: e.target.value})}
              placeholder={measure ? `Amount in ${measure}` : 'Amount'}
              aria-label={`Amount of ingredient ${i + 1}`}
            />
            {rows.length > 1 && (
              <button type="button" className="link" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                drop
              </button>
            )}
          </div>
        );
      })}
      <p>
        <button type="button" onClick={() => setRows([...rows, blank])}>
          Another ingredient
        </button>{' '}
        <button type="submit">{recipe ? 'Save recipe' : 'Add recipe'}</button>
        {done && (
          <button type="button" className="link" onClick={done}>
            cancel
          </button>
        )}
      </p>
    </form>
  );

  if (recipe) return <article className="need-block">{form}</article>;
  return (
    <details className="add no-print">
      <summary>Add a recipe</summary>
      {form}
    </details>
  );
}
