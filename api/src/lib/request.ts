import type { Request } from 'express';
import { z } from 'zod';
import { MAX_ID } from './fields.js';
import { HttpError, validationError, type FieldIssue } from './http-error.js';

/*
 * Reads a request's body, query or path id through a zod schema. The same schema documents
 * the request in the OpenAPI document and gives the handler its TypeScript type, so the
 * three cannot drift apart. Every problem becomes one 400 VALIDATION_ERROR with
 * {"field","message"} details, at most one per field.
 */

type Location = 'body' | 'query';

const UNKNOWN_FIELD: Record<Location, string> = {
  body: 'is not an allowed field',
  query: 'is not a supported query parameter',
};

/** The client's wording of one zod issue; the schemas carry their own messages. */
function messageOf(issue: z.core.$ZodIssue): string {
  if (issue.code === 'invalid_type' && issue.path.length === 0) return 'must be a JSON object';
  if (issue.code === 'invalid_type' && issue.input === undefined) return 'is required';
  return issue.message;
}

function toFieldIssues(error: z.ZodError, location: Location): FieldIssue[] {
  const issues = error.issues.flatMap((issue): FieldIssue[] =>
    issue.code === 'unrecognized_keys'
      ? issue.keys.map((key) => ({ field: key, message: UNKNOWN_FIELD[location] }))
      : [{ field: String(issue.path[0] ?? location), message: messageOf(issue) }],
  );
  const seen = new Set<string>();
  return issues.filter((issue) => !seen.has(issue.field) && seen.add(issue.field));
}

function parse<S extends z.ZodType>(schema: S, value: unknown, location: Location): z.output<S> {
  const result = schema.safeParse(value, { reportInput: true });
  if (!result.success) throw validationError(toFieldIssues(result.error, location));
  return result.data;
}

/** The JSON body, checked by the schema. No body counts as {}; 415 for a body that is not JSON. */
export function parseBody<S extends z.ZodType>(req: Request, schema: S): z.output<S> {
  const hasContent =
    req.headers['transfer-encoding'] !== undefined ||
    Number(req.headers['content-length'] ?? 0) > 0;
  if (hasContent && !req.is('application/json')) {
    throw new HttpError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Request body must be JSON (Content-Type: application/json)',
    );
  }
  const body: unknown = req.body;
  return parse(schema, body ?? {}, 'body');
}

/** The text fields of a multipart/form-data body (see lib/upload.ts), checked by the schema. */
export function parseFields<S extends z.ZodType>(req: Request, schema: S): z.output<S> {
  const fields: unknown = req.body;
  return parse(schema, fields ?? {}, 'body');
}

/** The query string, checked by the schema. */
export function parseQuery<S extends z.ZodType>(req: Request, schema: S): z.output<S> {
  return parse(schema, req.query, 'query');
}

const ID = z
  .string()
  .regex(/^[1-9]\d{0,9}$/)
  .transform(Number)
  .refine((id) => id <= MAX_ID);

/** A positive integer id in the path, e.g. /jobs/:id. */
export function parseId(req: Request, name = 'id'): number {
  const result = ID.safeParse(req.params[name]);
  if (!result.success)
    throw validationError([{ field: name, message: 'must be a positive integer' }]);
  return result.data;
}
