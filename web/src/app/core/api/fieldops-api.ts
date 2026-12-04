import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';

import type {
  Customer,
  CustomerCreate,
  CustomerList,
  CustomerUpdate,
  JobActionRequest,
  JobCreate,
  JobDetail,
  JobList,
  JobStatus,
  JobSummary,
  JobUpdate,
  Technician,
  TechnicianList,
} from './models';

/*
 * The API's endpoints, one method each, with the request and response types of the OpenAPI
 * document. Errors are left to the caller (toApiError in api-error.ts).
 */

export interface JobListFilter {
  /** Jobs whose window ends after this instant (ISO); none for every job before `to`. */
  from?: string;
  /** Jobs whose window starts before this instant (ISO). */
  to: string;
  status?: readonly JobStatus[];
}

/** A status change of a job; JobsApi.change() adds the op's id and the stale check. */
export type JobChange =
  | { action: 'assign'; technicianId: number; note?: string | null }
  | { action: 'unassign' | 'start' | 'arrive' | 'cancel'; note?: string | null };

@Injectable({ providedIn: 'root' })
export class JobsApi {
  private readonly http = inject(HttpClient);

  list({ from, to, status }: JobListFilter): Observable<JobSummary[]> {
    let params = new HttpParams().set('to', to);
    if (from !== undefined) params = params.set('from', from);
    if (status?.length) params = params.set('status', status.join(','));
    return this.http.get<JobList>('/api/jobs', { params }).pipe(map((list) => list.data));
  }

  get(id: number): Observable<JobDetail> {
    return this.http.get<JobDetail>(`/api/jobs/${id}`);
  }

  create(job: JobCreate): Observable<JobDetail> {
    return this.http.post<JobDetail>('/api/jobs', job);
  }

  update(id: number, changes: JobUpdate): Observable<JobDetail> {
    return this.http.patch<JobDetail>(`/api/jobs/${id}`, changes);
  }

  /**
   * Changes the job's status as one op: a new opId (sent again, it is applied once) made on
   * the copy of the job the user saw (a newer updatedAt on the server gives 409 STALE_JOB).
   */
  change(job: Pick<JobSummary, 'id' | 'updatedAt'>, change: JobChange): Observable<JobDetail> {
    const request: JobActionRequest = {
      ...change,
      opId: crypto.randomUUID(),
      expectedUpdatedAt: job.updatedAt,
    };
    return this.http.post<JobDetail>(`/api/jobs/${job.id}/actions`, request);
  }

  resendReport(id: number): Observable<JobDetail> {
    return this.http.post<JobDetail>(`/api/jobs/${id}/report/resend`, null);
  }
}

@Injectable({ providedIn: 'root' })
export class TechniciansApi {
  private readonly http = inject(HttpClient);

  /** Active technicians by name, with their shift and last position. */
  list(): Observable<Technician[]> {
    return this.http.get<TechnicianList>('/api/technicians').pipe(map((list) => list.data));
  }
}

@Injectable({ providedIn: 'root' })
export class CustomersApi {
  private readonly http = inject(HttpClient);

  /** By name; q matches part of the name or the address. */
  list(q?: string): Observable<Customer[]> {
    const params = q ? new HttpParams().set('q', q) : undefined;
    return this.http.get<CustomerList>('/api/customers', { params }).pipe(map((list) => list.data));
  }

  create(customer: CustomerCreate): Observable<Customer> {
    return this.http.post<Customer>('/api/customers', customer);
  }

  update(id: number, changes: CustomerUpdate): Observable<Customer> {
    return this.http.patch<Customer>(`/api/customers/${id}`, changes);
  }

  remove(id: number): Observable<void> {
    return this.http.delete<void>(`/api/customers/${id}`);
  }
}

/** The summary part of a job detail (what lists and live events carry). */
export function toSummary({ events, photos, report, ...summary }: JobDetail): JobSummary {
  return summary;
}
