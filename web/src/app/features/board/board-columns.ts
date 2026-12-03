import type { JobStatus, JobSummary } from '../../core/api/models';
import { PRIORITY_RANK } from '../../shared/job-labels';

/*
 * The job board: one column per status, in the order a job moves through them. Pure, so the
 * grouping and sorting are tested without rendering the board.
 */

export interface BoardColumn {
  status: JobStatus;
  jobs: JobSummary[];
}

/** The columns always shown; cancelled jobs get a column only on request. */
export const BOARD_STATUSES: readonly JobStatus[] = [
  'new',
  'assigned',
  'en_route',
  'in_progress',
  'done',
];

/** Statuses of a job a technician is still working on (their workload). */
export const OPEN_STATUSES: readonly JobStatus[] = ['assigned', 'en_route', 'in_progress'];

/** Earliest window first; at the same time the higher priority first; then by id. */
export function compareJobs(a: JobSummary, b: JobSummary): number {
  return (
    a.windowStart.localeCompare(b.windowStart) ||
    PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] ||
    a.id - b.id
  );
}

export function boardColumns(
  jobs: Iterable<JobSummary>,
  { showCancelled }: { showCancelled: boolean },
): BoardColumn[] {
  const statuses: JobStatus[] = showCancelled
    ? [...BOARD_STATUSES, 'cancelled']
    : [...BOARD_STATUSES];
  const columns = new Map(statuses.map((status) => [status, [] as JobSummary[]]));
  for (const job of jobs) columns.get(job.status)?.push(job);
  return statuses.map((status) => ({
    status,
    jobs: (columns.get(status) ?? []).sort(compareJobs),
  }));
}

/** How many open jobs each technician has, by technician id. */
export function workload(jobs: Iterable<JobSummary>): ReadonlyMap<number, number> {
  const counts = new Map<number, number>();
  for (const job of jobs) {
    if (job.technician && OPEN_STATUSES.includes(job.status)) {
      counts.set(job.technician.id, (counts.get(job.technician.id) ?? 0) + 1);
    }
  }
  return counts;
}
