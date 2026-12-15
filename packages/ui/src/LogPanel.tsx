import type {PanelProps} from './App.tsx';
import {qty} from './format.ts';

const KIND = {buy: 'Bought', use: 'Used', correction: 'Correction', discard: 'Discarded'} as const;

export function LogPanel({state}: PanelProps) {
  const entries = state.log.map((e, i) => ({e, i})).reverse();
  return (
    <section>
      <h2>Log</h2>
      <p>Every buy, use, correction and discard, newest first. Corrections fix the record; they are not counted as use.</p>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>What</th>
            <th>Product</th>
            <th className="num">Packs</th>
            <th>Lot</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(({e, i}) => (
            <tr key={i} className={e.kind}>
              <td>{e.date}</td>
              <td>{KIND[e.kind]}</td>
              <td>{e.product}</td>
              <td className="num">{e.kind === 'correction' && e.qty > 0 ? `+${qty(e.qty)}` : qty(e.qty)}</td>
              <td>{e.lotId ?? ''}</td>
              <td>{e.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
