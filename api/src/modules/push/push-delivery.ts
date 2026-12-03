import type { Knex } from 'knex';
import type { DeviceRow } from '../../db/types.js';
import type { Logger } from '../../logger.js';
import type { JobChangeListener } from '../jobs/jobs.js';
import { pushesFor, type PushMessage } from './push-rules.js';
import type { PushSender } from './push-sender.js';

/**
 * A job change listener that sends the push notifications push-rules.ts decides on to every
 * phone of each user, and forgets the phones FCM no longer knows. Each user's notification
 * goes out on its own: one that fails (logged) does not keep the others from being sent.
 */
export function createPushDelivery(deps: {
  db: Knex;
  sender: PushSender;
  logger: Logger;
  timeZone: string;
}): JobChangeListener {
  const { db, sender, logger, timeZone } = deps;

  async function deliver({ userId, title, body, data }: PushMessage): Promise<void> {
    const tokens = await db<DeviceRow>('devices').where({ user_id: userId }).pluck('fcm_token');
    if (tokens.length === 0) return;
    const { invalidTokens } = await sender.send(tokens, { title, body, data });
    if (invalidTokens.length > 0) {
      await db('devices').whereIn('fcm_token', invalidTokens).del();
      logger.info({ userId, removed: invalidTokens.length }, 'Forgot phones FCM no longer knows');
    }
  }

  return async (change) => {
    const messages = pushesFor(change, timeZone);
    const results = await Promise.allSettled(messages.map(deliver));
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        const { userId, data } = messages[index] ?? {};
        logger.error({ err: result.reason, userId, ...data }, 'A push notification was not sent');
      }
    });
  };
}
