import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { JobChange, JobDetailDto } from '../../src/modules/jobs/jobs.js';
import { expectDocumented } from '../support/openapi.js';
import {
  appWith,
  closeApiFixture,
  DISPATCHER_EMAIL,
  eventCount,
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
const changes: JobChange[] = [];

beforeAll(async () => {
  fx = await startApiFixture({ jobListeners: [(change) => void changes.push(change)] });
  dispatcher = await signIn(fx.app, DISPATCHER_EMAIL);
  tech = await signIn(fx.app, TECH_EMAILS[0]);
  otherTech = await signIn(fx.app, TECH_EMAILS[1]);
  customerId = (await fx.db('customers').first<{ id: number }>()).id;
});
afterAll(async () => {
  await closeApiFixture(fx);
});

/** What an edit changed, as the technician hears of it. */
const edited = (change: JobChange) => (change.kind === 'edit' ? change.edited : null);

async function freshJob(): Promise<JobDetailDto> {
  const res = await request(fx.app).post('/api/jobs').set(dispatcher.auth).send({
    customerId,
    title: 'Workflow test job',
    windowStart: '2026-03-12T09:00:00Z',
    windowEnd: '2026-03-12T11:00:00Z',
  });
  expect(res.status).toBe(201);
  return res.body as JobDetailDto;
}

const act = (who: SignedIn, jobId: number, body: object) =>
  request(fx.app).post(`/api/jobs/${jobId}/actions`).set(who.auth).send(body);

/**
 * Holds the job's row lock in a transaction of the test while the requests start, so they
 * all wait on it and really run at the same time once it is released.
 */
async function whileLocked<T>(jobId: number, start: () => Promise<T>[]): Promise<T[]> {
  const trx = await fx.db.transaction();
  await trx('jobs').where({ id: jobId }).forUpdate().first();
  const pending = Promise.all(start());
  await new Promise((resolve) => setTimeout(resolve, 300));
  await trx.commit();
  return pending;
}

describe('POST /api/jobs/:id/actions', () => {
  it('walks a job from new to in progress, one event per step', async () => {
    const job = await freshJob();
    const steps: [SignedIn, object, string][] = [
      [dispatcher, { action: 'assign', technicianId: tech.user.id }, 'assigned'],
      [tech, { action: 'start' }, 'en_route'],
      [tech, { action: 'arrive' }, 'in_progress'],
    ];
    let previous = job.updatedAt;
    for (const [who, body, status] of steps) {
      const res = await act(who, job.id, body);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expectDocumented(res, 'post', '/jobs/{id}/actions');
      expect(res.body.status).toBe(status);
      expect(res.body.updatedAt > previous, 'updatedAt moves on').toBe(true);
      previous = res.body.updatedAt;
    }
    expect(await eventCount(fx.db, job.id)).toBe(4);
    const assigned = await fx.db('job_events').where({ job_id: job.id, kind: 'assign' }).first();
    expect(assigned).toMatchObject({ technician_id: tech.user.id, user_id: dispatcher.user.id });
  });

  it('calls the listeners only after the change is committed', async () => {
    const job = await freshJob();
    const seen: Promise<unknown>[] = [];
    const app = appWith(fx, {
      // fx.db is another connection: it sees the change only once it is committed.
      jobListeners: [
        (change) => void seen.push(fx.db('jobs').where({ id: change.job.id }).first('status')),
      ],
    });
    await request(app)
      .post(`/api/jobs/${job.id}/actions`)
      .set(dispatcher.auth)
      .send({ action: 'assign', technicianId: tech.user.id });
    expect(await Promise.all(seen)).toEqual([{ status: 'assigned' }]);
  });

  it('logs a failing async listener without failing the request', async () => {
    const job = await freshJob();
    const app = appWith(fx, { jobListeners: [() => Promise.reject(new Error('listener down'))] });
    const res = await request(app)
      .post(`/api/jobs/${job.id}/actions`)
      .set(dispatcher.auth)
      .send({ action: 'cancel' });
    expect(res.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

  it('tells the listeners about each change', async () => {
    const job = await freshJob();
    changes.length = 0;
    await act(dispatcher, job.id, { action: 'assign', technicianId: tech.user.id });
    await act(dispatcher, job.id, { action: 'assign', technicianId: otherTech.user.id });
    expect(
      changes.map((change) => [
        change.kind,
        change.job.technician?.id,
        change.previousTechnicianId,
      ]),
    ).toEqual([
      ['assign', tech.user.id, null],
      ['assign', otherTech.user.id, tech.user.id],
    ]);
  });

  it('tells the listeners what an edit changed, leaving out what was sent unchanged', async () => {
    const job = await freshJob();
    const edit = (body: object) =>
      request(fx.app).patch(`/api/jobs/${job.id}`).set(dispatcher.auth).send(body);
    changes.length = 0;
    expect(
      (await edit({ title: job.title, windowEnd: '2026-03-12T12:00:00Z', priority: job.priority }))
        .status,
    ).toBe(200);
    expect(
      (await edit({ description: 'Bring a ladder', siteAddress: 'ul. Test 1, Stara Zagora' }))
        .status,
    ).toBe(200);
    expect((await edit({ siteAddress: 'ul. Test 1, Stara Zagora' })).status).toBe(200);
    expect(changes.map(edited)).toEqual([['time'], ['address', 'details'], []]);
  });

  it('tells the listeners that a new customer moved a job that follows its customer', async () => {
    const job = await freshJob();
    const other = await fx.db('customers').whereNot({ id: customerId }).first<{ id: number }>();
    const edit = (body: object) =>
      request(fx.app).patch(`/api/jobs/${job.id}`).set(dispatcher.auth).send(body);
    changes.length = 0;
    expect((await edit({ customerId: other.id })).status).toBe(200);
    expect((await edit({ siteAddress: 'ul. Test 1, Stara Zagora' })).status).toBe(200);
    // With an address of its own, the job stays where it is when the customer changes.
    expect((await edit({ customerId })).status).toBe(200);
    expect(changes.map(edited)).toEqual([['address', 'customer'], ['address'], ['customer']]);
  });

  it('refuses a change the status does not allow, and records nothing', async () => {
    const job = await freshJob();
    const res = await act(dispatcher, job.id, { action: 'unassign' });
    expect(res.status).toBe(409);
    expectDocumented(res, 'post', '/jobs/{id}/actions');
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
    expect(await eventCount(fx.db, job.id)).toBe(1);
  });

  it('refuses a dispatcher action from a technician with 403', async () => {
    const job = await freshJob();
    await act(dispatcher, job.id, { action: 'assign', technicianId: tech.user.id });
    const res = await act(tech, job.id, { action: 'cancel' });
    expect(res.status).toBe(403);
    expectDocumented(res, 'post', '/jobs/{id}/actions');
  });

  it("hides another technician's job behind a 404", async () => {
    const job = await freshJob();
    await act(dispatcher, job.id, { action: 'assign', technicianId: tech.user.id });
    const res = await act(otherTech, job.id, { action: 'start' });
    expect(res.status).toBe(404);
  });

  it('assigns only to an active technician', async () => {
    const job = await freshJob();
    for (const technicianId of [dispatcher.user.id, 999999]) {
      const res = await act(dispatcher, job.id, { action: 'assign', technicianId });
      expect(res.status).toBe(400);
      expectDocumented(res, 'post', '/jobs/{id}/actions');
      expect(res.body.error.details).toEqual([
        { field: 'technicianId', message: 'must be an active technician' },
      ]);
    }
  });

  it.each([
    [{ action: 'complete' }, 'action'],
    [{ action: 'assign' }, 'technicianId'],
    [{ action: 'start', technicianId: 2 }, 'technicianId'],
    [{ action: 'cancel', opId: 'short' }, 'opId'],
    [{ action: 'cancel', expectedUpdatedAt: 'yesterday' }, 'expectedUpdatedAt'],
  ])('rejects %j (field %s)', async (body, field) => {
    const job = await freshJob();
    const res = await act(dispatcher, job.id, body);
    expect(res.status).toBe(400);
    expect((res.body.error.details as { field: string }[]).map((d) => d.field)).toContain(field);
  });

  it('keeps the cancel reason in the history', async () => {
    const job = await freshJob();
    const res = await act(dispatcher, job.id, { action: 'cancel', note: 'Customer called it off' });
    expect(res.status).toBe(200);
    expect((res.body as JobDetailDto).events.at(-1)).toMatchObject({
      kind: 'cancel',
      note: 'Customer called it off',
    });
  });
});

describe('concurrent and repeated changes', () => {
  it('answers 409 STALE_JOB to a client whose copy is out of date, and changes nothing', async () => {
    const job = await freshJob();
    await act(dispatcher, job.id, { action: 'assign', technicianId: tech.user.id });
    const res = await act(dispatcher, job.id, {
      action: 'assign',
      technicianId: otherTech.user.id,
      expectedUpdatedAt: job.updatedAt,
    });
    expect(res.status).toBe(409);
    expectDocumented(res, 'post', '/jobs/{id}/actions');
    expect(res.body.error.code).toBe('STALE_JOB');
    const stored = await fx.db('jobs').where({ id: job.id }).first<{ technician_id: number }>();
    expect(stored.technician_id).toBe(tech.user.id);
  });

  it('applies a repeated opId once and answers both requests alike', async () => {
    const job = await freshJob();
    await act(dispatcher, job.id, { action: 'assign', technicianId: tech.user.id });
    const opId = randomUUID();
    const first = await act(tech, job.id, { action: 'start', opId });
    const again = await act(tech, job.id, { action: 'start', opId });
    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(await eventCount(fx.db, job.id)).toBe(3);
  });

  it('applies an opId sent twice at the same moment once, and answers both with 200', async () => {
    const job = await freshJob();
    await act(dispatcher, job.id, { action: 'assign', technicianId: tech.user.id });
    const opId = randomUUID();
    const results = await whileLocked(job.id, () => [
      act(tech, job.id, { action: 'start', opId }),
      act(tech, job.id, { action: 'start', opId }),
    ]);
    expect(results.map((res) => res.status)).toEqual([200, 200]);
    expect(await eventCount(fx.db, job.id)).toBe(3);
  });

  it('refuses an opId reused for a different change of the same job', async () => {
    const job = await freshJob();
    await act(dispatcher, job.id, { action: 'assign', technicianId: tech.user.id });
    const opId = randomUUID();
    expect((await act(tech, job.id, { action: 'start', opId })).status).toBe(200);
    const res = await act(tech, job.id, { action: 'arrive', opId });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('refuses an opId that was used for another job', async () => {
    const [a, b] = [await freshJob(), await freshJob()];
    const opId = randomUUID();
    expect((await act(dispatcher, a.id, { action: 'cancel', opId })).status).toBe(200);
    const res = await act(dispatcher, b.id, { action: 'cancel', opId });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('of two simultaneous assigns from the same copy, exactly one wins', async () => {
    const job = await freshJob();
    const results = await whileLocked(job.id, () =>
      [tech, otherTech].map((target) =>
        act(dispatcher, job.id, {
          action: 'assign',
          technicianId: target.user.id,
          expectedUpdatedAt: job.updatedAt,
        }),
      ),
    );
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await eventCount(fx.db, job.id)).toBe(2);
  });
});
