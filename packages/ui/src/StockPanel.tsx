import {stockView} from '@lifesilo/core';
import type {PanelProps} from './App.tsx';
import {days, goalLabel, qty} from './format.ts';
import {useGoal} from './GoalPicker.tsx';

export function StockPanel({state}: PanelProps) {
  const [goal, picker] = useGoal(state.household.goalDays);
  const view = stockView(state, goal);
  if (!view.rows.length) return <p>Nothing recorded yet. Add needs and products under Manage, or load the sample household.</p>;
  return (
    <section>
      <h2>Stock against target, {goalLabel(view.days)}</h2>
      {picker}
      <table>
        <thead>
          <tr>
            <th>Category</th>
            <th>Need</th>
            <th className="num">Held</th>
            <th className="num">Target {goalLabel(view.days)}</th>
            <th className="num">Short {goalLabel(view.days)}</th>
            <th className="num">Days of cover</th>
            <th>Earliest best-before</th>
            <th>Held as</th>
          </tr>
        </thead>
        <tbody>
          {view.rows.map(r => (
            <tr key={r.need.id} className={r.short > 0 ? 'short' : ''}>
              <td>{r.need.category}</td>
              <td>{r.need.name}</td>
              <td className="num">
                {qty(r.held)} {r.need.measure}
              </td>
              <td className="num">{qty(r.target)}</td>
              <td className="num">{r.short > 0 ? qty(r.short) : ''}</td>
              <td className="num">{days(r.cover)}</td>
              <td>{r.earliestBestBefore ?? ''}</td>
              <td className="held-as">
                {r.products
                  .filter(p => p.packs > 0)
                  .map(p => `${qty(p.packs)} x ${p.product.name}`)
                  .join(', ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
