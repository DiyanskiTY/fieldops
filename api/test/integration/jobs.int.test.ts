import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger } from '../../src/logger.js';
import { fileLinksFor } from '../../src/app.js';
import { createFileStore } from '../../src/modules/files/file-store.js';
import {
  createJobs,
  createJobViews,
  type JobDetailDto,
  type JobSummaryDto,
} from '../../src/modules/jobs/jobs.js';
import { expectDocumented } from '../support/openapi.js';
import {
  closeApiFixture,
  DISPATCHER_EMAIL,
  eventCount,
  fakeGeocoder,
  KNOWN_ADDRESSES,
  jobByTitle,
  signIn,
  startApiFixture,
  TECH_EMAILS,
  type ApiFixture,
  type SignedIn,
} from './api-fixture.js';

let fx: ApiFixture;
let dispatcher: SignedIn;
let tech: SignedIn;
let customerId: number;

beforeAll(async () => {
  fx = await startApiFixture();
  dispatcher = await signIn(fx.app, DISPATCHER_EMAIL);
  tech = await signIn(fx.app, TECH_EMAILS[0]);
  customerId = (await fx.db('customers').where({ name: 'Old Town Cafe' }).first<{ id: number }>())
    .id;
});
afterAll(async () => {
  await closeApiFixture(fx);
});

/** The seeded "today" (SEED_NOW) in Sofia, UTC+2 in March. */
const TODAY = { from: '2026-03-10T00:00:00+02:00', to: '2026-03-11T00:00:00+02:00' };

async function list(who: SignedIn, query: Record<string, string> = {}): Promise<JobSummaryDto[]> {
  const res = await request(fx.app).get('/api/jobs').query(query).set(who.auth);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expectDocumented(res, 'get', '/jobs');
  return (res.body as { data: JobSummaryDto[] }).data;
}

const newJob = (overrides: object = {}) => ({
  customerId,
  title: 'Replace thermostat',
  description: 'Old thermostat is dead.',
  windowStart: '2026-03-12T09:00:00Z',
  windowEnd: '2026-03-12T11:00:00Z',
  priority: 'high',
  ...overrides,
});

describe('GET /api/jobs', () => {
  it('lists every job for a dispatcher, by window start, with customer, technician and actions', async () => {
    const jobs = await list(dispatcher);
    expect(jobs).toHaveLength(16);
    const starts = jobs.map((job) => job.windowStart);
    expect(starts).toEqual([...starts].sort());

    const installing = jobs.find((job) => job.title === 'Install split AC unit');
    expect(installing).toMatchObject({
      status: 'assigned',
      customer: { name: 'Ivelina Georgieva' },
      site: { lat: 42.4174972, lng: 25.6130463, atCustomerAddress: true },
      technician: { name: 'Georgi Ivanov' },
      allowedActions: ['assign', 'unassign', 'cancel', 'edit'],
    });
  });

  it('filters by status, technician and time window', async () => {
    const open = await list(dispatcher, { status: 'new,assigned' });
    expect(new Set(open.map((job) => job.status))).toEqual(new Set(['new', 'assigned']));

    const techId = tech.user.id;
    const ofTech = await list(dispatcher, { technicianId: String(techId) });
    expect(ofTech.every((job) => job.technician?.id === techId)).toBe(true);
    expect(ofTech).toHaveLength(3);

    expect(await list(dispatcher, TODAY)).toHaveLength(12);
  });

  it('shows a technician only their own jobs, with their actions', async () => {
    const jobs = await list(tech);
    expect(jobs.map((job) => job.title).sort()).toEqual([
      'Air conditioner not cooling',
      'Coffee machine water line',
      'Install split AC unit',
    ]);
    expect(jobs.find((job) => job.title === 'Install split AC unit')?.allowedActions).toEqual([
      'start',
    ]);
  });

  it('a technician cannot widen the list with technicianId', async () => {
    const other = await fx.db('users').where({ email: TECH_EMAILS[1] }).first<{ id: number }>();
    expect(await list(tech, { technicianId: String(other.id) })).toEqual([]);
  });

  it.each([{ status: 'open' }, { from: 'yesterday' }, { page: '2' }])(
    'rejects %j',
    async (query) => {
      const res = await request(fx.app).get('/api/jobs').query(query).set(dispatcher.auth);
      expect(res.status).toBe(400);
      expectDocumented(res, 'get', '/jobs');
    },
  );
});

