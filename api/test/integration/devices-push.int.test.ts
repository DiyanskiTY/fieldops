import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { noPush, type PushSender } from '../../src/modules/push/push-sender.js';
import { eventually } from '../support/fakes.js';
import { expectDocumented } from '../support/openapi.js';
import {
  appWith,
  closeApiFixture,
  DISPATCHER_EMAIL,
  signIn,
  startApiFixture,
  TECH_EMAILS,
  type ApiFixture,
  type SignedIn,
} from './api-fixture.js';

let fx: ApiFixture;
let dispatcher: SignedIn;
let tech: SignedIn;
let otherTech: SignedIn;
let customerId: number;

beforeAll(async () => {
  fx = await startApiFixture();
  dispatcher = await signIn(fx.app, DISPATCHER_EMAIL);
  tech = await signIn(fx.app, TECH_EMAILS[0]);
  otherTech = await signIn(fx.app, TECH_EMAILS[1]);
  customerId = (await fx.db('customers').orderBy('id').first<{ id: number }>()).id;
});
afterAll(async () => {
  await closeApiFixture(fx);
});

/** An FCM registration token looks like this: long, URL-safe, with a colon. */
const token = (name: string) => `${name}:APA91b${'x'.repeat(140)}`;

const register = (who: SignedIn, value: string) =>
  request(fx.app)
    .put(`/api/me/devices/${encodeURIComponent(value)}`)
    .set(who.auth);
const devicesOf = (userId: number) =>
  fx.db('devices').where({ user_id: userId }).orderBy('fcm_token').pluck<string[]>('fcm_token');

async function newJob(app = fx.app): Promise<number> {
  const res = await request(app).post('/api/jobs').set(dispatcher.auth).send({
    customerId,
    title: 'Push test job',
    windowStart: '2026-03-10T09:00:00Z',
    windowEnd: '2026-03-10T11:00:00Z',
  });
  expect(res.status).toBe(201);
  return (res.body as { id: number }).id;
}
const assign = (jobId: number, technicianId: number, app = fx.app) =>
  request(app)
    .post(`/api/jobs/${jobId}/actions`)
    .set(dispatcher.auth)
    .send({ action: 'assign', technicianId });

describe('PUT and DELETE /api/me/devices/{token}', () => {
  it('registers a phone, once however often it is sent', async () => {
    for (let i = 0; i < 2; i++) {
      const res = await register(tech, token('phone-a'));
      expect(res.status).toBe(204);
      expectDocumented(res, 'put', '/me/devices/{token}');
    }
    expect(await devicesOf(tech.user.id)).toEqual([token('phone-a')]);
  });

  it('moves a phone to whoever signs in on it last', async () => {
    await register(tech, token('shared'));
    await register(otherTech, token('shared'));
    expect(await devicesOf(tech.user.id)).not.toContain(token('shared'));
    expect(await devicesOf(otherTech.user.id)).toContain(token('shared'));
  });

  it('forgets a phone on sign-out, and only the user’s own', async () => {
    await register(tech, token('phone-b'));
    const foreign = await request(fx.app)
      .delete(`/api/me/devices/${encodeURIComponent(token('phone-b'))}`)
      .set(otherTech.auth);
    expect(foreign.status).toBe(204);
    expect(await devicesOf(tech.user.id)).toContain(token('phone-b'));

    const own = await request(fx.app)
      .delete(`/api/me/devices/${encodeURIComponent(token('phone-b'))}`)
      .set(tech.auth);
    expect(own.status).toBe(204);
    expectDocumented(own, 'delete', '/me/devices/{token}');
    expect(await devicesOf(tech.user.id)).not.toContain(token('phone-b'));
  });

  it('refuses something that is not a token', async () => {
    const res = await register(tech, 'short');
    expect(res.status).toBe(400);
    expectDocumented(res, 'put', '/me/devices/{token}');
  });
});

describe('push notifications on job changes', () => {
  it('tells the assigned technician on every phone they have', async () => {
    await register(tech, token('phone-c'));
    fx.push.sent.length = 0;
    const jobId = await newJob();
    await assign(jobId, tech.user.id);
    await eventually(() => fx.push.sent.length === 1);
    const [push] = fx.push.sent;
    expect(push?.tokens.sort()).toEqual((await devicesOf(tech.user.id)).sort());
    expect(push?.notification).toMatchObject({
      title: 'New job: Push test job',
      data: { type: 'job.assigned', jobId: String(jobId) },
    });
  });

  it('tells both technicians about a reassignment', async () => {
    await register(otherTech, token('phone-d'));
    const jobId = await newJob();
    await assign(jobId, tech.user.id);
    await eventually(() => fx.push.sent.some((p) => p.notification.data.jobId === String(jobId)));
    fx.push.sent.length = 0;
    await assign(jobId, otherTech.user.id);
    await eventually(() => fx.push.sent.length === 2);
    expect(fx.push.sent.map((p) => p.notification.data.type).sort()).toEqual([
      'job.assigned',
      'job.removed',
    ]);
  });

  it('forgets the tokens FCM says are gone', async () => {
    await register(tech, token('uninstalled'));
    fx.push.goneTokens.add(token('uninstalled'));
    await assign(await newJob(), tech.user.id);
    await eventually(async () => !(await devicesOf(tech.user.id)).includes(token('uninstalled')));
  });

  it('still tells one technician when the notification of the other fails', async () => {
    await register(tech, token('flaky-a'));
    await register(otherTech, token('flaky-b'));
    const sent: string[] = [];
    const failsOnAssign: PushSender = {
      send(_tokens, { data }) {
        if (data.type === 'job.assigned') return Promise.reject(new Error('FCM is down'));
        sent.push(String(data.type));
        return Promise.resolve({ invalidTokens: [] });
      },
    };
    const app = appWith(fx, { pushSender: failsOnAssign });
    const jobId = await newJob(app);
    await assign(jobId, tech.user.id, app);
    await assign(jobId, otherTech.user.id, app); // "assigned" to otherTech fails first
    await eventually(() => sent.includes('job.removed'));
  });

  it('works with push turned off', async () => {
    const app = appWith(fx, { pushSender: noPush });
    const res = await assign(await newJob(app), tech.user.id, app);
    expect(res.status).toBe(200);
  });
});
