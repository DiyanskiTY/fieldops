import { describe, expect, it } from 'vitest';
import type { JobChange } from '../../src/modules/jobs/jobs.js';
import {
  createLocationTracker,
  NotOnShiftError,
  type Position,
} from '../../src/modules/locations/location-tracker.js';
import { createShifts, keepNoPhonePositions } from '../../src/modules/locations/shifts.js';
import type { LiveUpdates } from '../../src/modules/realtime/live-updates.js';

/** Shifts on a real tracker, recording what the dashboards are told. */
function shiftsWithLive() {
  const told: string[] = [];
  const live: LiveUpdates = {
    jobChanged: (change: JobChange) => told.push(`job ${change.job.id}`),
    technicianMoved: (id: number, position: Position) =>
      told.push(`moved ${id} ${position.lat},${position.lng}`),
    shiftChanged: (id: number, onShift: boolean) =>
      told.push(`shift ${id} ${onShift ? 'on' : 'off'}`),
  };
  const tracker = createLocationTracker();
  return { shifts: createShifts(tracker, live), tracker, told };
}

const HERE = { lat: 42.4257, lng: 25.6345, accuracy: 12 };

describe('shifts', () => {
  it('tells the dashboards when a shift starts and ends, once each', () => {
    const { shifts, tracker, told } = shiftsWithLive();
    shifts.start(7);
    shifts.start(7);
    expect(tracker.get(7).onShift).toBe(true);

    shifts.stop(7);
    shifts.stop(7);
    expect(tracker.get(7).onShift).toBe(false);
    expect(told).toEqual(['shift 7 on', 'shift 7 off']);
  });

  it('tells the dashboards every position during a shift', () => {
    const { shifts, tracker, told } = shiftsWithLive();
    shifts.start(7);
    shifts.report(7, HERE);
    shifts.report(7, { lat: 42.43, lng: 25.64 });
    expect(tracker.get(7).position).toMatchObject({ lat: 42.43, lng: 25.64, accuracy: null });
    expect(told).toEqual(['shift 7 on', 'moved 7 42.4257,25.6345', 'moved 7 42.43,25.64']);
  });

  it('refuses a position off shift and tells no one', () => {
    const { shifts, told } = shiftsWithLive();
    expect(() => shifts.report(7, HERE)).toThrow(NotOnShiftError);
    expect(told).toEqual([]);
  });

  it('says whether a technician is on shift', () => {
    const { shifts } = shiftsWithLive();
    shifts.start(7);
    expect(shifts.onShift(7)).toBe(true);
    expect(shifts.onShift(8)).toBe(false);
  });

  it('in the demo, takes the positions phones send and keeps none (visitors share one account)', () => {
    const { shifts, tracker, told } = shiftsWithLive();
    const fromPhones = keepNoPhonePositions(shifts);
    fromPhones.start(7);
    fromPhones.report(7, HERE);
    expect(tracker.get(7)).toMatchObject({ onShift: true, position: null });
    expect(told).toEqual(['shift 7 on']);
  });

  it('in the demo too, refuses a position off shift, so a phone starts its shift again after a restart', () => {
    const { shifts, told } = shiftsWithLive();
    const fromPhones = keepNoPhonePositions(shifts);
    expect(() => fromPhones.report(8, HERE)).toThrow(NotOnShiftError);
    expect(told).toEqual([]);
  });
});
