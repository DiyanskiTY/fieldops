import { Router } from 'express';
import { z } from 'zod';
import { optionalEmail, optionalText, text } from '../../lib/fields.js';
import { parseBody, parseId, parseQuery } from '../../lib/request.js';
import { requireRole } from '../auth/require-auth.js';
import type { Customers } from './customers.js';

export const CUSTOMER_LIMITS = { name: 160, phone: 40, email: 255, address: 255, q: 100 } as const;

const degrees = (max: number) => {
  const message = { error: `must be a number from -${max} to ${max}` };
  return z.number(message).min(-max, message).max(max, message);
};

const customerFields = {
  name: text(CUSTOMER_LIMITS.name),
  phone: optionalText(CUSTOMER_LIMITS.phone),
  email: optionalEmail(CUSTOMER_LIMITS.email),
  address: text(CUSTOMER_LIMITS.address),
  lat: degrees(90).optional(),
  lng: degrees(180).optional(),
};

/** lat and lng come together (a point picked on the map) or not at all. */
function bothOrNeither(value: { lat?: number; lng?: number }, ctx: z.RefinementCtx): void {
  if (value.lat !== undefined && value.lng === undefined) {
    ctx.addIssue({ code: 'custom', path: ['lng'], message: 'is required with lat' });
  }
  if (value.lng !== undefined && value.lat === undefined) {
    ctx.addIssue({ code: 'custom', path: ['lat'], message: 'is required with lng' });
  }
}

const COORDINATES_NOTE =
  'Send lat and lng together, or neither: then the address is looked up on the map.';

export const CustomerCreate = z
  .strictObject(customerFields)
  .superRefine(bothOrNeither)
  .meta({ description: COORDINATES_NOTE });

export const CustomerUpdate = z
  .strictObject(customerFields)
  .partial()
  .superRefine(bothOrNeither)
  .refine((value) => Object.keys(value).length > 0, { error: 'must contain at least one field' })
  .meta({
    description: `At least one field. A changed address is looked up again. ${COORDINATES_NOTE}`,
    minProperties: 1,
  });

export const CustomerListQuery = z.strictObject({
  q: z
    .string({ error: 'must be a string' })
    .trim()
    .max(CUSTOMER_LIMITS.q, { error: `must be at most ${CUSTOMER_LIMITS.q} characters` })
    .optional()
    .meta({ description: 'Part of the name or the address.' }),
});

/** Customers are managed by dispatchers only. */
export function createCustomersRouter({ customers }: { customers: Customers }): Router {
  const router = Router();
  router.use('/customers', requireRole('dispatcher'));

  router.get('/customers', async (req, res) => {
    res.json({ data: await customers.list(parseQuery(req, CustomerListQuery)) });
  });

  router.post('/customers', async (req, res) => {
    const customer = await customers.create(parseBody(req, CustomerCreate));
    res.status(201).location(`/api/customers/${customer.id}`).json(customer);
  });

  router.get('/customers/:id', async (req, res) => {
    res.json(await customers.get(parseId(req)));
  });

  router.patch('/customers/:id', async (req, res) => {
    const id = parseId(req);
    res.json(await customers.update(id, parseBody(req, CustomerUpdate)));
  });

  router.delete('/customers/:id', async (req, res) => {
    await customers.remove(parseId(req));
    res.status(204).end();
  });

  return router;
}
