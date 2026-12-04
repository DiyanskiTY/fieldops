import type { JobSummary } from '../api/models';
import { jobSummary, technician } from '../../testing/fixtures';
import { DayWindow, DispatchAction, DispatchState, EMPTY_STATE, reduce } from './dispatch-state';

const TODAY: DayWindow = { from: '2026-03-09T22:00:00.000Z', to: '2026-03-10T22:00:00.000Z' };
const TOMORROW: DayWindow = { from: '2026-03-10T22:00:00.000Z', to: '2026-03-11T22:00:00.000Z' };

const at = (minute: number) => `2026-03-10T08:${String(minute).padStart(2, '0')}:00.000Z`;

function loaded(
  jobs: JobSummary[] = [],
  window = TODAY,
  outstanding: JobSummary[] = [],
): DispatchState {
  return reduce(EMPTY_STATE, {
    type: 'loaded',
    window,
    jobs,
    technicians: [technician({ id: 2 }), technician({ id: 4, name: 'Nikolay Dimitrov' })],
    today: TODAY.from,
    outstanding,
  });
}

/** A job of 8 March, two days before TODAY. */
const earlier = (overrides: Partial<JobSummary>) =>
  jobSummary({
    windowStart: '2026-03-08T07:00:00.000Z',
    windowEnd: '2026-03-08T09:00:00.000Z',
    ...overrides,
  });

