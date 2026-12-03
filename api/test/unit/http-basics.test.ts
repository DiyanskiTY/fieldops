import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { createLogger } from '../../src/logger.js';
import { loggableUrl } from '../../src/middleware/request-logger.js';
import { expectDocumented } from '../support/openapi.js';
import { makeConfig } from './helpers.js';

/*
 * What every request goes through, before any route that needs the database: health with the
 * database down, the JSON error format, request ids, CORS and the documentation pages.
 * Port 9 has nothing listening, so the database is "down" without any network access.
 */
const config = makeConfig({ DB_PORT: '9', CORS_ORIGIN: 'http://localhost:4500' });
const db = createDb(config);
const app = createApp({ config, db, logger: createLogger(config), healthCheckTimeoutMs: 500 });
afterAll(() => db.destroy());

describe('GET /api/health', () => {
  it('answers 503 degraded while the database is down', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expectDocumented(res, 'get', '/health');
    expect(res.body).toMatchObject({ status: 'degraded', db: 'down' });
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('errors', () => {
  it('answers unknown paths outside /api with a JSON 404', async () => {
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'No route matches GET /nope' },
    });
  });

  it('protects unknown /api paths like every other one (401 before 404)', async () => {
    expect((await request(app).get('/api/nope')).status).toBe(401);
  });

  it('answers malformed JSON with 400 INVALID_JSON', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('content-type', 'application/json')
      .send('{"email":');
    expect(res.status).toBe(400);
    expectDocumented(res, 'post', '/auth/login');
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('answers a body over 1 MB with 413', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'a@b.c', password: 'x'.repeat(1024 * 1024 + 10) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('answers a body that is not JSON with 415', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('content-type', 'text/plain')
      .send('hi');
    expect(res.status).toBe(415);
    expectDocumented(res, 'post', '/auth/login');
  });

  it('answers a JSON array instead of an object with 400', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send([{ email: 'a' }]);
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([{ field: 'body', message: 'must be a JSON object' }]);
  });

  it.each([
    ['another scheme', 'Basic dXNlcjpwYXNz'],
    ['a malformed token', 'Bearer not a token'],
    ['a token that is not a JWT', 'Bearer abc.def.ghi'],
  ])('answers %s with 401 invalid_token', async (_case, header) => {
    const res = await request(app).get('/api/auth/me').set('Authorization', header);
    expect(res.status).toBe(401);
    expectDocumented(res, 'get', '/auth/me');
    expect(res.headers['www-authenticate']).toBe('Bearer realm="fieldops", error="invalid_token"');
  });
});

describe('headers', () => {
  it('echoes a sane X-Request-Id and replaces an unsafe one', async () => {
    const kept = await request(app).get('/nope').set('X-Request-Id', 'abc-123');
    expect(kept.headers['x-request-id']).toBe('abc-123');
    const replaced = await request(app).get('/nope').set('X-Request-Id', 'bad id with spaces');
    expect(replaced.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('keeps every API answer out of search engines', async () => {
    expect((await request(app).get('/nope')).headers['x-robots-tag']).toBe('noindex, nofollow');
  });

  it('allows the dashboard origin and no other', async () => {
    const allowed = await request(app).get('/nope').set('Origin', 'http://localhost:4500');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:4500');
    const other = await request(app).get('/nope').set('Origin', 'https://evil.example');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('documentation', () => {
  it('serves the OpenAPI document', async () => {
    const res = await request(app).get('/api/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.info.title).toBe('FieldOps API');
  });

  it('serves Swagger UI at /api/docs/, redirecting the path without a slash', async () => {
    const redirect = await request(app).get('/api/docs');
    expect(redirect.status).toBe(301);
    expect(redirect.headers.location).toBe('/api/docs/');

    const page = await request(app).get('/api/docs/');
    expect(page.status).toBe(200);
    expect(page.text).toContain('FieldOps API docs');

    expect((await request(app).get('/api/docs/swagger-ui.css')).status).toBe(200);
    expect((await request(app).get('/api/docs/index.html')).status).toBe(404);
  });
});

describe('the request log', () => {
  it('leaves out file-link signatures and phone tokens', () => {
    expect(loggableUrl('/api/files/photos/12/a.jpg?exp=1764756000&sig=abc-_123')).toBe(
      '/api/files/photos/12/a.jpg?exp=1764756000&sig=[redacted]',
    );
    expect(loggableUrl('/api/me/devices/phone%3AAPA91bxyz')).toBe('/api/me/devices/[redacted]');
    expect(loggableUrl('/api/jobs?status=new')).toBe('/api/jobs?status=new');
  });
});
