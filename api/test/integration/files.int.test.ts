import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cameraPhoto } from '../support/images.js';
import { expectDocumented } from '../support/openapi.js';
import {
  closeApiFixture,
  DISPATCHER_EMAIL,
  inProgressJob,
  signIn,
  startApiFixture,
  TECH_EMAILS,
  type ApiFixture,
} from './api-fixture.js';

let fx: ApiFixture;
let photoUrl: string;

beforeAll(async () => {
  fx = await startApiFixture();
  const dispatcher = await signIn(fx.app, DISPATCHER_EMAIL);
  const tech = await signIn(fx.app, TECH_EMAILS[0]);
  const { id } = await inProgressJob(fx, dispatcher, tech);
  const res = await request(fx.app)
    .post(`/api/jobs/${id}/photos`)
    .set(tech.auth)
    .field('clientId', randomUUID())
    .field('takenAt', '2026-03-10T09:30:00Z')
    .attach('photo', await cameraPhoto(400, 300), { filename: 'a.jpg', contentType: 'image/jpeg' });
  photoUrl = (res.body as { url: string }).url;
});
afterAll(async () => {
  await closeApiFixture(fx);
});

/** The link with one part of it changed. */
function tamper(url: string, change: (u: URL) => void): string {
  const parsed = new URL(url, 'http://api.test');
  change(parsed);
  return `${parsed.pathname}${parsed.search}`;
}

describe('GET /api/files/{kind}/{jobId}/{name}', () => {
  it('serves a file to anyone with a valid link, without a login, privately cached', async () => {
    const res = await request(fx.app).get(photoUrl);
    expect(res.status).toBe(200);
    expectDocumented(res, 'get', '/files/{kind}/{jobId}/{name}');
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['cache-control']).toMatch(/^private, max-age=\d+$/);
    // The dashboard may run on another origin in development.
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });

  it.each([
    ['a forged signature', (u: URL) => u.searchParams.set('sig', 'A'.repeat(43))],
    [
      'a later expiry',
      (u: URL) => u.searchParams.set('exp', String(Number(u.searchParams.get('exp')) + 600)),
    ],
    ['no signature', (u: URL) => u.searchParams.delete('sig')],
    ['another job', (u: URL) => (u.pathname = u.pathname.replace(/\/photos\/\d+\//, '/photos/1/'))],
  ])('refuses a link with %s', async (_case, change) => {
    const res = await request(fx.app).get(tamper(photoUrl, change));
    expect(res.status).toBe(403);
    expectDocumented(res, 'get', '/files/{kind}/{jobId}/{name}');
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it.each([
    '/api/files/secrets/1/x.jpg',
    '/api/files/photos/1/..%2F..%2F.env',
    '/api/files/photos/abc/x.jpg',
  ])('refuses the path %s', async (path) => {
    const res = await request(fx.app).get(`${path}?exp=9999999999&sig=x`);
    expect([400, 404]).toContain(res.status);
  });
});
