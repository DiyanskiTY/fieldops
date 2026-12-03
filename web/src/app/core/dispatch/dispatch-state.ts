import type { JobSummary, LiveEvent, Technician } from '../api/models';

/*
 * What the dashboard knows about the day it shows: its jobs and the technicians, with their
 * shifts and positions. Changes come from three places: a load over HTTP, the answers to the
 * dispatcher's own changes, and live events. reduce() merges them so that an older copy of a
 * job never replaces a newer one, whatever order they arrive in. Pure: DispatchStore runs it.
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
}

export const EMPTY_STATE: DispatchState = { window: null, jobs: new Map(), technicians: new Map() };

export type DispatchAction =
  /** A fresh load of the window over HTTP. */
  | { type: 'loaded'; window: DayWindow; jobs: JobSummary[]; technicians: Technician[] }
  /** The API's answer to one of the dispatcher's own changes. */
  | { type: 'saved'; job: JobSummary }
  /** Shown while a change is on its way (same updatedAt as the job it changes). */
  | { type: 'optimistic'; job: JobSummary }
  /** The change failed: the job as it was before, unless something newer came meanwhile. */
  | { type: 'reverted'; job: JobSummary }
  | LiveEvent;

export function reduce(state: DispatchState, action: DispatchAction): DispatchState {
  switch (action.type) {
    case 'loaded':
      return load(state, action.window, action.jobs, action.technicians);
    case 'job.changed':
    case 'saved':
      return putJob(state, action.job, (held) => !isOlder(action.job, held));
    case 'optimistic':
      return putJob(state, action.job, () => true);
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

function load(
  state: DispatchState,
  window: DayWindow,
  jobs: JobSummary[],
  technicians: Technician[],
): DispatchState {
  const sameWindow = state.window?.from === window.from && state.window.to === window.to;
  const keepNewer = <T>(loaded: T, held: T | undefined, newer: (held: T) => boolean) =>
    sameWindow && held !== undefined && newer(held) ? held : loaded;
  return {
    window,
    jobs: new Map(
      jobs.map((job) => [
        job.id,
        keepNewer(job, state.jobs.get(job.id), (held) => isOlder(job, held)),
      ]),
    ),
    technicians: new Map(
      technicians.map((technician) => {
        const held = state.technicians.get(technician.id);
        const position = keepNewer(
          technician.position,
          held?.position,
          (heldPosition) =>
            heldPosition !== null &&
            (technician.position === null || heldPosition.at > technician.position.at),
        );
        return [technician.id, technician.onShift ? { ...technician, position } : technician];
      }),
    ),
  };
}

/** Puts the job in (or takes it out when its window moved away) if `accept` allows it. */
function putJob(
  state: DispatchState,
  job: JobSummary,
  accept: (held: JobSummary) => boolean,
): DispatchState {
  if (state.window === null) return state;
  const held = state.jobs.get(job.id);
  if (held !== undefined && !accept(held)) return state;
  if (!overlaps(job, state.window)) return withoutJob(state, job.id);
  return { ...state, jobs: new Map(state.jobs).set(job.id, job) };
}

function withoutJob(state: DispatchState, id: number): DispatchState {
  if (!state.jobs.has(id)) return state;
  const jobs = new Map(state.jobs);
  jobs.delete(id);
  return { ...state, jobs };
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
