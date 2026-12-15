import {tickList} from '@lifesilo/core';
import {useState} from 'react';
import type {PanelProps} from './App.tsx';
import {goalLabel, qty} from './format.ts';

/**
 * The printable list: one box per pack. Print it and tick boxes as packs are taken, then tick
 * the same boxes here and apply them. Every tick is checked before any is applied.
 */
export function TickSheet({state, today, act}: PanelProps) {
  const list = tickList(state);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const count = ticked.size;

  const toggle = (key: string) =>
    setTicked(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const apply = async () => {
    const ticks: Record<string, number> = {};
    for (const key of ticked) {
      const lotId = key.split(':')[0];
      ticks[lotId] = (ticks[lotId] ?? 0) + 1;
    }
    if (await act({type: 'applyTicks', ticks})) setTicked(new Set());
  };

  return (
    <section className="ticks">
      <h2>Tick list</h2>
      <p>
        Written {today}. Targets {goalLabel(list.days)}. Tick a box when you take a pack out.
      </p>
      <div className="no-print actions">
        <button type="button" onClick={() => window.print()}>
          Print
        </button>
        <button type="button" disabled={!count} onClick={apply}>
          Apply {count} ticked {count === 1 ? 'box' : 'boxes'}
        </button>
        {count > 0 && (
          <button type="button" onClick={() => setTicked(new Set())}>
            Clear ticks
          </button>
        )}
      </div>
      {list.categories.map(c => (
        <div key={c.category} className="category">
          <h3>{c.category}</h3>
          {c.needs.map(n => (
            <div key={n.need.id} className="need">
              <p className="need-head">
                <strong>{n.need.name}</strong> ({qty(n.held)} of {qty(n.target)} {n.need.measure}
                {n.need.location ? `, ${n.need.location}` : ''})
              </p>
              {n.lines.length === 0 && <p className="none">None on hand.</p>}
              <ul>
                {n.lines.flatMap(line => {
                  const date = line.lot.bestBefore ? `, best before ${line.lot.bestBefore}` : '';
                  const boxes = Array.from({length: line.boxes}, (_, i) => {
                    const key = `${line.lot.id}:${i}`;
                    return (
                      <li key={key}>
                        <label>
                          <input type="checkbox" checked={ticked.has(key)} onChange={() => toggle(key)} /> {line.product.name}
                          {date}
                        </label>
                      </li>
                    );
                  });
                  if (line.part > 0) {
                    boxes.push(
                      <li key={`${line.lot.id}:part`} className="part">
                        part pack: {qty(line.part)} of {line.product.name}
                        {date}
                      </li>,
                    );
                  }
                  return boxes;
                })}
              </ul>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}
