import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { catchError, firstValueFrom, forkJoin, map, of } from 'rxjs';

import { ApiError, localError, toApiError } from '../api/api-error';
import { JobsApi, TechniciansApi, toSummary, type JobChange } from '../api/fieldops-api';
import type { JobSummary, Technician } from '../api/models';
import { NOW } from '../clock';
import { LIVE_CONNECTION } from '../live/live-connection';
import {
  EMPTY_STATE,
  OPEN_STATUSES,
  reduce,
  type DayWindow,
  type DispatchAction,
} from './dispatch-state';

/** Local midnight of the date's day. */
export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** The day from local midnight to the next one (23 or 25 hours on the clock-change days). */
export function dayWindow(day: Date): DayWindow {
  const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  return { from: day.toISOString(), to: next.toISOString() };
}

/**
 * The dispatcher's live picture of one day: its jobs and the technicians with their shifts and
 * positions, and the jobs outstanding from earlier days (not finished on their day), so that
 * none is missed whichever day is shown. It loads the day over HTTP, then keeps it current from the live connection, and
 * loads it again whenever the connection comes back (events are not replayed). The board's
 * drag-and-drop changes go through it, shown at once and undone if the API refuses them.
 *
 * A load's answer may be older than what arrived while it was on its way (a live event, the
 * answer to a drag), so whatever arrives during a load is applied again on top of its answer;
 * reduce() keeps the newer copy of each job, so nothing goes backwards (ADR 8).
 *
 * Provided by the dispatcher layout (Shell), so it lives while a dispatcher is signed in.
 */
@Injectable()
export class DispatchStore {
  private readonly jobsApi = inject(JobsApi);
  private readonly techniciansApi = inject(TechniciansApi);
  private readonly connection = inject(LIVE_CONNECTION);
  private readonly state = signal(EMPTY_STATE);
  /** Only the latest load may change the state. */
  private loadCount = 0;
  /** What arrived since the latest load started; null when no load is on its way. */
  private sinceLoad: DispatchAction[] | null = null;

  /** Local midnight of the day shown. */
  readonly day = signal(startOfDay(inject(NOW)()));
  readonly jobs = computed<JobSummary[]>(() => [...this.state().jobs.values()]);
  /** By name. */
  readonly technicians = computed<Technician[]>(() =>
    [...this.state().technicians.values()].sort((a, b) => a.name.localeCompare(b.name)),
  );
  readonly loading = signal(false);
  /** Why the last load failed; null after a good one. */
  readonly error = signal<ApiError | null>(null);
  readonly liveState = this.connection.state;
  /** Jobs with a change on its way to the API. */
  readonly pending = signal<ReadonlySet<number>>(new Set());
  /** Open jobs whose window ended before today, oldest first. */
  readonly outstanding = computed<JobSummary[]>(() =>
    [...this.state().outstanding.values()].sort(
      (a, b) => a.windowStart.localeCompare(b.windowStart) || a.id - b.id,
    ),
  );
  /** Why the outstanding jobs could not be loaded (the day still is); null after a good load. */
  readonly outstandingError = signal<ApiError | null>(null);
  private readonly now = inject(NOW);

  constructor() {
    const subscriptions = [
      this.connection.events.subscribe((event) => this.dispatch(event)),
      this.connection.connected.subscribe(() => void this.reload()),
    ];
    inject(DestroyRef).onDestroy(() => {
      for (const subscription of subscriptions) subscription.unsubscribe();
      this.connection.close();
    });
    this.connection.open();
    void this.reload();
  }

  /** Shows another day (any time of it). */
  showDay(day: Date): void {
    this.day.set(startOfDay(day));
    void this.reload();
  }

