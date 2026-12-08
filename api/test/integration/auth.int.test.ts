import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectDocumented } from '../support/openapi.js';
import {
  appWith,
  closeApiFixture,
  DEMO_PASSWORD,
  DISPATCHER_EMAIL,
  signIn,
  startApiFixture,
  TECH_EMAILS,
  type ApiFixture,
} from './api-fixture.js';

let fx: ApiFixture;

beforeAll(async () => {
  fx = await startApiFixture();
});
afterAll(async () => {
  await closeApiFixture(fx);
});

const login = (email: string, password: string) =>
  request(fx.app).post('/api/auth/login').send({ email, password });

describe('POST /api/auth/login', () => {
  it('signs a dispatcher in and returns a bearer token with the user', async () => {
    const res = await login(DISPATCHER_EMAIL, DEMO_PASSWORD);
    expect(res.status).toBe(200);
    expectDocumented(res, 'post', '/auth/login');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      tokenType: 'Bearer',
      user: { email: DISPATCHER_EMAIL, role: 'dispatcher', name: 'Maria Petrova' },
    });
  });

  it('accepts the email in any case and with spaces around it', async () => {
    const res = await login(`  ${TECH_EMAILS[0].toUpperCase()} `, DEMO_PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ user: { role: 'technician' } });
  });

  it.each([
    ['a wrong password', DISPATCHER_EMAIL, 'wrong-password'],
    ['an unknown email', 'nobody@fieldops.local', DEMO_PASSWORD],
  ])('refuses %s with the same answer', async (_case, email, password) => {
    const res = await login(email, password);
    expect(res.status).toBe(401);
    expectDocumented(res, 'post', '/auth/login');
    expect(res.body).toEqual({
      error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect' },
    });
  });

  it('refuses a deactivated account', async () => {
    await fx.db('users').where({ email: TECH_EMAILS[2] }).update({ active: false });
    try {
      expect((await login(TECH_EMAILS[2], DEMO_PASSWORD)).status).toBe(401);
    } finally {
      await fx.db('users').where({ email: TECH_EMAILS[2] }).update({ active: true });
    }
  });

  it('rejects a body without the fields', async () => {
    const res = await request(fx.app).post('/api/auth/login').send({ email: DISPATCHER_EMAIL });
    expect(res.status).toBe(400);
    expectDocumented(res, 'post', '/auth/login');
    expect(res.body.error.details).toEqual([{ field: 'password', message: 'is required' }]);
  });
});

describe('login rate limit', () => {
  it('answers 429 once the attempts per window are used up', async () => {
    const limited = appWith(fx, { loginRateLimit: { limit: 2 } });
    const attempt = () =>
      request(limited).post('/api/auth/login').send({ email: 'x@y.z', password: 'p' });
    expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(401);
    const res = await attempt();
    expect(res.status).toBe(429);
    expectDocumented(res, 'post', '/auth/login');
    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
  });
});

describe('GET /api/auth/me', () => {
  it('returns the signed-in user', async () => {
    const { auth } = await signIn(fx.app, TECH_EMAILS[1]);
    const res = await request(fx.app).get('/api/auth/me').set(auth);
    expect(res.status).toBe(200);
    expectDocumented(res, 'get', '/auth/me');
    expect(res.body.user).toMatchObject({ email: TECH_EMAILS[1], role: 'technician' });
  });

  it('answers 401 with a Bearer challenge without a token', async () => {
    const res = await request(fx.app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expectDocumented(res, 'get', '/auth/me');
    expect(res.headers['www-authenticate']).toBe('Bearer realm="fieldops"');
  });

  it('refuses the token of an account that has been deactivated since', async () => {
    const { auth } = await signIn(fx.app, TECH_EMAILS[2]);
    await fx.db('users').where({ email: TECH_EMAILS[2] }).update({ active: false });
    try {
      const res = await request(fx.app).get('/api/auth/me').set(auth);
      expect(res.status).toBe(401);
      expect(res.headers['www-authenticate']).toContain('invalid_token');
    } finally {
      await fx.db('users').where({ email: TECH_EMAILS[2] }).update({ active: true });
    }
  });
});

describe('roles', () => {
  it.each([
    ['get', '/api/customers'],
    ['get', '/api/technicians'],
    ['post', '/api/jobs'],
  ] as const)('a technician gets 403 on %s %s', async (method, path) => {
    const { auth } = await signIn(fx.app, TECH_EMAILS[0]);
    const res = await request(fx.app)[method](path).set(auth).send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('lists the active technicians for a dispatcher', async () => {
    const { auth } = await signIn(fx.app, DISPATCHER_EMAIL);
    const res = await request(fx.app).get('/api/technicians').set(auth);
    expect(res.status).toBe(200);
    expectDocumented(res, 'get', '/technicians');
    expect((res.body as { data: { name: string }[] }).data.map((t) => t.name)).toEqual([
      'Georgi Ivanov',
      'Nikolay Dimitrov',
      'Petar Angelov',
      'Stefan Kolev',
    ]);
  });
});
