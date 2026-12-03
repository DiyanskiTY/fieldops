import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/version.js';
import { expectDocumented } from '../support/openapi.js';
import { closeApiFixture, startApiFixture, type ApiFixture } from './api-fixture.js';

let fx: ApiFixture;
beforeAll(async () => {
  fx = await startApiFixture();
});
afterAll(async () => {
  await closeApiFixture(fx);
});

describe('GET /api/health', () => {
  it('answers 200 ok with the version while the database answers', async () => {
    const res = await request(fx.app).get('/api/health');
    expect(res.status).toBe(200);
    expectDocumented(res, 'get', '/health');
    expect(res.body).toMatchObject({ status: 'ok', db: 'up', version: APP_VERSION });
  });
});
