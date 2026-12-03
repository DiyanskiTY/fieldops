import { Router } from 'express';
import { z } from 'zod';
import { degrees } from '../../lib/fields.js';
import { conflict } from '../../lib/http-error.js';
import { parseBody } from '../../lib/request.js';
import { currentUser, requireRole } from '../auth/require-auth.js';
import type { LiveUpdates } from '../realtime/live-updates.js';
import { NotOnShiftError, type LocationTracker } from './location-tracker.js';

export const LocationReading = z.strictObject({
  lat: degrees(90),
  lng: degrees(180),
  accuracy: z
    .number({ error: 'must be a number of metres' })
    .min(0, { error: 'must be a number of metres' })
    .max(100_000, { error: 'must be a number of metres' })
    .nullable()
    .optional()
    .meta({ description: 'Accuracy radius in metres, as the phone reports it.' }),
});

/** A technician's own shift and position: technicians only. */
export function createLocationsRouter({
  locations,
  live,
}: {
  locations: LocationTracker;
  live: LiveUpdates;
}): Router {
  const router = Router();
  router.use('/me/shift', requireRole('technician'));
  router.use('/me/location', requireRole('technician'));

  router.post('/me/shift/start', (req, res) => {
    const { id } = currentUser(req);
    locations.startShift(id);
    live.shiftChanged(id, true);
    res.status(204).end();
  });

  router.post('/me/shift/stop', (req, res) => {
    const { id } = currentUser(req);
    locations.stopShift(id);
    live.shiftChanged(id, false);
    res.status(204).end();
  });

  router.put('/me/location', (req, res) => {
    const { id } = currentUser(req);
    const reading = parseBody(req, LocationReading);
    try {
      live.technicianMoved(id, locations.report(id, reading));
    } catch (error) {
      if (error instanceof NotOnShiftError) throw conflict(error.message);
      throw error;
    }
    res.status(204).end();
  });

  return router;
}
