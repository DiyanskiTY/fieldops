import { Router } from 'express';
import type { Knex } from 'knex';
import { requireRole } from '../auth/require-auth.js';
import { activeUsers, toUserDto, type UserDto } from '../auth/users.js';
import type { LocationTracker } from '../locations/location-tracker.js';

export interface TechnicianDto extends UserDto {
  onShift: boolean;
  /** The last position while on shift; null off shift or once it is stale. */
  position: { lat: number; lng: number; accuracy: number | null; at: string } | null;
}

/** GET /technicians: the active technicians, by name, with their shift and last position. */
export function createTechniciansRouter({
  db,
  locations,
}: {
  db: Knex;
  locations: LocationTracker;
}): Router {
  const router = Router();
  router.get('/technicians', requireRole('dispatcher'), async (_req, res) => {
    const rows = await activeUsers(db).where({ role: 'technician' }).orderBy('name');
    const data: TechnicianDto[] = rows.map((row) => {
      const { onShift, position } = locations.get(row.id);
      return {
        ...toUserDto(row),
        onShift,
        position: position && { ...position, at: position.at.toISOString() },
      };
    });
    res.json({ data });
  });
  return router;
}
