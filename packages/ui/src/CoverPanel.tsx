import {coverView, useFirstView} from '@lifesilo/core';
import type {PanelProps} from './App.tsx';
import {days, qty} from './format.ts';

export function CoverPanel({state}: PanelProps) {
  const {rated, unrated} = coverView(state);
  const first = useFirstView(state);
  return (
    <section>
      <h2>How long the stock lasts</h2>
      <p>Days each need lasts at its daily use, fewest first.</p>
      <table>
        <thead>
          <tr>
            <th>Need</th>
            <th className="num">Held</th>
            <th className="num">Used a day</th>
            <th className="num">Days</th>
          </tr>
        </thead>
        <tbody>
          {rated.map(r => (
            <tr key={r.need.id}>
              <td>{r.need.name}</td>
              <td className="num">
                {qty(r.held)} {r.need.measure}
              </td>
              <td className="num">
                {qty(r.need.perDay!)} {r.need.measure}
              </td>
              <td className="num">{days(r.days)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {unrated.length > 0 && <p>No daily use recorded, so no days figure: {unrated.map(n => n.name).join(', ')}.</p>}

      <h2>Use first</h2>
      {first.length ? (
        <table>
          <thead>
            <tr>
              <th>Best before</th>
              <th>Product</th>
              <th>Need</th>
              <th className="num">Packs</th>
            </tr>
          </thead>
          <tbody>
            {first.map(r => (
              <tr key={r.lot.id}>
                <td>{r.lot.bestBefore}</td>
                <td>{r.product.name}</td>
                <td>{r.need.name}</td>
                <td className="num">{qty(r.lot.qty)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>No lot has a best-before date recorded.</p>
      )}
    </section>
  );
}
