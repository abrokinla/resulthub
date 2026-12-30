export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return `${Number(value).toFixed(digits)}%`;
}

export function formatScore(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return `${Number(value).toFixed(1)}%`;
}

export function formatCompactMoney(value: number): string {
  const amount = Number.isFinite(value) ? value : 0;
  if (Math.abs(amount) >= 1_000_000) return `₦${(amount / 1_000_000).toFixed(1)}M`;
  if (Math.abs(amount) >= 1_000) return `₦${(amount / 1_000).toFixed(0)}k`;
  return `₦${amount.toFixed(0)}`;
}

export function paceLabel(pace: string): string {
  switch (pace) {
    case 'ahead':
      return 'Ahead of pace';
    case 'on_track':
      return 'On track';
    case 'behind':
      return 'Behind pace';
    case 'not_planned':
      return 'No plan yet';
    default:
      return pace;
  }
}
