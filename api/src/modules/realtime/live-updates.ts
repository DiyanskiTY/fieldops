import type { JobChange } from '../jobs/jobs.js';
import type { Position } from '../locations/location-tracker.js';

/*
 * What the API tells open dashboards and apps the moment it happens. Socket.IO in the
 * running server (socket-hub.ts); nothing (noLive) where no one listens, as in most tests.
 */

export interface LiveUpdates {
  jobChanged(change: JobChange): void;
  technicianMoved(technicianId: number, position: Position): void;
  shiftChanged(technicianId: number, onShift: boolean): void;
}

export const noLive: LiveUpdates = {
  jobChanged: () => undefined,
  technicianMoved: () => undefined,
  shiftChanged: () => undefined,
};
