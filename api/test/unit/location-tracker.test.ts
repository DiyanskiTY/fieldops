import { describe, expect, it } from 'vitest';
import {
  createLocationTracker,
  NotOnShiftError,
} from '../../src/modules/locations/location-tracker.js';

const MINUTE = 60_000;

/** A tracker on a clock the test moves by hand. */
function trackerAt(start = '2026-12-03T08:00:00Z') {
  let now = new Date(start).getTime();
  const tracker = createLocationTracker({ now: () => new Date(now), staleAfterMs: 10 * MINUTE });
  return { tracker, advance: (ms: number) => (now += ms) };
}

const STARA_ZAGORA = { lat: 42.4257, lng: 25.6345, accuracy: 12 };

describe('location tracker', () => {
  it('refuses a position from a technician who is not on shift', () => {
    const { tracker } = trackerAt();
    expect(() => tracker.report(7, STARA_ZAGORA)).toThrow(NotOnShiftError);
    expect(tracker.get(7)).toEqual({ technicianId: 7, onShift: false, position: null });
  });

  it('keeps the last position during a shift, stamped with the server time', () => {
    const { tracker, advance } = trackerAt();
    tracker.startShift(7);
    expect(tracker.get(7)).toEqual({ technicianId: 7, onShift: true, position: null });

    tracker.report(7, STARA_ZAGORA);
    advance(MINUTE);
    const second = tracker.report(7, { lat: 42.43, lng: 25.64 });
    expect(second).toEqual({
      lat: 42.43,
      lng: 25.64,
      accuracy: null,
      at: new Date('2026-12-03T08:01:00Z'),
    });
    expect(tracker.get(7).position).toEqual(second);
  });

  it('forgets the position when the shift ends, and a new shift starts without one', () => {
    const { tracker } = trackerAt();
    tracker.startShift(7);
    tracker.report(7, STARA_ZAGORA);
    tracker.stopShift(7);
    expect(tracker.get(7)).toEqual({ technicianId: 7, onShift: false, position: null });
    tracker.startShift(7);
    expect(tracker.get(7).position).toBeNull();
  });

  it('hides a position once it is older than staleAfterMs, but keeps the shift on', () => {
    const { tracker, advance } = trackerAt();
    tracker.startShift(7);
    tracker.report(7, STARA_ZAGORA);
    advance(10 * MINUTE);
    expect(tracker.get(7).position).not.toBeNull();
    advance(1);
    expect(tracker.get(7)).toEqual({ technicianId: 7, onShift: true, position: null });
  });

  it('starting a shift twice keeps the position it already has', () => {
    const { tracker } = trackerAt();
    tracker.startShift(7);
    tracker.report(7, STARA_ZAGORA);
    tracker.startShift(7);
    expect(tracker.get(7).position).toMatchObject({ lat: STARA_ZAGORA.lat });
  });

  it('lists the technicians on shift by id, each on their own', () => {
    const { tracker } = trackerAt();
    tracker.startShift(9);
    tracker.startShift(3);
    tracker.startShift(5);
    tracker.report(3, STARA_ZAGORA);
    tracker.stopShift(5);
    expect(tracker.snapshot()).toEqual([
      { technicianId: 3, onShift: true, position: expect.objectContaining({ lat: 42.4257 }) },
      { technicianId: 9, onShift: true, position: null },
    ]);
  });

  it('stopping a shift that is not on does nothing', () => {
    const { tracker } = trackerAt();
    expect(() => tracker.stopShift(7)).not.toThrow();
    expect(tracker.snapshot()).toEqual([]);
  });
});
