import type { Mail, Mailer } from '../../src/modules/reports/mailer.js';
import type { PushMessage } from '../../src/modules/push/push-rules.js';
import type { PushSender } from '../../src/modules/push/push-sender.js';

/*
 * Stand-ins for the outside services, which record what the API asked of them. Each can be
 * told to fail, to test what the API does then.
 */

export interface RecordingMailer extends Mailer {
  sent: Mail[];
  /** The next sends fail with this error, until set back to null. */
  failure: Error | null;
}

export function recordingMailer(): RecordingMailer {
  const mailer: RecordingMailer = {
    sent: [],
    failure: null,
    send(mail) {
      if (mailer.failure) return Promise.reject(mailer.failure);
      mailer.sent.push(mail);
      return Promise.resolve();
    },
  };
  return mailer;
}

export interface RecordingPushSender extends PushSender {
  sent: { tokens: string[]; notification: PushMessage }[];
  /** Tokens to report as no longer registered. */
  goneTokens: Set<string>;
}

export function recordingPushSender(): RecordingPushSender {
  const sender: RecordingPushSender = {
    sent: [],
    goneTokens: new Set(),
    send(tokens, notification) {
      sender.sent.push({ tokens, notification });
      return Promise.resolve({
        invalidTokens: tokens.filter((token) => sender.goneTokens.has(token)),
      });
    },
  };
  return sender;
}

/** Resolves once the condition holds (listeners run after the response is sent). */
export async function eventually(
  condition: () => boolean | Promise<boolean>,
  timeoutMs = 3000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error('Condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
