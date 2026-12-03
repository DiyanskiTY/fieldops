import { Router } from 'express';
import type { Knex } from 'knex';
import { requireRole } from '../auth/require-auth.js';
import { activeUsers, toUserDto, type UserDto } from '../auth/users.js';

export type TechnicianDto = UserDto;

/** GET /technicians: the active technicians a dispatcher can assign jobs to, by name. */
export function createTechniciansRouter({ db }: { db: Knex }): Router {
  const router = Router();
  router.get('/technicians', requireRole('dispatcher'), async (_req, res) => {
    const rows = await activeUsers(db).where({ role: 'technician' }).orderBy('name');
    const data: TechnicianDto[] = rows.map(toUserDto);
    res.json({ data });
  });
  return router;
}
