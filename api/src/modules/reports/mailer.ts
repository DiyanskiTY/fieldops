import nodemailer from 'nodemailer';

/*
 * Sends email (the reports to customers). SMTP in production and to Mailpit in development;
 * with no SMTP_URL configured, email is off and every send fails with a clear reason, which
 * the report records.
 */

export interface Mail {
  to: string;
  subject: string;
  text: string;
  attachments: { filename: string; content: Buffer; contentType: string }[];
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export const mailOff: Mailer = {
  send: () => Promise.reject(new Error('Email is turned off on this server (no SMTP_URL)')),
};

/**
 * The longest one step of a send may take (connecting, the greeting, a silent socket). The
 * technician's completion request waits for the email, and nodemailer's own defaults would
 * let a stuck server hold it for minutes.
 */
const SMTP_TIMEOUT_MS = 15_000;

export function createSmtpMailer({
  url,
  from,
  timeoutMs = SMTP_TIMEOUT_MS,
}: {
  url: string;
  from: string;
  timeoutMs?: number;
}): Mailer {
  const transport = nodemailer.createTransport({
    url,
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
  });
  return {
    async send({ to, subject, text, attachments }) {
      await transport.sendMail({ from, to, subject, text, attachments });
    },
  };
}

export function createMailer(config: { smtpUrl: string | null; from: string }): Mailer {
  return config.smtpUrl ? createSmtpMailer({ url: config.smtpUrl, from: config.from }) : mailOff;
}
