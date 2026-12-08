import { Router, type RequestHandler } from 'express';
import type { Knex } from 'knex';
import { z } from 'zod';
import type { DemoConfig } from '../../config.js';
import type { UserRole } from '../../db/types.js';
import { notFound } from '../../lib/http-error.js';
import { parseBody } from '../../lib/request.js';
import { loginResponse } from '../auth/auth.router.js';
import type { TokenService } from '../auth/tokens.js';
import { activeUsers } from '../auth/users.js';

export const DemoLoginRequest = z.strictObject({
  role: z
    .enum(['dispatcher', 'technician'], { error: 'must be dispatcher or technician' })
    .meta({ description: 'Which demo account to sign in as.' }),
});

/** What the dashboard and the app need to know before anyone signs in. */
export interface ClientConfig {
  /** The public demo: its data is made up and comes back every night. */
  demoMode: boolean;
  /** Offer "Try it as dispatcher / technician" (POST /auth/demo). */
  demoLogin: boolean;
}

export interface DemoRouterDeps {
  db: Knex;
  tokens: TokenService;
  demo: DemoConfig;
  /** The demo's rate limit of demo sign-ins; none in development. */
  guard: RequestHandler | null;
}

/**
 * GET /client-config and POST /auth/demo, both public. The demo sign-in needs no password and
 * signs in only the two accounts the config names, as their own role: in development and on the
 * public demo. Elsewhere it answers 404, like any unknown route.
 */
export function createDemoRouter({ db, tokens, demo, guard }: DemoRouterDeps): Router {
  const router = Router();
  const clientConfig: ClientConfig = { demoMode: demo.mode, demoLogin: demo.login };
  const accounts: Record<UserRole, string> = {
    dispatcher: demo.dispatcherEmail,
    technician: demo.technicianEmail,
  };

  router.get('/client-config', (_req, res) => {
    res.json(clientConfig);
  });

  router.post('/auth/demo', ...(guard ? [guard] : []), async (req, res) => {
    if (!demo.login) throw notFound('This deployment has no demo sign-in');
    const { role } = parseBody(req, DemoLoginRequest);
    const email = accounts[role];
    const user = await activeUsers(db).where({ email }).first();
    if (user?.role !== role) {
      throw new Error(
        `The demo ${role} ${email} is missing or not a ${role}; load the demo data (npm run db:seed)`,
      );
    }
    res.set('Cache-Control', 'no-store').json(await loginResponse(tokens, user));
  });

  return router;
}
