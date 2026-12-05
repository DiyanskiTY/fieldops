import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, createAuthentication } from '../../src/app.js';
import { createLogger } from '../../src/logger.js';
import type { JobSummaryDto } from '../../src/modules/jobs/jobs.js';
import {
  createSocketHub,
  LIVE_EVENTS,
  type SocketHub,
} from '../../src/modules/realtime/socket-hub.js';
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
let hub: SocketHub;
let server: Server;
let url: string;
let dispatcher: SignedIn;
let tech: SignedIn;
let otherTech: SignedIn;
let customerId: number;
const sockets: Socket[] = [];

beforeAll(async () => {
  fx = await startApiFixture();
  hub = createSocketHub({
    authenticate: createAuthentication(fx.config, fx.db).authenticate,
    logger: createLogger(fx.config),
    corsOrigins: fx.config.corsOrigins,
    timeZone: fx.config.timeZone,
    recheckMs: 100,
  });
  const app = createApp({ ...fx.deps, live: hub });
  server = app.listen(0);
  hub.attach(server);
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  dispatcher = await signIn(app, DISPATCHER_EMAIL);
  tech = await signIn(app, TECH_EMAILS[0]);
  otherTech = await signIn(app, TECH_EMAILS[1]);
  customerId = (await fx.db('customers').orderBy('id').first<{ id: number }>()).id;
});
afterAll(async () => {
  for (const socket of sockets) socket.disconnect();
  await hub?.close();
  await closeApiFixture(fx);
});

/** A connected client that records every event it receives. */
async function connect(who: SignedIn): Promise<{ socket: Socket; events: [string, unknown][] }> {
  const socket = io(url, {
    auth: { token: who.auth.Authorization.replace('Bearer ', '') },
    transports: ['websocket'],
    reconnection: false,
  });
  sockets.push(socket);
  const events: [string, unknown][] = [];
  socket.onAny((name: string, payload: unknown) => events.push([name, payload]));
  await new Promise<void>((resolve, reject) => {
    socket.on('connect', resolve);
    socket.on('connect_error', reject);
  });
  return { socket, events };
}

/** Why the connection was refused. */
function refusal(auth: object): Promise<string> {
  const socket = io(url, { auth, transports: ['websocket'], reconnection: false });
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.on('connect', () => reject(new Error('connected')));
    socket.on('connect_error', (error) => resolve(error.message));
  });
}

