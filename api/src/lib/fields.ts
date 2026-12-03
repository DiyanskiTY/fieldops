import { z } from 'zod';

/*
 * zod schemas for the fields the API's requests share, each with the message a client sees
 * when the value is wrong. Request schemas are built from these, so the same kind of field
 * behaves (and is documented) the same everywhere.
 */

/** Largest value of an INT UNSIGNED id column. */
export const MAX_ID = 4_294_967_295;

/** A required string, trimmed, 1..max characters. */
export const text = (max: number) => {
  const length = { error: `must be 1 to ${max} characters` };
  return z.string({ error: 'must be a string' }).trim().min(1, length).max(max, length);
};

/** An optional string that may be null; an empty (or blank) one is stored as null. */
export const optionalText = (max: number) =>
  z
    .string({ error: 'must be a string or null' })
    .trim()
    .max(max, { error: `must be at most ${max} characters` })
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();

/** An optional email address that may be null; an empty one is stored as null. */
export const optionalEmail = (max = 255) => {
  const message = { error: 'must be an email address' };
  return z
    .union([z.literal('').transform(() => null), z.email(message).max(max, message)], message)
    .nullable()
    .optional();
};

const DATE_TIME_MESSAGE =
  'must be a date-time with seconds and a time zone, e.g. 2026-12-03T09:00:00Z';

/** RFC 3339, as the OpenAPI date-time format requires: seconds and a time zone. Read as a Date. */
export const dateTime = () =>
  z.iso.datetime({ offset: true, error: DATE_TIME_MESSAGE }).transform((value) => new Date(value));

/** A number of degrees from -max to max: latitude (90) or longitude (180). */
export const degrees = (max: 90 | 180) => {
  const message = { error: `must be a number from -${max} to ${max}` };
  return z.number(message).min(-max, message).max(max, message);
};

/** A positive integer in a JSON body, e.g. an id. */
export const positiveInt = () => {
  const message = { error: 'must be a positive integer' };
  return z.int(message).min(1, message).max(MAX_ID, message);
};

/** A positive integer in the query string, where every value arrives as text. */
export const queryInt = () => {
  const message = { error: 'must be a positive integer' };
  return z.coerce.number(message).int(message).min(1, message).max(MAX_ID, message);
};

/** A comma-separated list of the values, e.g. ?status=new,assigned; read as an array. */
export const csvOf = <const T extends readonly [string, ...string[]]>(values: T) => {
  const message = { error: `must be a comma-separated list of: ${values.join(', ')}` };
  return z
    .string(message)
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0),
    )
    .pipe(z.array(z.enum(values, message), message).min(1, message));
};

/** A client-made id for one change (a UUID), so a retried request applies only once. */
export const OP_ID_MAX_LENGTH = 64;
export const opId = () =>
  z
    .string({ error: 'must be a string' })
    .regex(new RegExp(`^[A-Za-z0-9_-]{8,${OP_ID_MAX_LENGTH}}$`), {
      error: `must be 8 to ${OP_ID_MAX_LENGTH} characters: letters, digits, "-" or "_" (a UUID)`,
    });