  /** Loads the day again. Never rejects: a failure is kept in error(). */
  async reload(): Promise<void> {
    const load = ++this.loadCount;
    const window = dayWindow(this.day());
    const today = startOfDay(this.now()).toISOString();
    const sinceLoad: DispatchAction[] = [];
    this.sinceLoad = sinceLoad;
    this.loading.set(true);
    try {
      const [jobs, technicians, earlier] = await firstValueFrom(
        forkJoin([
          this.jobsApi.list(window),
          this.techniciansApi.list(),
          // A problem with these must not keep the day from showing.
          this.jobsApi.list({ to: today, status: OPEN_STATUSES }).pipe(
            map((outstanding) => ({ outstanding, error: null })),
            catchError((error: unknown) => of({ outstanding: [], error: toApiError(error) })),
          ),
        ]),
      );
      if (load !== this.loadCount) return;
      let state = reduce(EMPTY_STATE, {
        type: 'loaded',
        window,
        jobs,
        technicians,
        today,
        outstanding: earlier.outstanding,
      });
      for (const action of sinceLoad) state = reduce(state, action);
      this.state.set(state);
      this.error.set(null);
      this.outstandingError.set(earlier.error);
    } catch (error) {
      if (load === this.loadCount) this.error.set(toApiError(error));
    } finally {
      if (load === this.loadCount) {
        this.sinceLoad = null;
        this.loading.set(false);
      }
    }
  }

  /** Gives the job to the technician (assign or reassign). Rejects with an ApiError. */
  assign(jobId: number, technicianId: number): Promise<void> {
    const technician = this.state().technicians.get(technicianId);
    if (!technician) {
      return Promise.reject(localError('That technician is no longer on the board.'));
    }
    return this.change(jobId, { action: 'assign', technicianId }, (job) => ({
      ...job,
      status: 'assigned',
      technician: { id: technician.id, name: technician.name },
    }));
  }

  /** Takes the job back from its technician. Rejects with an ApiError. */
  unassign(jobId: number): Promise<void> {
    return this.change(jobId, { action: 'unassign' }, (job) => ({
      ...job,
      status: 'new',
      technician: null,
    }));
  }

  /**
   * Moves the job to another time window, such as a job outstanding from an earlier day to
   * today. Only if nobody changed the job since it was shown: else 409, and the job is loaded
   * again. Rejects with an ApiError.
   */
  async reschedule(job: JobSummary, windowStart: Date, windowEnd: Date): Promise<void> {
    try {
      const saved = await firstValueFrom(
        this.jobsApi.update(job.id, {
          windowStart: windowStart.toISOString(),
          windowEnd: windowEnd.toISOString(),
          expectedUpdatedAt: job.updatedAt,
        }),
      );
      this.dispatch({ type: 'saved', job: toSummary(saved) });
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.status === 409) void this.refreshJob(job.id);
      throw apiError;
    }
  }

  private dispatch(action: DispatchAction): void {
    this.sinceLoad?.push(action);
    this.state.update((state) => reduce(state, action));
  }

  /**
   * Shows the change at once (with no actions until the answer), sends it with the updatedAt
   * the board showed, and undoes it if the API refuses. A 409 means someone else changed the
   * job first, so the job is loaded again.
   */
  private async change(
    jobId: number,
    change: JobChange,
    show: (job: JobSummary) => JobSummary,
  ): Promise<void> {
    const before = this.state().jobs.get(jobId);
    if (!before) throw localError('That job is no longer on the board.');
    this.dispatch({ type: 'optimistic', job: { ...show(before), allowedActions: [] } });
    this.setPending(jobId, true);
    try {
      const saved = await firstValueFrom(this.jobsApi.change(before, change));
      this.dispatch({ type: 'saved', job: toSummary(saved) });
    } catch (error) {
      this.dispatch({ type: 'reverted', job: before });
      const apiError = toApiError(error);
      if (apiError.status === 409) void this.refreshJob(jobId);
      throw apiError;
    } finally {
      this.setPending(jobId, false);
    }
  }

  private setPending(jobId: number, pending: boolean): void {
    this.pending.update((ids) => {
      const next = new Set(ids);
      if (pending) next.add(jobId);
      else next.delete(jobId);
      return next;
    });
  }

  private async refreshJob(jobId: number): Promise<void> {
    try {
      this.dispatch({
        type: 'saved',
        job: toSummary(await firstValueFrom(this.jobsApi.get(jobId))),
      });
    } catch {
      await this.reload();
    }
  }
}
