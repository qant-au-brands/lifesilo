import {shoppingView} from '@lifesilo/core';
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
    </section>
  );
}
