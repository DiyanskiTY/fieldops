import { CustomerListQuery } from '../modules/customers/customers.router.js';
import { MAX_LIST_SIZE } from '../modules/jobs/jobs.js';
import { JobListQuery } from '../modules/jobs/jobs.router.js';
import { APP_VERSION } from '../version.js';
import { fieldWorkPaths } from './field-paths.js';
import {
  AUTHENTICATED,
  body,
  DISPATCHER_ONLY,
  errorResponse,
  ID,
  ok,
  response,
} from './helpers.js';
import { schemas } from './schemas.js';
import type { OpenApiDocument } from './types.js';
import { queryParameters } from './zod.js';

/*
 * The OpenAPI 3.1 description of the API, served at /api/openapi.json and rendered by
 * Swagger UI at /api/docs. Tests check that it is valid, that it lists exactly the routes
 * the app registers, and that real responses match it. api/openapi.json is its committed copy.
 */

export const OPENAPI_JSON_PATH = '/api/openapi.json';
export const DOCS_PATH = '/api/docs';

export function buildOpenApiDocument(): OpenApiDocument {
  return {
    openapi: '3.1.0',
    info: {
      title: 'FieldOps API',
      version: APP_VERSION,
      description:
        'Dispatch field service jobs to technicians. Every job moves new → assigned → en_route → in_progress → done (or cancelled); the API validates each change and lists what the signed-in user may do next in allowedActions.',
    },
    servers: [{ url: '/api', description: 'This server' }],
    tags: [
      { name: 'System', description: 'Health and documentation' },
      { name: 'Auth', description: 'Sign-in' },
      { name: 'Technicians', description: 'The people jobs are assigned to' },
      { name: 'Customers', description: 'Where the work happens (dispatchers only)' },
      { name: 'Jobs', description: 'Jobs and their status workflow' },
      {
        name: 'Field work',
        description: 'Shifts and positions, push notifications, photos and the job files',
      },
    ],
    security: [{ bearer: [] }],
    paths: {
      '/health': {
        get: {
          operationId: 'getHealth',
          summary: 'Is the API up, and can it reach the database?',
          tags: ['System'],
          security: [],
          responses: {
            '200': ok('Up', 'Health'),
            '503': ok('Up, but the database does not answer', 'Health'),
          },
        },
      },
      '/openapi.json': {
        get: {
          operationId: 'getOpenApiDocument',
          summary: 'This document',
          tags: ['System'],
          security: [],
          responses: {
            '200': {
              description: 'The OpenAPI document',
              content: { 'application/json': { schema: { type: 'object' } } },
            },
          },
        },
      },
      '/auth/login': {
        post: {
          operationId: 'login',
          summary: 'Sign in with email and password',
          tags: ['Auth'],
          security: [],
          requestBody: body('LoginRequest'),
          responses: {
            '200': ok('Signed in', 'LoginResponse'),
            '400': response('ValidationError'),
            '401': errorResponse('INVALID_CREDENTIALS: the email or the password is wrong'),
            '415': response('UnsupportedMediaType'),
            '429': response('TooManyRequests'),
            '500': response('InternalError'),
          },
        },
      },
      '/auth/demo': {
        post: {
          operationId: 'demoLogin',
          summary: 'Sign in as the demo dispatcher or technician, without a password',
          description:
            'In development and on the public demo only (GET /client-config says demoLogin); elsewhere 404. Rate limited per address on the demo.',
          tags: ['Auth'],
          security: [],
          requestBody: body('DemoLoginRequest'),
          responses: {
            '200': ok('Signed in', 'LoginResponse'),
            '400': response('ValidationError'),
            '404': errorResponse('NOT_FOUND: this deployment has no demo sign-in'),
            '415': response('UnsupportedMediaType'),
            '429': response('TooManyRequests'),
            '500': response('InternalError'),
          },
        },
      },
      '/client-config': {
        get: {
          operationId: 'getClientConfig',
          summary: 'What the dashboard and the app show before anyone signs in',
          tags: ['System'],
          security: [],
          responses: { '200': ok('The deployment', 'ClientConfig') },
        },
      },
      '/auth/me': {
        get: {
          operationId: 'getMe',
          summary: 'The signed-in user',
          tags: ['Auth'],
          responses: { '200': ok('The user', 'Me'), ...AUTHENTICATED },
        },
      },
      '/technicians': {
        get: {
          operationId: 'listTechnicians',
          summary: 'Active technicians, by name',
          tags: ['Technicians'],
          responses: { '200': ok('Technicians', 'TechnicianList'), ...DISPATCHER_ONLY },
        },
      },
      '/customers': {
        get: {
          operationId: 'listCustomers',
          summary: 'Customers by name',
          tags: ['Customers'],
          parameters: queryParameters(CustomerListQuery),
          responses: {
            '200': ok('Customers', 'CustomerList'),
            '400': response('ValidationError'),
            ...DISPATCHER_ONLY,
          },
        },
        post: {
          operationId: 'createCustomer',
          summary: 'Add a customer',
          description: 'Without lat and lng the address is looked up on the map (OpenStreetMap).',
          tags: ['Customers'],
          requestBody: body('CustomerCreate'),
          responses: {
            '201': {
              ...ok('Created', 'Customer'),
              headers: { Location: { $ref: '#/components/headers/Location' } },
            },
            '400': response('ValidationError'),
            '415': response('UnsupportedMediaType'),
            '503': errorResponse(
              'UPSTREAM_UNAVAILABLE: the address lookup is down; send lat and lng',
            ),
            ...DISPATCHER_ONLY,
          },
        },
      },
      '/customers/{id}': {
        get: {
          operationId: 'getCustomer',
          summary: 'One customer',
          tags: ['Customers'],
          parameters: [ID],
          responses: {
            '200': ok('The customer', 'Customer'),
            '400': response('ValidationError'),
            '404': response('NotFound'),
            ...DISPATCHER_ONLY,
          },
        },
        patch: {
          operationId: 'updateCustomer',
          summary: 'Change a customer',
          description: 'A changed address is looked up again unless lat and lng are sent with it.',
          tags: ['Customers'],
          parameters: [ID],
          requestBody: body('CustomerUpdate'),
          responses: {
            '200': ok('The changed customer', 'Customer'),
            '400': response('ValidationError'),
            '404': response('NotFound'),
            '415': response('UnsupportedMediaType'),
            '503': errorResponse(
              'UPSTREAM_UNAVAILABLE: the address lookup is down; send lat and lng',
            ),
            ...DISPATCHER_ONLY,
          },
        },
        delete: {
          operationId: 'deleteCustomer',
          summary: 'Delete a customer without jobs',
          tags: ['Customers'],
          parameters: [ID],
          responses: {
            '204': { description: 'Deleted' },
            '400': response('ValidationError'),
            '404': response('NotFound'),
            '409': errorResponse('CONFLICT: the customer has jobs'),
            ...DISPATCHER_ONLY,
          },
        },
      },
      '/jobs': {
        get: {
          operationId: 'listJobs',
          summary: 'Jobs by window start',
          description: `A technician sees only the jobs assigned to them. When more than ${MAX_LIST_SIZE} jobs match, the answer is 400: narrow the window with from and to.`,
          tags: ['Jobs'],
          parameters: queryParameters(JobListQuery),
          responses: {
            '200': ok('Jobs', 'JobList'),
            '400': response('ValidationError'),
            ...AUTHENTICATED,
          },
        },
        post: {
          operationId: 'createJob',
          summary: 'Create a job (status new)',
          tags: ['Jobs'],
          requestBody: body('JobCreate'),
          responses: {
            '201': {
              ...ok('Created', 'JobDetail'),
              headers: { Location: { $ref: '#/components/headers/Location' } },
            },
            '400': response('ValidationError'),
            '415': response('UnsupportedMediaType'),
            ...DISPATCHER_ONLY,
          },
        },
      },
      '/jobs/{id}': {
        get: {
          operationId: 'getJob',
          summary: 'One job with its history',
          tags: ['Jobs'],
          parameters: [ID],
          responses: {
            '200': ok('The job', 'JobDetail'),
            '400': response('ValidationError'),
            '404': response('NotFound'),
            ...AUTHENTICATED,
          },
        },
        patch: {
          operationId: 'updateJob',
          summary: 'Change the details of an open job',
          tags: ['Jobs'],
          parameters: [ID],
          requestBody: body('JobUpdate'),
          responses: {
            '200': ok('The changed job', 'JobDetail'),
            '400': response('ValidationError'),
            '404': response('NotFound'),
            '409': errorResponse(
              'STALE_JOB: changed since expectedUpdatedAt; INVALID_TRANSITION: done or cancelled',
            ),
            '415': response('UnsupportedMediaType'),
            ...DISPATCHER_ONLY,
          },
        },
      },
      '/jobs/{id}/actions': {
        post: {
          operationId: 'actOnJob',
          summary: 'Change the status of a job',
          description:
            'Dispatchers: assign (also to reassign), unassign, cancel. The assigned technician: start, arrive. allowedActions lists what is possible now.',
          tags: ['Jobs'],
          parameters: [ID],
          requestBody: body('JobActionRequest'),
          responses: {
            '200': ok('The changed job', 'JobDetail'),
            '400': response('ValidationError'),
            '403': response('Forbidden'),
            '404': response('NotFound'),
            '409': errorResponse(
              'INVALID_TRANSITION: the status does not allow it; STALE_JOB: changed since expectedUpdatedAt; CONFLICT: opId used for another change',
            ),
            '415': response('UnsupportedMediaType'),
            ...AUTHENTICATED,
          },
        },
      },
      ...fieldWorkPaths,
    },
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas,
      parameters: {
        Id: {
          name: 'id',
          in: 'path',
          required: true,
          description: 'Numeric id',
          schema: { type: 'integer', minimum: 1 },
        },
      },
      headers: {
        Location: { description: 'URL of the created resource', schema: { type: 'string' } },
      },
      responses: {
        ValidationError: errorResponse('VALIDATION_ERROR (with details per field) or INVALID_JSON'),
        Unauthorized: {
          ...errorResponse('UNAUTHORIZED: no token, or an invalid or expired one'),
          headers: {
            'WWW-Authenticate': { description: 'Bearer challenge', schema: { type: 'string' } },
          },
        },
        Forbidden: errorResponse('FORBIDDEN: the user’s role does not allow this'),
        NotFound: errorResponse('NOT_FOUND'),
        UnsupportedMediaType: errorResponse(
          'UNSUPPORTED_MEDIA_TYPE: the body must be JSON (multipart/form-data for uploads)',
        ),
        PayloadTooLarge: errorResponse('PAYLOAD_TOO_LARGE: the file is too large'),
        TooManyRequests: errorResponse('TOO_MANY_REQUESTS'),
        InternalError: errorResponse('INTERNAL_ERROR'),
      },
    },
  };
}