async function until<T>(
  events: [string, unknown][],
  name: string,
  match: (payload: T) => boolean,
): Promise<T> {
  const deadline = Date.now() + 3000;
  for (;;) {
    const found = events.find(([event, payload]) => event === name && match(payload as T));
    if (found) return found[1] as T;
    if (Date.now() > deadline) throw new Error(`No ${name} event arrived`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Gives events that should not come the time they would need to arrive. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 250));

const api = () => request(server);
async function newJob(): Promise<number> {
  const res = await api().post('/api/jobs').set(dispatcher.auth).send({
    customerId,
    title: 'Live job',
    windowStart: '2026-03-10T09:00:00Z',
    windowEnd: '2026-03-10T11:00:00Z',
  });
  return (res.body as { id: number }).id;
}
const act = (who: SignedIn, jobId: number, body: object) =>
  api().post(`/api/jobs/${jobId}/actions`).set(who.auth).send(body);

describe('connecting', () => {
  it('needs a valid login token', async () => {
    expect(await refusal({})).toBe('Authentication required');
    expect(await refusal({ token: 'not-a-token' })).toBe('Invalid token');
  });

  it('is closed once the account is deactivated', async () => {
    const { socket } = await connect(otherTech);
    const closed = new Promise<string>((resolve) => socket.on('disconnect', resolve));
    await fx.db('users').where({ id: otherTech.user.id }).update({ active: 0 });
    try {
      expect(await closed).toBe('io server disconnect');
    } finally {
      await fx.db('users').where({ id: otherTech.user.id }).update({ active: 1 });
    }
  });

  it('stays open while the token is valid', async () => {
    const { socket } = await connect(tech);
    await settle(); // more than two checks
    expect(socket.connected).toBe(true);
  });
});

describe('job changes', () => {
  it('reach every dispatcher at once, with the dispatcher’s actions', async () => {
    const { events } = await connect(dispatcher);
    const jobId = await newJob();
    const created = await until<JobSummaryDto>(
      events,
      LIVE_EVENTS.jobChanged,
      (job) => job.id === jobId,
    );
    expect(created).toMatchObject({ status: 'new', allowedActions: ['assign', 'cancel', 'edit'] });
    await act(dispatcher, jobId, { action: 'assign', technicianId: tech.user.id });
    await until<JobSummaryDto>(
      events,
      LIVE_EVENTS.jobChanged,
      (job) => job.id === jobId && job.status === 'assigned',
    );
  });

  it('reach the job’s technician with their own actions, and no other technician', async () => {
    const mine = await connect(tech);
    const theirs = await connect(otherTech);
    const jobId = await newJob();
    await act(dispatcher, jobId, { action: 'assign', technicianId: tech.user.id });
    const job = await until<JobSummaryDto>(
      mine.events,
      LIVE_EVENTS.jobChanged,
      (j) => j.id === jobId,
    );
    expect(job.allowedActions).toEqual(['start']);
    await settle();
    expect(
      theirs.events.filter(([, payload]) => (payload as { id?: number }).id === jobId),
    ).toEqual([]);
  });

  it('tell a technician when their job goes to someone else', async () => {
    const before = await connect(tech);
    const after = await connect(otherTech);
    const jobId = await newJob();
    await act(dispatcher, jobId, { action: 'assign', technicianId: tech.user.id });
    await until(before.events, LIVE_EVENTS.jobChanged, (j: JobSummaryDto) => j.id === jobId);
    await act(dispatcher, jobId, { action: 'assign', technicianId: otherTech.user.id });
    expect(
      await until(before.events, LIVE_EVENTS.jobRemoved, (p: { id: number }) => p.id === jobId),
    ).toEqual({ id: jobId });
    await until(after.events, LIVE_EVENTS.jobChanged, (j: JobSummaryDto) => j.id === jobId);
  });

  it('tell a technician what their phone’s notification says, and no one else', async () => {
    const mine = await connect(tech);
    const theirs = await connect(otherTech);
    const watcher = await connect(dispatcher);
    const jobId = await newJob();
    const about = (n: Notification) => n.data.jobId === String(jobId);
    await act(dispatcher, jobId, { action: 'assign', technicianId: tech.user.id });
    // The same message as the push (push-rules.ts), without the user it is for: the app reads these fields.
    expect(await until<Notification>(mine.events, LIVE_EVENTS.notification, about)).toEqual({
      title: 'New job: Live job',
      body: expect.stringMatching(/ · 10 Mar, 11:00–13:00$/) as string,
      data: { type: 'job.assigned', jobId: String(jobId) },
    });
    await api()
      .patch(`/api/jobs/${jobId}`)
      .set(dispatcher.auth)
      .send({ windowEnd: '2026-03-10T12:00:00Z' });
    await until<Notification>(
      mine.events,
      LIVE_EVENTS.notification,
      (n) =>
        about(n) && n.title === 'Job changed: Live job' && n.body.startsWith('Time changed · '),
    );
    await act(dispatcher, jobId, { action: 'cancel' });
    await until<Notification>(
      mine.events,
      LIVE_EVENTS.notification,
      (n) => about(n) && n.data.type === 'job.cancelled',
    );
    await settle();
    for (const other of [theirs, watcher]) {
      expect(other.events.map(([name]) => name)).not.toContain(LIVE_EVENTS.notification);
    }
  });
});

interface Notification {
  title: string;
  body: string;
  data: { type: string; jobId: string };
}

describe('shifts and positions', () => {
  it('reach dispatchers only', async () => {
    const watcher = await connect(dispatcher);
    const colleague = await connect(otherTech);
    await api().post('/api/me/shift/start').set(tech.auth);
    await api()
      .put('/api/me/location')
      .set(tech.auth)
      .send({ lat: 42.4246, lng: 25.6306, accuracy: 5 });

    expect(
      await until(
        watcher.events,
        LIVE_EVENTS.technicianShift,
        (p: { technicianId: number }) => p.technicianId === tech.user.id,
      ),
    ).toEqual({ technicianId: tech.user.id, onShift: true });
    const moved = await until<{ technicianId: number; position: { lat: number; at: string } }>(
      watcher.events,
      LIVE_EVENTS.technicianPosition,
      (p) => p.technicianId === tech.user.id,
    );
    expect(moved.position).toMatchObject({ lat: 42.4246, lng: 25.6306, accuracy: 5 });
    expect(new Date(moved.position.at).toISOString()).toBe(moved.position.at);

    await settle();
    expect(colleague.events.map(([name]) => name)).not.toContain(LIVE_EVENTS.technicianPosition);
    expect(colleague.events.map(([name]) => name)).not.toContain(LIVE_EVENTS.technicianShift);
  });
});
