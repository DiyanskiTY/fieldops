import { Router } from 'express';
import { z } from 'zod';
import { degrees } from '../../lib/fields.js';
import { conflict } from '../../lib/http-error.js';
import { parseBody } from '../../lib/request.js';
import { currentUser, requireRole } from '../auth/require-auth.js';
import { NotOnShiftError } from './location-tracker.js';
import type { Shifts } from './shifts.js';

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
export function createLocationsRouter({ shifts }: { shifts: Shifts }): Router {
  const router = Router();
  router.use('/me/shift', requireRole('technician'));
  router.use('/me/location', requireRole('technician'));

  router.post('/me/shift/start', (req, res) => {
    shifts.start(currentUser(req).id);
    res.status(204).end();
  });

  router.post('/me/shift/stop', (req, res) => {
    shifts.stop(currentUser(req).id);
    res.status(204).end();
  });

  router.put('/me/location', (req, res) => {
    const reading = parseBody(req, LocationReading);
    try {
      shifts.report(currentUser(req).id, reading);
    } catch (error) {
      if (error instanceof NotOnShiftError) throw conflict(error.message);
      throw error;
    }
    res.status(204).end();
  });

  return router;
}
