import { randomUUID } from 'node:crypto';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { describe, expect, it } from 'vitest';
import { createSmtpMailer } from '../../src/modules/reports/mailer.js';

/*
 * The real SMTP mailer against Mailpit (docker compose: SMTP on 1025, API on 8025), which
 * catches the mail. Every run sends a unique subject and looks for it, so the developer's
 * inbox is left as it is.
 */

const MAILPIT_SMTP = process.env.MAILPIT_SMTP_URL ?? 'smtp://127.0.0.1:1025';
const MAILPIT_API = process.env.MAILPIT_API_URL ?? 'http://127.0.0.1:8025';

interface MailpitSummary {
  ID: string;
  Subject: string;
}
interface MailpitMessage {
  From: { Address: string; Name: string };
  To: { Address: string }[];
  Subject: string;
  Text: string;
  Attachments: { FileName: string; ContentType: string; Size: number }[];
}

async function mailpit<T>(path: string): Promise<T> {
  const res = await fetch(`${MAILPIT_API}${path}`);
  if (!res.ok)
    throw new Error(`Mailpit answered ${res.status}: is it running (docker compose up -d)?`);
  return (await res.json()) as T;
}

async function findBySubject(subject: string): Promise<MailpitMessage> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const { messages } = await mailpit<{ messages: MailpitSummary[] }>(
      `/api/v1/search?query=${encodeURIComponent(`subject:"${subject}"`)}`,
    );
    const [found] = messages;
    if (found) return mailpit<MailpitMessage>(`/api/v1/message/${found.ID}`);
    if (Date.now() > deadline) throw new Error(`No mail "${subject}" arrived in Mailpit`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

describe('SMTP mailer', () => {
  it('delivers the report email with its PDF attachment', async () => {
    const subject = `Service report: test ${randomUUID()}`;
    const pdf = Buffer.from('%PDF-1.7\n% a tiny stand-in for a report\n');
    const mailer = createSmtpMailer({
      url: MAILPIT_SMTP,
      from: 'FieldOps <reports@fieldops.local>',
    });

    await mailer.send({
      to: 'customer@example.com',
      subject,
      text: 'Hello Ивелина,\n\nAttached is the report.',
      attachments: [
        { filename: 'job-12-report.pdf', content: pdf, contentType: 'application/pdf' },
      ],
    });

    const message = await findBySubject(subject);
    expect(message.From).toMatchObject({ Address: 'reports@fieldops.local', Name: 'FieldOps' });
    expect(message.To.map((to) => to.Address)).toEqual(['customer@example.com']);
    expect(message.Text).toContain('Hello Ивелина,');
    expect(message.Attachments).toEqual([
      expect.objectContaining({
        FileName: 'job-12-report.pdf',
        ContentType: 'application/pdf',
        Size: pdf.length,
      }),
    ]);
  });

  it('fails when the SMTP server cannot be reached', async () => {
    const mailer = createSmtpMailer({ url: 'smtp://127.0.0.1:9', from: 'x@fieldops.local' });
    await expect(
      mailer.send({ to: 'a@example.com', subject: 'x', text: 'x', attachments: [] }),
    ).rejects.toThrow();
  });

  it('gives up on a server that accepts the connection and then says nothing', async () => {
    const connections = new Set<Socket>();
    const silent = createServer((socket) => connections.add(socket));
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const { port } = silent.address() as AddressInfo;
    try {
      const mailer = createSmtpMailer({
        url: `smtp://127.0.0.1:${port}`,
        from: 'x@fieldops.local',
        timeoutMs: 300,
      });
      const started = Date.now();
      await expect(
        mailer.send({ to: 'a@example.com', subject: 'x', text: 'x', attachments: [] }),
      ).rejects.toThrow();
      expect(Date.now() - started).toBeLessThan(5000);
    } finally {
      for (const socket of connections) socket.destroy();
      await new Promise((resolve) => silent.close(resolve));
    }
  });
});
