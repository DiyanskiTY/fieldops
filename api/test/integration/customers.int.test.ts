import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CustomerDto } from '../../src/modules/customers/customers.js';
import { GeocoderUnavailableError, type Geocoder } from '../../src/modules/customers/geocoder.js';
import { expectDocumented } from '../support/openapi.js';
import {
  appWith,
  closeApiFixture,
  DISPATCHER_EMAIL,
  fakeGeocoder,
  KNOWN_ADDRESSES,
  signIn,
  startApiFixture,
  type ApiFixture,
} from './api-fixture.js';

let fx: ApiFixture;
let auth: { Authorization: string };
let geocoder: ReturnType<typeof fakeGeocoder>;

beforeAll(async () => {
  geocoder = fakeGeocoder();
  fx = await startApiFixture({ geocoder });
  ({ auth } = await signIn(fx.app, DISPATCHER_EMAIL));
});
afterAll(async () => {
  await closeApiFixture(fx);
});

const create = (body: object) => request(fx.app).post('/api/customers').set(auth).send(body);

describe('GET /api/customers', () => {
  it('lists the customers by name', async () => {
    const res = await request(fx.app).get('/api/customers').set(auth);
    expect(res.status).toBe(200);
    expectDocumented(res, 'get', '/customers');
    const names = (res.body as { data: CustomerDto[] }).data.map((c) => c.name);
    expect(names.length).toBeGreaterThanOrEqual(12);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it('filters by name or address with q', async () => {
    const res = await request(fx.app).get('/api/customers').query({ q: 'gurko' }).set(auth);
    expect(res.status).toBe(200);
    expect((res.body as { data: CustomerDto[] }).data.map((c) => c.name)).toEqual([
      'Hotel Vereya Garden',
    ]);
  });

  it('rejects unknown query parameters', async () => {
    const res = await request(fx.app).get('/api/customers').query({ name: 'x' }).set(auth);
    expect(res.status).toBe(400);
    expectDocumented(res, 'get', '/customers');
  });
});

describe('POST /api/customers', () => {
  it('geocodes the address when no coordinates are sent', async () => {
    const address = 'ul. Test 1, Stara Zagora';
    const res = await create({ name: 'New Customer', address, phone: '+359 42 000 000' });
    expect(res.status).toBe(201);
    expectDocumented(res, 'post', '/customers');
    expect(res.headers.location).toBe(`/api/customers/${res.body.id}`);
    expect(res.body).toMatchObject({
      name: 'New Customer',
      address,
      ...KNOWN_ADDRESSES[address],
      email: null,
    });
    expect(geocoder.calls).toContain(address);
  });

  it('takes coordinates as sent, without asking the geocoder', async () => {
    const before = geocoder.calls.length;
    const res = await create({
      name: 'Pinned',
      address: 'Somewhere unknown',
      lat: 42.5,
      lng: 25.5,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ lat: 42.5, lng: 25.5 });
    expect(geocoder.calls.length).toBe(before);
  });

  it('asks for a point on the map when the address is not found', async () => {
    const res = await create({ name: 'Lost', address: 'Nowhere street 0' });
    expect(res.status).toBe(400);
    expectDocumented(res, 'post', '/customers');
    expect(res.body.error.details).toEqual([
      { field: 'address', message: 'could not be found on the map; send lat and lng' },
    ]);
  });

  it('answers 503 when the geocoder is down', async () => {
    const down: Geocoder = { locate: () => Promise.reject(new GeocoderUnavailableError('down')) };
    const res = await request(appWith(fx, { geocoder: down }))
      .post('/api/customers')
      .set(auth)
      .send({ name: 'X', address: 'ul. Test 1, Stara Zagora' });
    expect(res.status).toBe(503);
    expectDocumented(res, 'post', '/customers');
    expect(res.body.error.code).toBe('UPSTREAM_UNAVAILABLE');
  });

  it.each([
    [{ address: 'a' }, 'name'],
    [{ name: 'a', address: 'a', email: 'not-an-email' }, 'email'],
    [{ name: 'a', address: 'a', lat: 42 }, 'lng'],
    [{ name: 'a', address: 'a', lat: 91, lng: 25 }, 'lat'],
    [{ name: 'a', address: 'a', vip: true }, 'vip'],
  ])('rejects %j (field %s)', async (body, field) => {
    const res = await create(body);
    expect(res.status).toBe(400);
    expectDocumented(res, 'post', '/customers');
    expect((res.body.error.details as { field: string }[]).map((d) => d.field)).toContain(field);
  });
});

describe('GET, PATCH and DELETE /api/customers/:id', () => {
  it('reads one customer, and 404 for an unknown id', async () => {
    const created = await create({ name: 'Reader', address: 'x', lat: 1, lng: 2 });
    const res = await request(fx.app).get(`/api/customers/${created.body.id}`).set(auth);
    expect(res.status).toBe(200);
    expectDocumented(res, 'get', '/customers/{id}');
    expect(res.body).toEqual(created.body);

    const missing = await request(fx.app).get('/api/customers/999999').set(auth);
    expect(missing.status).toBe(404);
    expectDocumented(missing, 'get', '/customers/{id}');
  });

  it('geocodes a changed address and keeps the coordinates when only the name changes', async () => {
    const created = await create({ name: 'Mover', address: 'ul. Test 1, Stara Zagora' });
    const renamed = await request(fx.app)
      .patch(`/api/customers/${created.body.id}`)
      .set(auth)
      .send({ name: 'Renamed' });
    expect(renamed.status).toBe(200);
    expectDocumented(renamed, 'patch', '/customers/{id}');
    expect(renamed.body).toMatchObject({
      name: 'Renamed',
      ...KNOWN_ADDRESSES['ul. Test 1, Stara Zagora'],
    });

    const moved = await request(fx.app)
      .patch(`/api/customers/${created.body.id}`)
      .set(auth)
      .send({ address: 'ul. Test 2, Stara Zagora' });
    expect(moved.body).toMatchObject(KNOWN_ADDRESSES['ul. Test 2, Stara Zagora']!);
  });

  it('records whether the point was looked up or set on the map, and switches between them', async () => {
    const address = 'ul. Test 1, Stara Zagora';
    const created = await create({ name: 'Switcher', address });
    expect(created.body).toMatchObject({ locatedBy: 'address' });
    const patch = (body: object) =>
      request(fx.app).patch(`/api/customers/${created.body.id}`).set(auth).send(body);

    const pinned = await patch({ address, lat: 42.5, lng: 25.5 });
    expect(pinned.status).toBe(200);
    expectDocumented(pinned, 'patch', '/customers/{id}');
    expect(pinned.body).toMatchObject({ lat: 42.5, lng: 25.5, locatedBy: 'map' });

    // Only the phone: the point set on the map stays.
    const phoned = await patch({ phone: '+359 42 000 001' });
    expect(phoned.body).toMatchObject({ lat: 42.5, lng: 25.5, locatedBy: 'map' });

    // The same address without a point: look it up instead of the point.
    const lookedUp = await patch({ address });
    expect(lookedUp.body).toMatchObject({ ...KNOWN_ADDRESSES[address], locatedBy: 'address' });

    // Looked up already and unchanged: the geocoder is not asked again.
    const before = geocoder.calls.length;
    const same = await patch({ name: 'Switcher', address });
    expect(same.body).toMatchObject({ ...KNOWN_ADDRESSES[address], locatedBy: 'address' });
    expect(geocoder.calls.length).toBe(before);
  });

  it('keeps a point set on the map when the address is not found on a later look-up', async () => {
    const created = await create({
      name: 'Off the map',
      address: 'Nowhere street 0',
      lat: 1,
      lng: 2,
    });
    expect(created.body).toMatchObject({ locatedBy: 'map' });
    const res = await request(fx.app)
      .patch(`/api/customers/${created.body.id}`)
      .set(auth)
      .send({ address: 'Nowhere street 0' });
    expect(res.status).toBe(400);
    const stored = await request(fx.app).get(`/api/customers/${created.body.id}`).set(auth);
    expect(stored.body).toMatchObject({ lat: 1, lng: 2, locatedBy: 'map' });
  });

  it('refuses an empty change', async () => {
    const created = await create({ name: 'Same', address: 'x', lat: 1, lng: 2 });
    const res = await request(fx.app).patch(`/api/customers/${created.body.id}`).set(auth).send({});
    expect(res.status).toBe(400);
  });

  it('deletes a customer without jobs, and refuses one with jobs', async () => {
    const created = await create({ name: 'Temporary', address: 'x', lat: 1, lng: 2 });
    const deleted = await request(fx.app).delete(`/api/customers/${created.body.id}`).set(auth);
    expect(deleted.status).toBe(204);
    expectDocumented(deleted, 'delete', '/customers/{id}');
    expect((await request(fx.app).get(`/api/customers/${created.body.id}`).set(auth)).status).toBe(
      404,
    );

    const withJobs = await fx
      .db('customers')
      .where({ name: 'Sunrise Bakery' })
      .first<{ id: number }>();
    const refused = await request(fx.app).delete(`/api/customers/${withJobs.id}`).set(auth);
    expect(refused.status).toBe(409);
    expectDocumented(refused, 'delete', '/customers/{id}');
  });
});

describe('PATCH /api/customers/:id clearing fields', () => {
  it('clears the phone with null and the email with an empty string', async () => {
    const created = await create({
      name: 'Clearable',
      address: 'x',
      lat: 1,
      lng: 2,
      phone: '+359 1',
      email: 'a@example.com',
    });
    const res = await request(fx.app)
      .patch(`/api/customers/${created.body.id}`)
      .set(auth)
      .send({ phone: null, email: '' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ phone: null, email: null });
  });
});

describe('customer edge cases', () => {
  it('answers 404 when deleting a customer that does not exist', async () => {
    const res = await request(fx.app).delete('/api/customers/999999').set(auth);
    expect(res.status).toBe(404);
    expectDocumented(res, 'delete', '/customers/{id}');
  });

  it('matches % and _ in a search literally', async () => {
    await create({ name: '100% Clean Ltd', address: 'x', lat: 1, lng: 2 });
    const percent = await request(fx.app).get('/api/customers').query({ q: '100%' }).set(auth);
    expect((percent.body as { data: CustomerDto[] }).data.map((c) => c.name)).toEqual([
      '100% Clean Ltd',
    ]);
    const underscore = await request(fx.app).get('/api/customers').query({ q: '_' }).set(auth);
    expect((underscore.body as { data: CustomerDto[] }).data).toEqual([]);
  });
});
