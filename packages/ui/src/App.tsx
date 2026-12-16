import type {Action, State} from '@lifesilo/core';
import {useCallback, useEffect, useState} from 'react';
import {loadState, type Loaded, sendAction} from './api.ts';
import {CoverPanel} from './CoverPanel.tsx';
import {HouseholdPanel} from './HouseholdPanel.tsx';
import {LogPanel} from './LogPanel.tsx';
import {MenuPanel} from './MenuPanel.tsx';
import {ShoppingPanel} from './ShoppingPanel.tsx';
import {StockEditor} from './StockEditor.tsx';
import {StockPanel} from './StockPanel.tsx';
import {TickSheet} from './TickSheet.tsx';

const TABS = ['Stock', 'To buy', 'Cover', 'Menu', 'Tick list', 'Manage', 'Household', 'Log'] as const;
type Tab = (typeof TABS)[number];

export interface PanelProps {
  state: State;
  today: string;
  /** Sends one action; resolves true when the server accepted it. */
  act: (action: Action) => Promise<boolean>;
  replaced: (loaded: Loaded) => void;
}

function initialTab(): Tab {
  const hash = decodeURIComponent(location.hash.slice(1));
  return (TABS as readonly string[]).includes(hash) ? (hash as Tab) : 'Stock';
}

export function App() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(initialTab);

  useEffect(() => {
    loadState().then(setLoaded, e => setError(String(e.message ?? e)));
  }, []);

  const act = useCallback(async (action: Action) => {
    try {
      setLoaded(await sendAction(action));
      setError(null);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }, []);

  const choose = (next: Tab) => {
    setTab(next);
    history.replaceState(null, '', `#${encodeURIComponent(next)}`);
  };

  if (!loaded) return <main className="page">{error ? <p className="error">{error}</p> : <p>Loading…</p>}</main>;
  const props: PanelProps = {state: loaded.state, today: loaded.today, act, replaced: setLoaded};

  return (
    <main className="page">
      <header className="top no-print">
        <h1>LifeSilo</h1>
        <span className="household">{loaded.state.household.name}</span>
        <nav className="tabs" aria-label="Views">
          {TABS.map(t => (
            <button key={t} type="button" className={t === tab ? 'active' : ''} onClick={() => choose(t)}>
              {t}
            </button>
          ))}
        </nav>
      </header>
      {error && (
        <p className="error no-print" role="alert">
          {error} <button type="button" onClick={() => setError(null)}>Dismiss</button>
        </p>
      )}
      {tab === 'Stock' && <StockPanel {...props} />}
      {tab === 'To buy' && <ShoppingPanel {...props} />}
      {tab === 'Cover' && <CoverPanel {...props} />}
      {tab === 'Menu' && <MenuPanel {...props} />}
      {tab === 'Tick list' && <TickSheet {...props} />}
      {tab === 'Manage' && <StockEditor {...props} />}
      {tab === 'Household' && <HouseholdPanel {...props} />}
      {tab === 'Log' && <LogPanel {...props} />}
    </main>
  );
}
