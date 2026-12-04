import type { JobStatus, JobSummary, LiveEvent, Technician } from '../api/models';

/*
 * What the dashboard knows about the day it shows: its jobs and the technicians, with their
 * shifts and positions; and the jobs outstanding from earlier days, so none is forgotten. Changes come from three places: a load over HTTP, the dispatcher's own
 * changes (shown at once, then the API's answer), and live events. A load replaces everything;
 * every other action leaves an older copy of a job, or an older position, unable to replace a
 * newer one. So those can arrive in any order and be applied twice, which DispatchStore relies
 * on: it applies what arrived during a load again on top of the load's answer. Pure.
 */

/** The time the dashboard shows: jobs whose window overlaps [from, to). ISO instants. */
export interface DayWindow {
  from: string;
  to: string;
}

export interface DispatchState {
  /** Null until the first load. */
  window: DayWindow | null;
  jobs: ReadonlyMap<number, JobSummary>;
  technicians: ReadonlyMap<number, Technician>;
  /** The start of today (ISO) at the last load: what was not finished before it is outstanding. */
  today: string | null;
  /** Jobs outstanding from earlier days (see isOutstanding), whichever day is shown. */
  outstanding: ReadonlyMap<number, JobSummary>;
}

export const EMPTY_STATE: DispatchState = {
  window: null,
  jobs: new Map(),
  technicians: new Map(),
  today: null,
  outstanding: new Map(),
};

/** Not done and not cancelled: still to be worked on. */
export const OPEN_STATUSES: readonly JobStatus[] = ['new', 'assigned', 'en_route', 'in_progress'];

/**
 * Outstanding: still open although its window ended before today, so it was missed, put off
 * or not finished on its day, and needs to be done or moved to another day.
 */
export const isOutstanding = (job: JobSummary, today: string): boolean =>
  OPEN_STATUSES.includes(job.status) && new Date(job.windowEnd) <= new Date(today);

export type DispatchAction =
  /** The API's answer to a load over HTTP: replaces everything. */
  | {
      type: 'loaded';
      window: DayWindow;
      jobs: JobSummary[];
      technicians: Technician[];
      today: string;
      /** The open jobs from before today; those whose window ended before it are kept. */
      outstanding: JobSummary[];
    }
  /** The API's answer to one of the dispatcher's own changes. */
  | { type: 'saved'; job: JobSummary }
  /** Shown while a change is on its way: the job as it will be, with the updatedAt it had. */
  | { type: 'optimistic'; job: JobSummary }
  /** The change failed: the job as it was before, unless something newer came meanwhile. */
  | { type: 'reverted'; job: JobSummary }
  | LiveEvent;

export function reduce(state: DispatchState, action: DispatchAction): DispatchState {
  switch (action.type) {
    case 'loaded':
      return {
        window: action.window,
        jobs: new Map(action.jobs.map((job) => [job.id, job])),
        technicians: new Map(action.technicians.map((technician) => [technician.id, technician])),
        today: action.today,
        outstanding: new Map(
          action.outstanding
            .filter((job) => isOutstanding(job, action.today))
            .map((job) => [job.id, job]),
        ),
      };
    case 'job.changed':
    case 'saved':
    case 'optimistic':
      return putJob(state, action.job, (held) => !isOlder(action.job, held));
    case 'reverted':
      // Only over the optimistic copy, which kept the updatedAt of the job it changed.
      return putJob(state, action.job, (held) => held.updatedAt === action.job.updatedAt);
    case 'job.removed':
      return withoutJob(state, action.id);
    case 'technician.position':
      return updateTechnician(state, action.technicianId, (technician) =>
        technician.position && technician.position.at > action.position.at
          ? technician
          : { ...technician, position: action.position },
      );
    case 'technician.shift':
      return updateTechnician(state, action.technicianId, (technician) => ({
        ...technician,
        onShift: action.onShift,
        position: action.onShift ? technician.position : null,
      }));
  }
}

/** ISO instants of the same format compare as strings. */
const isOlder = (job: JobSummary, than: JobSummary) => job.updatedAt < than.updatedAt;

const overlaps = (job: JobSummary, window: DayWindow) =>
  new Date(job.windowEnd) > new Date(window.from) &&
  new Date(job.windowStart) < new Date(window.to);

/**
 * Puts the job in the day and the outstanding jobs where it belongs, and takes it out where
 * it no longer does (its window moved, it was finished), if `accept` allows the change.
 */
function putJob(
  state: DispatchState,
  job: JobSummary,
  accept: (held: JobSummary) => boolean,
): DispatchState {
  if (state.window === null || state.today === null) return state;
  const held = state.jobs.get(job.id) ?? state.outstanding.get(job.id);
  if (held !== undefined && !accept(held)) return state;
  return {
    ...state,
    jobs: withJob(state.jobs, job.id, overlaps(job, state.window) ? job : null),
    outstanding: withJob(state.outstanding, job.id, isOutstanding(job, state.today) ? job : null),
  };
}

/** The jobs with this one put in, or taken out (null). */
function withJob(
  jobs: ReadonlyMap<number, JobSummary>,
  id: number,
  job: JobSummary | null,
): ReadonlyMap<number, JobSummary> {
  if (job !== null) return new Map(jobs).set(id, job);
  if (!jobs.has(id)) return jobs;
  const without = new Map(jobs);
  without.delete(id);
  return without;
}

function withoutJob(state: DispatchState, id: number): DispatchState {
  const jobs = withJob(state.jobs, id, null);
  const outstanding = withJob(state.outstanding, id, null);
  return jobs === state.jobs && outstanding === state.outstanding
    ? state
    : { ...state, jobs, outstanding };
}

function updateTechnician(
  state: DispatchState,
  id: number,
  update: (technician: Technician) => Technician,
): DispatchState {
  const held = state.technicians.get(id);
  if (held === undefined) return state;
  const updated = update(held);
  return updated === held
    ? state
    : { ...state, technicians: new Map(state.technicians).set(id, updated) };
}
