import type { BatchResponse, MulticastMessage } from 'firebase-admin/messaging';
import { describe, expect, it } from 'vitest';
import { createFcmPushSender, noPush } from '../../src/modules/push/push-sender.js';

const NOTIFICATION = {
  title: 'New job: Boiler annual service',
  body: 'Hotel Vereya Garden · 3 Dec, 09:00–11:00',
  data: { type: 'job.assigned', jobId: '12' },
};

/** Stands in for firebase-admin's Messaging: records each call and answers per token. */
function fakeMessaging(errorCodes: Record<string, string> = {}) {
  const calls: MulticastMessage[] = [];
  return {
    calls,
    sendEachForMulticast(message: MulticastMessage): Promise<BatchResponse> {
      calls.push(message);
      const responses = message.tokens.map((token) =>
        errorCodes[token]
          ? { success: false, error: { code: errorCodes[token], message: 'failed' } }
          : { success: true, messageId: `id-${token}` },
      );
      return Promise.resolve({
        responses,
        successCount: responses.filter((r) => r.success).length,
        failureCount: responses.filter((r) => !r.success).length,
      } as BatchResponse);
    },
  };
}

describe('FCM push sender', () => {
  it('sends one multicast with the notification, the data and the Android channel', async () => {
    const messaging = fakeMessaging();
    const result = await createFcmPushSender(messaging).send(['a', 'b'], NOTIFICATION);
    expect(result).toEqual({ invalidTokens: [] });
    expect(messaging.calls).toEqual([
      {
        tokens: ['a', 'b'],
        notification: { title: NOTIFICATION.title, body: NOTIFICATION.body },
        data: NOTIFICATION.data,
        android: { priority: 'high', notification: { channelId: 'jobs' } },
      },
    ]);
  });

  it('reports the tokens FCM no longer knows, but not other failures', async () => {
    const messaging = fakeMessaging({
      gone: 'messaging/registration-token-not-registered',
      broken: 'messaging/invalid-registration-token',
      busy: 'messaging/server-unavailable',
    });
    const result = await createFcmPushSender(messaging).send(
      ['ok', 'gone', 'broken', 'busy'],
      NOTIFICATION,
    );
    expect(result).toEqual({ invalidTokens: ['gone', 'broken'] });
  });

  it('sends nothing without tokens', async () => {
    const messaging = fakeMessaging();
    expect(await createFcmPushSender(messaging).send([], NOTIFICATION)).toEqual({
      invalidTokens: [],
    });
    expect(messaging.calls).toEqual([]);
  });

  it('splits more than 500 tokens into several multicasts (the FCM limit)', async () => {
    const messaging = fakeMessaging();
    const tokens = Array.from({ length: 1001 }, (_, i) => `t${i}`);
    await createFcmPushSender(messaging).send(tokens, NOTIFICATION);
    expect(messaging.calls.map((call) => call.tokens.length)).toEqual([500, 500, 1]);
  });
});

describe('noPush', () => {
  it('sends nothing and reports nothing', async () => {
    expect(await noPush.send(['a'], NOTIFICATION)).toEqual({ invalidTokens: [] });
  });
});