describe('GET /api/jobs/:id', () => {
  it('returns the job with its history, oldest first', async () => {
    const { id } = await jobByTitle(fx.db, 'Air conditioner not cooling');
    const res = await request(fx.app).get(`/api/jobs/${id}`).set(dispatcher.auth);
    expect(res.status).toBe(200);
    expectDocumented(res, 'get', '/jobs/{id}');
    const job = res.body as JobDetailDto;
    expect(job.events.map((event) => [event.kind, event.toStatus])).toEqual([
      ['create', 'new'],
      ['assign', 'assigned'],
      ['start', 'en_route'],
      ['arrive', 'in_progress'],
      ['complete', 'done'],
    ]);
    expect(job.events[1]).toMatchObject({
      user: { name: 'Maria Petrova' },
      technician: { name: 'Georgi Ivanov' },
    });
    expect(job.events[2]).toMatchObject({ user: { name: 'Georgi Ivanov' }, technician: null });
  });

  it("answers 404 for another technician's job, and for an unknown id", async () => {
    const { id } = await jobByTitle(fx.db, 'Boiler annual service');
    for (const path of [`/api/jobs/${id}`, '/api/jobs/999999']) {
      const res = await request(fx.app).get(path).set(tech.auth);
      expect(res.status).toBe(404);
      expectDocumented(res, 'get', '/jobs/{id}');
    }
  });
});

describe('POST /api/jobs', () => {
  it('creates a new, unassigned job with a create event', async () => {
    const res = await request(fx.app).post('/api/jobs').set(dispatcher.auth).send(newJob());
    expect(res.status).toBe(201);
    expectDocumented(res, 'post', '/jobs');
    expect(res.headers.location).toBe(`/api/jobs/${res.body.id}`);
    expect(res.body).toMatchObject({
      title: 'Replace thermostat',
      status: 'new',
      priority: 'high',
      technician: null,
      windowStart: '2026-03-12T09:00:00.000Z',
      customer: { id: customerId },
      allowedActions: ['assign', 'cancel', 'edit'],
    });
    expect((res.body as JobDetailDto).events).toMatchObject([
      { kind: 'create', fromStatus: null, toStatus: 'new' },
    ]);
  });

  it('defaults the priority to normal', async () => {
    const { priority: _priority, ...rest } = newJob();
    const res = await request(fx.app).post('/api/jobs').set(dispatcher.auth).send(rest);
    expect(res.body.priority).toBe('normal');
  });

  it.each([
    [{ windowEnd: '2026-03-12T08:00:00Z' }, 'windowEnd'],
    [{ windowStart: '2026-03-12 09:00' }, 'windowStart'],
    [{ customerId: 999999 }, 'customerId'],
    [{ title: '' }, 'title'],
    [{ priority: 'asap' }, 'priority'],
    [{ status: 'done' }, 'status'],
  ])('rejects a job with %j (field %s)', async (overrides, field) => {
    const res = await request(fx.app)
      .post('/api/jobs')
      .set(dispatcher.auth)
      .send(newJob(overrides));
    expect(res.status).toBe(400);
    expectDocumented(res, 'post', '/jobs');
    expect((res.body.error.details as { field: string }[]).map((d) => d.field)).toContain(field);
  });
});

