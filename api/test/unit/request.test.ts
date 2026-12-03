import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  csvOf,
  dateTime,
  optionalEmail,
  optionalText,
  positiveInt,
  queryInt,
  text,
} from '../../src/lib/fields.js';
import { parseBody, parseId, parseQuery } from '../../src/lib/request.js';
import { createErrorHandler } from '../../src/middleware/error-handler.js';

/*
 * The request-parsing module through its interface: a tiny app whose routes answer with what
 * parseBody / parseQuery / parseId return, behind the real JSON parser and error handler.
 */
const Thing = z.strictObject({
  name: text(10),
  note: optionalText(20),
  email: optionalEmail(),
  when: dateTime(),
  count: positiveInt().optional(),
});
const Patch = Thing.partial();
const Query = z.strictObject({
  status: csvOf(['open', 'closed']).optional(),
  limit: queryInt().optional(),
});

const app = express();
app.use(express.json());
app.post('/things', (req, res) => {
  const thing = parseBody(req, Thing);
  res.json({ ...thing, when: thing.when.toISOString(), whenIsDate: thing.when instanceof Date });
});
app.patch('/things/:id', (req, res) => {
  res.json({ id: parseId(req), patch: parseBody(req, Patch) });
});
app.get('/things', (req, res) => {
  res.json(parseQuery(req, Query));
});
app.use(createErrorHandler({ isProduction: true }));

const valid = { name: '  Boiler ', when: '2026-12-03T09:00:00+02:00' };
const issues = (res: request.Response) =>
  res.body.error.details as { field: string; message: string }[];

describe('parseBody', () => {
  it('returns the parsed body: trimmed text, dates as Date', async () => {
    const res = await request(app)
      .post('/things')
      .send({ ...valid, count: 3 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      name: 'Boiler',
      when: '2026-12-03T07:00:00.000Z',
      whenIsDate: true,
      count: 3,
    });
  });

  it('reports each missing required field as required, also without any body', async () => {
    for (const send of [(r: request.Test) => r.send({}), (r: request.Test) => r]) {
      const res = await send(request(app).post('/things'));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(issues(res)).toEqual([
        { field: 'name', message: 'is required' },
        { field: 'when', message: 'is required' },
      ]);
    }
  });

  it('reports a wrong type, a too long text and a bad date with their own messages', async () => {
    const res = await request(app)
      .post('/things')
      .send({ name: 'x'.repeat(11), when: '2026-12-03T09:00', count: 'many' });
    expect(issues(res)).toEqual([
      { field: 'name', message: 'must be 1 to 10 characters' },
      {
        field: 'when',
        message: 'must be a date-time with seconds and a time zone, e.g. 2026-12-03T09:00:00Z',
      },
      { field: 'count', message: 'must be a positive integer' },
    ]);
    expect(res.body.error.message).toBe('Request validation failed for: name, when, count');
  });

  it.each(['2026-02-30T09:00:00Z', '2026-12-03T09:00:00', '2026-12-03'])(
    'refuses the date-time %s',
    async (when) => {
      const res = await request(app)
        .post('/things')
        .send({ ...valid, when });
      expect(issues(res).map((issue) => issue.field)).toEqual(['when']);
    },
  );

  it('refuses unknown fields, one issue each', async () => {
    const res = await request(app)
      .post('/things')
      .send({ ...valid, vip: true, rank: 1 });
    expect(issues(res)).toEqual([
      { field: 'vip', message: 'is not an allowed field' },
      { field: 'rank', message: 'is not an allowed field' },
    ]);
  });

  it('refuses a JSON array as the body', async () => {
    for (const body of [[valid], []]) {
      const res = await request(app)
        .post('/things')
        .set('content-type', 'application/json')
        .send(body);
      expect(res.status).toBe(400);
      expect(issues(res)).toEqual([{ field: 'body', message: 'must be a JSON object' }]);
    }
  });

  it('answers 415 for a body that is not JSON', async () => {
    const res = await request(app).post('/things').set('content-type', 'text/plain').send('hi');
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('stores an empty optional text or email as null, and refuses a bad email', async () => {
    const ok = await request(app)
      .post('/things')
      .send({ ...valid, note: '  ', email: '' });
    expect(ok.body).toMatchObject({ note: null, email: null });
    const bad = await request(app)
      .post('/things')
      .send({ ...valid, email: 'nope' });
    expect(issues(bad)).toEqual([{ field: 'email', message: 'must be an email address' }]);
    const tooLong = await request(app)
      .post('/things')
      .send({ ...valid, note: 'x'.repeat(21) });
    expect(issues(tooLong)).toEqual([{ field: 'note', message: 'must be at most 20 characters' }]);
  });
});

describe('parseBody for a partial update', () => {
  it('keeps null (clear the field) and leaves out what was not sent', async () => {
    const res = await request(app).patch('/things/7').send({ note: null });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 7, patch: { note: null } });
  });

  it('refuses null for a field that cannot be empty', async () => {
    const res = await request(app).patch('/things/7').send({ name: null });
    expect(issues(res)).toEqual([{ field: 'name', message: 'must be a string' }]);
  });
});

describe('parseId', () => {
  it.each(['0', '-1', 'abc', '1.5', '01', '4294967296'])('refuses the id %s', async (id) => {
    const res = await request(app).patch(`/things/${id}`).send({});
    expect(res.status).toBe(400);
    expect(issues(res)).toEqual([{ field: 'id', message: 'must be a positive integer' }]);
  });
});

describe('parseQuery', () => {
  it('splits a comma-separated list and converts numbers', async () => {
    const res = await request(app).get('/things').query({ status: 'open, closed', limit: '5' });
    expect(res.body).toEqual({ status: ['open', 'closed'], limit: 5 });
  });

  it('refuses unknown parameters and values outside the list', async () => {
    const res = await request(app).get('/things').query({ status: 'open,lost', page: '2' });
    expect(issues(res)).toEqual([
      { field: 'status', message: 'must be a comma-separated list of: open, closed' },
      { field: 'page', message: 'is not a supported query parameter' },
    ]);
  });
});
