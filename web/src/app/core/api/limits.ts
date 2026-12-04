/*
 * The longest text the API accepts in each field, for the forms' maxlength and their messages.
 * The API checks them again; limits.spec.ts keeps them in step with api/openapi.json.
 */

export const JOB_LIMITS = { title: 160, description: 4000, siteAddress: 255 } as const;

/** A note kept in the history with a change of status, e.g. why the job was cancelled. */
export const NOTE_LIMIT = 500;

export const CUSTOMER_LIMITS = { name: 160, phone: 40, email: 255, address: 255 } as const;
