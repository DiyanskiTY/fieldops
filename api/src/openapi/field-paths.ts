import { MAX_PHOTO_BYTES, MAX_SIGNATURE_BYTES } from '../modules/photos/image-processing.js';
import { PHOTO_FIELD, PhotoUpload } from '../modules/photos/photos.router.js';
import { JobCompletion, SIGNATURE_FIELD } from '../modules/jobs/jobs.router.js';
import { FILE_KINDS } from '../modules/files/file-store.js';
import {
  AUTHENTICATED,
  body,
  DISPATCHER_ONLY,
  errorResponse,
  ID,
  multipartBody,
  ok,
  response,
} from './helpers.js';
import type { PathItem, Response } from './types.js';

/*
 * The operations of the work in the field: shifts and positions, the phones that get push
 * notifications, photos, completing a job with the signature, and the job files.
 */

const MB = 1024 * 1024;
const NO_CONTENT: Response = { description: 'Done' };
const TECHNICIAN_ONLY = { ...AUTHENTICATED, '403': response('Forbidden') };

const tokenParameter = {
  name: 'token',
  in: 'path' as const,
  required: true,
  description: 'The FCM registration token of the phone (URL-encoded).',
  schema: { type: 'string', pattern: '^[A-Za-z0-9:_-]{20,512}$' },
};

const binary = (contentType: string) => ({
  schema: { type: 'string', contentMediaType: contentType },
});

export const fieldWorkPaths: Record<string, PathItem> = {
  '/me/shift/start': {
    post: {
      operationId: 'startShift',
      summary: 'Start my shift',
      description:
        'Technicians. Positions are shared, and shown to dispatchers, only during a shift.',
      tags: ['Field work'],
      responses: { '204': NO_CONTENT, ...TECHNICIAN_ONLY },
    },
  },
  '/me/shift/stop': {
    post: {
      operationId: 'stopShift',
      summary: 'End my shift',
      description: 'Technicians. The last position is forgotten at once.',
      tags: ['Field work'],
      responses: { '204': NO_CONTENT, ...TECHNICIAN_ONLY },
    },
  },
  '/me/location': {
    put: {
      operationId: 'reportLocation',
      summary: 'Share my position',
      description:
        'Technicians, during a shift. Only the last position is kept, in memory; it is hidden once it is 10 minutes old. On the public demo, positions from phones are taken and not kept: visitors share one account.',
      tags: ['Field work'],
      requestBody: body('LocationReading'),
      responses: {
        '204': NO_CONTENT,
        '400': response('ValidationError'),
        '409': errorResponse('CONFLICT: the shift has not started'),
        '415': response('UnsupportedMediaType'),
        ...TECHNICIAN_ONLY,
      },
    },
  },
  '/me/devices/{token}': {
    put: {
      operationId: 'registerDevice',
      summary: 'Get push notifications on this phone',
      description: 'The phone belongs to whoever signed in on it last.',
      tags: ['Field work'],
      parameters: [tokenParameter],
      responses: { '204': NO_CONTENT, '400': response('ValidationError'), ...AUTHENTICATED },
    },
    delete: {
      operationId: 'unregisterDevice',
      summary: 'Stop push notifications on this phone (sign-out)',
      tags: ['Field work'],
      parameters: [tokenParameter],
      responses: { '204': NO_CONTENT, '400': response('ValidationError'), ...AUTHENTICATED },
    },
  },
  '/jobs/{id}/photos': {
    post: {
      operationId: 'addJobPhoto',
      summary: 'Add a photo to a job in progress',
      description: `The technician on the job. Stored as a JPEG of at most 1600 px, without metadata. 201 for a new photo, 200 when the clientId was already stored.`,
      tags: ['Field work'],
      parameters: [ID],
      requestBody: multipartBody(PhotoUpload, {
        name: PHOTO_FIELD,
        description: `JPEG, PNG, WebP or HEIC, at most ${MAX_PHOTO_BYTES / MB} MB.`,
        contentType: 'image/jpeg, image/png, image/webp, image/heic',
      }),
      responses: {
        '201': ok('Stored', 'JobPhoto'),
        '200': ok('Already stored under this clientId', 'JobPhoto'),
        '400': response('ValidationError'),
        '404': response('NotFound'),
        '409': errorResponse(
          'INVALID_TRANSITION: the job is not in progress; CONFLICT: clientId used for another job',
        ),
        '413': response('PayloadTooLarge'),
        '415': response('UnsupportedMediaType'),
        ...TECHNICIAN_ONLY,
      },
    },
  },
  '/jobs/{id}/complete': {
    post: {
      operationId: 'completeJob',
      summary: 'Complete a job with the customer’s signature',
      description:
        'The technician on the job, while it is in progress. The report PDF is made and emailed to the customer before the answer; when that fails the job is still done and report.emailError says why.',
      tags: ['Jobs'],
      parameters: [ID],
      requestBody: multipartBody(JobCompletion, {
        name: SIGNATURE_FIELD,
        description: `The signature as a PNG, at most ${MAX_SIGNATURE_BYTES / MB} MB.`,
        contentType: 'image/png',
      }),
      responses: {
        '200': ok('The done job, with its report', 'JobDetail'),
        '400': response('ValidationError'),
        '404': response('NotFound'),
        '409': errorResponse(
          'INVALID_TRANSITION: the job is not in progress; STALE_JOB: changed since expectedUpdatedAt; CONFLICT: opId used for another change',
        ),
        '413': response('PayloadTooLarge'),
        '415': response('UnsupportedMediaType'),
        ...TECHNICIAN_ONLY,
      },
    },
  },
  '/jobs/{id}/report/resend': {
    post: {
      operationId: 'resendJobReport',
      summary: 'Email the report to the customer again',
      tags: ['Jobs'],
      parameters: [ID],
      responses: {
        '200': ok('The job; report.emailError says if it failed again', 'JobDetail'),
        '400': response('ValidationError'),
        '404': response('NotFound'),
        '409': errorResponse('CONFLICT: the job has no report (it is not done)'),
        ...DISPATCHER_ONLY,
      },
    },
  },
  '/files/{kind}/{jobId}/{name}': {
    get: {
      operationId: 'getJobFile',
      summary: 'A photo, signature or report PDF',
      description:
        'Public: the links the API returns carry a signature and an expiry (exp, sig) instead of a login token, so <img> tags can use them.',
      tags: ['Field work'],
      security: [],
      parameters: [
        {
          name: 'kind',
          in: 'path',
          required: true,
          description: 'What the file is.',
          schema: { type: 'string', enum: FILE_KINDS },
        },
        {
          name: 'jobId',
          in: 'path',
          required: true,
          description: 'The job.',
          schema: { type: 'integer', minimum: 1 },
        },
        {
          name: 'name',
          in: 'path',
          required: true,
          description: 'The file.',
          schema: { type: 'string' },
        },
        {
          name: 'exp',
          in: 'query',
          required: true,
          description: 'When the link expires (Unix seconds).',
          schema: { type: 'string' },
        },
        {
          name: 'sig',
          in: 'query',
          required: true,
          description: 'The link’s signature.',
          schema: { type: 'string' },
        },
      ],
      responses: {
        '200': {
          description: 'The file',
          content: {
            'image/jpeg': binary('image/jpeg'),
            'image/png': binary('image/png'),
            'application/pdf': binary('application/pdf'),
          },
        },
        '403': errorResponse('FORBIDDEN: the link is not valid or has expired'),
        '404': response('NotFound'),
        '500': response('InternalError'),
      },
    },
  },
};
