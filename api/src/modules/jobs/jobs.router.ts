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
import { parseBody, parseId, parseQuery } from '../../lib/request.js';
import { currentUser, requireRole } from '../auth/require-auth.js';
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

export const JobListQuery = z.strictObject({
  status: csvOf(JOB_STATUSES)
    .optional()
    .meta({ description: `Comma-separated, any of: ${JOB_STATUSES.join(', ')}.` }),
  technicianId: queryInt().optional().meta({ description: "Only this technician's jobs." }),
  from: dateTime().optional().meta({ description: 'Jobs whose window ends after this time.' }),
  to: dateTime().optional().meta({ description: 'Jobs whose window starts before this time.' }),
});

export function createJobsRouter({ jobs }: { jobs: Jobs }): Router {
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

  return router;
}
