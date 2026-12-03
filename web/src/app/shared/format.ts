/*
 * Dates and times as the dashboard shows them, in the browser's time zone (the dispatcher's own),
 * with a 24-hour clock.
 */

const TIME = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const SHORT_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const LONG_DAY = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** "09:00–11:00", or "10 Mar 22:00 – 11 Mar 02:00" across midnight. */
export function formatWindow(start: string, end: string): string {
  const from = new Date(start);
  const to = new Date(end);
  return sameDay(from, to)
    ? `${TIME.format(from)}–${TIME.format(to)}`
    : `${SHORT_DATE.format(from)} ${TIME.format(from)} – ${SHORT_DATE.format(to)} ${TIME.format(to)}`;
}

/** "10 Mar, 09:00–11:00": a window with its day. */
export function formatWindowWithDay(start: string, end: string): string {
  const from = new Date(start);
  return sameDay(from, new Date(end))
    ? `${SHORT_DATE.format(from)}, ${formatWindow(start, end)}`
    : formatWindow(start, end);
}

/** "10 Mar 2026, 09:05" */
export function formatDateTime(value: string): string {
  return DATE_TIME.format(new Date(value));
}

/** "Tuesday, 10 March 2026" */
export function formatDay(day: Date): string {
  return LONG_DAY.format(day);
}

/** "just now", "5 min ago", "2 h ago" */
export function timeAgo(value: string, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} h ago`;
}
