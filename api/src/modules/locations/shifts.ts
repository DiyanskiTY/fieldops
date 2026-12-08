import type { LiveUpdates } from '../realtime/live-updates.js';
import type { LocationTracker } from './location-tracker.js';

/*
 * Technicians' shifts and positions as everything outside this folder changes them: a phone over
 * HTTP (locations.router.ts) and the demo's simulated technicians (modules/simulator). The tracker
 * keeps them in memory (ADR 4); the open dashboards are told of every change, and of nothing
 * that did not change.
 */

/** A phone's reading of where it is. */
export interface Reading {
  lat: number;
  lng: number;
  /** Accuracy radius in metres, as the phone reports it. */
  accuracy?: number | null;
}

export interface Shifts {
  /** Starts the technician's shift; one already on stays as it is. */
  start(technicianId: number): void;
  /** Ends the shift and forgets the position. */
  stop(technicianId: number): void;
  /** The technician's position now. Throws NotOnShiftError off shift. */
  report(technicianId: number, reading: Reading): void;
}

export function createShifts(tracker: LocationTracker, live: LiveUpdates): Shifts {
  return {
    start(technicianId) {
      if (tracker.get(technicianId).onShift) return;
      tracker.startShift(technicianId);
      live.shiftChanged(technicianId, true);
    },

    stop(technicianId) {
      if (!tracker.get(technicianId).onShift) return;
      tracker.stopShift(technicianId);
      live.shiftChanged(technicianId, false);
    },

    report(technicianId, reading) {
      live.technicianMoved(technicianId, tracker.report(technicianId, reading));
    },
  };
}

/**
 * The public demo's phones: visitors share one technician account, so a phone's position would
 * show its owner to everyone signed in as the dispatcher. Their shifts count; their positions
 * are taken and not kept. The simulated technicians move through the Shifts this wraps.
 */
export function keepNoPhonePositions(shifts: Shifts): Shifts {
  return {
    start: (technicianId) => shifts.start(technicianId),
    stop: (technicianId) => shifts.stop(technicianId),
    report: () => undefined,
  };
}
