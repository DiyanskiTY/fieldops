/*
 * The requests DispatchStore sends for one load, for specs that answer them: the day's jobs
 * (with from and to), the technicians, and the jobs outstanding from earlier days (to only).
 */

import type { HttpRequest } from '@angular/common/http';
import type { HttpTestingController } from '@angular/common/http/testing';

import type { JobSummary } from '../core/api/models';

export const isDayJobsRequest = (req: HttpRequest<unknown>) =>
  req.url === '/api/jobs' && req.params.has('from');

export const isOutstandingRequest = (req: HttpRequest<unknown>) =>
  req.url === '/api/jobs' && !req.params.has('from');

/** Answers every load of the outstanding jobs on its way: none, unless given. */
export function answerOutstanding(http: HttpTestingController, jobs: JobSummary[] = []): void {
  for (const request of http.match(isOutstandingRequest)) request.flush({ data: jobs });
}
