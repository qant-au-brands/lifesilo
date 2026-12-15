import type {Action, State} from '@lifesilo/core';

export interface Loaded {
  state: State;
  today: string;
}

async function call(route: string, init?: RequestInit): Promise<Loaded> {
  const res = await fetch(route, init);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `request failed (${res.status})`);
  return body as Loaded;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: {'content-type': 'application/json'},
  body: JSON.stringify(body),
});

export const loadState = () => call('/api/state');
export const sendAction = (action: Action) => call('/api/actions', json(action));
export const importRecord = (record: unknown) => call('/api/import', json(record));
