import { readFileSync } from 'node:fs';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getMessaging, type BatchResponse, type MulticastMessage } from 'firebase-admin/messaging';
import type { PushMessage } from './push-rules.js';

const FIREBASE_APP_NAME = 'fieldops';

/*
 * Sends push notifications to phones. Firebase Cloud Messaging in production; with no
 * Firebase service account configured, push is off (noPush) and the API works without it.
 *
 * A message is data only (ADR 13): the phone never draws a notification by itself. The app
 * shows it, one per job, as it shows the same news from a live update, and drops it when the
 * user it names is not the one signed in.
 */

export interface PushSender {
  /** Sends [message] to every token of its user. Resolves with the tokens FCM says no longer exist. */
  send(tokens: string[], message: PushMessage): Promise<{ invalidTokens: string[] }>;
}

/** Push turned off: nothing is sent and no token is reported invalid. */
export const noPush: PushSender = { send: () => Promise.resolve({ invalidTokens: [] }) };

/** FCM's answer for a token whose app was uninstalled or whose token was replaced. */
const GONE_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

/** Most tokens one multicast may carry. */
const MULTICAST_LIMIT = 500;

/** The one call of firebase-admin's Messaging the sender uses. */
export interface Multicaster {
  sendEachForMulticast(message: MulticastMessage): Promise<BatchResponse>;
}

export function createFcmPushSender(messaging: Multicaster): PushSender {
  return {
    async send(tokens, { userId, title, body, data }) {
      const invalidTokens: string[] = [];
      for (let start = 0; start < tokens.length; start += MULTICAST_LIMIT) {
        const batch = tokens.slice(start, start + MULTICAST_LIMIT);
        // Strings only (an FCM rule). High priority: delivered at once, even to a dozing phone.
        const { responses } = await messaging.sendEachForMulticast({
          tokens: batch,
          data: { ...data, userId: String(userId), title, body },
          android: { priority: 'high' },
        });
        responses.forEach((response, index) => {
          const token = batch[index];
          if (token !== undefined && response.error && GONE_TOKEN_CODES.has(response.error.code)) {
            invalidTokens.push(token);
          }
        });
      }
      return { invalidTokens };
    },
  };
}

/** FCM with the service account in the file, or push off without one. */
export function createPushSender(serviceAccountFile: string | null): PushSender {
  if (serviceAccountFile === null) return noPush;
  const credentials = JSON.parse(readFileSync(serviceAccountFile, 'utf8')) as ServiceAccount;
  const app =
    getApps().find((existing) => existing.name === FIREBASE_APP_NAME) ??
    initializeApp({ credential: cert(credentials) }, FIREBASE_APP_NAME);
  return createFcmPushSender(getMessaging(app));
}
