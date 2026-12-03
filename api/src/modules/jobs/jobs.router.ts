import { Router } from 'express';
import { z } from 'zod';
import { JOB_PRIORITIES, JOB_STATUSES, type JobAction } from '../../db/types.js';
import {
  csvOf,
  dateTime,
  opId,
  optionalText,
  positiveInt,
  queryInt,
  text,
} from '../../lib/fields.js';
import { validationError } from '../../lib/http-error.js';
import { parseBody, parseFields, parseId, parseQuery } from '../../lib/request.js';
import { multipartUpload, uploadedFile } from '../../lib/upload.js';
import { currentUser, requireRole } from '../auth/require-auth.js';
import {
  InvalidImageError,
  MAX_SIGNATURE_BYTES,
  prepareSignature,
} from '../photos/image-processing.js';
import type { Reports } from '../reports/reports.js';
import type { Jobs } from './jobs.js';

export const JOB_LIMITS = { title: 160, description: 4000, note: 500 } as const;

const jobFields = {
  customerId: positiveInt(),
  title: text(JOB_LIMITS.title),
  description: optionalText(JOB_LIMITS.description),
  windowStart: dateTime(),
  windowEnd: dateTime(),
  priority: z
    .enum(JOB_PRIORITIES, { error: `must be one of: ${JOB_PRIORITIES.join(', ')}` })
    .optional()
    .meta({ description: 'Default: normal.' }),
};

const expectedUpdatedAt = dateTime().optional().meta({
  description:
    "The job's updatedAt as the client last saw it; a newer one on the server gives 409 STALE_JOB.",
});

export const JobCreate = z.strictObject(jobFields);

export const JobUpdate = z
  .strictObject({ ...jobFields, expectedUpdatedAt })
  .partial()
  .refine((value) => Object.keys(value).some((key) => key !== 'expectedUpdatedAt'), {
    error: 'must contain a field to change',
  })
  .meta({ description: 'At least one field to change, besides expectedUpdatedAt.' });

/** Completing a job needs the customer's signature, so it has its own endpoint (week 2). */
const OTHER_ACTIONS = ['unassign', 'start', 'arrive', 'cancel'] as const satisfies readonly Exclude<
  JobAction,
  'assign' | 'complete'
>[];
export const ACTIONS_ENDPOINT_ACTIONS = ['assign', ...OTHER_ACTIONS] as const;

const changeOptions = {
  note: optionalText(JOB_LIMITS.note).meta({
    description: 'Kept in the history with the change, e.g. why the job was cancelled.',
  }),
  opId: opId().optional().meta({
    description:
      'A UUID the client makes for this change. Sending the same request again returns the job without applying the change twice.',
  }),
  expectedUpdatedAt,
};

export const JobActionRequest = z
  .discriminatedUnion(
    'action',
    [
      z.strictObject({
        action: z.literal('assign'),
        technicianId: positiveInt().meta({ description: 'Who gets the job (also to reassign).' }),
        ...changeOptions,
      }),
      z.strictObject({ action: z.enum(OTHER_ACTIONS), ...changeOptions }),
    ],
    {
      error: `must be one of: ${ACTIONS_ENDPOINT_ACTIONS.join(', ')} (complete has its own endpoint)`,
    },
  )
  .meta({ description: 'technicianId comes with assign only.' });

export const SIGNATURE_FIELD = 'signature';

/** The text fields sent with the signature when a job is completed (multipart/form-data). */
export const JobCompletion = z.strictObject({
  signerName: text(120).meta({ description: 'Who signed: the customer or their representative.' }),
  notes: optionalText(JOB_LIMITS.description).meta({
    description: 'The work done, for the report.',
  }),
  opId: changeOptions.opId,
  expectedUpdatedAt,
});

/** The signature as a re-encoded PNG; 400 for anything else. */
async function signatureOf(file: Buffer): Promise<Buffer> {
  try {
    return await prepareSignature(file);
  } catch (error) {
    if (error instanceof InvalidImageError) {
      throw validationError([{ field: SIGNATURE_FIELD, message: error.message }]);
    }
    throw error;
  }
}

export const JobListQuery = z.strictObject({
  status: csvOf(JOB_STATUSES)
    .optional()
    .meta({ description: `Comma-separated, any of: ${JOB_STATUSES.join(', ')}.` }),
  technicianId: queryInt().optional().meta({ description: "Only this technician's jobs." }),
  from: dateTime().optional().meta({ description: 'Jobs whose window ends after this time.' }),
  to: dateTime().optional().meta({ description: 'Jobs whose window starts before this time.' }),
});

export function createJobsRouter({ jobs, reports }: { jobs: Jobs; reports: Reports }): Router {
  const router = Router();

  router.get('/jobs', async (req, res) => {
    res.json({ data: await jobs.list(parseQuery(req, JobListQuery), currentUser(req)) });
  });

  router.post('/jobs', requireRole('dispatcher'), async (req, res) => {
    const job = await jobs.create(parseBody(req, JobCreate), currentUser(req));
    res.status(201).location(`/api/jobs/${job.id}`).json(job);
  });

  router.get('/jobs/:id', async (req, res) => {
    res.json(await jobs.get(parseId(req), currentUser(req)));
  });

  router.patch('/jobs/:id', requireRole('dispatcher'), async (req, res) => {
    const id = parseId(req);
    const { expectedUpdatedAt: expected, ...input } = parseBody(req, JobUpdate);
    res.json(await jobs.update(id, input, currentUser(req), { expectedUpdatedAt: expected }));
  });

  router.post('/jobs/:id/actions', async (req, res) => {
    const id = parseId(req);
    const {
      note,
      opId: op,
      expectedUpdatedAt: expected,
      ...command
    } = parseBody(req, JobActionRequest);
    res.json(
      await jobs.act(id, command, currentUser(req), {
        note,
        opId: op,
        expectedUpdatedAt: expected,
      }),
    );
  });

  router.post(
    '/jobs/:id/complete',
    multipartUpload({ field: SIGNATURE_FIELD, maxBytes: MAX_SIGNATURE_BYTES }),
    async (req, res) => {
      const id = parseId(req);
      const {
        signerName,
        notes,
        opId: op,
        expectedUpdatedAt: expected,
      } = parseFields(req, JobCompletion);
      const signature = await signatureOf(uploadedFile(req, SIGNATURE_FIELD));
      const user = currentUser(req);
      await jobs.complete(id, { signerName, notes: notes ?? null, signature }, user, {
        opId: op,
        expectedUpdatedAt: expected,
      });
      // The job is done whatever the report does; the answer says how far the report got.
      await reports.produce(id);
      res.json(await jobs.get(id, user));
    },
  );

  router.post('/jobs/:id/report/resend', requireRole('dispatcher'), async (req, res) => {
    const id = parseId(req);
    await reports.resend(id);
    res.json(await jobs.get(id, currentUser(req)));
  });

  return router;
}