describe('PATCH /api/jobs/:id', () => {
  it('changes the details and moves updatedAt on', async () => {
    const created = (await request(fx.app).post('/api/jobs').set(dispatcher.auth).send(newJob()))
      .body as JobDetailDto;
    const res = await request(fx.app)
      .patch(`/api/jobs/${created.id}`)
      .set(dispatcher.auth)
      .send({ title: 'Replace thermostat and valve', expectedUpdatedAt: created.updatedAt });
    expect(res.status).toBe(200);
    expectDocumented(res, 'patch', '/jobs/{id}');
    expect(res.body.title).toBe('Replace thermostat and valve');
    expect(res.body.updatedAt > created.updatedAt).toBe(true);
    expect(await eventCount(fx.db, created.id)).toBe(1);
  });

  it('answers 409 STALE_JOB when the job changed since the client loaded it', async () => {
    const created = (await request(fx.app).post('/api/jobs').set(dispatcher.auth).send(newJob()))
      .body as JobDetailDto;
    await request(fx.app)
      .patch(`/api/jobs/${created.id}`)
      .set(dispatcher.auth)
      .send({ title: 'First edit' });
    const res = await request(fx.app)
      .patch(`/api/jobs/${created.id}`)
      .set(dispatcher.auth)
      .send({ title: 'Second edit', expectedUpdatedAt: created.updatedAt });
    expect(res.status).toBe(409);
    expectDocumented(res, 'patch', '/jobs/{id}');
    expect(res.body.error.code).toBe('STALE_JOB');
    const stored = await fx.db('jobs').where({ id: created.id }).first<{ title: string }>();
    expect(stored.title).toBe('First edit');
  });

  it('refuses to edit a finished job', async () => {
    const { id } = await jobByTitle(fx.db, 'Air conditioner not cooling');
    const res = await request(fx.app)
      .patch(`/api/jobs/${id}`)
      .set(dispatcher.auth)
      .send({ title: 'Changed' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('checks the window against the stored start when only the end changes', async () => {
    const created = (await request(fx.app).post('/api/jobs').set(dispatcher.auth).send(newJob()))
      .body as JobDetailDto;
    const res = await request(fx.app)
      .patch(`/api/jobs/${created.id}`)
      .set(dispatcher.auth)
      .send({ windowEnd: '2026-03-12T08:00:00Z' });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([
      { field: 'windowEnd', message: 'must be after windowStart' },
    ]);
  });
});

describe('PATCH /api/jobs/:id, more rules', () => {
  it('clears the description with null', async () => {
    const created = (await request(fx.app).post('/api/jobs').set(dispatcher.auth).send(newJob()))
      .body as JobDetailDto;
    const res = await request(fx.app)
      .patch(`/api/jobs/${created.id}`)
      .set(dispatcher.auth)
      .send({ description: null });
    expect(res.status).toBe(200);
    expect(res.body.description).toBeNull();
  });

  it('refuses an edit from a technician, even of their own job', async () => {
    const { id } = await jobByTitle(fx.db, 'Install split AC unit');
    const res = await request(fx.app)
      .patch(`/api/jobs/${id}`)
      .set(tech.auth)
      .send({ title: 'Mine now' });
    expect(res.status).toBe(403);
    expectDocumented(res, 'patch', '/jobs/{id}');
  });

  it('rejects an expectedUpdatedAt without a time zone', async () => {
    const created = (await request(fx.app).post('/api/jobs').set(dispatcher.auth).send(newJob()))
      .body as JobDetailDto;
    const res = await request(fx.app)
      .patch(`/api/jobs/${created.id}`)
      .set(dispatcher.auth)
      .send({ title: 'x', expectedUpdatedAt: created.updatedAt.replace('Z', '') });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('expectedUpdatedAt');
  });
});

describe('GET /api/jobs when too many jobs match', () => {
  it('asks for a narrower window instead of cutting the list', async () => {
    const { id: createdBy } = await fx
      .db('users')
      .where({ email: DISPATCHER_EMAIL })
      .first<{ id: number }>();
    const rows = Array.from({ length: 1001 }, (_, i) => ({
      customer_id: customerId,
      title: `Bulk ${i}`,
      window_start: new Date(Date.UTC(2020, 0, 1, 8) + i * 3_600_000),
      window_end: new Date(Date.UTC(2020, 0, 1, 9) + i * 3_600_000),
      created_by: createdBy,
    }));
    await fx.db.batchInsert('jobs', rows, 500);
    try {
      const res = await request(fx.app).get('/api/jobs').set(dispatcher.auth);
      expect(res.status).toBe(400);
      expectDocumented(res, 'get', '/jobs');
      expect(res.body.error.details[0].field).toBe('from');
      expect(await list(dispatcher, TODAY)).toHaveLength(12);
    } finally {
      await fx.db('jobs').where('title', 'like', 'Bulk %').del();
    }
  });
});

describe('more job changes', () => {
  it('moves a job to another customer, and refuses an unknown one', async () => {
    const created = (await request(fx.app).post('/api/jobs').set(dispatcher.auth).send(newJob()))
      .body as JobDetailDto;
    const other = await fx
      .db('customers')
      .where({ name: 'Riverside Offices' })
      .first<{ id: number }>();
    const moved = await request(fx.app)
      .patch(`/api/jobs/${created.id}`)
      .set(dispatcher.auth)
      .send({ customerId: other.id });
    expect(moved.status).toBe(200);
    expect(moved.body.customer).toMatchObject({ id: other.id, name: 'Riverside Offices' });

    const unknown = await request(fx.app)
      .patch(`/api/jobs/${created.id}`)
      .set(dispatcher.auth)
      .send({ customerId: 999999 });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.details).toEqual([
      { field: 'customerId', message: 'does not exist' },
    ]);
  });

  it('refuses a PATCH that only carries expectedUpdatedAt', async () => {
    const created = (await request(fx.app).post('/api/jobs').set(dispatcher.auth).send(newJob()))
      .body as JobDetailDto;
    const res = await request(fx.app)
      .patch(`/api/jobs/${created.id}`)
      .set(dispatcher.auth)
      .send({ expectedUpdatedAt: created.updatedAt });
    expect(res.status).toBe(400);
  });
});

describe('the jobs module enforces its own rules', () => {
  const jobsModule = () =>
    createJobs({
      db: fx.db,
      logger: createLogger(fx.config),
      views: createJobViews({ db: fx.db, links: fileLinksFor(fx.config) }),
      files: createFileStore(fx.config.uploadDir),
      geocoder: fakeGeocoder(),
    });

  // Called directly, without the router's requireRole in front of it.
  it('refuses to create or edit jobs for a technician', async () => {
    const jobs = jobsModule();
    const { id } = await jobByTitle(fx.db, 'Install split AC unit');
    const input = {
      customerId,
      title: 'Sneaky',
      windowStart: new Date('2026-03-12T09:00:00Z'),
      windowEnd: new Date('2026-03-12T10:00:00Z'),
    };
    await expect(jobs.create(input, tech.user)).rejects.toMatchObject({ status: 403 });
    await expect(jobs.update(id, { title: 'Mine' }, tech.user)).rejects.toMatchObject({
      status: 403,
    });
  });

  it('checks the window when creating a job', async () => {
    const jobs = jobsModule();
    const input = {
      customerId,
      title: 'Backwards',
      windowStart: new Date('2026-03-12T10:00:00Z'),
      windowEnd: new Date('2026-03-12T09:00:00Z'),
    };
    await expect(jobs.create(input, dispatcher.user)).rejects.toMatchObject({
      status: 400,
      details: [{ field: 'windowEnd', message: 'must be after windowStart' }],
    });
  });
});

describe("a job's own address (its site)", () => {
  const create = (body: object) =>
    request(fx.app).post('/api/jobs').set(dispatcher.auth).send(newJob(body));
  const patch = (id: number, body: object) =>
    request(fx.app).patch(`/api/jobs/${id}`).set(dispatcher.auth).send(body);
  const geocoderCalls = () => (fx.deps.geocoder as ReturnType<typeof fakeGeocoder>).calls.length;
  const ELSEWHERE = 'ul. Test 1, Stara Zagora';

  it("is the customer's address unless the job has one of its own", async () => {
    const res = await create({});
    expect(res.status).toBe(201);
    expectDocumented(res, 'post', '/jobs');
    const customer = await fx.db('customers').where({ id: customerId }).first();
    expect(res.body.site).toEqual({
      address: customer.address,
      lat: customer.lat,
      lng: customer.lng,
      locatedBy: 'address',
      atCustomerAddress: true,
    });
  });

  it('looks a job address up, or takes the point set on the map', async () => {
    const lookedUp = await create({ siteAddress: ELSEWHERE });
    expect(lookedUp.status).toBe(201);
    expect(lookedUp.body.site).toEqual({
      address: ELSEWHERE,
      ...KNOWN_ADDRESSES[ELSEWHERE],
      locatedBy: 'address',
      atCustomerAddress: false,
    });
    const fetched = await request(fx.app).get(`/api/jobs/${lookedUp.body.id}`).set(dispatcher.auth);
    expectDocumented(fetched, 'get', '/jobs/{id}');
    expect(fetched.body.site).toEqual(lookedUp.body.site);

    const pinned = await create({ siteAddress: 'Field by the lake', siteLat: 42.5, siteLng: 25.5 });
    expect(pinned.body.site).toEqual({
      address: 'Field by the lake',
      lat: 42.5,
      lng: 25.5,
      locatedBy: 'map',
      atCustomerAddress: false,
    });
  });

  it('asks for the point on the map when the job address is not found', async () => {
    const res = await create({ siteAddress: 'Nowhere street 0' });
    expect(res.status).toBe(400);
    expectDocumented(res, 'post', '/jobs');
    expect(res.body.error.details).toEqual([
      { field: 'siteAddress', message: 'could not be found on the map; send siteLat and siteLng' },
    ]);
  });

  it.each([
    [{ siteLat: 42.5, siteLng: 25.5 }, 'siteAddress'],
    [{ siteAddress: 'x', siteLat: 42.5 }, 'siteLng'],
    [{ siteAddress: '' }, 'siteAddress'],
  ])('rejects %j (field %s)', async (body, field) => {
    const res = await create(body);
    expect(res.status).toBe(400);
    expect((res.body.error.details as { field: string }[]).map((d) => d.field)).toContain(field);
  });

  it("moves back to the customer's address with null, and then follows the customer", async () => {
    const customer = await request(fx.app)
      .post('/api/customers')
      .set(dispatcher.auth)
      .send({ name: 'Mover Ltd', address: 'Old yard', lat: 42.41, lng: 25.61 });
    const job = await create({ customerId: customer.body.id, siteAddress: ELSEWHERE });
    expect(job.body.site.atCustomerAddress).toBe(false);

    const back = await patch(job.body.id, { siteAddress: null });
    expect(back.status).toBe(200);
    expectDocumented(back, 'patch', '/jobs/{id}');
    expect(back.body.site).toMatchObject({ address: 'Old yard', atCustomerAddress: true });

    await request(fx.app)
      .patch(`/api/customers/${customer.body.id}`)
      .set(dispatcher.auth)
      .send({ address: 'New yard', lat: 42.44, lng: 25.66 });
    const moved = await request(fx.app).get(`/api/jobs/${job.body.id}`).set(dispatcher.auth);
    expect(moved.body.site).toEqual({
      address: 'New yard',
      lat: 42.44,
      lng: 25.66,
      locatedBy: 'map',
      atCustomerAddress: true,
    });
  });

  it('switches a job address between the point set on the map and the address looked up', async () => {
    const job = await create({ siteAddress: ELSEWHERE, siteLat: 42.5, siteLng: 25.5 });
    expect(job.body.site.locatedBy).toBe('map');

    const lookedUp = await patch(job.body.id, { siteAddress: ELSEWHERE });
    expect(lookedUp.body.site).toMatchObject({
      ...KNOWN_ADDRESSES[ELSEWHERE],
      locatedBy: 'address',
    });

    const before = geocoderCalls();
    const same = await patch(job.body.id, { siteAddress: ELSEWHERE, title: 'Renamed' });
    expect(same.body).toMatchObject({ title: 'Renamed', site: { locatedBy: 'address' } });
    expect(geocoderCalls()).toBe(before);
  });
});
