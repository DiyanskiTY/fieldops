import { Router } from 'express';
import type { Knex } from 'knex';
import { validationError } from '../../lib/http-error.js';
import { currentUser } from '../auth/require-auth.js';

/** FCM registration tokens: long and URL-safe (letters, digits, ":", "_", "-"). */
const TOKEN = /^[A-Za-z0-9:_-]{20,512}$/;

function tokenOf(value: unknown): string {
  if (typeof value !== 'string' || !TOKEN.test(value)) {
    throw validationError([{ field: 'token', message: 'must be an FCM registration token' }]);
  }
  return value;
}

/**
 * The phones that get the signed-in user's push notifications. The app registers its token
 * after sign-in and whenever FCM gives it a new one, and removes it on sign-out. A phone
 * belongs to whoever signed in on it last.
 */
export function createDevicesRouter({ db }: { db: Knex }): Router {
  const router = Router();

  router.put('/me/devices/:token', async (req, res) => {
    const token = tokenOf(req.params.token);
    await db('devices')
      .insert({ fcm_token: token, user_id: currentUser(req).id, updated_at: new Date() })
      .onConflict('fcm_token')
      .merge(['user_id', 'updated_at']);
    res.status(204).end();
  });

  router.delete('/me/devices/:token', async (req, res) => {
    const token = tokenOf(req.params.token);
    await db('devices')
      .where({ fcm_token: token, user_id: currentUser(req).id })
      .del();
    res.status(204).end();
  });

  return router;
}
