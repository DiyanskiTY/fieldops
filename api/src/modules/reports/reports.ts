import { readFile } from 'node:fs/promises';
import type { Knex } from 'knex';
import type { Config } from '../../config.js';
import type { CustomerRow, JobPhotoRow, JobReportRow, JobRow, UserRow } from '../../db/types.js';
import { conflict, notFound } from '../../lib/http-error.js';
import type { Logger } from '../../logger.js';
import {
  createFileStore,
  fileRefFromStoredPath,
  newFileRef,
  storedPath,
  type FileStore,
} from '../files/file-store.js';
import { createMailer, type Mailer } from './mailer.js';
import { renderReport } from './report-pdf.js';

/*
 * The report of a done job: its PDF, made once, and the email that sends it to the customer,
 * sent once. Both happen after the job is done, so they can fail without undoing it: a
 * report remembers how far it got (pdf_path, emailed_at, email_error), and retryPending()
 * finishes the ones an interrupted API left behind. The calls for one job run one at a time
 * (a retried completion, a double-clicked resend), so a race never sends the same email
 * twice. That needs one Reports per process, and one API process per install (ADR 4).
 */

export interface Reports {
  /** Makes the PDF if it is missing and emails it if that was not tried yet. Never throws. */
  produce(jobId: number): Promise<void>;
  /** Emails the report again (after a failure, or on request). 404 no job, 409 not done yet. */
  resend(jobId: number): Promise<void>;
  /** Finishes every report without a PDF or not yet emailed. */
  retryPending(): Promise<void>;
}

export interface ReportsDeps {
  db: Knex;
  config: Pick<Config, 'companyName' | 'timeZone' | 'uploadDir' | 'mail'>;
  logger: Logger;
  /** Default: from config (SMTP, or off). */
  mailer?: Mailer;
  /** Default: the files under config.uploadDir. */
  files?: FileStore;
}

const MAX_ERROR_LENGTH = 500;

export function createReports({ db, config, logger, mailer, files }: ReportsDeps): Reports {
  const store = files ?? createFileStore(config.uploadDir);
  const mail = mailer ?? createMailer(config.mail);
  const read = (path: string) => readFile(store.pathOf(fileRefFromStoredPath(path)));

  async function jobOf(jobId: number) {
    const job = await db<JobRow>('jobs').where({ id: jobId }).first();
    const customer =
      job && (await db<CustomerRow>('customers').where({ id: job.customer_id }).first());
    if (!job || !customer) throw new Error(`Job ${jobId} or its customer does not exist`);
    return { job, customer };
  }

  async function makePdf(report: JobReportRow): Promise<Buffer> {
    const { job, customer } = await jobOf(report.job_id);
    const [technician, photoRows] = await Promise.all([
      job.technician_id === null
        ? undefined
        : db<UserRow>('users').where({ id: job.technician_id }).first(),
      db<JobPhotoRow>('job_photos')
        .where({ job_id: job.id })
        .orderBy([{ column: 'taken_at' }, { column: 'id' }]),
    ]);
    const [signature, ...photos] = await Promise.all([
      read(report.signature_path),
      ...photoRows.map((photo) => read(photo.path)),
    ]);
    if (!signature) throw new Error(`The signature of job ${job.id} is missing`);
    const pdf = await renderReport({
      companyName: config.companyName,
      jobId: job.id,
      title: job.title,
      description: job.description,
      customer: { name: customer.name, address: customer.address, phone: customer.phone },
      siteAddress: job.site_address,
      technicianName: technician?.name ?? null,
      windowStart: job.window_start,
      windowEnd: job.window_end,
      completedAt: report.completed_at,
      notes: report.notes,
      signerName: report.signer_name,
      signature,
      photos,
      timeZone: config.timeZone,
    });
    const file = newFileRef('reports', job.id, 'pdf');
    await store.save(file, pdf);
    await db('job_reports')
      .where({ job_id: job.id })
      .update({ pdf_path: storedPath(file) });
    return pdf;
  }

  /** Sends the PDF to the customer and records the outcome on the report. */
  async function email(jobId: number, pdf: Buffer): Promise<void> {
    const { job, customer } = await jobOf(jobId);
    let outcome: { emailed_at: Date | null; email_error: string | null };
    if (!customer.email) {
      outcome = { emailed_at: null, email_error: 'The customer has no email address' };
    } else {
      try {
        await mail.send({
          to: customer.email,
          subject: `Service report: ${job.title} (job #${job.id})`,
          text: [
            `Hello ${customer.name},`,
            '',
            `Attached is the report of the work done for you: ${job.title}.`,
            '',
            config.companyName,
          ].join('\n'),
          attachments: [
            { filename: `job-${job.id}-report.pdf`, content: pdf, contentType: 'application/pdf' },
          ],
        });
        outcome = { emailed_at: new Date(), email_error: null };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.warn({ err: error, jobId }, 'The report email was not sent');
        outcome = { emailed_at: null, email_error: message.slice(0, MAX_ERROR_LENGTH) };
      }
    }
    await db('job_reports').where({ job_id: jobId }).update(outcome);
  }

  async function reportOf(jobId: number): Promise<JobReportRow | undefined> {
    return db<JobReportRow>('job_reports').where({ job_id: jobId }).first();
  }

  const pdfOf = (report: JobReportRow) =>
    report.pdf_path ? read(report.pdf_path) : makePdf(report);

  /** Per job, the last call queued; each call on a job starts when the one before ends. */
  const queues = new Map<number, Promise<void>>();

  function oneAtATime(jobId: number, work: () => Promise<void>): Promise<void> {
    const run = (queues.get(jobId) ?? Promise.resolve()).then(work);
    const settled = run.catch(() => undefined);
    queues.set(jobId, settled);
    void settled.then(() => {
      if (queues.get(jobId) === settled) queues.delete(jobId);
    });
    return run;
  }

  const produce = (jobId: number) =>
    oneAtATime(jobId, async () => {
      try {
        const report = await reportOf(jobId);
        if (!report) return;
        const pdf = await pdfOf(report);
        if (report.emailed_at === null && report.email_error === null) await email(jobId, pdf);
      } catch (error) {
        // The job is done whatever happens here; retryPending() tries again at the next start.
        logger.error({ err: error, jobId }, 'The job report could not be made');
      }
    });

  return {
    produce,

    resend: (jobId) =>
      oneAtATime(jobId, async () => {
        const report = await reportOf(jobId);
        if (!report) {
          const job = await db<JobRow>('jobs').where({ id: jobId }).first('id');
          if (!job) throw notFound(`Job ${jobId} does not exist`);
          throw conflict('The job has no report yet: it is not done');
        }
        await email(jobId, await pdfOf(report));
      }),

    async retryPending() {
      const pending = await db<JobReportRow>('job_reports')
        .whereNull('pdf_path')
        .orWhere((query) => void query.whereNull('emailed_at').whereNull('email_error'))
        .pluck('job_id');
      for (const jobId of pending) await produce(jobId);
      if (pending.length > 0) logger.info({ reports: pending.length }, 'Finished pending reports');
    },
  };
}
