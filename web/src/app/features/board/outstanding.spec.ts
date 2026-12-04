import { jobSummary } from '../../testing/fixtures';
import { dueAgo, suggestedWindow } from './outstanding';

// A two-hour job of Sunday 8 March 2026, 09:00–11:00 local time.
const JOB = jobSummary({
  windowStart: new Date(2026, 2, 8, 9, 0).toISOString(),
  windowEnd: new Date(2026, 2, 8, 11, 0).toISOString(),
});
const TUESDAY = new Date(2026, 2, 10);

describe('suggestedWindow', () => {
  it('offers the same hours on the day shown', () => {
    const tomorrow = new Date(2026, 2, 11);
    expect(suggestedWindow(JOB, tomorrow, new Date(2026, 2, 10, 14, 20))).toEqual({
      start: new Date(2026, 2, 11, 9, 0),
      end: new Date(2026, 2, 11, 11, 0),
    });
  });

  it('offers today when the board shows an earlier day', () => {
    expect(suggestedWindow(JOB, new Date(2026, 2, 8), new Date(2026, 2, 10, 7, 45))).toEqual({
      start: new Date(2026, 2, 10, 9, 0),
      end: new Date(2026, 2, 10, 11, 0),
    });
  });

  it('starts at the next full hour when those hours of today have passed', () => {
    expect(suggestedWindow(JOB, TUESDAY, new Date(2026, 2, 10, 14, 20))).toEqual({
      start: new Date(2026, 2, 10, 15, 0),
      end: new Date(2026, 2, 10, 17, 0),
    });
  });
});

describe('dueAgo', () => {
  it('says how many days ago the job was due', () => {
    expect(dueAgo(JOB, new Date(2026, 2, 9, 8, 0))).toBe('Yesterday');
    expect(dueAgo(JOB, new Date(2026, 2, 10, 23, 59))).toBe('2 days ago');
  });

  it('counts days, not hours, across the clock change', () => {
    // Clocks go forward on Sunday 29 March 2026 in the EU (a 23-hour day).
    const beforeChange = jobSummary({
      windowStart: new Date(2026, 2, 28, 9, 0).toISOString(),
      windowEnd: new Date(2026, 2, 28, 11, 0).toISOString(),
    });
    expect(dueAgo(beforeChange, new Date(2026, 2, 30, 0, 30))).toBe('2 days ago');
  });
});
