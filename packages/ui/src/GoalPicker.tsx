import {type ReactElement, useState} from 'react';

/**
 * Chooses the goal a view is shown at. The saved goal is the default; any other number is a
 * what-if for this view only and is never saved.
 */
export function useGoal(saved: number | null): [number | null, ReactElement] {
  const [whatIf, setWhatIf] = useState('');
  const parsed = Number(whatIf);
  const goal = whatIf !== '' && Number.isInteger(parsed) && parsed > 0 ? parsed : saved;
  const picker = (
    <label className="goal no-print">
      Show at{' '}
      <input
        type="number"
        min={1}
        step={1}
        placeholder={saved === null ? 'days' : String(saved)}
        value={whatIf}
        onChange={e => setWhatIf(e.target.value)}
        aria-label="Days of cover to show"
      />{' '}
      days
      {goal !== saved && <span className="what-if"> (what-if: the saved goal is {saved === null ? 'not set' : `${saved} days`})</span>}
    </label>
  );
  return [goal, picker];
}