describe('reduce', () => {
  describe('loaded', () => {
    it('holds the jobs and technicians of the window', () => {
      const state = loaded([jobSummary({ id: 1 }), jobSummary({ id: 2 })]);
      expect(state.window).toEqual(TODAY);
      expect([...state.jobs.keys()]).toEqual([1, 2]);
      expect([...state.technicians.keys()]).toEqual([2, 4]);
    });

    it('replaces everything held, for the same day or another', () => {
      // DispatchStore applies what arrived during the load again on top (its spec covers that).
      const today = loaded([jobSummary({ id: 1, updatedAt: at(9) }), jobSummary({ id: 2 })]);
      const again = reduce(today, {
        type: 'loaded',
        window: TODAY,
        jobs: [jobSummary({ id: 1, updatedAt: at(0) })],
        technicians: [],
        today: TODAY.from,
        outstanding: [],
      });
      expect([...again.jobs.values()].map((job) => job.updatedAt)).toEqual([at(0)]);
      expect(again.technicians.size).toBe(0);
      const tomorrow = reduce(today, {
        type: 'loaded',
        window: TOMORROW,
        jobs: [],
        technicians: [],
        today: TODAY.from,
        outstanding: [],
      });
      expect(tomorrow.window).toEqual(TOMORROW);
      expect(tomorrow.jobs.size).toBe(0);
    });
  });

  describe('outstanding jobs', () => {
    it('keeps the open jobs whose window ended before today', () => {
      const state = loaded([], TODAY, [
        earlier({ id: 1, status: 'new' }),
        earlier({ id: 2, status: 'in_progress' }),
        // Overnight into today: on today's board, not outstanding.
        earlier({ id: 3, windowEnd: '2026-03-09T23:00:00.000Z' }),
        earlier({ id: 4, status: 'done' }),
      ]);
      expect([...state.outstanding.keys()]).toEqual([1, 2]);
    });

    it('lets a job go once it is finished, cancelled or moved to today', () => {
      const state = loaded([], TODAY, [
        earlier({ id: 1, updatedAt: at(1) }),
        earlier({ id: 2, updatedAt: at(1) }),
        earlier({ id: 3, updatedAt: at(1) }),
      ]);
      const change = (job: JobSummary) => (held: DispatchState) =>
        reduce(held, { type: 'job.changed', job });
      const after = [
        change(earlier({ id: 1, status: 'done', updatedAt: at(2) })),
        change(earlier({ id: 2, status: 'cancelled', updatedAt: at(2) })),
        change(
          jobSummary({
            id: 3,
            windowStart: '2026-03-10T09:00:00.000Z',
            windowEnd: '2026-03-10T11:00:00.000Z',
            updatedAt: at(2),
          }),
        ),
      ].reduce((held, apply) => apply(held), state);
      expect(after.outstanding.size).toBe(0);
      expect([...after.jobs.keys()]).toEqual([3]);
    });

    it('takes in a job that becomes outstanding, but not an older copy of one moved on', () => {
      const moved = loaded([jobSummary({ id: 5, updatedAt: at(3) })], TODAY, []);
      const older = reduce(moved, {
        type: 'job.changed',
        job: earlier({ id: 5, updatedAt: at(1) }),
      });
      expect(older.outstanding.size).toBe(0);

      const reopened = reduce(loaded(), {
        type: 'job.changed',
        job: earlier({ id: 6, status: 'assigned', updatedAt: at(4) }),
      });
      expect([...reopened.outstanding.keys()]).toEqual([6]);
    });

    it('forgets a removed job', () => {
      const state = loaded([], TODAY, [earlier({ id: 1 })]);
      expect(reduce(state, { type: 'job.removed', id: 1 }).outstanding.size).toBe(0);
    });
  });

  describe('job changes', () => {
    it('replaces a job with a newer copy and ignores an older one', () => {
      const state = loaded([jobSummary({ id: 1, status: 'new', updatedAt: at(2) })]);
      const newer = reduce(state, {
        type: 'job.changed',
        job: jobSummary({ id: 1, status: 'assigned', updatedAt: at(3) }),
      });
      expect(newer.jobs.get(1)?.status).toBe('assigned');
      const older = reduce(newer, {
        type: 'job.changed',
        job: jobSummary({ id: 1, status: 'new', updatedAt: at(2) }),
      });
      expect(older).toBe(newer);
    });

    it('treats the answer to an own change like a live change', () => {
      const state = loaded([jobSummary({ id: 1, updatedAt: at(2) })]);
      const saved = reduce(state, {
        type: 'saved',
        job: jobSummary({ id: 1, status: 'cancelled', updatedAt: at(4) }),
      });
      expect(saved.jobs.get(1)?.status).toBe('cancelled');
      expect(reduce(saved, { type: 'saved', job: jobSummary({ id: 1, updatedAt: at(3) }) })).toBe(
        saved,
      );
    });

    it('adds a new job of the window and drops one moved out of it', () => {
      const state = loaded([jobSummary({ id: 1 })]);
      const added = reduce(state, { type: 'job.changed', job: jobSummary({ id: 7 }) });
      expect(added.jobs.has(7)).toBe(true);
      const moved = reduce(added, {
        type: 'job.changed',
        job: jobSummary({
          id: 1,
          windowStart: '2026-03-12T07:00:00.000Z',
          windowEnd: '2026-03-12T09:00:00.000Z',
          updatedAt: at(9),
        }),
      });
      expect(moved.jobs.has(1)).toBe(false);
    });

    it('ignores job changes before the first load', () => {
      expect(reduce(EMPTY_STATE, { type: 'job.changed', job: jobSummary() })).toBe(EMPTY_STATE);
    });

    it('forgets a removed job', () => {
      expect(
        reduce(loaded([jobSummary({ id: 1 })]), { type: 'job.removed', id: 1 }).jobs.size,
      ).toBe(0);
    });
  });

  describe('optimistic changes', () => {
    const before = jobSummary({ id: 1, updatedAt: at(2) });
    const shown = jobSummary({
      id: 1,
      status: 'assigned',
      technician: { id: 2, name: 'Georgi Ivanov' },
      updatedAt: at(2),
      allowedActions: [],
    });

    it('show the change at once', () => {
      const state = reduce(loaded([before]), { type: 'optimistic', job: shown });
      expect(state.jobs.get(1)?.status).toBe('assigned');
    });

    it('are undone when the change fails', () => {
      const state = reduce(loaded([before]), { type: 'optimistic', job: shown });
      expect(reduce(state, { type: 'reverted', job: before }).jobs.get(1)).toEqual(before);
    });

    it('are not shown over a newer copy', () => {
      const newer = loaded([jobSummary({ id: 1, status: 'cancelled', updatedAt: at(6) })]);
      expect(reduce(newer, { type: 'optimistic', job: shown })).toBe(newer);
    });

    it('are not undone over a newer copy that arrived meanwhile', () => {
      const state = reduce(reduce(loaded([before]), { type: 'optimistic', job: shown }), {
        type: 'job.changed',
        job: jobSummary({ id: 1, status: 'cancelled', updatedAt: at(6) }),
      });
      expect(reduce(state, { type: 'reverted', job: before }).jobs.get(1)?.status).toBe(
        'cancelled',
      );
    });
  });

  describe('technicians', () => {
    it('move, and an older position is ignored', () => {
      const moved = reduce(loaded(), {
        type: 'technician.position',
        technicianId: 2,
        position: { lat: 42.43, lng: 25.64, accuracy: 5, at: at(5) },
      });
      expect(moved.technicians.get(2)?.position).toEqual({
        lat: 42.43,
        lng: 25.64,
        accuracy: 5,
        at: at(5),
      });
      const late = reduce(moved, {
        type: 'technician.position',
        technicianId: 2,
        position: { lat: 1, lng: 1, accuracy: null, at: at(4) },
      });
      expect(late).toBe(moved);
    });

    it('start and end shifts; the position is forgotten at the end', () => {
      const started = reduce(loaded(), {
        type: 'technician.shift',
        technicianId: 4,
        onShift: true,
      });
      expect(started.technicians.get(4)?.onShift).toBe(true);
      const moved = reduce(started, {
        type: 'technician.position',
        technicianId: 4,
        position: { lat: 42.43, lng: 25.64, accuracy: 5, at: at(5) },
      });
      const ended = reduce(moved, { type: 'technician.shift', technicianId: 4, onShift: false });
      expect(ended.technicians.get(4)).toMatchObject({ onShift: false, position: null });
    });

    it('ignores a technician the dashboard has not loaded', () => {
      const state = loaded();
      expect(reduce(state, { type: 'technician.shift', technicianId: 99, onShift: true })).toBe(
        state,
      );
    });
  });

  it('ends the same whatever order changes arrive in, and when one arrives twice', () => {
    const changes: DispatchAction[] = [
      { type: 'job.changed', job: jobSummary({ id: 1, status: 'assigned', updatedAt: at(3) }) },
      { type: 'saved', job: jobSummary({ id: 1, status: 'en_route', updatedAt: at(5) }) },
      { type: 'job.changed', job: jobSummary({ id: 7, updatedAt: at(4) }) },
      {
        type: 'technician.position',
        technicianId: 2,
        position: { lat: 42.43, lng: 25.64, accuracy: 5, at: at(6) },
      },
      {
        type: 'technician.position',
        technicianId: 2,
        position: { lat: 42.41, lng: 25.61, accuracy: 5, at: at(2) },
      },
    ];
    const start = loaded([jobSummary({ id: 1, updatedAt: at(1) })]);
    const apply = (order: DispatchAction[]) => order.reduce(reduce, start);
    const expected = apply(changes);
    expect(expected.jobs.get(1)?.status).toBe('en_route');
    expect(expected.technicians.get(2)?.position?.lat).toBe(42.43);
    for (const order of [[...changes].reverse(), [...changes, ...changes], rotate(changes, 2)]) {
      expect(apply(order)).toEqual(expected);
    }
  });
});

function rotate<T>(items: T[], by: number): T[] {
  return [...items.slice(by), ...items.slice(0, by)];
}
