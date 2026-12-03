import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { JobDetailDto } from '../../src/modules/jobs/jobs.js';
import { cameraPhoto, signaturePng } from '../support/images.js';
import { expectDocumented } from '../support/openapi.js';
import {
  closeApiFixture,
  DISPATCHER_EMAIL,
  inProgressJob,
  jobByTitle,
  signIn,
  startApiFixture,
  TECH_EMAILS,
  type ApiFixture,
  type SignedIn,
} from './api-fixture.js';

let fx: ApiFixture;
let dispatcher: SignedIn;
let tech: SignedIn;
let otherTech: SignedIn;
let signature: Buffer;

beforeAll(async () => {
  fx = await startApiFixture();
  dispatcher = await signIn(fx.app, DISPATCHER_EMAIL);
  tech = await signIn(fx.app, TECH_EMAILS[0]);
  otherTech = await signIn(fx.app, TECH_EMAILS[1]);
  signature = await signaturePng();
});
afterAll(async () => {
  await closeApiFixture(fx);
});
beforeEach(() => {
  fx.mailer.sent.length = 0;
  fx.mailer.failure = null;
});

function complete(
  who: SignedIn,
  jobId: number,
  fields: Record<string, string> = { signerName: 'Ivelina Georgieva', notes: 'Replaced the seal.' },
  file: Buffer | null = signature,
) {
  let req = request(fx.app).post(`/api/jobs/${jobId}/complete`).set(who.auth);
  for (const [name, value] of Object.entries(fields)) req = req.field(name, value);
  return file
    ? req.attach('signature', file, { filename: 'signature.png', contentType: 'image/png' })
    : req;
}

const reportRows = (jobId: number) => fx.db('job_reports').where({ job_id: jobId });
const filesOf = (kind: 'signatures' | 'reports', jobId: number) =>
  readdir(path.join(fx.uploadDir, kind, String(jobId))).catch(() => []);
const signatureFiles = (jobId: number) => filesOf('signatures', jobId);

