import {
  LOCATED_BY,
  JOB_ACTIONS,
  JOB_EVENT_KINDS,
  JOB_PRIORITIES,
  JOB_STATUSES,
  USER_ROLES,
} from '../db/types.js';
import { API_ERROR_CODES } from '../lib/http-error.js';
import { LoginRequest } from '../modules/auth/auth.router.js';
import { CustomerCreate, CustomerUpdate } from '../modules/customers/customers.router.js';
import { DemoLoginRequest } from '../modules/demo/demo.router.js';
import { JobActionRequest, JobCreate, JobUpdate } from '../modules/jobs/jobs.router.js';
import { LocationReading } from '../modules/locations/locations.router.js';
import type { JsonSchema } from './types.js';
import { jsonSchemaOf } from './zod.js';

/*
 * JSON Schemas (2020-12) of the API's bodies. Request bodies come from the zod schemas the
 * API validates with, so they cannot drift. Response bodies are written here; they forbid
 * undocumented properties, and the tests check every real response against them.
 */

export const ref = (name: string): JsonSchema => ({ $ref: `#/components/schemas/${name}` });

const object = (
  properties: Record<string, JsonSchema>,
  required = Object.keys(properties),
): JsonSchema => ({
  type: 'object',
  additionalProperties: false,
  required,
  properties,
});

const nullable = (schema: JsonSchema): JsonSchema => ({ anyOf: [schema, { type: 'null' }] });
const id: JsonSchema = { type: 'integer', minimum: 1 };
const dateTime: JsonSchema = { type: 'string', format: 'date-time' };
const named = object({ id, name: { type: 'string' } });
const dataOf = (item: string) => object({ data: { type: 'array', items: ref(item) } });

const JOB_CAPABILITIES = [...JOB_ACTIONS, 'edit'];

const string: JsonSchema = { type: 'string' };
const number: JsonSchema = { type: 'number' };

const jobSummaryProperties = {
  id,
  title: { type: 'string' },
  description: nullable({ type: 'string' }),
  status: { type: 'string', enum: JOB_STATUSES },
  priority: { type: 'string', enum: JOB_PRIORITIES },
  windowStart: dateTime,
  windowEnd: dateTime,
  customer: object({
    id,
    name: { type: 'string' },
    phone: nullable({ type: 'string' }),
    address: {
      type: 'string',
      description: "The customer's own address; the work is at site.address.",
    },
  }),
  site: {
    ...object({
      address: { type: 'string' },
      lat: { type: 'number' },
      lng: { type: 'number' },
      locatedBy: {
        type: 'string',
        enum: LOCATED_BY,
        description:
          'address: lat and lng are where the address was found; map: a point set on the map.',
      },
      atCustomerAddress: {
        type: 'boolean',
        description:
          "True when the job is at the customer's address, and follows it when it changes.",
      },
    }),
    description: "Where the work is: the customer's address, or one the job has of its own.",
  },
  technician: nullable(named),
  createdAt: dateTime,
  updatedAt: {
    ...dateTime,
    description:
      'Send back as expectedUpdatedAt to change the job only if nobody changed it since.',
  },
  allowedActions: {
    type: 'array',
    items: { type: 'string', enum: JOB_CAPABILITIES },
    description: 'What the signed-in user can do with the job now.',
  },
};

export const schemas: Record<string, JsonSchema> = {
  Error: object({
    error: object(
      {
        code: { type: 'string', enum: API_ERROR_CODES },
        message: { type: 'string' },
        details: {
          type: 'array',
          items: object({ field: { type: 'string' }, message: { type: 'string' } }),
        },
      },
      ['code', 'message'],
    ),
  }),
  Health: object({
    status: { type: 'string', enum: ['ok', 'degraded'] },
    db: { type: 'string', enum: ['up', 'down'] },
    version: { type: 'string' },
    uptimeSeconds: { type: 'integer', minimum: 0 },
  }),
  User: object({
    id,
    name: { type: 'string' },
    email: { type: 'string' },
    role: { type: 'string', enum: USER_ROLES },
  }),
  LoginRequest: jsonSchemaOf(LoginRequest),
  DemoLoginRequest: jsonSchemaOf(DemoLoginRequest),
  ClientConfig: object({
    demoMode: {
      type: 'boolean',
      description: 'The public demo: its data is made up and comes back every night.',
    },
    demoLogin: {
      type: 'boolean',
      description: 'Offer signing in as the demo dispatcher or technician (POST /auth/demo).',
    },
  }),
  LoginResponse: object({
    accessToken: { type: 'string' },
    tokenType: { type: 'string', const: 'Bearer' },
    expiresIn: { type: 'integer', description: 'Token lifetime in seconds.' },
    user: ref('User'),
  }),
  Me: object({ user: ref('User') }),
  Technician: object({
    id,
    name: string,
    email: string,
    role: { type: 'string', enum: USER_ROLES },
    onShift: { type: 'boolean' },
    position: {
      ...nullable(object({ lat: number, lng: number, accuracy: nullable(number), at: dateTime })),
      description:
        'The last position during the shift; null off shift or once it is 10 minutes old.',
    },
  }),
  TechnicianList: dataOf('Technician'),
  LocationReading: jsonSchemaOf(LocationReading),
  JobPhoto: object({
    id,
    url: {
      type: 'string',
      description: 'A signed link that works without a login token until it expires.',
    },
    takenAt: dateTime,
  }),
  JobReport: object({
    signerName: string,
    notes: nullable(string),
    completedAt: dateTime,
    signatureUrl: string,
    pdfUrl: { ...nullable(string), description: 'Null until the PDF is made.' },
    emailedAt: nullable(dateTime),
    emailError: { ...nullable(string), description: 'Why the email to the customer was not sent.' },
  }),
  Customer: object({
    id,
    name: string,
    phone: nullable(string),
    email: nullable(string),
    address: string,
    lat: number,
    lng: number,
    locatedBy: {
      type: 'string',
      enum: LOCATED_BY,
      description:
        'address: lat and lng are where the address was found; map: a point set on the map.',
    },
    createdAt: dateTime,
    updatedAt: dateTime,
  }),
  CustomerList: dataOf('Customer'),
  CustomerCreate: jsonSchemaOf(CustomerCreate),
  CustomerUpdate: jsonSchemaOf(CustomerUpdate),
  JobSummary: object(jobSummaryProperties),
  JobList: dataOf('JobSummary'),
  JobEvent: object({
    id,
    kind: { type: 'string', enum: JOB_EVENT_KINDS },
    fromStatus: nullable({ type: 'string', enum: JOB_STATUSES }),
    toStatus: { type: 'string', enum: JOB_STATUSES },
    user: named,
    technician: nullable(named),
    note: nullable({ type: 'string' }),
    createdAt: dateTime,
  }),
  JobDetail: object({
    ...jobSummaryProperties,
    events: { type: 'array', items: ref('JobEvent') },
    photos: { type: 'array', items: ref('JobPhoto') },
    report: { ...nullable(ref('JobReport')), description: 'Null until the job is done.' },
  }),
  JobCreate: jsonSchemaOf(JobCreate),
  JobUpdate: jsonSchemaOf(JobUpdate),
  JobActionRequest: jsonSchemaOf(JobActionRequest),
};
