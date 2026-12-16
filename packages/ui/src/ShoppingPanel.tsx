import {buyingPlan, type State, shoppingView} from '@lifesilo/core';
import {useState} from 'react';
import type {PanelProps} from './App.tsx';
import {goalLabel, money, qty} from './format.ts';
import {useGoal} from './GoalPicker.tsx';

export function ShoppingPanel({state}: PanelProps) {
  const [goal, picker] = useGoal(state.household.goalDays);
  const view = shoppingView(state, goal);
  return (
    <section>
      <h2>To buy, {goalLabel(view.days)}</h2>
      {picker}
      {!view.rows.length ? (
        <p>Nothing to buy: every need is at its target {goalLabel(view.days)}.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Priority</th>
              <th>Need</th>
              <th className="num">Short {goalLabel(view.days)}</th>
              <th>Any one of these covers it</th>
            </tr>
          </thead>
          <tbody>
            {view.rows.map(r => (
              <tr key={r.need.id}>
                <td>{r.need.priority}</td>
                <td>{r.need.name}</td>
                <td className="num">
                  {qty(r.short)} {r.need.measure}
                </td>
                <td>
                  {r.options.length ? (
                    <ul className="options">
                      {r.options.map(o => (
                        <li key={o.product.id}>
                          {o.packs} x {o.product.name}
                          {o.cost !== null && <span className="cost"> ({money(o.cost)})</span>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <em>No product recorded for this need yet.</em>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {view.rows.length > 0 && <ShopPlan state={state} goal={goal} />}
    </section>
  );
}

/** The shortfall spread over several shops, or filled to a budget per shop. */
function ShopPlan({state, goal}: {state: State; goal: number | null}) {
  const [shops, setShops] = useState('8');
  const [budget, setBudget] = useState('');
  const count = Number(shops);
  const cap = budget === '' ? null : Number(budget);
  const valid = Number.isInteger(count) && count >= 1 && (cap === null || cap > 0);
  const plan = valid ? buyingPlan(state, {days: goal, shops: count, budget: cap}) : null;

  return (
    <>
      <h3>Plan over shops, {goalLabel(goal)}</h3>
      <p className="row-form no-print">
        <label>
          Shops <input type="number" min={1} step={1} value={shops} onChange={e => setShops(e.target.value)} />
        </label>
        <label>
          Budget a shop <input type="number" min={0} step="any" value={budget} placeholder="none" onChange={e => setBudget(e.target.value)} />
        </label>
      </p>
      {!plan ? (
        <p className="error">Shops must be a whole number of at least 1, and a budget more than zero.</p>
      ) : (
        <>
          <p className="meta">
            Each need is bought as one product: the cheapest per unit of its measure, or the largest pack when nothing has a price.
            {cap === null ? ` The packs are split evenly over ${count} shops.` : ` Each shop is filled up to ${money(cap)}.`}
          </p>
          {cap !== null && plan.plan.length > count && (
            <p className="what-if">
              At {money(cap)} a shop this takes {plan.plan.length} shops, not {count}.
            </p>
          )}
          <table>
            <thead>
              <tr>
                <th>Shop</th>
                <th>Buy</th>
                <th className="num">Cost</th>
              </tr>
            </thead>
            <tbody>
              {plan.plan.map(shop => (
                <tr key={shop.n}>
                  <td>{shop.n}</td>
                  <td>
                    <ul className="options">
                      {shop.lines.map(l => (
                        <li key={l.product.id}>
                          {l.packs} x {l.product.name}
                          {l.cost === null && <em> (no price)</em>}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="num">{money(shop.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {plan.noProduct.length > 0 && (
            <p className="meta">No product on record, so not in the plan: {plan.noProduct.map(n => n.name).join(', ')}.</p>
          )}
        </>
      )}
    </>
  );
}
