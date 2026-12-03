import type { z } from 'zod';
import { ref } from './schemas.js';
import type { JsonSchema, MediaType, Reference, RequestBody, Response } from './types.js';
import { jsonSchemaOf } from './zod.js';

/* Building blocks of the OpenAPI document's operations. */

export const json = (schemaName: string) => ({ 'application/json': { schema: ref(schemaName) } });
export const response = (name: string): Reference => ({ $ref: `#/components/responses/${name}` });
export const ok = (description: string, schemaName: string): Response => ({
  description,
  content: json(schemaName),
});
export const body = (schemaName: string): RequestBody => ({
  required: true,
  content: json(schemaName),
});
export const errorResponse = (description: string): Response => ({
  description,
  content: json('Error'),
});
export const ID: Reference = { $ref: '#/components/parameters/Id' };

/** Errors any authenticated operation can return. */
export const AUTHENTICATED = { '401': response('Unauthorized'), '500': response('InternalError') };
export const DISPATCHER_ONLY = { ...AUTHENTICATED, '403': response('Forbidden') };

/**
 * A multipart/form-data body: the text fields of the zod schema plus one required file.
 * format: binary is what Swagger UI shows as a file picker.
 */
export function multipartBody(
  fields: z.ZodObject,
  file: { name: string; description: string; contentType: string },
): RequestBody {
  const schema = jsonSchemaOf(fields);
  const properties = (schema.properties ?? {}) as Record<string, JsonSchema>;
  const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
  const media: MediaType = {
    schema: {
      ...schema,
      properties: {
        ...properties,
        [file.name]: { type: 'string', format: 'binary', description: file.description },
      },
      required: [...required, file.name],
    },
    encoding: { [file.name]: { contentType: file.contentType } },
  };
  return { required: true, content: { 'multipart/form-data': media } };
}
