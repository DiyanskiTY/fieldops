import type { JobSummary } from '../../core/api/models';
import { startOfDay } from '../../core/dispatch/dispatch-store';

/*
 * Rules for the jobs outstanding from earlier days (DispatchStore.outstanding): when they were
 * due, and when the dispatcher most likely wants to do them instead. Pure.
 */

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * The window a job outstanding from an earlier day is offered when it is rescheduled: the same
 * hours and length on the day the board shows (today, if the board shows an earlier day), or
 * from the next full hour when those hours of today have passed.
 */
export function suggestedWindow(
  job: JobSummary,
  shownDay: Date,
  now: Date,
): { start: Date; end: Date } {
  const today = startOfDay(now);
  const day = shownDay < today ? today : shownDay;
  const was = new Date(job.windowStart);
  const length = new Date(job.windowEnd).getTime() - was.getTime();
  let start = new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    was.getHours(),
    was.getMinutes(),
  );
  if (start < now) {
    start = new Date(now);
    start.setMinutes(0, 0, 0);
    start.setTime(start.getTime() + HOUR_MS);
  }
  return { start, end: new Date(start.getTime() + length) };
}

/** "Yesterday", or "3 days ago": how long ago the job's day was. */
export function dueAgo(job: JobSummary, now: Date): string {
  const due = startOfDay(new Date(job.windowEnd));
  // Rounded: a day across a clock change is 23 or 25 hours long.
  const days = Math.max(1, Math.round((startOfDay(now).getTime() - due.getTime()) / DAY_MS));
  return days === 1 ? 'Yesterday' : `${days} days ago`;
}
