import { describe, expect, it } from 'vitest';
import { addDays, zonedDay, zonedTime } from '../../src/lib/zoned-time.js';

const SOFIA = 'Europe/Sofia';

describe('zonedTime', () => {
  it('places a wall-clock time in winter time (UTC+2)', () => {
    expect(zonedTime('2026-12-03', 9, 30, SOFIA).toISOString()).toBe('2026-12-03T07:30:00.000Z');
  });

  it('places a wall-clock time in summer time (UTC+3)', () => {
    expect(zonedTime('2026-07-15', 9, 0, SOFIA).toISOString()).toBe('2026-07-15T06:00:00.000Z');
  });

  it('gets both sides of the spring change right (29 March 2026, 03:00 → 04:00)', () => {
    expect(zonedTime('2026-03-28', 9, 0, SOFIA).toISOString()).toBe('2026-03-28T07:00:00.000Z');
    expect(zonedTime('2026-03-29', 9, 0, SOFIA).toISOString()).toBe('2026-03-29T06:00:00.000Z');
  });

  it('gets both sides of the autumn change right (25 October 2026, 04:00 → 03:00)', () => {
    expect(zonedTime('2026-10-24', 9, 0, SOFIA).toISOString()).toBe('2026-10-24T06:00:00.000Z');
    expect(zonedTime('2026-10-25', 9, 0, SOFIA).toISOString()).toBe('2026-10-25T07:00:00.000Z');
  });

  it('works for a zone on UTC', () => {
    expect(zonedTime('2026-12-03', 9, 0, 'UTC').toISOString()).toBe('2026-12-03T09:00:00.000Z');
  });
});

describe('zonedDay', () => {
  it("is the zone's calendar day, not UTC's", () => {
    // 23:30 UTC on 2 December is already 3 December in Sofia.
    expect(zonedDay(new Date('2026-12-02T23:30:00Z'), SOFIA)).toBe('2026-12-03');
    expect(zonedDay(new Date('2026-12-02T21:30:00Z'), SOFIA)).toBe('2026-12-02');
  });
});

describe('addDays', () => {
  it.each([
    ['2026-12-31', 1, '2027-01-01'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2026-03-29', 1, '2026-03-30'],
  ] as const)('%s %+d → %s', (day, days, expected) => {
    expect(addDays(day, days)).toBe(expected);
  });
});
