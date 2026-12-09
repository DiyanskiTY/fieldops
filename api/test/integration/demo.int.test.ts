import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { expectDocumented } from '../support/openapi.js';
import {
  appWith,
  closeApiFixture,
  DISPATCHER_EMAIL,
  startApiFixture,
  TECH_EMAILS,
  type ApiFixture,
} from './api-fixture.js';

let fx: ApiFixture;
/** The same data, deployed as the public demo. */
let demo: Express;

beforeAll(async () => {
  fx = await startApiFixture();
  demo = demoApp();
});
afterAll(async () => {
  await closeApiFixture(fx);
});

function demoApp(demoRateLimit = {}): Express {
  return appWith(fx, {
    config: { ...fx.config, demo: { ...fx.config.demo, mode: true, login: true } },
    demoRateLimit,
  });
}

const tryAs = (app: Express, role: string) => request(app).post('/api/auth/demo').send({ role });

describe('a normal deployment', () => {
  it('has no demo sign-in, and says so to the clients', async () => {
    const res = await tryAs(fx.app, 'technician');
    expect(res.status).toBe(404);
    expectDocumented(res, 'post', '/auth/demo');

    const config = await request(fx.app).get('/api/client-config');
    expect(config.status).toBe(200);
    expectDocumented(config, 'get', '/client-config');
    expect(config.body).toEqual({ demoMode: false, demoLogin: false });
  });
});

describe('the public demo', () => {
  it('tells the clients to offer the demo sign-in', async () => {
    const res = await request(demo).get('/api/client-config');
    expect(res.body).toEqual({ demoMode: true, demoLogin: true });
  });

  it.each([
    ['dispatcher', DISPATCHER_EMAIL],
    ['technician', TECH_EMAILS[0]],
  ])('signs a visitor in as the demo %s, without a password', async (role, email) => {
    const res = await tryAs(demo, role);
    expect(res.status).toBe(200);
    expectDocumented(res, 'post', '/auth/demo');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.user.email).toBe(email);

    const me = await request(demo)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${res.body.accessToken as string}`);
    expect(me.status).toBe(200);
    expect(me.body.user.role).toBe(role);
  });

  it('signs no one in as anything else', async () => {
    for (const body of [{ role: 'admin' }, {}, { role: 'technician', email: TECH_EMAILS[1] }]) {
      const res = await request(demo).post('/api/auth/demo').send(body);
      expect(res.status).toBe(400);
      expectDocumented(res, 'post', '/auth/demo');
    }
  });

  it('limits demo sign-ins per address', async () => {
    const limited = demoApp({ logins: 2 });
    expect((await tryAs(limited, 'technician')).status).toBe(200);
    expect((await tryAs(limited, 'dispatcher')).status).toBe(200);
    const res = await tryAs(limited, 'technician');
    expect(res.status).toBe(429);
    expectDocumented(res, 'post', '/auth/demo');
  });

  it('limits changes per address, leaving reads and the health check alone', async () => {
    // The demo sign-in is a change too.
    const limited = demoApp({ writes: 2 });
    const { accessToken } = (await tryAs(limited, 'technician')).body as { accessToken: string };
    const auth = { Authorization: `Bearer ${accessToken}` };
    expect((await request(limited).post('/api/me/shift/start').set(auth)).status).toBe(204);
    expect((await request(limited).post('/api/me/shift/stop').set(auth)).status).toBe(429);
    expect((await request(limited).get('/api/jobs').set(auth)).status).toBe(200);
    expect((await request(limited).get('/api/health')).status).toBe(200);
  });

  it('limits photo and completion uploads per address and hour', async () => {
    const limited = demoApp({ uploadsPerHour: 1 });
    const { accessToken } = (await tryAs(limited, 'technician')).body as { accessToken: string };
    const upload = () =>
      request(limited)
        .post('/api/jobs/1/photos')
        .set('Authorization', `Bearer ${accessToken}`)
        .field('clientId', 'x');
    // The first is refused for what it is (it counts all the same), the second for the limit.
    expect((await upload()).status).not.toBe(429);
    expect((await upload()).status).toBe(429);
  });

  // Express matches routes ignoring case and a trailing slash: so do the limits.
  it.each([
    ['new jobs', { createsPerHour: 1 }, '/api/jobs', '/api/Jobs/'],
    ['new customers', { createsPerHour: 1 }, '/api/customers', '/api/CUSTOMERS'],
    ['photos', { uploadsPerHour: 1 }, '/api/jobs/1/photos', '/api/jobs/1/Photos/'],
    ['completions', { uploadsPerHour: 1 }, '/api/jobs/1/complete', '/api/Jobs/1/complete/'],
  ])('counts %s however the path is written', async (_what, limits, first, second) => {
    const limited = demoApp(limits);
    const { accessToken } = (await tryAs(limited, 'dispatcher')).body as { accessToken: string };
    const post = (path: string) =>
      request(limited).post(path).set('Authorization', `Bearer ${accessToken}`).send({});
    // The first is refused for what it is (it counts all the same), the second for the limit.
    expect((await post(first)).status).not.toBe(429);
    expect((await post(second)).status).toBe(429);
  });

  it('refuses a position off shift, as everywhere: the phone then starts its shift again', async () => {
    const tech = (await tryAs(demo, 'technician')).body as { accessToken: string };
    const auth = { Authorization: `Bearer ${tech.accessToken}` };
    // As after the nightly reset, which restarts the API and so ends every shift.
    await request(demo).post('/api/me/shift/stop').set(auth);
    const res = await request(demo)
      .put('/api/me/location')
      .set(auth)
      .send({ lat: 42.4246, lng: 25.6306, accuracy: 8 });
    expect(res.status).toBe(409);
    expectDocumented(res, 'put', '/me/location');
  });

  it("keeps no phone's position: visitors share the technician account", async () => {
    const tech = (await tryAs(demo, 'technician')).body as { accessToken: string };
    const auth = { Authorization: `Bearer ${tech.accessToken}` };
    expect((await request(demo).post('/api/me/shift/start').set(auth)).status).toBe(204);
    const reported = await request(demo)
      .put('/api/me/location')
      .set(auth)
      .send({ lat: 42.4246, lng: 25.6306, accuracy: 8 });
    expect(reported.status).toBe(204);

    const dispatcher = (await tryAs(demo, 'dispatcher')).body as { accessToken: string };
    const list = await request(demo)
      .get('/api/technicians')
      .set('Authorization', `Bearer ${dispatcher.accessToken}`);
    const technician = (
      list.body as { data: { email: string; onShift: boolean; position: unknown }[] }
    ).data.find((t) => t.email === TECH_EMAILS[0]);
    expect(technician).toMatchObject({ onShift: true, position: null });
  });
});
