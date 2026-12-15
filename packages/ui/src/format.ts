/** A quantity with at most two decimals and no trailing zeros: 1.5, 29, 0.85. */
export function qty(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export function days(value: number | null): string {
  if (value === null) return '';
  return value < 10 ? value.toFixed(1) : value.toFixed(0);
}

export function money(value: number | null): string {
  return value === null ? '' : value.toFixed(2);
}

/** "at 7 days", the label every target and shortfall carries. */
export function goalLabel(goal: number | null): string {
  return goal === null ? 'no goal set: fixed targets' : `at ${goal} days`;
}
