import { describe, expect, it } from 'vitest';
import type { JobAspect, JobChange, JobSummaryDto } from '../../src/modules/jobs/jobs.js';
import type { JobEventKind } from '../../src/db/types.js';
import { pushesFor } from '../../src/modules/push/push-rules.js';

const JOB: JobSummaryDto = {
  id: 12,
  title: 'Boiler annual service',
  description: null,
  status: 'assigned',
  priority: 'normal',
  windowStart: '2026-12-03T07:00:00.000Z',
  windowEnd: '2026-12-03T09:00:00.000Z',
  customer: { id: 1, name: 'Hotel Vereya Garden', phone: null, address: 'x' },
  site: { address: 'x', lat: 1, lng: 2, locatedBy: 'address', atCustomerAddress: true },
  technician: { id: 7, name: 'Georgi Ivanov' },
  createdAt: '2026-12-02T10:00:00.000Z',
  updatedAt: '2026-12-03T06:00:00.000Z',
  allowedActions: [],
};

const change = (
  kind: JobEventKind,
  job: Partial<JobSummaryDto>,
  previousTechnicianId: number | null = null,
): JobChange => ({ job: { ...JOB, ...job }, kind, previousTechnicianId });

const edit = (
  job: Partial<JobSummaryDto>,
  previousTechnicianId: number | null,
  edited: readonly JobAspect[],
): JobChange => ({ job: { ...JOB, ...job }, kind: 'edit', previousTechnicianId, edited });

const pushes = (c: JobChange) => pushesFor(c, 'Europe/Sofia');

describe('pushesFor', () => {
  it('tells a technician about a job they get, with when and where', () => {
    expect(pushes(change('assign', {}))).toEqual([
      {
        userId: 7,
        title: 'New job: Boiler annual service',
        body: 'Hotel Vereya Garden · 3 Dec, 09:00–11:00',
        data: { type: 'job.assigned', jobId: '12' },
      },
    ]);
  });

  it('on a reassignment, tells the new technician and the one who lost it', () => {
    const messages = pushes(change('assign', { technician: { id: 8, name: 'Nikolay' } }, 7));
    expect(messages.map((m) => [m.userId, m.data.type, m.title])).toEqual([
      [8, 'job.assigned', 'New job: Boiler annual service'],
      [7, 'job.removed', 'Job reassigned: Boiler annual service'],
    ]);
  });

  it('tells the technician when the dispatcher takes the job back', () => {
    const messages = pushes(change('unassign', { status: 'new', technician: null }, 7));
    expect(messages.map((m) => [m.userId, m.data.type, m.title])).toEqual([
      [7, 'job.removed', 'Job taken back: Boiler annual service'],
    ]);
  });

  it('tells the technician when their job is cancelled', () => {
    const messages = pushes(change('cancel', { status: 'cancelled' }, 7));
    expect(messages.map((m) => [m.userId, m.data.type, m.title])).toEqual([
      [7, 'job.cancelled', 'Job cancelled: Boiler annual service'],
    ]);
  });

  it('tells the technician what changed in their job, with when and where it is now', () => {
    const messages = pushes(
      edit({ windowStart: '2026-12-03T10:00:00.000Z', windowEnd: '2026-12-03T12:00:00.000Z' }, 7, [
        'time',
      ]),
    );
    expect(messages).toEqual([
      {
        userId: 7,
        title: 'Job changed: Boiler annual service',
        body: 'Time changed · Hotel Vereya Garden · 3 Dec, 12:00–14:00',
        data: { type: 'job.changed', jobId: '12' },
      },
    ]);
  });

  it.each([
    [['address'], 'Address changed'],
    [['customer'], 'Customer changed'],
    [['details'], 'Details changed'],
    [['priority'], 'Priority changed'],
    [['time', 'address'], 'Time and address changed'],
    [['time', 'address', 'details', 'priority'], 'Time, address, details and priority changed'],
  ] as const)('names an edit of %j as "%s"', (edited, words) => {
    const [message] = pushes(edit({}, 7, edited));
    expect(message?.body).toBe(`${words} · Hotel Vereya Garden · 3 Dec, 09:00–11:00`);
  });

  it.each([
    ['create', change('create', { status: 'new', technician: null })],
    ['an edit of an unassigned job', edit({ status: 'new', technician: null }, null, ['details'])],
    ['an edit that changed nothing', edit({}, 7, [])],
    ['a cancel of an unassigned job', change('cancel', { status: 'cancelled', technician: null })],
    ['start', change('start', { status: 'en_route' }, 7)],
    ['arrive', change('arrive', { status: 'in_progress' }, 7)],
    ['complete', change('complete', { status: 'done' }, 7)],
  ])('sends nothing for %s', (_case, c) => {
    expect(pushes(c)).toEqual([]);
  });
});