describe('POST /api/jobs/{id}/complete', () => {
  it('completes the job with the signature, makes the PDF and emails it to the customer', async () => {
    const { id, customerEmail } = await inProgressJob(fx, dispatcher, tech, 'Boiler check');
    await request(fx.app)
      .post(`/api/jobs/${id}/photos`)
      .set(tech.auth)
      .field('clientId', randomUUID())
      .field('takenAt', '2026-03-10T09:30:00Z')
      .attach('photo', await cameraPhoto(800, 600), {
        filename: 'a.jpg',
        contentType: 'image/jpeg',
      });

    const res = await complete(tech, id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectDocumented(res, 'post', '/jobs/{id}/complete');
    const job = res.body as JobDetailDto;
    expect(job.status).toBe('done');
    expect(job.events.at(-1)).toMatchObject({ kind: 'complete', toStatus: 'done' });
    expect(job.report).toMatchObject({
      signerName: 'Ivelina Georgieva',
      notes: 'Replaced the seal.',
      emailError: null,
    });
    expect(job.report?.emailedAt).not.toBeNull();

    const pdf = await request(fx.app)
      .get(job.report?.pdfUrl ?? '')
      .buffer(true);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    const png = await request(fx.app).get(job.report?.signatureUrl ?? '');
    expect((await sharp(png.body as Buffer).metadata()).format).toBe('png');

    expect(fx.mailer.sent).toHaveLength(1);
    const [mail] = fx.mailer.sent;
    expect(mail).toMatchObject({
      to: customerEmail,
      subject: `Service report: Boiler check (job #${id})`,
    });
    expect(mail?.attachments).toEqual([
      {
        filename: `job-${id}-report.pdf`,
        contentType: 'application/pdf',
        content: expect.any(Buffer),
      },
    ]);
    expect(mail?.attachments[0]?.content.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('completes once when the same opId is sent twice', async () => {
    const { id } = await inProgressJob(fx, dispatcher, tech);
    const fields = { signerName: 'Customer', opId: randomUUID() };
    const first = await complete(tech, id, fields);
    const again = await complete(tech, id, fields);
    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(await reportRows(id)).toHaveLength(1);
    expect(await signatureFiles(id)).toHaveLength(1);
    expect(fx.mailer.sent).toHaveLength(1);
  });

  it('makes one PDF and sends one email when the same completion arrives twice at once', async () => {
    const { id } = await inProgressJob(fx, dispatcher, tech);
    const fields = { signerName: 'Customer', opId: randomUUID() };
    const answers = await Promise.all([complete(tech, id, fields), complete(tech, id, fields)]);
    expect(answers.map((res) => res.status)).toEqual([200, 200]);
    expect(await filesOf('reports', id)).toHaveLength(1);
    expect(fx.mailer.sent).toHaveLength(1);
  });

  it('refuses a job that is not in progress, and leaves no file behind', async () => {
    const { id } = await jobByTitle(fx.db, 'Install split AC unit'); // assigned, not started
    const res = await complete(tech, id);
    expect(res.status).toBe(409);
    expectDocumented(res, 'post', '/jobs/{id}/complete');
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
    expect(await signatureFiles(id)).toHaveLength(0);
  });

  it("hides another technician's job and refuses dispatchers", async () => {
    const { id } = await inProgressJob(fx, dispatcher, tech);
    expect((await complete(otherTech, id)).status).toBe(404);
    expect((await complete(dispatcher, id)).status).toBe(403);
    expect(await signatureFiles(id)).toHaveLength(0);
  });

  it.each([
    ['no signature', { signerName: 'X' }, null, 'signature'],
    ['a JPEG signature', { signerName: 'X' }, 'jpeg', 'signature'],
    ['no signer name', {}, 'png', 'signerName'],
  ] as const)('rejects %s', async (_case, fields, kind, field) => {
    const { id } = await inProgressJob(fx, dispatcher, tech);
    const file = kind === null ? null : kind === 'png' ? signature : await cameraPhoto(600, 200);
    const res = await complete(tech, id, fields, file);
    expect(res.status).toBe(400);
    expectDocumented(res, 'post', '/jobs/{id}/complete');
    expect(res.body.error.details).toEqual([expect.objectContaining({ field })]);
  });
});

describe('when the email fails', () => {
  it('keeps the job done, records why, and the dispatcher can send it again', async () => {
    const { id } = await inProgressJob(fx, dispatcher, tech);
    fx.mailer.failure = new Error('SMTP server said no');
    const res = await complete(tech, id);
    expect(res.status).toBe(200);
    expect((res.body as JobDetailDto).status).toBe('done');
    expect((res.body as JobDetailDto).report).toMatchObject({
      emailedAt: null,
      emailError: 'SMTP server said no',
    });

    fx.mailer.failure = null;
    const resent = await request(fx.app).post(`/api/jobs/${id}/report/resend`).set(dispatcher.auth);
    expect(resent.status).toBe(200);
    expectDocumented(resent, 'post', '/jobs/{id}/report/resend');
    expect((resent.body as JobDetailDto).report).toMatchObject({ emailError: null });
    expect((resent.body as JobDetailDto).report?.emailedAt).not.toBeNull();
    expect(fx.mailer.sent).toHaveLength(1);
  });

  it('records a customer without an email address', async () => {
    const { id } = await inProgressJob(fx, dispatcher, tech);
    const job = await fx.db('jobs').where({ id }).first<{ customer_id: number }>();
    await fx.db('customers').where({ id: job.customer_id }).update({ email: null });
    try {
      const res = await complete(tech, id);
      expect((res.body as JobDetailDto).report?.emailError).toBe(
        'The customer has no email address',
      );
      expect(fx.mailer.sent).toHaveLength(0);
    } finally {
      await fx
        .db('customers')
        .where({ id: job.customer_id })
        .update({ email: 'restored@example.com' });
    }
  });

  it('resends only for a job with a report, and only for dispatchers', async () => {
    const { id } = await jobByTitle(fx.db, 'Install split AC unit');
    const noReport = await request(fx.app)
      .post(`/api/jobs/${id}/report/resend`)
      .set(dispatcher.auth);
    expect(noReport.status).toBe(409);
    expectDocumented(noReport, 'post', '/jobs/{id}/report/resend');
    const byTech = await request(fx.app).post(`/api/jobs/${id}/report/resend`).set(tech.auth);
    expect(byTech.status).toBe(403);
    const noJob = await request(fx.app).post('/api/jobs/999999/report/resend').set(dispatcher.auth);
    expect(noJob.status).toBe(404);
    expectDocumented(noJob, 'post', '/jobs/{id}/report/resend');
  });
});

describe('reports left unfinished', () => {
  it('are finished by retryPending (run when the API starts)', async () => {
    const { id } = await inProgressJob(fx, dispatcher, tech);
    fx.mailer.failure = new Error('down');
    await complete(tech, id);
    // As if the API had stopped before the PDF and the email: no PDF, email not tried.
    await reportRows(id).update({ pdf_path: null, email_error: null, emailed_at: null });
    fx.mailer.failure = null;

    await fx.reports.retryPending();
    const [row] = (await reportRows(id)) as { pdf_path: string | null; emailed_at: Date | null }[];
    expect(row?.pdf_path).not.toBeNull();
    expect(row?.emailed_at).not.toBeNull();
    expect(fx.mailer.sent).toHaveLength(1);
  });
});
