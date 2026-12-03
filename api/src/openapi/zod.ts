import { z } from 'zod';
import type { JsonSchema, Parameter } from './types.js';

/*
 * The request schemas the API validates with (zod) as OpenAPI's JSON Schema, so the document
 * shows exactly what the API accepts. "input" is what a client sends, before transforms such
 * as trimming or turning a date-time into a Date.
 */

export function jsonSchemaOf(schema: z.ZodType): JsonSchema {
  const { $schema: _dialect, ...jsonSchema } = z.toJSONSchema(schema, { io: 'input' });
  return jsonSchema;
}

/** One query parameter per field of the schema, described by the field's meta description. */
export function queryParameters(schema: z.ZodObject): Parameter[] {
  return Object.entries(schema.shape).map(([name, field]: [string, z.ZodType]) => {
    const { description, ...fieldSchema } = jsonSchemaOf(field);
    return {
      name,
      in: 'query',
      description: typeof description === 'string' ? description : '',
      required: !field.safeParse(undefined).success,
      schema: fieldSchema,
    };
  });
}
