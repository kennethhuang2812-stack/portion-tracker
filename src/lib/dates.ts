/** Local-date helpers. Dates are 'YYYY-MM-DD' strings in the device's local time zone. */

const pad = (n: number) => String(n).padStart(2, '0');

export function toLocalDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseLocalDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12); // midday avoids DST edge cases
}

export function addDays(s: string, n: number): string {
  const d = parseLocalDate(s);
  d.setDate(d.getDate() + n);
  return toLocalDate(d);
}

export const today = () => toLocalDate();

export function daysBetween(a: string, b: string): number {
  return Math.round((parseLocalDate(b).getTime() - parseLocalDate(a).getTime()) / 86400000);
}

export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Monday of the week containing s. */
export function weekStart(s: string): string {
  const d = parseLocalDate(s);
  const dow = (d.getDay() + 6) % 7;
  return addDays(s, -dow);
}

export function prettyDate(s: string, ref: string = today()): string {
  const diff = daysBetween(ref, s);
  if (diff === 0) return 'Today';
  if (diff === -1) return 'Yesterday';
  if (diff === 1) return 'Tomorrow';
  return parseLocalDate(s).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function shortDate(s: string): string {
  return parseLocalDate(s).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
}
