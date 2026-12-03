import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectDocumented } from '../support/openapi.js';
import {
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

beforeAll(async () => {
  fx = await startApiFixture();
  dispatcher = await signIn(fx.app, DISPATCHER_EMAIL);
  tech = await signIn(fx.app, TECH_EMAILS[0]);
});
afterAll(async () => {
  await closeApiFixture(fx);
});

const shift = (who: SignedIn, edge: 'start' | 'stop') =>
  request(fx.app).post(`/api/me/shift/${edge}`).set(who.auth);
const report = (who: SignedIn, body: object) =>
  request(fx.app).put('/api/me/location').set(who.auth).send(body);

interface TechnicianStatus {
  id: number;
  name: string;
  onShift: boolean;
  position: { lat: number; lng: number; accuracy: number | null; at: string } | null;
}

async function technicians(): Promise<TechnicianStatus[]> {
  const res = await request(fx.app).get('/api/technicians').set(dispatcher.auth);
  expect(res.status).toBe(200);
  expectDocumented(res, 'get', '/technicians');
  return (res.body as { data: TechnicianStatus[] }).data;
}
const me = async () => (await technicians()).find((t) => t.id === tech.user.id);

describe('shifts and location', () => {
  it('refuses a location before the shift starts', async () => {
    const res = await report(tech, { lat: 42.42, lng: 25.63 });
    expect(res.status).toBe(409);
    expectDocumented(res, 'put', '/me/location');
    expect(res.body.error.code).toBe('CONFLICT');
    expect((await me())?.onShift).toBe(false);
  });

  it('shows the technician on shift, then their last position', async () => {
    const started = await shift(tech, 'start');
    expect(started.status).toBe(204);
    expectDocumented(started, 'post', '/me/shift/start');
    expect(await me()).toMatchObject({ onShift: true, position: null });

    const reported = await report(tech, { lat: 42.4246, lng: 25.6306, accuracy: 8 });
    expect(reported.status).toBe(204);
    expectDocumented(reported, 'put', '/me/location');
    expect((await me())?.position).toMatchObject({ lat: 42.4246, lng: 25.6306, accuracy: 8 });
  });

  it('forgets the position when the shift ends', async () => {
    await shift(tech, 'start');
    await report(tech, { lat: 42.42, lng: 25.63 });
    const stopped = await shift(tech, 'stop');
    expect(stopped.status).toBe(204);
    expectDocumented(stopped, 'post', '/me/shift/stop');
    expect(await me()).toMatchObject({ onShift: false, position: null });
  });

  it.each([
    [{ lat: 91, lng: 25 }, 'lat'],
    [{ lat: 42 }, 'lng'],
    [{ lat: 42, lng: 25, accuracy: -1 }, 'accuracy'],
    [{ lat: 42, lng: 25, speed: 3 }, 'speed'],
  ])('rejects the reading %j (field %s)', async (body, field) => {
    await shift(tech, 'start');
    const res = await report(tech, body);
    expect(res.status).toBe(400);
    expectDocumented(res, 'put', '/me/location');
    expect((res.body.error.details as { field: string }[]).map((d) => d.field)).toContain(field);
  });

  it('is for technicians only', async () => {
    for (const res of [
      await shift(dispatcher, 'start'),
      await report(dispatcher, { lat: 1, lng: 2 }),
    ]) {
      expect(res.status).toBe(403);
    }
  });
});
