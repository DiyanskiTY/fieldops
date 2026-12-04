import openapiDocument from '../../../../../api/openapi.json';
import { CUSTOMER_LIMITS, JOB_LIMITS, NOTE_LIMIT } from './limits';

interface Schema {
  maxLength?: number;
  anyOf?: Schema[];
  oneOf?: Schema[];
  properties?: Record<string, Schema>;
}

const schemas = (openapiDocument as { components: { schemas: Record<string, Schema> } }).components
  .schemas;

/** The field's maxLength in a request schema, through its nullable and union wrappers. */
function maxLength(schemaName: string, field: string): number {
  const found = new Set<number>();
  const visit = (schema: Schema | undefined, inField: boolean): void => {
    if (!schema) return;
    if (inField && schema.maxLength !== undefined) found.add(schema.maxLength);
    for (const part of [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])]) visit(part, inField);
    if (!inField) visit(schema.properties?.[field], true);
  };
  visit(schemas[schemaName], false);
  expect([...found], `${schemaName}.${field}`).toHaveLength(1);
  return [...found][0]!;
}

describe('the forms’ limits match the API’s (api/openapi.json)', () => {
  it.each(['JobCreate', 'JobUpdate'])('%s', (schema) => {
    expect(maxLength(schema, 'title')).toBe(JOB_LIMITS.title);
    expect(maxLength(schema, 'description')).toBe(JOB_LIMITS.description);
    expect(maxLength(schema, 'siteAddress')).toBe(JOB_LIMITS.siteAddress);
  });

  it('JobActionRequest', () => {
    expect(maxLength('JobActionRequest', 'note')).toBe(NOTE_LIMIT);
  });

  it.each(['CustomerCreate', 'CustomerUpdate'])('%s', (schema) => {
    for (const field of ['name', 'phone', 'email', 'address'] as const) {
      expect(maxLength(schema, field)).toBe(CUSTOMER_LIMITS[field]);
    }
  });
});
