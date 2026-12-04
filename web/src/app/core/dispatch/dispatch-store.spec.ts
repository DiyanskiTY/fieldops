import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { FakeLiveConnection } from '../../testing/fake-live-connection';
import { jobDetail, jobSummary, technician } from '../../testing/fixtures';
import type { ApiError } from '../api/api-error';
import type { JobSummary, Technician } from '../api/models';
import { LIVE_CONNECTION } from '../live/live-connection';
import { NOW } from '../clock';
import { DispatchStore } from './dispatch-store';

const NOW_LOCAL = new Date(2026, 2, 10, 9, 30); // 10 March 2026, 09:30 local time
const DAY_FROM = new Date(2026, 2, 10).toISOString();
const DAY_TO = new Date(2026, 2, 11).toISOString();

/** Lets the store's pending promises finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('DispatchStore', () => {
  let live: FakeLiveConnection;
  let http: HttpTestingController;
  let store: DispatchStore;

  beforeEach(() => {
    live = new FakeLiveConnection();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        DispatchStore,
        { provide: LIVE_CONNECTION, useValue: live },
        { provide: NOW, useValue: () => NOW_LOCAL },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(DispatchStore);
  });

  afterEach(() => http.verify());

  /** Answers the load of the day (jobs and technicians). */
  async function answerLoad(
    jobs: JobSummary[],
    technicians: Technician[] = [technician()],
    { from, to } = { from: DAY_FROM, to: DAY_TO },
  ): Promise<void> {
    const jobsRequest = http.expectOne((req) => req.url === '/api/jobs');
    expect(jobsRequest.request.params.get('from')).toBe(from);
    expect(jobsRequest.request.params.get('to')).toBe(to);
    jobsRequest.flush({ data: jobs });
    http.expectOne('/api/technicians').flush({ data: technicians });
    await settle();
  }

  it("loads today's jobs and the technicians, and opens the live connection", async () => {
    expect(live.opened).toBe(true);
    expect(store.loading()).toBe(true);
    await answerLoad([jobSummary({ id: 1 }), jobSummary({ id: 2 })]);
    expect(store.loading()).toBe(false);
    expect(store.jobs().map((job) => job.id)).toEqual([1, 2]);
    expect(store.technicians().map((tech) => tech.name)).toEqual(['Georgi Ivanov']);
    expect(store.day()).toEqual(new Date(2026, 2, 10));
  });

  it('keeps the day current from live events', async () => {
    await answerLoad([jobSummary({ id: 1, updatedAt: '2026-03-10T07:00:00.000Z' })]);
    live.connect();
    http
      .expectOne((req) => req.url === '/api/jobs')
      .flush({ data: [jobSummary({ id: 1, updatedAt: '2026-03-10T07:00:00.000Z' })] });
    http.expectOne('/api/technicians').flush({ data: [technician()] });

    live.send({
      type: 'job.changed',
      job: jobSummary({ id: 1, status: 'assigned', updatedAt: '2026-03-10T07:05:00.000Z' }),
    });
    live.send({ type: 'technician.shift', technicianId: 2, onShift: true });
    expect(store.jobs()[0]?.status).toBe('assigned');
    expect(store.technicians()[0]?.onShift).toBe(true);
    expect(store.liveState()).toBe('live');
  });

  it('loads the day again when the connection comes back', async () => {
    await answerLoad([jobSummary({ id: 1 })]);
    live.connect();
    await answerLoad([jobSummary({ id: 1 })]);
    live.drop();
    expect(store.liveState()).toBe('offline');
    live.connect();
    await answerLoad([jobSummary({ id: 1 }), jobSummary({ id: 9 })]);
    expect(store.jobs().map((job) => job.id)).toEqual([1, 9]);
  });

  describe('what arrives while a load is on its way', () => {
    const position = { lat: 42.43, lng: 25.64, accuracy: 5, at: '2026-03-10T07:06:00.000Z' };

    it('is kept over an older answer, from the first load on', async () => {
      // The first load is on its way: its answer was read before these arrived.
      live.send({
        type: 'job.changed',
        job: jobSummary({ id: 1, status: 'assigned', updatedAt: '2026-03-10T07:05:00.000Z' }),
      });
      live.send({ type: 'job.changed', job: jobSummary({ id: 7 }) });
      live.send({ type: 'technician.shift', technicianId: 2, onShift: true });
      live.send({ type: 'technician.position', technicianId: 2, position });
      await answerLoad([
        jobSummary({ id: 1, status: 'new', updatedAt: '2026-03-10T07:00:00.000Z' }),
      ]);

      expect(store.jobs().map(({ id, status }) => ({ id, status }))).toEqual([
        { id: 1, status: 'assigned' },
        { id: 7, status: 'new' },
      ]);
      expect(store.technicians()[0]).toMatchObject({ onShift: true, position });
    });

    it('is kept when it moved a job out of the day after the answer was read', async () => {
      await answerLoad([jobSummary({ id: 1 })]);
      live.connect();
      live.send({
        type: 'job.changed',
        job: jobSummary({
          id: 1,
          windowStart: '2026-03-12T07:00:00.000Z',
          windowEnd: '2026-03-12T09:00:00.000Z',
          updatedAt: '2026-03-10T07:05:00.000Z',
        }),
      });
      await answerLoad([jobSummary({ id: 1 })]);
      expect(store.jobs()).toEqual([]);
    });

    it('is kept for the new day while another day loads', async () => {
      await answerLoad([]);
      store.showDay(new Date(2026, 2, 11));
      const tomorrow = {
        windowStart: '2026-03-11T07:00:00.000Z',
        windowEnd: '2026-03-11T09:00:00.000Z',
      };
      live.send({
        type: 'job.changed',
        job: jobSummary({
          id: 3,
          ...tomorrow,
          status: 'cancelled',
          updatedAt: '2026-03-10T07:05:00.000Z',
        }),
      });
      await answerLoad([jobSummary({ id: 3, ...tomorrow })], [technician()], {
        from: new Date(2026, 2, 11).toISOString(),
        to: new Date(2026, 2, 12).toISOString(),
      });
      expect(store.jobs()[0]?.status).toBe('cancelled');
    });

    it('is not kept from an older load the dispatcher moved on from', async () => {
      await answerLoad([]);
      void store.reload();
      store.showDay(new Date(2026, 2, 11)); // a newer load: the first one's answer is dropped
      const [first, second] = http.match((req) => req.url === '/api/jobs');
      first?.flush({ data: [jobSummary({ id: 1 })] });
      second?.flush({ data: [] });
      for (const request of http.match('/api/technicians')) request.flush({ data: [] });
      await settle();
      expect(store.jobs()).toEqual([]);
      expect(store.loading()).toBe(false);
    });
  });

  it('shows another day', async () => {
    await answerLoad([jobSummary({ id: 1 })]);
    store.showDay(new Date(2026, 2, 11));
    await answerLoad([], [technician()], {
      from: new Date(2026, 2, 11).toISOString(),
      to: new Date(2026, 2, 12).toISOString(),
    });
    expect(store.jobs()).toEqual([]);
  });

  it('keeps the last data and reports the error when a load fails', async () => {
    await answerLoad([jobSummary({ id: 1 })]);
    void store.reload();
    http
      .expectOne((req) => req.url === '/api/jobs')
      .flush(null, { status: 502, statusText: 'Bad Gateway' });
    http.match('/api/technicians'); // cancelled with the failed jobs request
    await settle();
    expect(store.error()?.unreachable).toBe(true);
    expect(store.jobs().map((job) => job.id)).toEqual([1]);
  });

  describe('assign', () => {
    const before = jobSummary({ id: 1, updatedAt: '2026-03-10T07:00:00.000Z' });

    it('shows the change at once, then the API’s answer', async () => {
      await answerLoad([before]);
      const done = store.assign(1, 2);

      expect(store.jobs()[0]).toMatchObject({
        status: 'assigned',
        technician: { id: 2, name: 'Georgi Ivanov' },
        allowedActions: [],
      });
      expect(store.pending().has(1)).toBe(true);
      const request = http.expectOne('/api/jobs/1/actions');
      expect(request.request.body).toMatchObject({
        action: 'assign',
        technicianId: 2,
        expectedUpdatedAt: '2026-03-10T07:00:00.000Z',
        opId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      });
      request.flush(
        jobDetail({
          id: 1,
          status: 'assigned',
          technician: { id: 2, name: 'Georgi Ivanov' },
          updatedAt: '2026-03-10T07:01:00.000Z',
          allowedActions: ['assign', 'unassign', 'cancel', 'edit'],
        }),
      );
      await done;
      expect(store.jobs()[0]?.allowedActions).toEqual(['assign', 'unassign', 'cancel', 'edit']);
      expect(store.pending().size).toBe(0);
    });

    it('undoes the change when the API refuses it, and reloads the job', async () => {
      await answerLoad([before]);
      const done = store.assign(1, 2);
      http
        .expectOne('/api/jobs/1/actions')
        .flush(
          { error: { code: 'STALE_JOB', message: 'The job was changed by someone else' } },
          { status: 409, statusText: 'Conflict' },
        );
      await expect(done).rejects.toMatchObject({
        status: 409,
        code: 'STALE_JOB',
      } satisfies Partial<ApiError>);
      expect(store.jobs()[0]).toEqual(before);

      http
        .expectOne('/api/jobs/1')
        .flush(jobDetail({ id: 1, status: 'cancelled', updatedAt: '2026-03-10T07:03:00.000Z' }));
      await settle();
      expect(store.jobs()[0]?.status).toBe('cancelled');
    });

    it('refuses a job or technician the store does not hold', async () => {
      await answerLoad([before]);
      await expect(store.assign(99, 2)).rejects.toBeDefined();
      await expect(store.assign(1, 99)).rejects.toBeDefined();
    });
  });

  it('unassigns with the same care', async () => {
    const assigned = jobSummary({
      id: 1,
      status: 'assigned',
      technician: { id: 2, name: 'Georgi Ivanov' },
      allowedActions: ['assign', 'unassign', 'cancel', 'edit'],
    });
    await answerLoad([assigned]);
    const done = store.unassign(1);
    expect(store.jobs()[0]).toMatchObject({ status: 'new', technician: null });
    const request = http.expectOne('/api/jobs/1/actions');
    expect(request.request.body).toMatchObject({ action: 'unassign' });
    request.flush(jobDetail({ id: 1, status: 'new', updatedAt: '2026-03-10T08:00:00.000Z' }));
    await done;
    expect(store.jobs()[0]?.status).toBe('new');
  });

  it('closes the live connection when it is destroyed', async () => {
    await answerLoad([]);
    TestBed.resetTestingModule();
    expect(live.closed).toBe(true);
  });
});
