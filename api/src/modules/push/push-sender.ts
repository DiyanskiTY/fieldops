import { readFileSync } from 'node:fs';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getMessaging, type BatchResponse, type MulticastMessage } from 'firebase-admin/messaging';

const FIREBASE_APP_NAME = 'fieldops';

/*
 * Sends push notifications to phones. Firebase Cloud Messaging in production; with no
 * Firebase service account configured, push is off (noPush) and the API works without it.
 */

export interface PushNotification {
  title: string;
  body: string;
  /** Strings only (an FCM rule). */
  data: Record<string, string>;
}

export interface PushSender {
  /** Sends to every token. Resolves with the tokens FCM says no longer exist. */
  send(tokens: string[], notification: PushNotification): Promise<{ invalidTokens: string[] }>;
}

/** Push turned off: nothing is sent and no token is reported invalid. */
export const noPush: PushSender = { send: () => Promise.resolve({ invalidTokens: [] }) };

/** The Android notification channel the app creates for job notifications. */
export const ANDROID_CHANNEL_ID = 'jobs';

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
    async send(tokens, { title, body, data }) {
      const invalidTokens: string[] = [];
      for (let start = 0; start < tokens.length; start += MULTICAST_LIMIT) {
        const batch = tokens.slice(start, start + MULTICAST_LIMIT);
        const { responses } = await messaging.sendEachForMulticast({
          tokens: batch,
          notification: { title, body },
          data,
          android: { priority: 'high', notification: { channelId: ANDROID_CHANNEL_ID } },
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
