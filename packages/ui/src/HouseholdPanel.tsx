import {type ChangeEvent, type FormEvent, useState} from 'react';
import type {PanelProps} from './App.tsx';
import {importRecord} from './api.ts';

export function HouseholdPanel({state, act, replaced}: PanelProps) {
  const h = state.household;
  const [message, setMessage] = useState<string | null>(null);

  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const goal = String(f.get('goalDays') ?? '').trim();
    const pets = String(f.get('pets') ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(s => {
        const m = /^(\d+)\s+(.+)$/.exec(s);
        return m ? {count: Number(m[1]), kind: m[2]} : {count: 1, kind: s};
      });
    const ok = await act({
      type: 'setHousehold',
      name: String(f.get('name') ?? ''),
      people: Number(f.get('people')),
      pets,
      goalDays: goal === '' ? null : Number(goal),
    });
    setMessage(ok ? 'Saved.' : null);
  };

  const load = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!confirm(`Replace the whole record with ${file.name}? Export the current one first if you want to keep it.`)) return;
    try {
      replaced(await importRecord(JSON.parse(await file.text())));
      setMessage(`Imported ${file.name}.`);
    } catch (error) {
      setMessage(`Not imported: ${(error as Error).message}`);
    }
  };

  return (
    <section>
      <h2>Household</h2>
      <form onSubmit={save} className="stack-form" key={JSON.stringify(h)}>
        <label>
          Name <input name="name" defaultValue={h.name} required />
        </label>
        <label>
          People <input name="people" type="number" min="0" step="1" defaultValue={h.people} />
        </label>
        <label>
          Pets <input name="pets" defaultValue={h.pets.map(p => `${p.count} ${p.kind}`).join(', ')} placeholder="2 dog, 2 cat" />
        </label>
        <label>
          Goal in days of cover <input name="goalDays" type="number" min="1" step="1" defaultValue={h.goalDays ?? ''} placeholder="none" />
        </label>
        <button type="submit">Save</button>
      </form>

      <h2>Back up and move</h2>
      <p>The record is one JSON file. Export it to keep a copy or move it to another machine.</p>
      <p className="actions">
        <a className="button" href="/api/export">
          Export the record
        </a>
        <label className="button">
          Import a record <input type="file" accept="application/json,.json" onChange={load} hidden />
        </label>
      </p>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
