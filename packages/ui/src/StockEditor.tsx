import {fromMenu, lotsOf, type Need, type Priority, type Product, productsOf, useOrder} from '@lifesilo/core';
import {type FormEvent, useState} from 'react';
import type {PanelProps} from './App.tsx';
import {money, qty} from './format.ts';

/** Reads a form's named fields as text. */
function fields(event: FormEvent<HTMLFormElement>): Record<string, string> {
  event.preventDefault();
  return Object.fromEntries([...new FormData(event.currentTarget)].map(([k, v]) => [k, String(v).trim()]));
}

const numOrNull = (v: string) => (v === '' ? null : Number(v));

/** Adding, buying, using and correcting: every change to the stock. */
export function StockEditor(props: PanelProps) {
  const {state, act} = props;
  const needs = [...state.needs].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

  const addNeed = async (e: FormEvent<HTMLFormElement>) => {
    const form = e.currentTarget;
    const f = fields(e);
    const ok = await act({
      type: 'addNeed',
      need: {
        name: f.name,
        category: f.category,
        measure: f.measure,
        perDay: numOrNull(f.perDay),
        fixedTarget: numOrNull(f.fixedTarget),
        priority: Number(f.priority) as Priority,
        location: f.location || null,
      },
    });
    if (ok) form.reset();
  };

  return (
    <section>
      <h2>Manage stock</h2>
      <details className="add">
        <summary>Add a need</summary>
        <form onSubmit={addNeed} className="row-form">
          <input name="name" placeholder="Name, e.g. Water" required />
          <input name="category" placeholder="Category" list="categories" required />
          <input name="measure" placeholder="Measure: L, g, tin" required />
          <input name="perDay" type="number" step="any" min="0" placeholder="Used a day" />
          <input name="fixedTarget" type="number" step="any" min="0" placeholder="Fixed target" />
          <select name="priority" defaultValue="2" aria-label="Priority">
            <option value="1">Priority 1</option>
            <option value="2">Priority 2</option>
            <option value="3">Priority 3</option>
          </select>
          <input name="location" placeholder="Location" />
          <button type="submit">Add need</button>
        </form>
        <datalist id="categories">
          {[...new Set(state.needs.map(n => n.category))].map(c => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </details>
      {needs.map(need => (
        <NeedBlock key={need.id} need={need} {...props} />
      ))}
    </section>
  );
}

function NeedBlock({need, state, act}: PanelProps & {need: Need}) {
  const products = productsOf(state, need);
  const [useAmount, setUseAmount] = useState('');

  const addProduct = async (e: FormEvent<HTMLFormElement>) => {
    const form = e.currentTarget;
    const f = fields(e);
    if (await act({type: 'addProduct', product: {needId: need.id, name: f.name, size: Number(f.size), price: numOrNull(f.price)}})) form.reset();
  };

  const useNeed = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (await act({type: 'useNeed', needId: need.id, amount: Number(useAmount)})) setUseAmount('');
  };

  return (
    <article className="need-block">
      <h3>
        {need.name} <span className="meta">({need.category}, in {need.measure}{need.perDay ? `, ${qty(need.perDay)} a day${fromMenu(state, need) ? ' from the menu' : ''}` : ''}
        {need.fixedTarget !== null ? `, fixed target ${qty(need.fixedTarget)}` : ''}, priority {need.priority})</span>
      </h3>
      {products.length > 0 && (
        <form onSubmit={useNeed} className="row-form">
          <input
            type="number"
            step="any"
            min="0"
            value={useAmount}
            onChange={e => setUseAmount(e.target.value)}
            placeholder={`Amount in ${need.measure}`}
            aria-label={`Amount of ${need.name} used`}
            required
          />
          <button type="submit">Use {need.measure}, earliest best-before first</button>
        </form>
      )}
      {products.map(p => (
        <ProductBlock key={p.id} product={p} need={need} state={state} act={act} />
      ))}
      <form onSubmit={addProduct} className="row-form">
        <input name="name" placeholder="Product, e.g. Water 1.5 L bottle" required />
        <input name="size" type="number" step="any" min="0" placeholder={`Size in ${need.measure}`} required />
        <input name="price" type="number" step="any" min="0" placeholder="Price" />
        <button type="submit">Add product</button>
      </form>
    </article>
  );
}

function ProductBlock({product, need, state, act}: Pick<PanelProps, 'state' | 'act'> & {product: Product; need: Need}) {
  const lots = lotsOf(state, product).sort(useOrder);

  const buy = async (e: FormEvent<HTMLFormElement>) => {
    const form = e.currentTarget;
    const f = fields(e);
    const ok = await act({
      type: 'buy',
      productId: product.id,
      qty: Number(f.qty),
      bestBefore: f.bestBefore || null,
      ...(f.price !== '' ? {price: Number(f.price)} : {}),
    });
    if (ok) form.reset();
  };

  const use = async (e: FormEvent<HTMLFormElement>) => {
    const form = e.currentTarget;
    const f = fields(e);
    if (await act({type: 'use', productId: product.id, qty: Number(f.qty)})) form.reset();
  };

  const correct = (lotId: number, current: number) => {
    const value = prompt(`How many packs are really in lot ${lotId}? It holds ${qty(current)} on record.`);
    if (value === null) return;
    const note = prompt('Why is the record wrong? (kept in the log)');
    if (note === null) return;
    void act({type: 'correct', lotId, qty: Number(value), note});
  };

  const discard = (lotId: number) => {
    const value = prompt('How many packs to discard (thrown out, given away)?', '1');
    if (value === null) return;
    void act({type: 'discard', lotId, qty: Number(value), note: prompt('Note (optional)') ?? ''});
  };

  const remove = () => {
    if (confirm(`Remove ${product.name}?`)) void act({type: 'removeProduct', id: product.id});
  };

  return (
    <div className="product">
      <p>
        <strong>{product.name}</strong>: {qty(product.size)} {need.measure} a pack
        {product.price !== null && `, ${money(product.price)} each`}
        {lots.length === 0 && (
          <button type="button" className="link" onClick={remove}>
            remove
          </button>
        )}
      </p>
      {lots.length > 0 && (
        <table className="lots">
          <thead>
            <tr>
              <th>Lot</th>
              <th className="num">Packs</th>
              <th>Best before</th>
              <th>Bought</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lots.map(l => (
              <tr key={l.id}>
                <td>{l.id}</td>
                <td className="num">{qty(l.qty)}</td>
                <td>{l.bestBefore ?? ''}</td>
                <td>{l.bought}</td>
                <td>
                  <button type="button" className="link" onClick={() => correct(l.id, l.qty)}>
                    correct
                  </button>
                  <button type="button" className="link" onClick={() => discard(l.id)}>
                    discard
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form onSubmit={buy} className="row-form">
        <input name="qty" type="number" step="any" min="0" placeholder="Packs" required aria-label={`Packs of ${product.name} bought`} />
        <input name="bestBefore" placeholder="Best before YYYY-MM(-DD)" pattern="\d{4}-\d{2}(-\d{2})?" />
        <input name="price" type="number" step="any" min="0" placeholder="Price paid" />
        <button type="submit">Buy</button>
      </form>
      {lots.length > 0 && (
        <form onSubmit={use} className="row-form">
          <input name="qty" type="number" step="any" min="0" placeholder="Packs" required aria-label={`Packs of ${product.name} used`} />
          <button type="submit">Use packs</button>
        </form>
      )}
    </div>
  );
}
