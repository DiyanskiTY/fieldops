import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';

import type { JobSummary } from '../../core/api/models';
import { NOW } from '../../core/clock';
import { DispatchStore } from '../../core/dispatch/dispatch-store';
import { LIVE_CONNECTION } from '../../core/live/live-connection';
import { isDayJobsRequest, isOutstandingRequest } from '../../testing/dispatch-requests';
import { FakeLiveConnection } from '../../testing/fake-live-connection';
import { jobDetail, jobSummary, technician } from '../../testing/fixtures';
import { OutstandingJobs } from './outstanding-jobs';

const settle = () => new Promise((resolve) => setTimeout(resolve));

/** Tuesday 10 March 2026, 08:20 local time. */
const NOW_LOCAL = new Date(2026, 2, 10, 8, 20);

const earlier = (id: number, day: number, overrides: Partial<JobSummary> = {}) =>
  jobSummary({
    id,
    title: `Job ${id}`,
    status: 'assigned',
    technician: { id: 2, name: 'Georgi Ivanov' },
    windowStart: new Date(2026, 2, day, 9, 0).toISOString(),
    windowEnd: new Date(2026, 2, day, 11, 0).toISOString(),
    updatedAt: '2026-03-08T07:00:00.000Z',
    allowedActions: ['assign', 'unassign', 'cancel', 'edit'],
    ...overrides,
  });

describe('OutstandingJobs', () => {
  let fixture: ComponentFixture<OutstandingJobs>;
  let http: HttpTestingController;
  let toasts: { summary?: string; detail?: string }[];

  beforeEach(() => {
    toasts = [];
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        DispatchStore,
        { provide: LIVE_CONNECTION, useValue: new FakeLiveConnection() },
        { provide: NOW, useValue: () => NOW_LOCAL },
        {
          provide: MessageService,
          useValue: { add: (message: (typeof toasts)[number]) => toasts.push(message) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  async function show(outstanding: JobSummary[] | 'error'): Promise<HTMLElement> {
    fixture = TestBed.createComponent(OutstandingJobs);
    http.expectOne(isDayJobsRequest).flush({ data: [] });
    http.expectOne('/api/technicians').flush({ data: [technician()] });
    const request = http.expectOne(isOutstandingRequest);
    if (outstanding === 'error') {
      request.flush(null, { status: 502, statusText: 'Bad Gateway' });
    } else {
      request.flush({ data: outstanding });
    }
    await settle();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  const byTestId = (id: string) => document.querySelector(`[data-testid="${id}"]`);
  const text = (id: string) => byTestId(id)?.textContent?.replace(/\s+/g, ' ').trim();

  async function click(id: string): Promise<void> {
    (byTestId(id)?.querySelector('button') as HTMLButtonElement).click();
    await fixture.whenStable();
  }

  it('is not there while nothing is outstanding', async () => {
    const page = await show([]);
    expect(page.querySelector('[data-testid="outstanding"]')).toBeNull();
  });

  it('lists the jobs of earlier days, oldest first, with when they were due', async () => {
    await show([earlier(4, 9), earlier(3, 6, { status: 'new', technician: null })]);
    expect(text('outstanding-count')).toBe('2');
    const rows = [...document.querySelectorAll('[data-testid^="outstanding-"] a')].map((link) =>
      link.textContent?.trim(),
    );
    expect(rows).toEqual(['Job 3', 'Job 4']);
    expect(text('outstanding-3')).toContain('Was 6 Mar, 09:00–11:00 · 4 days ago');
    expect(text('outstanding-3')).toContain('Not assigned');
    expect(text('outstanding-4')).toContain('Yesterday');
    expect(text('outstanding-4')).toContain('Georgi Ivanov');
  });

  it('moves a job to the same hours of the day shown, and lets it go', async () => {
    await show([earlier(4, 9)]);
    await click('reschedule-4');
    expect(text('reschedule-dialog')).toContain('Job 4');
    expect((document.getElementById('reschedule-start') as HTMLInputElement).value).toBe(
      '10 Mar 2026 09:00',
    );

    await click('reschedule-save');
    const request = http.expectOne('/api/jobs/4');
    expect(request.request.body).toEqual({
      windowStart: new Date(2026, 2, 10, 9, 0).toISOString(),
      windowEnd: new Date(2026, 2, 10, 11, 0).toISOString(),
      expectedUpdatedAt: '2026-03-08T07:00:00.000Z',
    });
    request.flush(
      jobDetail({
        ...earlier(4, 10),
        updatedAt: '2026-03-10T07:21:00.000Z',
      }),
    );
    await settle();
    await fixture.whenStable();
    expect(byTestId('outstanding')).toBeNull();
    expect(byTestId('reschedule-dialog')).toBeNull();
    expect(toasts.map((toast) => toast.detail)).toEqual(['Job 4: 10 Mar, 09:00–11:00']);
  });

  it('says why the API refused the move, and keeps the dialog open', async () => {
    await show([earlier(4, 9)]);
    await click('reschedule-4');
    await click('reschedule-save');
    http
      .expectOne('/api/jobs/4')
      .flush(
        { error: { code: 'INVALID_TRANSITION', message: 'A job that is done cannot be edited' } },
        { status: 409, statusText: 'Conflict' },
      );
    await settle();
    http.expectOne('/api/jobs/4').flush(jobDetail(earlier(4, 9)));
    await settle();
    await fixture.whenStable();
    expect(text('reschedule-error')).toContain('Someone else changed this job first');
    expect(byTestId('reschedule-dialog')).not.toBeNull();
  });

  it('says so when they cannot be loaded, and loads them again on request', async () => {
    await show('error');
    expect(text('outstanding-error')).toContain('could not be loaded');
    await click('outstanding-error');
    http.expectOne(isDayJobsRequest).flush({ data: [] });
    http.expectOne('/api/technicians').flush({ data: [] });
    http.expectOne(isOutstandingRequest).flush({ data: [earlier(4, 9)] });
    await settle();
    await fixture.whenStable();
    expect(byTestId('outstanding-error')).toBeNull();
    expect(text('outstanding-count')).toBe('1');
  });
});
